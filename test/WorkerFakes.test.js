/**
 * @zakkster/lite-loglogn -- worker / subprocess gates never pass vacuously (F10,
 * from the lite-pick QA harness 2026-10-23).
 *
 * Every gate that spawns a child is fed five fakes (test/fakes/): no result, a
 * nonzero exit, garbage, a hang past the kill timer, and NaN. Each (gate, fake)
 * row must report a FAIL; a gate that reports a pass on any of them is vacuous.
 *
 *   startFn   test/_worker-run.mjs startFn + expectFn (the real exports, ms = 300)
 *   sibling   the runner of SiblingOracle.test.js, simplified copy, pinned by the drift test (it is local to
 *             that file), + its expectResult checks, over test/_sibling-worker.mjs
 *   big       the runner of big/BigUniverse.test.js, simplified copy, pinned by the drift test, + its
 *             expectObs checks, over test/big/_big-worker.mjs
 *   launcher  test/big/run.mjs (copied next to fakes staged as BigUniverse.test.js and
 *             BoxFreeParityBig.test.js; each fake runs in slot 1 and in slot 2, the other slot
 *             is launcher-good, and the launcher's stderr must name the failing file and reason);
 *             plus a both-slots-fail row (both always run), a hang row (a timed-out child
 *             is killed as a process group: the named FAIL line, no live descendant) and
 *             interrupt rows (SIGINT, SIGTERM, SIGHUP to the launcher's own group: exit 130, the named FAIL line,
 *             slot 2 skipped, no live descendant, temp dir removed)
 *
 * The expected outcome of every row is "FAIL" and is hand-written here, never read
 * from a run. Each gate also has a positive control (a good input passes) so the
 * verdict functions cannot be always-fail. Fast: the kill timer is 300 ms.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, readdirSync, copyFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFn, expectFn } from './_worker-run.mjs';
import startEmpty from './fakes/startfn-empty.mjs';
import startExit1 from './fakes/startfn-exit1.mjs';
import startGarbage from './fakes/startfn-garbage.mjs';
import startKill from './fakes/startfn-kill.mjs';
import startNan from './fakes/startfn-nan.mjs';

const KILL = 300;
const FAKES = ['empty', 'exit1', 'garbage', 'kill', 'nan'];
const SIBLING_URL = new URL('./_sibling-worker.mjs', import.meta.url);
const BIG_URL = new URL('./big/_big-worker.mjs', import.meta.url);
const FAKE_DIR = new URL('./fakes/', import.meta.url);
// env override exists only for the before/after proof on a scratch copy of run.mjs
const RUN_MJS = process.env.WORKERFAKES_RUN_MJS || fileURLToPath(new URL('./big/run.mjs', import.meta.url));

// Reason matchers (Law 10, #72): each ends at its token, each has a near-miss in the controls test below.
const HANG_REASON = /^hang > 300 ms: /;   // runWorker / startFn: 'hang > ' + ms + ' ms: ...'
const ERR_EXIT1 = /exit code 1$/;         // runWorker: '<label> worker exit code N'

const rows = [];   // [gate, fake, failed] -- the coverage floor counts these

function moduleSrc(fake) {
    return readFileSync(new URL('module-' + fake + '.mjs', FAKE_DIR), 'utf8');
}

// --- runner copy (SiblingOracle.test.js runWorker / BigUniverse.test.js runWorker) ----

function runWorker(spec, options, ms, label) {
    return new Promise((resolve) => {
        let result = null;
        let done = false;
        const w = new Worker(spec, { ...options, stdout: true, stderr: true });
        w.stdout.resume();
        w.stderr.resume();
        const finish = (error) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            resolve({ result, error });
        };
        const timer = setTimeout(() => {
            w.terminate();
            finish('hang > ' + ms + ' ms: ' + label + ' worker terminated');
        }, ms);
        w.on('message', (m) => {
            result = m;
        });
        w.on('error', (e) => finish(label + ' worker error: ' + String(e)));
        w.on('exit', (code) => finish(code === 0 ? null : label + ' worker exit code ' + code));
    });
}

// --- verdicts: mirror the consumer asserts; return a reason string or null (= pass) ----

function siblingVerdict(r) {
    if (r.error !== null) return 'error: ' + r.error;
    if (r.result === null || typeof r.result !== 'object') return 'no result';
    if (r.result.ok !== true) return 'not ok: ' + r.result.message;
    const x = r.result.result;
    for (const name of ['BitSet', 'EliasFano', 'Scapegoat', 'SortedArray']) {
        const b = x.oracles[name];
        if (b === null || !(b.cmp > 0)) return name + ' compared nothing';
        if (b.div !== 0) return name + ' diverged';
    }
    if (!(x.contract.cmp > 0)) return 'no contract checks';
    if (x.contract.div !== 0) return 'contract diverged';
    return null;
}

function bigVerdict(r) {
    if (r.error !== null) return 'error: ' + r.error;
    if (r.result === null || typeof r.result !== 'object') return 'no result';
    if (r.result.ok !== true) return 'not ok: ' + r.result.message;
    const o = r.result.obs;
    // hand-written spec values (BigUniverse.test.js lines 122-140): U = 2^31 + 64, key = 2^31 + 5
    const want = [['universe', 2147483712], ['levels', 7], ['sizeEmpty', 0], ['size1', 1],
        ['has', true], ['succPeel', 2147483653], ['min', 2147483653], ['size2', 2]];
    for (const [k, v] of want) if (!Object.is(o[k], v)) return k + ' = ' + o[k];
    return null;
}

function record(gate, fake, reason) {
    rows.push([gate, fake, reason !== null]);
}

// --- gate 1: startFn / expectFn ----------------------------------------------------

const START = { empty: startEmpty, exit1: startExit1, garbage: startGarbage, kill: startKill, nan: startNan };

for (const fake of FAKES) {
    test('startFn gate fails on fake ' + fake, async () => {
        const job = startFn(START[fake], 'fake-' + fake, KILL);
        const r = await job;
        let reason = null;
        try {
            await expectFn(Promise.resolve(r));
        } catch (e) {
            reason = String(e && e.message);
        }
        record('startFn', fake, reason);
        assert.ok(reason !== null, 'expectFn passed fake ' + fake);
        if (fake === 'kill') assert.match(r.error, HANG_REASON);
        if (fake === 'empty') assert.equal(r.result, null);
    });
}

test('startFn gate positive control: a good body passes', async () => {
    await expectFn(startFn(function ({ assert }) { assert.equal(1 + 1, 2); }, 'good', 5000));
});

// --- gate 2: sibling worker ----------------------------------------------------------

function siblingJob(src, ms, nOps = 300) {
    return runWorker(SIBLING_URL, { workerData: { siblingJob: true, U: 4096, nOps, seed: 12345, src } }, ms, 'sibling');
}

for (const fake of FAKES) {
    test('sibling gate fails on fake ' + fake, async () => {
        const r = await siblingJob(moduleSrc(fake), KILL);
        const reason = siblingVerdict(r);
        record('sibling', fake, reason);
        assert.ok(reason !== null, 'sibling gate passed fake ' + fake);
        if (fake === 'kill') assert.match(r.error, HANG_REASON);
        if (fake === 'empty') assert.ok(r.result === null && r.error === null);
        if (fake === 'exit1') {
            assert.match(r.error, ERR_EXIT1);
            assert.doesNotMatch(r.error + '3', ERR_EXIT1);   // near-miss: exit code 13
        }
        if (fake === 'garbage') assert.equal(r.result.ok, false);
        if (fake === 'nan') assert.ok(r.result.ok === true && r.result.result.oracles.EliasFano.div > 0);
    });
}

test('sibling gate positive control: the shipped build passes', async () => {
    const r = await siblingJob(null, 20000, 2048);
    assert.equal(siblingVerdict(r), null);
});

// --- gate 3: big worker --------------------------------------------------------------

for (const fake of FAKES) {
    test('big gate fails on fake ' + fake, async () => {
        const r = await runWorker(BIG_URL, { workerData: { bigJob: true, src: moduleSrc(fake) } }, KILL, 'big');
        const reason = bigVerdict(r);
        record('big', fake, reason);
        assert.ok(reason !== null, 'big gate passed fake ' + fake);
        if (fake === 'kill') assert.match(r.error, HANG_REASON);
        if (fake === 'empty') assert.ok(r.result === null && r.error === null);
        if (fake === 'exit1') {
            assert.match(r.error, ERR_EXIT1);
            assert.doesNotMatch(r.error + '3', ERR_EXIT1);   // near-miss: exit code 13
        }
        if (fake === 'garbage') assert.equal(r.result.ok, false);
        if (fake === 'nan') assert.ok(r.result.ok === true && Number.isNaN(r.result.obs.universe));
    });
}

test('big gate positive control: a correct observation passes the verdict', () => {
    const o = { universe: 2147483712, levels: 7, sizeEmpty: 0, size1: 1, has: true,
        succPeel: 2147483653, min: 2147483653, size2: 2 };
    assert.equal(bigVerdict({ result: { ok: true, obs: o }, error: null }), null);
});

// --- gate 4: big/run.mjs launcher ------------------------------------------------------

const BIG_SLOTS = ['BigUniverse.test.js', 'BoxFreeParityBig.test.js'];
// Hand-written (C-14, #72): the reason the launcher must name for each fake, from the fake's
// own content -- empty / garbage / skip run no test of their own; exit1 / nan / kill make
// `node --test` itself exit 1 (a test failure, or a killed test file reported as failed).
// Each regex ends at `$`: the FAIL line ends at the reason (run.mjs), so `exit code 13` never matches.
const LAUNCHER_REASON = {
    empty: /: child exited 0 but ran no test of its own$/, garbage: /: child exited 0 but ran no test of its own$/,
    skip: /: child exited 0 but ran no test of its own$/,
    exit1: /: exit code 1$/, nan: /: exit code 1$/, kill: /: exit code 1$/,
};
const HANG_MS = 3000;      // staged CHILD_MS for the hang row (a short fuse; the real 120000 would wait out the fake)
const LAUNCHER_TIMEOUT = new RegExp(': timed out after ' + HANG_MS + ' ms$');
const LAUNCHER_INTERRUPT = /: interrupted by SIGINT$/;
// The hang fake's own bound, read from its source (one match, never a duplicated literal).
const HANG_SRC = readFileSync(new URL('launcher-hang.mjs', FAKE_DIR), 'utf8');
const CAP_MATCH = HANG_SRC.match(/^const CAP_MS = (\d+);$/gm);
assert.equal(CAP_MATCH.length, 1, 'launcher-hang.mjs must declare CAP_MS exactly once');
const CAP_MS = Number(/\d+/.exec(CAP_MATCH[0])[0]);
// Every wait is bounded by half the fake's cap: a launcher that works finishes in a small fraction of it
// (measured: see the numbers cited per constant), and one that fails to kill the tree is caught well before the fake ends.
const WAIT_MS = CAP_MS / 2;     // hang row: wall bound (measured wall 3141 ms = HANG_MS + launch, 2026-12-11, node v26.8.2, load1 5.78, PRELIMINARY); interrupt rows: bound on each wait; measured pids recorded after 104 ms, launcher returned 4-5 ms after the signal (2026-12-21, load1 2.2-3.5, PRELIMINARY)
const GRACE_MS = 2000;           // pid-gone grace after the launcher returns (measured: 0 ms to gone in both group-kill rows, 2026-12-21, node v26.8.2, load1 3.5, PRELIMINARY; 2 s is headroom for a loaded host)
const LAUNCH_MS = 60000;        // spawnSync timeout of a launch (measured worst gate-4 launch 3152 ms = the hang row, 3148 ms on the first run; good rows <= 199 ms; 2026-12-21, node v26.8.2, load1 3.3-3.5, PRELIMINARY); headroom for a loaded host
const CHILD_LINE = "const CHILD_MS = { 'BigUniverse.test.js': 120000, 'BoxFreeParityBig.test.js': 120000 };";

// files = [fakeFile for slot 1, fakeFile for slot 2]; stage() copies run.mjs + the fakes into a temp dir;
// opts.childMs rewrites the staged CHILD_MS line (replacement count asserted 1). launch() returns the
// spawnSync result + wall ms + the pids the hang fake recorded.
function stage(files, opts = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'loglogn-f10-'));
    try {
        copyFileSync(RUN_MJS, join(dir, 'run.mjs'));
        if (opts.childMs !== undefined) {
            const src = readFileSync(join(dir, 'run.mjs'), 'utf8');
            assert.equal(src.split(CHILD_LINE).length - 1, 1, 'staged run.mjs must contain the CHILD_MS line exactly once');
            const to = "const CHILD_MS = { 'BigUniverse.test.js': " + opts.childMs + ", 'BoxFreeParityBig.test.js': " + opts.childMs + ' };';
            writeFileSync(join(dir, 'run.mjs'), src.split(CHILD_LINE).join(to));
        }
        for (let i = 0; i < BIG_SLOTS.length; i++) copyFileSync(files[i], join(dir, BIG_SLOTS[i]));
    } catch (e) {
        rmSync(dir, { recursive: true, force: true });
        throw e;
    }
    return dir;
}

function plainEnv() {
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;   // a nested node --test must not join this run
    return env;
}

function launch(files, opts = {}) {
    const dir = stage(files, opts);
    try {
        const env = plainEnv();
        const t0 = Date.now();
        const r = spawnSync(process.execPath, [join(dir, 'run.mjs')], { env, encoding: 'utf8', timeout: LAUNCH_MS });
        r.wall = Date.now() - t0;
        const pf = join(dir, 'hang-pids.txt');
        r.pids = existsSync(pf) ? readFileSync(pf, 'utf8').split('\n').filter((l) => l !== '').map(Number) : [];
        return r;
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

function alive(pid) {
    try {
        process.kill(pid, 0);
        return true;
    } catch (e) {
        return e.code !== 'ESRCH';
    }
}

const sleepMs = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Polls the pids until all are gone or GRACE_MS passes, SIGKILLs any survivor (never leak the bounded
// fake), and returns the survivors (the caller asserts the list is empty).
function reapAfterGrace(pids, t) {
    const t0 = Date.now();
    let left = pids.filter(alive);
    while (left.length > 0 && Date.now() - t0 < GRACE_MS) {
        sleepMs(50);
        left = left.filter(alive);
    }
    t.diagnostic('pids gone after ' + (Date.now() - t0) + ' ms (' + left.length + ' left of ' + pids.length + ')');
    for (const pid of left) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
    return left;
}

const fakeFile = (name) => fileURLToPath(new URL('launcher-' + name + '.mjs', FAKE_DIR));

function failLines(stderr) {
    return String(stderr).split('\n').filter((l) => l.startsWith('[test:big] FAIL '));
}

for (const fake of [...FAKES, 'skip']) {
    for (let slot = 1; slot <= 2; slot++) {
        test('launcher gate fails on fake ' + fake + ' in slot ' + slot, () => {
            const files = [fakeFile('good'), fakeFile('good')];
            files[slot - 1] = fakeFile(fake);
            const r = launch(files);
            const bad = BIG_SLOTS[slot - 1];
            const other = BIG_SLOTS[2 - slot];
            const lines = failLines(r.stderr);
            const reason = r.status === 0 ? null : 'exit ' + r.status + ' ' + lines.join(' | ');
            record('launcher', fake + '/slot' + slot, reason);
            assert.notEqual(r.status, 0, 'launcher exited 0 on fake ' + fake + ' in slot ' + slot + ' | ' + r.stdout.slice(-200));
            // a NAMED reason: exactly one FAIL line, naming the staged fake's file and its reason (#72)
            assert.equal(lines.length, 1, 'FAIL lines: ' + JSON.stringify(lines) + ' | stderr ' + String(r.stderr).slice(-300));
            assert.ok(lines[0].startsWith('[test:big] FAIL ' + bad + ': '), 'wrong file named: ' + lines[0] + ' (want ' + bad + ', good was ' + other + ')');
            assert.match(lines[0], LAUNCHER_REASON[fake], 'wrong reason: ' + lines[0]);
            assert.doesNotMatch(lines[0] + '3', LAUNCHER_REASON[fake], 'near-miss matched (prefix read): ' + lines[0]);
        });
    }
}

test('launcher gate positive control: one passing test in each slot exits 0 with no FAIL line', () => {
    const r = launch([fakeFile('good'), fakeFile('good')]);
    assert.equal(r.status, 0, String(r.stdout).slice(-300) + String(r.stderr).slice(-300));
    assert.deepEqual(failLines(r.stderr), []);
});

test('launcher gate matcher: FAIL lines are read by prefix, other stderr is ignored', () => {
    assert.deepEqual(failLines('x\n[test:big] FAIL A.js: exit code 1\n[test:big] note\n'), ['[test:big] FAIL A.js: exit code 1']);
    assert.deepEqual(failLines(''), []);
});

test('launcher gate matcher: every reason regex ends at the reason (near-miss controls, #72)', () => {
    assert.match('[test:big] FAIL X.js: exit code 1', LAUNCHER_REASON.exit1);
    assert.doesNotMatch('[test:big] FAIL X.js: exit code 13', LAUNCHER_REASON.exit1);
    assert.match('[test:big] FAIL X.js: child exited 0 but ran no test of its own', LAUNCHER_REASON.empty);
    assert.doesNotMatch('[test:big] FAIL X.js: child exited 0 but ran no test of its own too', LAUNCHER_REASON.empty);
    assert.match('[test:big] FAIL X.js: timed out after 3000 ms', LAUNCHER_TIMEOUT);
    assert.doesNotMatch('[test:big] FAIL X.js: timed out after 30000 ms', LAUNCHER_TIMEOUT);
    assert.match('[test:big] FAIL X.js: interrupted by SIGINT', LAUNCHER_INTERRUPT);
    assert.doesNotMatch('[test:big] FAIL X.js: interrupted by SIGINTX', LAUNCHER_INTERRUPT);
    assert.doesNotMatch('[test:big] FAIL X.js: interrupted by SIGTERM', LAUNCHER_INTERRUPT);
    assert.match('hang > 300 ms: sibling worker terminated', HANG_REASON);
    assert.doesNotMatch('hang > 3000 ms: sibling worker terminated', HANG_REASON);
    assert.match('sibling worker exit code 1', ERR_EXIT1);
    assert.doesNotMatch('sibling worker exit code 13', ERR_EXIT1);
});

test('launcher gate: both slots failing -> both always run, two FAIL lines in slot order, status 1', () => {
    const r = launch([fakeFile('empty'), fakeFile('exit1')]);
    const lines = failLines(r.stderr);
    record('launcher', 'empty+exit1/both', r.status === 1 ? lines.join(' | ') : null);
    assert.equal(r.status, 1, 'status ' + r.status);
    assert.equal(lines.length, 2, 'FAIL lines: ' + JSON.stringify(lines) + ' | stderr ' + String(r.stderr).slice(-300));
    assert.ok(lines[0].startsWith('[test:big] FAIL ' + BIG_SLOTS[0] + ': '), 'first line: ' + lines[0]);
    assert.match(lines[0], LAUNCHER_REASON.empty);
    assert.doesNotMatch(lines[0] + '3', LAUNCHER_REASON.empty);
    assert.ok(lines[1].startsWith('[test:big] FAIL ' + BIG_SLOTS[1] + ': '), 'second line: ' + lines[1]);
    assert.match(lines[1], LAUNCHER_REASON.exit1);
    assert.doesNotMatch(lines[1] + '3', LAUNCHER_REASON.exit1);
});

// Not a (gate, fake) coverage row. The hang fake is bounded at 30 s, so a launcher that does not
// kill the tree is caught twice: it returns only after the fake ends (wall >> HANG_MS) and the
// recorded pids are still alive when it returns.
test('launcher gate: a hung child is a named timeout and its whole process group is killed', (t) => {
    const r = launch([fakeFile('hang'), fakeFile('good')], { childMs: HANG_MS });
    const lines = failLines(r.stderr);
    assert.equal(r.status, 1, 'status ' + r.status + ' | ' + String(r.stderr).slice(-300));
    assert.equal(lines.length, 1, 'FAIL lines: ' + JSON.stringify(lines));
    assert.ok(lines[0].startsWith('[test:big] FAIL ' + BIG_SLOTS[0] + ': '), 'wrong file named: ' + lines[0]);
    assert.match(lines[0], LAUNCHER_TIMEOUT);
    assert.doesNotMatch(lines[0] + '0', LAUNCHER_TIMEOUT);
    t.diagnostic('hang row launcher wall ' + r.wall + ' ms');
    assert.ok(r.wall < WAIT_MS, 'launcher returned after ' + r.wall + ' ms: the hung child was not killed at ' + HANG_MS + ' ms');
    assert.ok(r.pids.length >= 2, 'hang fake recorded ' + r.pids.length + ' pids');
    // grace for the kernel to deliver SIGKILL / reap: poll up to GRACE_MS
    const left = reapAfterGrace(r.pids, t);
    assert.deepEqual(left, [], 'descendants still alive after the timeout kill: ' + left.join(','));
});

// Not a (gate, fake) coverage row. A terminal Ctrl-C reaches only the launcher (each child leads its own
// group), so the launcher must kill the live child's group itself, skip slot 2, print the named line and
// set exit code 130 (C-14 / O-11). run.mjs is staged WITHOUT the CHILD_MS rewrite: only the signal (or the
// fake's own CAP_MS bound) can end slot 1. Slot 2 is launcher-mark: it leaves slot2-ran.txt if it runs.
// The launcher's TMPDIR is a private dir, so a temp dir it fails to remove is seen. One row per claimed signal.
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
test('launcher gate: ' + sig + ' to the launcher is a named interrupt, exit 130, slot 2 skipped, no live descendant, temp dir removed',
    { skip: process.platform === 'win32' ? 'POSIX process groups' : false, timeout: 2 * CAP_MS }, async (t) => {
        const dir = stage([fakeFile('hang'), fakeFile('mark')]);
        const tbox = join(dir, 'tmp');
        mkdirSync(tbox);
        const reason = new RegExp(': interrupted by ' + sig + '$');
        let run = null;
        let tracked = [];
        try {
            let out = '';
            let err = '';
            run = spawn(process.execPath, [join(dir, 'run.mjs')], { detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...plainEnv(), TMPDIR: tbox } });
            run.stdout.on('data', (d) => { out += d; });
            run.stderr.on('data', (d) => { err += d; });
            const ended = new Promise((resolve) => run.on('exit', (code, signal) => resolve({ code, signal })));
            const closed = new Promise((resolve) => run.on('close', resolve));   // stdio drained: err is complete
            const pf = join(dir, 'hang-pids.txt');
            const recorded = () => (existsSync(pf) ? readFileSync(pf, 'utf8').split('\n').filter((l) => l !== '').map(Number) : []);
            const t0 = Date.now();
            while (recorded().length < 2 && Date.now() - t0 < WAIT_MS) await new Promise((r) => setTimeout(r, 25));
            tracked = recorded();
            t.diagnostic('hang fake recorded ' + tracked.length + ' pids after ' + (Date.now() - t0) + ' ms');
            assert.ok(tracked.length >= 2, 'hang fake recorded ' + tracked.length + ' pids within ' + WAIT_MS + ' ms');
            // the `node --test` parent of the recorded file process (the process the launcher spawned)
            let parent = 0;
            try { parent = Number(execFileSync('ps', ['-o', 'ppid=', '-p', String(tracked[0])]).toString().trim()); } catch (e) { parent = 0; }
            assert.ok(parent > 1, 'ppid lookup of ' + tracked[0] + ' failed (' + parent + '): the node --test pid would escape the survivor check');
            tracked.push(parent);
            process.kill(-run.pid, sig);
            const t1 = Date.now();
            const res = await Promise.race([ended, new Promise((resolve) => setTimeout(() => resolve(null), WAIT_MS))]);
            t.diagnostic('launcher returned after ' + (Date.now() - t1) + ' ms: ' + JSON.stringify(res));
            const left = reapAfterGrace(tracked, t);   // before any other assert: never leak, and name the survivor
            if (res === null) { try { process.kill(-run.pid, 'SIGKILL'); } catch (e) { /* gone */ } }
            await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, GRACE_MS))]);
            const lines = failLines(err);
            const marked = existsSync(join(dir, 'slot2-ran.txt'));
            assert.deepEqual(left, [], 'descendants still alive after ' + sig + ': ' + left.join(',') + ' | stderr ' + err.slice(-300));
            assert.notEqual(res, null, 'launcher did not return within ' + WAIT_MS + ' ms of ' + sig);
            assert.deepEqual(readdirSync(tbox).filter((n) => n.startsWith('loglogn-big-')), [], 'launcher temp dir left after ' + sig);
            assert.equal(res.code, 130, 'exit ' + JSON.stringify(res) + ' | stderr ' + err.slice(-300));
            assert.equal(lines.length, 1, 'FAIL lines: ' + JSON.stringify(lines) + ' | stderr ' + err.slice(-300));
            assert.ok(lines[0].startsWith('[test:big] FAIL ' + BIG_SLOTS[0] + ': '), 'wrong file named: ' + lines[0]);
            assert.match(lines[0], reason);
            assert.doesNotMatch(lines[0] + 'X', reason);
            assert.equal(marked, false, 'slot 2 ran after ' + sig + ' (' + BIG_SLOTS[1] + ') | stdout ' + out.slice(-200));
        } finally {
            for (const pid of tracked) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
            if (run !== null) { try { process.kill(-run.pid, 'SIGKILL'); } catch (e) { /* gone */ } }
            rmSync(dir, { recursive: true, force: true });
        }
    });
}

// --- drift pin: the runner / verdict copies above vs the two consumer files ---------

test('drift pin: pinned runner and assert lines occur exactly once in both consumers', () => {
    const PINNED = [
        "w.on('exit', (code) => finish(code === 0 ? null : label + ' worker exit code ' + code));",
        'result = m;',
        'if (done) return;',
        'assert.equal(r.error, null, String(r.error));',
        "assert.ok(r.result !== null && typeof r.result === 'object', 'worker posted no result');",
        'assert.equal(r.result.ok, true, String(r.result.message));',
    ];
    for (const rel of ['./SiblingOracle.test.js', './big/BigUniverse.test.js']) {
        const text = readFileSync(new URL(rel, import.meta.url), 'utf8');
        for (const line of PINNED) {
            assert.equal(text.split(line).length - 1, 1, rel + ' must contain exactly once: ' + line);
        }
    }
});

// --- coverage floor ----------------------------------------------------------------------

test('coverage floor: 28 (gate, fake) rows ran and every one failed', () => {
    assert.equal(rows.length, 28);
    for (const [gate, fake, failed] of rows) assert.ok(failed, gate + '/' + fake + ' did not fail');
});
