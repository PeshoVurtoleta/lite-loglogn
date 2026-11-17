/**
 * @zakkster/lite-loglogn -- the five @zakkster/lite-utils bins' own --self-test, run in parallel (~70 s serial).
 * Part of `npm run test:liteutils` (verify), NOT npm test. Per bin: exit 0, no line starting "FAIL ", and the
 * success line `self-test: <n> check(s) ok` with n EQUAL to the count measured on the pinned version (sizing run
 * 2026-11-17, lite-utils 1.0.0: allocation-diff 83, bytecode-budget 69, deopt-diff 107, ic-diff 83,
 * inlining-budget-diff 92). An unpinned installed version is a FAIL (no skip). Controls: the checker function
 * rejects three fake outputs (a FAIL line + exit 1; N-1 ok lines; exit 0 with no success line).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const NM = ROOT + 'node_modules/';
const COUNTS = {
    '1.0.0': { 'allocation-diff': 83, 'bytecode-budget': 69, 'deopt-diff': 107, 'ic-diff': 83, 'inlining-budget-diff': 92 },
};
const BINS = ['allocation-diff', 'bytecode-budget', 'deopt-diff', 'ic-diff', 'inlining-budget-diff'];
const T = { timeout: 300000 };

// -> list of problems; [] = the self-test run is a clean pass with exactly `want` checks
function checkSelfTest(name, stdout, rc, want) {
    const bad = [];
    if (rc !== 0) bad.push(name + ': exit ' + rc + ', want 0');
    const lines = String(stdout).split('\n');
    for (const l of lines) if (l.startsWith('FAIL ')) bad.push(name + ': ' + l);
    const ok = lines.filter((l) => /^self-test: \d+ check\(s\) ok$/.test(l));
    if (ok.length !== 1) bad.push(name + ': ' + ok.length + ' success line(s), want 1');
    else {
        const n = Number(/\d+/.exec(ok[0])[0]);
        if (n !== want) bad.push(name + ': ' + n + ' check(s) ok, want ' + want);
    }
    return bad;
}

function runSelf(name) {
    return new Promise((done) => {
        let so = '';
        const c = spawn(NM + '.bin/' + name, ['--self-test'], { stdio: ['ignore', 'pipe', 'pipe'] });
        c.stdout.setEncoding('utf8');
        c.stdout.on('data', (s) => { so += s; });
        c.stderr.resume();
        c.on('error', () => done({ so, rc: -1 }));
        c.on('close', (rc) => done({ so, rc }));
    });
}

const VERSION = JSON.parse(readFileSync(NM + '@zakkster/lite-utils/package.json', 'utf8')).version;
const WANT = COUNTS[VERSION];
// start all five now, in parallel, before the first test awaits
const RUNS = WANT === undefined ? null : new Map(BINS.map((b) => [b, runSelf(b)]));

test('installed lite-utils version is pinned in this gate (unpinned = FAIL)', () => {
    assert.ok(WANT !== undefined, 'lite-utils ' + VERSION + ' has no ok-count row: measure and add one');
});

for (const b of BINS) {
    test('self-test ' + b + ': exit 0, no FAIL line, exact ok count', T, async () => {
        assert.ok(RUNS !== null, 'unpinned version ' + VERSION);
        const r = await RUNS.get(b);
        assert.deepEqual(checkSelfTest(b, r.so, r.rc, WANT[b]), []);
    });
}

test('checker control: a FAIL line with exit 1 is rejected', () => {
    const out = 'ok a\nFAIL b: broke\nself-test: 69 check(s) ok\n';   // only the FAIL line differs from genuine
    assert.notDeepEqual(checkSelfTest('x', out, 0, 69), []);
    assert.ok(checkSelfTest('x', out, 0, 69).some((p) => p.includes('FAIL b')));
});
test('checker control: exit 1 alone (otherwise genuine output) is rejected', () => {
    assert.ok(checkSelfTest('x', 'ok a\nself-test: 69 check(s) ok\n', 1, 69).includes('x: exit 1, want 0'));
});
test('checker control: N-1 ok lines is rejected', () => {
    assert.notDeepEqual(checkSelfTest('x', 'self-test: 68 check(s) ok\n', 0, 69), []);
});
test('checker control: exit 0 without the success line is rejected', () => {
    assert.notDeepEqual(checkSelfTest('x', 'ok a\nok b\n', 0, 69), []);
});
test('checker control: the genuine shape passes (the checker is not a constant reject)', () => {
    assert.deepEqual(checkSelfTest('x', 'ok a\nself-test: 69 check(s) ok\n', 0, 69), []);
});
