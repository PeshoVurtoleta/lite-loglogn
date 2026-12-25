// @zakkster/lite-loglogn -- opt-in launcher for the >= 2^31 universe tests (D11, G1 C-14).
// `node test/big/run.mjs` runs two files as two SEQUENTIAL children, each
// `node --test <file>` with LOGLOGN_BIG=1 (no shell, no env syntax; a timed-out child is
// killed as a whole PROCESS GROUP on POSIX, each child being spawned detached in its own
// group; on Windows the fallback is child.kill, which may leave the file grandchild alive):
// BigUniverse.test.js, then BoxFreeParityBig.test.js. Both always run, with ONE stated exception:
// SIGINT / SIGTERM / SIGHUP to this launcher kills the live child's whole group (POSIX; child.kill
// on Windows), skips the remaining files, and sets process.exitCode = 130 (a detached child leads
// its own group, so a terminal Ctrl-C reaches only this launcher and would orphan the child). The
// exit code is otherwise the first nonzero child code (a child killed by a signal or a timeout
// counts 1); process.exitCode is set, never process.exit() (#67). Extra argv is passed to
// node --test (e.g. --test-reporter=spec).
//
// Every failure prints one stderr line `[test:big] FAIL <file>: <reason>` naming the
// file and the reason (exit code N / killed by SIG / timed out after N ms / ran no
// test of its own / spawn failed / interrupted by SIG...).
//
// Fail closed (F10): a child that exits 0 but ran no test of its own passes
// vacuously (node counts the bare file as one passing test). Each child has its own
// tap reporter file and its own ranOwnTests, which excludes THAT file's name: exit 0
// additionally needs at least one non-skipped, non-todo `ok` line that is not the
// file itself, else that child fails. A user `--test-reporter=X` keeps stdout; with
// none given the spec reporter is used on stdout.
//
// Timers (Law 7): CHILD_MS per child, measured worst + headroom (see below).
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const FILES = ['BigUniverse.test.js', 'BoxFreeParityBig.test.js'];
// Measured wall (node --test, 2026-12-10, v26.8.2, load1 1.7-1.9, quiet): BigUniverse 83 ms
// in-process; BoxFreeParityBig 3.8 s (3 s is its hang selftest). 120 s is >30x the worst and
// above BoxFreeParityBig's TEST_MS (100 s); a hit is a named FAIL, never a pass.
const CHILD_MS = { 'BigUniverse.test.js': 120000, 'BoxFreeParityBig.test.js': 120000 };
const user = process.argv.slice(2);
const nUser = user.filter((a) => a.startsWith('--test-reporter=')).length;
const dir = mkdtempSync(join(tmpdir(), 'loglogn-big-'));

function reporters(tap) {
    const out = [];
    if (nUser === 0) out.push('--test-reporter=spec', '--test-reporter-destination=stdout');
    else for (let i = 0; i < nUser; i++) out.push('--test-reporter-destination=stdout');
    out.push('--test-reporter=tap', '--test-reporter-destination=' + tap);
    return out;
}

function ranOwnTests(tap, name) {
    let text = '';
    try {
        text = readFileSync(tap, 'utf8');
    } catch (e) {
        return false;
    }
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
        const m = /^ok \d+ - (.*)$/.exec(lines[i]);
        if (m === null) continue;
        if (/# (SKIP|TODO)/i.test(m[1]) || m[1].endsWith(name)) continue;
        return true;
    }
    return false;
}

let live = null;          // the running child, or null between children
let interrupted = null;   // the name of the first SIGINT / SIGTERM / SIGHUP received

/** Kills a child's whole process group (POSIX) or the child alone (Windows, or no group left). */
function killTree(child) {
    if (process.platform === 'win32') child.kill('SIGKILL');
    else {
        try {
            process.kill(-child.pid, 'SIGKILL');
        } catch (e) {
            child.kill('SIGKILL');
        }
    }
}

for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(sig, () => {
        if (interrupted !== null) return;
        interrupted = sig;
        if (live !== null) killTree(live);
    });
}

/** Runs one file; resolves {code, reason}. code 0 = pass, reason null. */
function runOne(name, idx) {
    return new Promise((resolve) => {
        const tap = join(dir, 'result-' + idx + '.tap');
        const file = fileURLToPath(new URL('./' + name, import.meta.url));
        let child;
        let timedOut = false;
        let timer = null;
        let done = false;
        const end = (code, reason) => {
            if (done) return;
            done = true;
            if (timer !== null) clearTimeout(timer);
            live = null;
            if (code === 0 && !ranOwnTests(tap, name)) {
                code = 1;
                reason = 'child exited 0 but ran no test of its own';
            }
            if (code !== 0) console.error('[test:big] FAIL ' + name + ': ' + reason);
            resolve({ code, reason });
        };
        try {
            child = spawn(process.execPath, ['--test', ...user, ...reporters(tap), file], {
                stdio: 'inherit',
                detached: process.platform !== 'win32',   // own process group, so a timeout can kill the tree
                env: { ...process.env, LOGLOGN_BIG: '1' },
            });
        } catch (e) {
            end(1, 'spawn failed: ' + (e && e.message ? e.message : String(e)));
            return;
        }
        live = child;
        timer = setTimeout(() => {
            timedOut = true;
            // group kill: SIGKILL of the `node --test` parent alone leaves its file subprocess alive
            killTree(child);
        }, CHILD_MS[name]);
        child.on('error', (e) => end(1, 'spawn failed: ' + (e && e.message ? e.message : String(e))));
        child.on('exit', (code, signal) => {
            if (interrupted !== null) end(130, 'interrupted by ' + interrupted);
            else if (timedOut) end(1, 'timed out after ' + CHILD_MS[name] + ' ms');
            else if (signal !== null) end(1, 'killed by ' + signal);
            else if (code !== 0) end(code === null ? 1 : code, 'exit code ' + code);
            else end(0, null);
        });
    });
}

let first = 0;
for (let i = 0; i < FILES.length; i++) {
    const r = await runOne(FILES[i], i);
    if (first === 0 && r.code !== 0) first = r.code;
    if (interrupted !== null) break;   // the remaining files are skipped (also a signal that landed after this child ended)
}
if (interrupted !== null) first = 130;
rmSync(dir, { recursive: true, force: true });
process.exitCode = first;
