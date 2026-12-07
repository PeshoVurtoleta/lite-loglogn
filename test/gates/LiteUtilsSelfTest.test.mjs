/**
 * @zakkster/lite-loglogn -- the @zakkster/lite-utils bins' own --self-test, started together and awaited per row.
 * Part of `npm run test:liteutils` (verify), NOT npm test. Per bin in SELF_BINS: exit 0, no line starting "FAIL ",
 * and the success line `self-test: <n> check(s) ok` with n EQUAL to the count measured on the pinned version.
 * An unpinned installed version is a FAIL (no skip). 15 tests: the version row, the partition row, eight bin rows
 * and five checker controls.
 *
 * COUNTS holds one row, lite-utils 1.4.2 (measured 2026-12-07 on node v26.8.2: each bin solo once, then all nine in
 * parallel 3 times, the same count in 4/4 runs; .handoff/evidence/liteutils-1.4.2/after/measure.txt section 0d).
 * Seven of the eight counts also equal the figure the installed CHANGELOG.md gives for that bin: allocation-diff 90
 * (85 -> 90), bytecode-budget 69, code-size-diff 104, deopt-diff 107, ic-diff 85 (83 -> 85), import-audit 81,
 * inlining-budget-diff 113 (was 92). The eighth, shape-diff 314, does not: see below.
 * The '1.0.0' row (83 / 69 / 107 / 83 / 92, sizing run 2026-11-17) is dropped: the devDependency is ^1.4.2, no
 * 1.0.0 install is left to run it against, and a row nothing can run is not a pin (it is in git history, 676fc54).
 *
 * Every bin of the installed package is in SELF_BINS or in LEFT_OUT (with its MEASURED reason), never both; one row
 * compares the two typed literals to the installed `bin` keys, so a new upstream bin FAILS until it is classified.
 *   LEFT_OUT alloc-per-op: its --self-test has another contract. It prints no `self-test: <n> check(s) ok` line
 *     (10 stdout lines: a head line, a `selfCheck ...: ok` line, 7 rows ending `ok`, one JSON line; exit 0 all rows
 *     ok / 1 a row MISS / 2 a selfCheck miss), so this checker cannot read it.
 *   SELF_BINS shape-diff is pinned at the MEASURED 314 (`self-test: 314 check(s) ok`, exit 0, 5/5 runs on the
 *     installed 1.4.2 copy, 2026-12-07, node v26.8.2). The installed README.md (:337), llms.txt (:226) and
 *     CHANGELOG.md (:356) still say 58 rows: stale upstream docs, the row map in the installed shape-diff.sh
 *     (:2940-2945) reaches 314. Maintainer ruling 2026-12-07: "pin 314".
 *
 * Controls: the checker function rejects four fake outputs (a FAIL line; exit 1; N-1 ok; no success line) and
 * accepts the genuine shape; the partition checker rejects an unclassified bin, a stale name and an overlap.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const NM = ROOT + 'node_modules/';
// typed literals (never read from the package)
const COUNTS = {
    '1.4.2': {
        'allocation-diff': 90, 'bytecode-budget': 69, 'code-size-diff': 104, 'deopt-diff': 107, 'ic-diff': 85,
        'import-audit': 81, 'inlining-budget-diff': 113, 'shape-diff': 314,
    },
};
const SELF_BINS = ['allocation-diff', 'bytecode-budget', 'code-size-diff', 'deopt-diff', 'ic-diff', 'import-audit',
    'inlining-budget-diff', 'shape-diff'];
const LEFT_OUT = {
    'alloc-per-op': 'no `self-test: <n> check(s) ok` line: 10 stdout lines (head, selfCheck, 7 rows, JSON), exit 0 / 1 / 2',
};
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

// -> list of problems; [] = `self` and the keys of `leftOut` split `keys` exactly (each bin once, no stale name)
function checkPartition(self, leftOut, keys) {
    const bad = [];
    const out = Object.keys(leftOut);
    for (const k of keys) {
        const n = (self.includes(k) ? 1 : 0) + (out.includes(k) ? 1 : 0);
        if (n === 0) bad.push(k + ': in neither SELF_BINS nor LEFT_OUT');
        if (n === 2) bad.push(k + ': in both SELF_BINS and LEFT_OUT');
    }
    for (const k of self.concat(out)) if (!keys.includes(k)) bad.push(k + ': not a bin of the installed package');
    if (new Set(self).size !== self.length) bad.push('SELF_BINS holds a name twice');
    for (const k of out) if (typeof leftOut[k] !== 'string' || leftOut[k] === '') bad.push(k + ': left out with no reason');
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

const INSTALLED = JSON.parse(readFileSync(NM + '@zakkster/lite-utils/package.json', 'utf8'));
const VERSION = INSTALLED.version;
const WANT = COUNTS[VERSION];
// start every SELF_BINS self-test now, in parallel, before the first test awaits
const RUNS = WANT === undefined ? null : new Map(SELF_BINS.map((b) => [b, runSelf(b)]));

test('installed lite-utils version is pinned in this gate (unpinned = FAIL)', () => {
    assert.ok(WANT !== undefined, 'lite-utils ' + VERSION + ' has no ok-count row: measure and add one');
});

test('SELF_BINS + LEFT_OUT == the installed bin keys, disjoint (an unclassified bin = FAIL)', () => {
    // controls first, each one name away from a genuine split: unclassified, stale, overlap, no reason
    assert.deepEqual(checkPartition(['a'], { b: 'why' }, ['a', 'b']), []);
    assert.deepEqual(checkPartition(['a'], {}, ['a', 'b']), ['b: in neither SELF_BINS nor LEFT_OUT']);
    assert.deepEqual(checkPartition(['a'], { b: 'why', c: 'why' }, ['a', 'b']), ['c: not a bin of the installed package']);
    assert.deepEqual(checkPartition(['a', 'b'], { b: 'why' }, ['a', 'b']), ['b: in both SELF_BINS and LEFT_OUT']);
    assert.deepEqual(checkPartition(['a'], { b: '' }, ['a', 'b']), ['b: left out with no reason']);
    assert.deepEqual(checkPartition(SELF_BINS, LEFT_OUT, Object.keys(INSTALLED.bin || {}).sort()), []);
});

for (const b of SELF_BINS) {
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
