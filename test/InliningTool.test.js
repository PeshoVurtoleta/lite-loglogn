/**
 * @zakkster/lite-loglogn -- the lite-utils inlining-budget-diff bin through test/tools/lu-pair.mjs,
 * DETERMINISTIC part only (a real comparison follows tier-up timing: STATISTICAL, never run here).
 *
 * Fixture drivers (test/fakes/ibd-*.mjs) print CANNED TurboFan trace text, so no row rests on JIT timing.
 * Expected values come from the lite-utils contract (llms.txt "Rules for a caller"): VERDICT line on stdout,
 * exit 2 = NO-VERDICT, never success. Every NO-VERDICT row has a CONTROL that differs only in that one
 * condition and exits 0 `VERDICT SAME`. No skip branch: a missing bin is a FAIL (lu-pair exits 3).
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PAIR = fileURLToPath(new URL('./tools/lu-pair.mjs', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const fake = (n) => fileURLToPath(new URL('./fakes/' + n, import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'lln-ibdtest-'));
const LIB = join(tmp, 'lib.js');   // any small file: lu-pair copies it beside the driver as LogLogN.js
writeFileSync(LIB, 'export const x = 1;\n');

function pair(driver, fn, extra = []) {
    const a = ['inlining-budget-diff', '--driver', driver, '--before', LIB, '--after', LIB,
        '--tiers', 'turbo', '--runs', '2', '--no-bytecode'];
    if (fn !== null) a.push('--fn', fn);
    const r = spawnSync(process.execPath, [PAIR, ...a, ...extra], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
    return { status: r.status, out: r.stdout || '', err: r.stderr || '' };
}
const verdicts = (s) => s.split('\n').filter((l) => /^VERDICT /.test(l));

function expectSame(r) {
    assert.equal(r.status, 0, r.out + r.err);
    assert.deepEqual(verdicts(r.out), ['VERDICT SAME']);
}
function expectNoVerdict(r) {
    assert.equal(r.status, 2, r.out + r.err);
    assert.ok(!/^VERDICT (SAME|DIFF)/m.test(r.out + r.err), 'no SAME / DIFF verdict line');
    assert.ok(/^VERDICT NO-VERDICT$/m.test(r.out + r.err), 'a VERDICT NO-VERDICT line');
}

test('control: the good canned trace, same fn, is VERDICT SAME', () => {
    expectSame(pair(fake('ibd-good.mjs'), 'read.set'));
});

test('NO-VERDICT: empty tier (no decision lines at all) exits 2', () => {
    const r = pair(fake('ibd-empty.mjs'), 'read.set');
    expectNoVerdict(r);
    assert.match(r.out + r.err, /no inlining decisions at all/);
});
test('control for empty tier: the same call with decision lines is SAME', () => {
    expectSame(pair(fake('ibd-good.mjs'), 'read.set'));
});

test('NO-VERDICT: a driver that exits 3 exits 2', () => {
    const r = pair(fake('ibd-exit3.mjs'), 'read.set');
    expectNoVerdict(r);
    assert.match(r.out + r.err, /driver exited non-zero/);
});
test('control for driver exit 3: identical trace, exit 0, is SAME', () => {
    expectSame(pair(fake('ibd-good.mjs'), 'read.set'));
});

test('NO-VERDICT: run 2 differs from run 1 (marker file beside the staged driver) exits 2', () => {
    const r = pair(fake('ibd-flip.mjs'), 'read.set', ['LLN_FLIP=1']);
    expectNoVerdict(r);
    assert.match(r.out, /null control: (before|after) run 1 vs (before|after) run \d+ differ/);
});
test('control for the marker flip: same driver, LLN_FLIP=0, is SAME', () => {
    expectSame(pair(fake('ibd-flip.mjs'), 'read.set', ['LLN_FLIP=0']));
});

test('NO-VERDICT: --fn with no trace (no evidence) exits 2 naming the fn', () => {
    const r = pair(fake('ibd-good.mjs'), 'nosuchfn');
    expectNoVerdict(r);
    assert.ok(/no trace of nosuchfn/.test(r.out + r.err) && /no evidence/.test(r.out + r.err));
});
test('control for no evidence: the fn that is in the trace is SAME', () => {
    expectSame(pair(fake('ibd-good.mjs'), 'read.set'));
});

test('fail closed: a missing driver exits 2, never a verdict of SAME / DIFF', () => {
    const r = pair(join(tmp, 'no-such-driver.mjs'), 'read.set');
    expectNoVerdict(r);
    assert.match(r.err, /lu-pair: --driver not found: /);
    assert.equal(r.out, '');
});
test('fail closed: no --fn exits 2 (upstream would default to $ME / m0)', () => {
    const r = pair(fake('ibd-good.mjs'), null);
    expectNoVerdict(r);
    assert.match(r.err, /lu-pair: --fn LIST is required/);
    assert.equal(r.out, '');
});

after(() => { rmSync(tmp, { recursive: true, force: true }); });
