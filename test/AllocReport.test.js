/**
 * @zakkster/lite-loglogn -- must-fail rows for test/tools/alloc-report.mjs (the allocation-diff --zero lane) and
 * shape rows for its six drivers. Oracle: .handoff/PLAN-alloc-lane.md A2 (r1-r25), AL-2 (r26-r29), A3 (d1-d8).
 * A mkdtemp tree T looks like the package root to a copy of alloc-report.mjs (ROOT = two dirs above the script):
 * T/test/tools/{alloc-report,inl-stage}.mjs, placeholder alloc-<n>.mjs, T/LogLogN.js, and a FAKE lite-utils bin
 * (bash) whose behaviour is keyed by the parent directory name of its last argument (FAKE_<NAME> env, ctl default
 * NONZERO/1, members default ZERO/0). Expected exits come from the lite-utils contract (stdout holds exactly one
 * `VERDICT <word>` line whose word matches the exit: 0 ZERO, 1 NONZERO, 2 NO-VERDICT; a refusal is exit 2 with the
 * VERDICT line on stderr) and the PLAN's exit precedence 3 > 2 > 1 > 0. Deterministic: no JIT, no timing; the
 * fake bin does no work. ALLOC_REPORT_SRC (test-only) points the tree at a scratch copy of alloc-report.mjs, to
 * run the mutants of the teeth log. Each row trips exactly one cause.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync,
    unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('./tools/', import.meta.url));
const REPORT = process.env.ALLOC_REPORT_SRC || join(SRC, 'alloc-report.mjs');
const NAMES = ['ctl', 'roar', 'veb', 'xft', 'yft', 'sb'];
const T = mkdtempSync(join(tmpdir(), 'lln-allocrep-'));
const TMPD = join(T, 'tmp');   // private TMPDIR handed to every wrapper run: any entry left in it is a leak
mkdirSync(TMPD);
const leftovers = () => readdirSync(TMPD).length;
after(() => {
    const left = leftovers();
    rmSync(T, { recursive: true, force: true });
    assert.equal(left, 0, 'temp dirs left behind in the private TMPDIR');
});

const TOOLS = join(T, 'test', 'tools');
mkdirSync(TOOLS, { recursive: true });
copyFileSync(REPORT, join(TOOLS, 'alloc-report.mjs'));
copyFileSync(join(SRC, 'inl-stage.mjs'), join(TOOLS, 'inl-stage.mjs'));
const PKG = join(T, 'node_modules', '@zakkster', 'lite-utils');
const BINDIR = join(T, 'node_modules', '.bin');
mkdirSync(PKG, { recursive: true });
mkdirSync(BINDIR, { recursive: true });
const REAL = join(PKG, 'allocation-diff.sh');
const LINK = join(BINDIR, 'allocation-diff');
const OUTSIDE = join(T, 'outside.sh');
const LIBTXT = 'export const marker = 1; // fake LogLogN.js for the alloc-report test\n';
writeFileSync(join(T, 'LogLogN.js'), LIBTXT);
for (const n of NAMES) writeFileSync(join(TOOLS, 'alloc-' + n + '.mjs'), 'export {};\n');
const LOG = join(T, 'spawns.log');
const PIDF = join(T, 'sleep.pid');

const FLIP_YPR = (list) => '  driver: run 1 young 69 [Scavenge x69], old 0 in the window; 112 GC line(s) before the fence, 8 after end; young per run ' + list + '\n';
const FLIP_WHY = '  NO-VERDICT -- driver: null control: run 2 differs from run 1 (1 kind(s) differ, first: run 1 x69 | run 2 x68  Scavenge)\n';
const OLD_WHY = '  NO-VERDICT -- driver: old-generation GC in the window (run 2: 1 old-generation GC event(s))\n';
const FAKE = `#!/bin/bash
last="\${@: -1}"
name="$(basename "$(dirname "$last")")"
{
  echo "SPAWN $name"
  for a in "$@"; do echo "ARG $a"; done
  if [ -e "$last" ]; then echo "EXISTS 1"; else echo "EXISTS 0"; fi
  echo "NNW [\${NODE_NO_WARNINGS-UNSET}]"
} >> "$FAKE_LOG"
v="FAKE_$(echo "$name" | tr a-z A-Z)"
c="\${!v}"
if [ -z "$c" ]; then if [ "$name" = ctl ]; then c=nonzero1; else c=zero0; fi; fi
case "$c" in
  zero0)    echo "VERDICT ZERO"; exit 0;;
  nonzero1) echo "VERDICT NONZERO"; exit 1;;
  nov2out)  echo "VERDICT NO-VERDICT"; exit 2;;
  nov2err)  echo "VERDICT NO-VERDICT" >&2; exit 2;;
  zero1)    echo "VERDICT ZERO"; exit 1;;
  none0)    echo "no verdict here"; exit 0;;
  two0)     echo "VERDICT ZERO"; echo "VERDICT ZERO"; exit 0;;
  same0)    echo "VERDICT SAME"; exit 0;;
  silent2)  exit 2;;
  both0)    echo "VERDICT ZERO"; echo "VERDICT NO-VERDICT" >&2; exit 0;;
  bad2)     echo boom >&2; echo "VERDICT ZERO" >&2; exit 2;;
  kill)     kill -9 $$;;
  flip)     printf '%s' "$FLIP_YPR_LINE"; printf '%s' "$FLIP_WHY_LINE"; echo; echo "VERDICT NO-VERDICT"; exit 2;;
  flipold)  printf '%s' "$FLIP_YPR_LINE"; printf '%s' "$OLD_WHY_LINE"; echo; echo "VERDICT NO-VERDICT"; exit 2;;
  flip2)    printf '%s' "$FLIP_YPR_LINE"; printf '%s' "$FLIP_YPR_LINE"; printf '%s' "$FLIP_WHY_LINE"; echo; echo "VERDICT NO-VERDICT"; exit 2;;
  sleeperr) sleep 30 & echo $! > "$FAKE_PIDFILE"; sleep 1; for i in 1 2 3 4 5 6 7 8; do echo errline >&2; sleep 0.2; done; wait;;
  sleep)    sleep 30 & echo $! > "$FAKE_PIDFILE"; wait;;
esac
exit 9
`;
writeFileSync(REAL, FAKE, { mode: 0o755 });
writeFileSync(OUTSIDE, FAKE, { mode: 0o755 });

function setBin(kind) {   // kind: ok | outside | absent | noexec
    try { unlinkSync(LINK); } catch { /* absent */ }
    chmodSync(REAL, kind === 'noexec' ? 0o644 : 0o755);
    if (kind !== 'absent') symlinkSync(kind === 'outside' ? OUTSIDE : REAL, LINK);
}
function envFor(fake, ypr, extra) {
    const env = Object.assign({}, process.env, { TMPDIR: TMPD, FAKE_LOG: LOG, FAKE_PIDFILE: PIDF,
        FLIP_YPR_LINE: FLIP_YPR(ypr || '69,68,69,68,69'), FLIP_WHY_LINE: FLIP_WHY, OLD_WHY_LINE: OLD_WHY }, extra || {});
    for (const k of Object.keys(env)) if (k.startsWith('FAKE_') && k !== 'FAKE_LOG' && k !== 'FAKE_PIDFILE') delete env[k];
    for (const [n, c] of Object.entries(fake || {})) env['FAKE_' + n.toUpperCase()] = c;
    return env;
}
function reset() { setBin('ok'); writeFileSync(LOG, ''); try { unlinkSync(PIDF); } catch { /* none */ } }
function run(fake, o = {}) {
    reset();
    const r = spawnSync(process.execPath, [join(TOOLS, 'alloc-report.mjs'), ...(o.args || [])],
        { cwd: T, env: envFor(fake, o.ypr, o.env), encoding: 'utf8', timeout: 60000 });
    return { status: r.status, out: r.stdout || '', err: r.stderr || '' };
}
function spawns() {   // [{ name, args, exists, nnw }]
    const res = [];
    for (const l of readFileSync(LOG, 'utf8').split('\n')) {
        if (l.startsWith('SPAWN ')) res.push({ name: l.slice(6), args: [], exists: '', nnw: '' });
        else if (l.startsWith('ARG ')) res[res.length - 1].args.push(l.slice(4));
        else if (l.startsWith('EXISTS ')) res[res.length - 1].exists = l.slice(7);
        else if (l.startsWith('NNW ')) res[res.length - 1].nnw = l.slice(4);
    }
    return res;
}
const rowLines = (out) => out.split('\n').filter((l) => l.startsWith('ROW '));
const wordOf = (out, n) => (rowLines(out).find((l) => l.startsWith('ROW ' + n + ' ')) || '').split(' ')[2];

test('r1 all ZERO -> exit 0, REPORT COMPLETE, six ROW lines in order, head line 2 carries LIB sha256/8', () => {
    const r = run({});
    assert.equal(r.status, 0, r.out + r.err);
    const rows = rowLines(r.out);
    assert.deepEqual(rows, ['ROW ctl NONZERO 1', 'ROW roar ZERO 0', 'ROW veb ZERO 0', 'ROW xft ZERO 0', 'ROW yft ZERO 0', 'ROW sb ZERO 0']);
    const lines = r.out.split('\n');
    assert.equal(lines.length, 10, 'two head lines, six ROW lines, REPORT, trailing newline');
    assert.match(lines[0], /REPORTED/);
    const sha = spawnSync('shasum', ['-a', '256', join(T, 'LogLogN.js')], { encoding: 'utf8' }).stdout.slice(0, 8);
    assert.ok(lines[1].includes('node ' + process.version), lines[1]);
    assert.ok(lines[1].endsWith('sha256/8 ' + sha), lines[1] + ' want ' + sha);
    assert.equal(lines[8], 'REPORT COMPLETE');
});
test('r2 a member NONZERO/1 -> exit 1, REPORT FINDING', () => {
    const r = run({ xft: 'nonzero1' });
    assert.equal(r.status, 1, r.out + r.err);
    assert.equal(wordOf(r.out, 'xft'), 'NONZERO');
    assert.match(r.out, /^REPORT FINDING$/m);
});
test('r3 control ZERO/0 -> exit 2, one spawn, five NOT-RUN', () => {
    const r = run({ ctl: 'zero0' });
    assert.equal(r.status, 2, r.out + r.err);
    assert.equal(spawns().length, 1);
    assert.equal(rowLines(r.out).filter((l) => / NOT-RUN -$/.test(l)).length, 5);
    assert.match(r.out, /^REPORT NO-VERDICT$/m);
});
test('r4 control stderr-only NO-VERDICT/2 -> exit 2, one spawn', () => {
    const r = run({ ctl: 'nov2err' });
    assert.equal(r.status, 2, r.out + r.err);
    assert.equal(spawns().length, 1);
});
test('r5 a member pure flip (NO-VERDICT/2 with the flip lines) stays NO-VERDICT -> exit 2, six spawns', () => {
    const r = run({ xft: 'flip' });
    assert.equal(r.status, 2, r.out + r.err);
    assert.equal(spawns().length, 6);
    assert.equal(wordOf(r.out, 'xft'), 'NO-VERDICT');
});
test('r6 a member stderr-only NO-VERDICT/2 -> exit 2', () => {
    const r = run({ xft: 'nov2err' });
    assert.equal(r.status, 2, r.out + r.err);
});
for (const [id, name, c] of [
    ['r7', 'ZERO + exit 1 (word / exit mismatch)', 'zero1'],
    ['r8', 'no VERDICT + exit 0', 'none0'],
    ['r9', 'two stdout VERDICT lines', 'two0'],
    ['r10', 'VERDICT SAME + exit 0 (a pair word is not a zero word)', 'same0'],
    ['r11', 'silent exit 2', 'silent2'],
    ['r12', 'stdout VERDICT ZERO + stderr VERDICT + exit 0', 'both0'],
    ['r13', 'stderr VERDICT ZERO + exit 2', 'bad2'],
    ['r14', 'SIGKILL of the bin', 'kill'],
]) {
    test(id + ' a member with ' + name + ' -> exit 3', () => {
        const r = run({ xft: c });
        assert.equal(r.status, 3, r.out + r.err);
        assert.match(r.out, /^REPORT FAIL$/m);
    });
}
test('r15 a member FAIL (3-class) plus a NO-VERDICT member -> exit 3 (3 > 2)', () => {
    const r = run({ xft: 'zero1', yft: 'nov2out' });
    assert.equal(r.status, 3, r.out + r.err);
});
test('r16 every spawn: --zero once, --node == execPath, one positional /<name>/run.mjs that exists', () => {
    const r = run({});
    assert.equal(r.status, 0, r.out + r.err);
    const sp = spawns();
    assert.deepEqual(sp.map((s) => s.name), NAMES);
    for (const s of sp) {
        assert.equal(s.args.filter((a) => a === '--zero').length, 1, s.name + ' --zero count');
        const i = s.args.indexOf('--node');
        assert.ok(i >= 0 && s.args[i + 1] === process.execPath, s.name + ' --node');
        const pos = s.args.filter((a, j) => a !== '--zero' && a !== '--node' && j !== i + 1);
        assert.equal(pos.length, 1, s.name + ' positionals ' + JSON.stringify(pos));
        assert.ok(pos[0].endsWith('/' + s.name + '/run.mjs'), pos[0]);
        assert.equal(s.exists, '1', s.name + ' run.mjs exists at spawn');
    }
});
test('r17 NODE_NO_WARNINGS=1 reaches the bin UNSET', () => {
    const r = run({}, { env: { NODE_NO_WARNINGS: '1' } });
    assert.equal(r.status, 0, r.out + r.err);
    assert.ok(spawns().length === 6 && spawns().every((s) => s.nnw === '[UNSET]'), JSON.stringify(spawns().map((s) => s.nnw)));
});
for (const [id, kind] of [['r18', 'outside'], ['r19', 'absent'], ['r20', 'noexec']]) {
    test(id + ' bin ' + kind + ' -> exit 3, no ROW line (FAIL, never a skip)', () => {
        reset();
        setBin(kind);
        const r = spawnSync(process.execPath, [join(TOOLS, 'alloc-report.mjs')],
            { cwd: T, env: envFor({}), encoding: 'utf8', timeout: 60000 });
        assert.equal(r.status, 3, r.stdout + r.stderr);
        assert.equal(rowLines(r.stdout).length, 0);
        assert.equal(spawns().length, 0);
    });
}
test('r21 control: the restored bin -> exit 0', () => {
    assert.equal(run({}).status, 0);
});
test('r22 an option (--member roar) -> exit 2, empty stdout, 0 spawns', () => {
    const r = run({}, { args: ['--member', 'roar'] });
    assert.equal(r.status, 2, r.out + r.err);
    assert.equal(r.out, '');
    assert.equal(spawns().length, 0);
});
test('r23 -h -> exit 2', () => {
    assert.equal(run({}, { args: ['-h'] }).status, 2);
});
test('r24 alloc-yft.mjs absent -> exit 2, 0 spawns', () => {
    const p = join(TOOLS, 'alloc-yft.mjs');
    unlinkSync(p);
    try {
        const r = run({});
        assert.equal(r.status, 2, r.out + r.err);
        assert.equal(spawns().length, 0);
    } finally { writeFileSync(p, 'export {};\n'); }
});
test('r25 SIGTERM while the fake sleeps -> exit 2 NO-VERDICT, the sleep pid dead within 2 s', async () => {
    reset();
    const kid = spawn(process.execPath, [join(TOOLS, 'alloc-report.mjs')],
        { cwd: T, env: envFor({ ctl: 'sleep' }), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    kid.stdout.on('data', (s) => { out += s; });
    kid.stderr.resume();
    const done = new Promise((res) => kid.on('close', (rc) => res(rc)));
    const t0 = Date.now();
    while (!existsSync(PIDF) || readFileSync(PIDF, 'utf8').trim() === '') {
        if (Date.now() - t0 > 20000) { kid.kill('SIGKILL'); assert.fail('the fake never started its sleep'); }
        await new Promise((r) => setTimeout(r, 20));
    }
    const pid = Number(readFileSync(PIDF, 'utf8').trim());
    kid.kill('SIGTERM');
    const rc = await done;
    assert.equal(rc, 2, out);
    assert.match(out, /^REPORT NO-VERDICT$/m);
    const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
    const t1 = Date.now();
    while (alive() && Date.now() - t1 < 2000) await new Promise((r) => setTimeout(r, 25));
    const still = alive();
    if (still) try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ }
    assert.equal(still, false, 'the fake bin\'s sleep survived its wrapper');
});
// r30 / r31 helpers: start the wrapper on a sleeping fake, always kill the wrapper and the sleep in a finally
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function sleepScenario(fakeMode, act) {
    reset();
    const left0 = leftovers();
    const kid = spawn(process.execPath, [join(TOOLS, 'alloc-report.mjs')],
        { cwd: T, env: envFor({ ctl: fakeMode }), stdio: ['ignore', 'pipe', 'pipe'] });
    let pid = 0;
    try {
        let out = '';
        let err = '';
        kid.stdout.on('data', (s) => { out += s; });
        const done = new Promise((res) => kid.on('close', (rc) => res(rc)));
        const t0 = Date.now();
        while (!existsSync(PIDF) || readFileSync(PIDF, 'utf8').trim() === '') {
            if (Date.now() - t0 > 20000) assert.fail('the fake never started its sleep');
            await new Promise((r) => setTimeout(r, 20));
        }
        pid = Number(readFileSync(PIDF, 'utf8').trim());
        await act(kid, (s) => { err += s; });
        const rc = await Promise.race([done, new Promise((r) => setTimeout(() => r('timeout'), 20000).unref())]);
        const t1 = Date.now();
        while (alive(pid) && Date.now() - t1 < 2000) await new Promise((r) => setTimeout(r, 25));
        return { rc, out, err, sleepAlive: alive(pid), left: leftovers() - left0 };
    } finally {
        try { kid.kill('SIGKILL'); } catch { /* gone */ }
        if (pid > 0) try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ }
    }
}
test('r30 wrapper stderr closed after 5 bytes while the fake sleeps with more stderr to come -> exit 3, sleep dead, 0 temp dirs', async () => {
    const r = await sleepScenario('sleeperr', (kid, add) => new Promise((res) => {
        let n = 0;
        kid.stderr.on('data', (s) => {
            add(s);
            n += s.length;
            if (n >= 5) { kid.stderr.destroy(); res(); }
        });
    }));
    assert.equal(r.rc, 3, r.out + r.err);
    assert.equal(r.sleepAlive, false, 'the fake bin\'s sleep survived its wrapper');
    assert.equal(r.left, 0, 'temp dir left behind');
});
test('r31 SIGHUP while the fake sleeps -> exit 2 NO-VERDICT, the sleep pid dead within 2 s', async () => {
    const r = await sleepScenario('sleep', (kid) => { kid.stderr.resume(); kid.kill('SIGHUP'); });
    assert.equal(r.rc, 2, r.out);
    assert.match(r.out, /^REPORT NO-VERDICT$/m);
    assert.equal(r.sleepAlive, false, 'the fake bin\'s sleep survived its wrapper');
    assert.equal(r.left, 0, 'temp dir left behind');
});
test('r26 control edge flip (all young >= 1) is accepted -> members run, exit 0, ROW ctl NONZERO-FLIP', () => {
    const r = run({ ctl: 'flip' }, { ypr: '69,68,69,68,69' });
    assert.equal(r.status, 0, r.out + r.err);
    assert.equal(rowLines(r.out)[0], 'ROW ctl NONZERO-FLIP 2 young=69,68,69,68,69');
    assert.equal(spawns().length, 6);
    assert.match(r.out, /^REPORT COMPLETE$/m);
});
test('r27 control flip with one run 0 -> exit 2, one spawn', () => {
    const r = run({ ctl: 'flip' }, { ypr: '69,68,0,69,69' });
    assert.equal(r.status, 2, r.out + r.err);
    assert.equal(spawns().length, 1);
});
test('r28 control NO-VERDICT with an old-generation reason, young all >= 1 -> exit 2, one spawn', () => {
    const r = run({ ctl: 'flipold' }, { ypr: '69,68,69,68,69' });
    assert.equal(r.status, 2, r.out + r.err);
    assert.equal(spawns().length, 1);
});
test('r29 control flip with two young-per-run lines -> exit 2, one spawn', () => {
    const r = run({ ctl: 'flip2' }, { ypr: '69,68,69,68,69' });
    assert.equal(r.status, 2, r.out + r.err);
    assert.equal(spawns().length, 1);
});

// ---- drivers (A3): real node, no bin, no JIT dependence ----
const MARKS = '@@LITE-MARK start\n@@LITE-MARK end\n';
for (const [i, n] of NAMES.entries()) {
    test('d' + (i + 1) + ' alloc-' + n + '.mjs exits 0 with exactly the two markers on stdout', () => {
        const r = spawnSync(process.execPath, [join(SRC, 'alloc-' + n + '.mjs')], { encoding: 'utf8', timeout: 120000 });
        assert.equal(r.status, 0, r.stderr);
        assert.equal(r.stdout, MARKS);
    });
}
test('d7 each member driver on a stub LIB (has() false, successor / predecessor undefined) exits 1 (coverage floor)', () => {
    const d = mkdtempSync(join(tmpdir(), 'lln-allocstub-'));
    try {
        const stub = join(d, 'stub.js');
        writeFileSync(stub, 'class S { constructor() {} add() { return this; } delete() { return false; } has() { return false; }\n' +
            ' successor() { return undefined; } predecessor() { return undefined; } min() { return undefined; } max() { return undefined; } }\n' +
            'export const StratifiedBitset = S, XFastTrie = S, YFastTrie = S, vEBTree = S, RoaringSet = S;\n');
        for (const n of NAMES.slice(1)) {
            const r = spawnSync(process.execPath, [join(SRC, 'alloc-' + n + '.mjs'), stub], { encoding: 'utf8', timeout: 120000 });
            assert.equal(r.status, 1, n + ': ' + r.stdout + r.stderr);
            assert.match(r.stderr, /coverage floor/, n);
        }
    } finally { rmSync(d, { recursive: true, force: true }); }
});
test('d8 driver source scan: no console., no process.stdout, no exit listener, each marker literal once', () => {
    for (const n of NAMES) {
        const s = readFileSync(join(SRC, 'alloc-' + n + '.mjs'), 'utf8');
        assert.ok(!/console\./.test(s), n + ' console.');
        assert.ok(!/process\.stdout/.test(s), n + ' process.stdout');
        assert.ok(!/['"`]exit['"`]/.test(s), n + " 'exit' listener");
        for (const m of ['@@LITE-MARK start', '@@LITE-MARK end']) {
            assert.equal(s.split(m).length - 1, 1, n + ' marker ' + m);
        }
    }
});
