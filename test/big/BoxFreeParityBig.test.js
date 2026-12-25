/**
 * @zakkster/lite-loglogn -- Box-free bound guard G1, the >= 2^31 rows (C-13, TASK 5b; OPT-IN,
 * DETERMINISTIC). NOT in the default `npm test` glob (test/*.test.js): run it with
 * `node test/big/run.mjs` (the `test:big` script), which sets LOGLOGN_BIG=1 and runs this file
 * in its own child after BigUniverse.test.js.
 *
 * What it checks: StratifiedBitset at U = 2147483647 / 2147483648 / 2147483649 / 4294967296,
 * ci 0 -- the rows of test/helpers/boxfreeTrace.mjs `trace()` of the shipped LogLogN.js against
 * the same rows of the frozen fixture test/fixtures/LogLogN-8b8072bd.js (Law 2: the expected
 * rows come from the fixture, never from the build under test), plus the C-12 field check
 * `_lo === Math.min(U - 1, 1073741823)` on every constructed live instance.
 *
 * Process model (#67, #69): every (build, U) trace runs in its OWN child (this file with
 * `--child <build> <U>`; one cell per process, ~512 MB of bitset at U = 2^32), via spawnSync with
 * a timeout (CHILD_MS), stdio to a file, and the verdict read from the child's `RESULT ` line.
 * A crash, a signal, a timeout, a nonzero exit, a missing / unparsable RESULT line or a RESULT
 * naming another build / U is a FAIL
 * with a named reason, never a skip. The child sets process.exitCode and never calls
 * process.exit(). Every child calls loadFixture() itself (sha256 check; a mismatch throws).
 *
 * Flag contract (mirrors BigUniverse.test.js:14-17): LOGLOGN_BIG unset or '' -> every test is a
 * SKIP whose reason names the flag and the script. LOGLOGN_BIG=1 -> any failure is a FAIL.
 * Any other value -> FAIL (a typo never skips).
 *
 * Controls (must fail, flag set), each naming the ONE offender it must produce (#72):
 *   MUTCAP  `: 1073741823;` -> `: 1073741822;` (count exactly 5, asserted BEFORE import):
 *           parity PASSES (0 diffs); the field check FAILS on
 *           `StratifiedBitset U=2147483647 _lo 1073741822 want 1073741823`.
 *   MUTHI   `: 1073741823;` -> `: 4294967295;` (count exactly 5): the field check FAILS on
 *           `StratifiedBitset U=2147483647 _lo 4294967295 want 1073741823`; parity FAILS, first
 *           offender row `p1 add n:2147483647 ` at StratifiedBitset U=2147483647.
 *   On the frozen pre-G1 build both counts are 0 != 5 and the live field is `_lo undefined`.
 *
 * Constants N_BIG / S_BIG / PER_CLASS_BIG / PER_U_BIG are copied from
 * .handoff/evidence/boxfree-impl/parity-rows.txt (TASK 0e; sha256
 * 08e803a4c7c98a89700e19448752fd878982e59df891c66d5bf7f30316886b71; node v26.8.2): N_BIG 948,
 * S_BIG 0, PER_CLASS_BIG StratifiedBitset 948, `cell big StratifiedBitset <U> 237` x 4,
 * PEAK_RSS_BIG_KIB 319264 (one process, all four U).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, openSync, closeSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFixture, trace } from '../helpers/boxfreeTrace.mjs';

const SELF = fileURLToPath(import.meta.url);
const LIVE_URL = new URL('../../LogLogN.js', import.meta.url);

const BIG_US = [2147483647, 2147483648, 2147483649, 4294967296]; // US order, ci 0 = StratifiedBitset
const CLS = 'StratifiedBitset';
const N_BIG = 948;
const S_BIG = 0;
const PER_CLASS_BIG = 948;
const PER_U_BIG = 237;
const CAP = 1073741823;

// Replacement texts (count exactly 5 in the shipped source; asserted before import).
const MUT_FROM = ': 1073741823;';
const MUT_COUNT = 5;
const MUTS = {
    mutcap: ': 1073741822;',
    muthi: ': 4294967295;',
};

// Timers (Law 7). Measured worst child wall time 43 ms (peak RSS 56848 KiB), over 4 runs of
// 16 cells each (fixture / live / mutcap / muthi x 4 U) + 5 selftest children, node v26.8.2
// arm64, 2026-12-10, load1 1.8-3.4, quiet-lock holds. CHILD_MS is ~230x that (a 2^32 bitset
// page-faults under load). TEST_MS exceeds 8 sequential children (fixture + live cells of one
// test run cold) and stays below the launcher's per-file timeout (run.mjs CHILD_MS).
const CHILD_MS = 10000;
const SELFTEST_MS = 3000;
const TEST_MS = 8 * CHILD_MS + 20000;

const FLAG = process.env.LOGLOGN_BIG;
const ENABLED = FLAG === '1';
const SKIP = FLAG === undefined || FLAG === ''
    ? 'opt-in: set LOGLOGN_BIG=1 (or run `node test/big/run.mjs`, the test:big script); allocates ~512 MB per child'
    : false;
const CHILD = process.argv[2] === '--child';

// ---------------------------------------------------------------------------------------
// Pure helpers (used by the parent; the matcher / verdict controls below call them directly)
// ---------------------------------------------------------------------------------------

function countOf(text, sub) {
    let n = 0;
    let at = text.indexOf(sub);
    while (at !== -1) {
        n++;
        at = text.indexOf(sub, at + sub.length);
    }
    return n;
}

/** Row-name match with its end-of-token space (#72): `p1 add n:<u> `, never a bare prefix. */
function rowIs(row, op, u) {
    return typeof row === 'string' && row.startsWith(op + ' n:' + u + ' ');
}

/** SPEC bound of the C-12 field check, computed here (never read from the build). */
function wantLo(U) {
    return Math.min(U - 1, CAP);
}

/** First field offender in US order, or null. lo = [{t, v}] per constructed instance. */
function fieldOffender(U, lo) {
    if (lo.length === 0) return CLS + ' U=' + U + ' no live instance constructed';
    const want = wantLo(U);
    for (const e of lo) {
        if (e.t !== 'number' || e.v !== String(want)) return CLS + ' U=' + U + ' _lo ' + e.v + ' want ' + want;
    }
    return null;
}

/** Compare want / got row arrays; returns {rows, skip, diffs, first} (first = row index + texts). */
function compareRows(want, got) {
    const n = Math.max(want.length, got.length);
    const skip = want.length === 1 && got.length === 1 && want[0] === got[0] && want[0].startsWith('ctor e ');
    let diffs = 0;
    let first = null;
    for (let i = 0; i < n; i++) {
        if (want[i] !== got[i]) {
            diffs++;
            if (first === null) first = { i, want: want[i], got: got[i] };
        }
    }
    return { rows: n, skip, diffs, first };
}

// ---------------------------------------------------------------------------------------
// Child side
// ---------------------------------------------------------------------------------------

async function childMain(build, U) {
    if (build === 'selftest-hang') {
        setInterval(() => {}, 1000);
        return;
    }
    if (build === 'selftest-crash') process.kill(process.pid, 'SIGKILL');
    if (build === 'selftest-nores') return;
    if (build === 'selftest-garbage') {
        process.stdout.write('RESULT {not json\n');
        return;
    }
    if (build === 'selftest-wrongbuild' || build === 'selftest-wrongu') {
        const b = build === 'selftest-wrongbuild' ? 'x' : build;
        const u = build === 'selftest-wrongu' ? U + 1 : U;
        process.stdout.write('RESULT ' + JSON.stringify({ build: b, U: u, rows: [], lo: [], peakKiB: 1 }) + '\n');
        return;
    }
    if (build === 'selftest-exit3') {
        process.stdout.write('RESULT {"build":"x","U":1,"rows":[],"lo":[],"peakKiB":1}\n');
        process.exitCode = 3;
        return;
    }
    const fx = await loadFixture();          // every child checks the fixture sha itself
    let M;
    if (build === 'fixture') M = fx;
    else if (build === 'live') M = await import(LIVE_URL.href);
    else if (build in MUTS) {
        const text = readFileSync(LIVE_URL, 'utf8');
        const n = countOf(text, MUT_FROM);
        if (n !== MUT_COUNT) throw new Error(build + ' count ' + n + ' != ' + MUT_COUNT);
        const src = text.split(MUT_FROM).join(MUTS[build]);
        M = await import('data:text/javascript;base64,' + Buffer.from(src, 'utf8').toString('base64'));
    } else throw new Error('unknown build ' + build);
    const made = [];
    const Base = M[CLS];
    class Cap extends Base {
        constructor(...a) {
            super(...a);
            made.push(this);
        }
    }
    const rows = trace(Cap, CLS, U, 0);
    const lo = made.map((x) => ({ t: typeof x._lo, v: String(x._lo) }));
    const peakKiB = process.resourceUsage().maxRSS;
    process.stdout.write('RESULT ' + JSON.stringify({ build, U, rows, lo, peakKiB }) + '\n');
}

if (CHILD) {
    childMain(process.argv[3], Number(process.argv[4])).catch((e) => {
        process.stderr.write('CHILDERR ' + (e && e.message ? e.message : String(e)) + '\n');
        process.exitCode = 2;
    });
}

// ---------------------------------------------------------------------------------------
// Parent side: one child per (build, U), classified from its output
// ---------------------------------------------------------------------------------------

/** Returns {ok, reason, res, ms}. reason names the failure; res is the parsed RESULT. */
function runCell(build, U, ms) {
    const dir = mkdtempSync(join(tmpdir(), 'loglogn-bfpb-'));
    const outPath = join(dir, 'out.txt');
    const fd = openSync(outPath, 'w');
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;   // a plain child must not join this run's reporter
    delete env.LOGLOGN_BIG;
    const t0 = Date.now();
    let r;
    try {
        r = spawnSync(process.execPath, [SELF, '--child', build, String(U)], {
            stdio: ['ignore', fd, fd], env, timeout: ms, killSignal: 'SIGKILL',
        });
    } finally {
        closeSync(fd);
    }
    const wall = Date.now() - t0;
    let text = '';
    try {
        text = readFileSync(outPath, 'utf8');
    } catch (e) { /* missing output is a missing RESULT line below */ }
    rmSync(dir, { recursive: true, force: true });
    const tag = build + ' U=' + U;
    const tail = ' | output tail: ' + JSON.stringify(text.slice(-300));
    if (r.error) {
        const timedOut = r.error.code === 'ETIMEDOUT';
        return { ok: false, ms: wall, res: null,
            reason: tag + (timedOut ? ' timed out after ' + ms + ' ms' : ' spawn failed: ' + r.error.message) + tail };
    }
    if (r.signal !== null) return { ok: false, ms: wall, res: null, reason: tag + ' child killed by ' + r.signal + tail };
    if (r.status !== 0) return { ok: false, ms: wall, res: null, reason: tag + ' child exit code ' + r.status + tail };
    const line = text.split('\n').find((l) => l.startsWith('RESULT '));
    if (line === undefined) return { ok: false, ms: wall, res: null, reason: tag + ' no RESULT line' + tail };
    let res;
    try {
        res = JSON.parse(line.slice(7));
    } catch (e) {
        return { ok: false, ms: wall, res: null, reason: tag + ' unparsable RESULT line' + tail };
    }
    if (!Array.isArray(res.rows) || !Array.isArray(res.lo)) {
        return { ok: false, ms: wall, res: null, reason: tag + ' malformed RESULT (rows / lo)' + tail };
    }
    if (res.build !== build || res.U !== U) {
        return { ok: false, ms: wall, res: null,
            reason: tag + ' RESULT names ' + res.build + ' U=' + res.U + ' (want ' + build + ' U=' + U + ')' + tail };
    }
    return { ok: true, ms: wall, res, reason: null };
}

const cache = new Map();
function cell(build, U, t) {
    const key = build + '/' + U;
    let c = cache.get(key);
    if (c === undefined) {
        c = runCell(build, U, CHILD_MS);
        cache.set(key, c);
        if (t) t.diagnostic(build + ' U=' + U + ': ' + c.ms + ' ms, peak RSS ' + (c.res ? c.res.peakKiB : 'n/a') + ' KiB');
    }
    assert.ok(c.ok, c.reason);
    return c.res;
}

/** Parity of one build against the fixture over the four U, in US order. */
function parityOf(build, t) {
    const out = { rows: 0, skips: 0, diffs: 0, first: null, perU: [] };
    for (const U of BIG_US) {
        const want = cell('fixture', U, t).rows;
        const got = cell(build, U, t).rows;
        const c = compareRows(want, got);
        out.perU.push(c.rows);
        out.rows += c.rows;
        out.diffs += c.diffs;
        if (c.skip) out.skips++;
        if (c.first !== null && out.first === null) out.first = { U, ...c.first };
    }
    return out;
}

/** Field check of one build over the four U; returns the FIRST offender in US order, or null. */
function fieldOf(build, t) {
    let first = null;
    for (const U of BIG_US) {
        const o = fieldOffender(U, cell(build, U, t).lo);
        if (o !== null && first === null) first = o;
    }
    return first;
}

function assertParityClean(p) {
    assert.equal(p.rows, N_BIG, 'rows ' + p.rows + ' != N_BIG ' + N_BIG);
    assert.equal(p.rows, PER_CLASS_BIG, 'per-class rows ' + p.rows + ' != ' + PER_CLASS_BIG);
    assert.deepEqual(p.perU, [PER_U_BIG, PER_U_BIG, PER_U_BIG, PER_U_BIG], 'per-U rows ' + p.perU.join(','));
    assert.equal(p.skips, S_BIG, 'skips ' + p.skips + ' != S_BIG ' + S_BIG);
    assert.equal(p.diffs, 0, p.diffs + ' diffs; first ' + (p.first && (CLS + ' U=' + p.first.U + ' row ' + p.first.i +
        ' want [' + p.first.want + '] got [' + p.first.got + ']')));
}

function liveCount(sub) {
    return countOf(readFileSync(LIVE_URL, 'utf8'), sub);
}

// ---------------------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------------------

if (!CHILD) {
    const T = { timeout: TEST_MS, skip: SKIP };

    test('G1 big flag: LOGLOGN_BIG is unset, empty or exactly 1 (a typo never skips)', { timeout: 10000, skip: SKIP }, () => {
        assert.equal(FLAG, '1', 'LOGLOGN_BIG must be 1 to run (got ' + JSON.stringify(FLAG) + ')');
    });

    test('G1 big matcher self-test: a row name needs its end-of-token space (#72)', { timeout: 10000, skip: SKIP }, () => {
        assert.equal(rowIs('p1 add n:1 v THIS', 'p1 add', 1), true);
        assert.equal(rowIs('p1 add n:1073741822 v THIS', 'p1 add', 1), false, 'near-miss swallowed by a prefix read');
        assert.equal(rowIs('p1 add n:2147483647 e RangeError: x', 'p1 add', 2147483647), true);
        assert.equal(rowIs('p1 add n:21474836470 v THIS', 'p1 add', 2147483647), false);
        assert.equal(rowIs(undefined, 'p1 add', 1), false);
        // field verdict: names the offender; the good value passes; undefined / wrong type name themselves
        assert.equal(fieldOffender(2147483647, [{ t: 'number', v: '1073741823' }]), null);
        assert.equal(fieldOffender(2147483647, [{ t: 'undefined', v: 'undefined' }]),
            'StratifiedBitset U=2147483647 _lo undefined want 1073741823');
        assert.equal(fieldOffender(2147483647, [{ t: 'string', v: '1073741823' }]),
            'StratifiedBitset U=2147483647 _lo 1073741823 want 1073741823');
        assert.equal(fieldOffender(2147483647, []), 'StratifiedBitset U=2147483647 no live instance constructed');
        // SPEC bound by hand: min(U - 1, 2^30 - 1) = 1073741823 for every U >= 2^30 + 1
        for (const U of BIG_US) assert.equal(wantLo(U), 1073741823);
        assert.equal(wantLo(1000), 999);
        // row compare: equal -> 0 diffs; one changed row -> 1 diff naming its index; a length gap counts
        assert.deepEqual(compareRows(['a', 'b'], ['a', 'b']), { rows: 2, skip: false, diffs: 0, first: null });
        assert.deepEqual(compareRows(['a', 'b'], ['a', 'c']).first, { i: 1, want: 'b', got: 'c' });
        assert.equal(compareRows(['a', 'b'], ['a']).diffs, 1);
        assert.equal(compareRows(['ctor v 0'], ['ctor v 0']).skip, false);   // only 'ctor e ' rows skip
        assert.equal(compareRows(['ctor e RangeError: y'], ['ctor e RangeError: y']).skip, true);
    });

    test('G1 big child controls: a crash, a signal, a hang, an exit code and a bad RESULT are each a named FAIL',
        { timeout: 5 * SELFTEST_MS + 20000, skip: SKIP }, () => {
            // each regex ends at the reason's ` | output tail` token (#72): a longer number never matches
            const want = [
                ['selftest-hang', / timed out after 3000 ms \| output tail/],
                ['selftest-crash', / child killed by SIGKILL \| output tail/],
                ['selftest-nores', / no RESULT line \| output tail/],
                ['selftest-garbage', / unparsable RESULT line \| output tail/],
                ['selftest-exit3', / child exit code 3 \| output tail/],
                ['selftest-wrongbuild', / RESULT names x U=1 \(want selftest-wrongbuild U=1\) \| output tail/],
                ['selftest-wrongu', / RESULT names selftest-wrongu U=2 \(want selftest-wrongu U=1\) \| output tail/],
            ];
            for (const [b, re] of want) {
                const c = runCell(b, 1, SELFTEST_MS);
                assert.equal(c.ok, false, b + ' passed');
                assert.match(c.reason, re, b + ': ' + c.reason);
                // near-miss (#72): a token glued onto the reason's end must not satisfy the same regex
                assert.doesNotMatch(c.reason.replace(' | output tail', 'X | output tail'), re, b + ' near-miss');
            }
            // near-miss controls: a longer number / name must not satisfy the same regexes
            assert.doesNotMatch('selftest-exit3 U=1 child exit code 30 | output tail: ""', want[4][1]);
            assert.doesNotMatch('selftest-hang U=1 timed out after 30000 ms | output tail: ""', want[0][1]);
            assert.doesNotMatch('selftest-crash U=1 child killed by SIGKILLED | output tail: ""', want[1][1]);
            assert.doesNotMatch('selftest-wrongu U=1 RESULT names selftest-wrongu U=21 (want selftest-wrongu U=1) | output tail: ""', want[6][1]);
        });

    test('G1 big replacement counts: MUTCAP and MUTHI source pattern occurs exactly 5 times', T, () => {
        assert.ok(ENABLED, 'LOGLOGN_BIG=' + JSON.stringify(FLAG) + ' is not 1');
        const n = liveCount(MUT_FROM);
        // one pattern serves both controls; their own tests (below) name MUTCAP / MUTHI in their count asserts
        assert.equal(n, MUT_COUNT, 'MUT count ' + n + ' != ' + MUT_COUNT);
    });

    test('G1 big parity: shipped build vs fixture, 4 U, rows === N_BIG, skips === S_BIG, 0 diffs', T, (t) => {
        assert.ok(ENABLED, 'LOGLOGN_BIG=' + JSON.stringify(FLAG) + ' is not 1');
        assertParityClean(parityOf('live', t));
    });

    test('G1 big field check: _lo === min(U - 1, 2^30 - 1) on every constructed live instance', T, (t) => {
        assert.ok(ENABLED, 'LOGLOGN_BIG=' + JSON.stringify(FLAG) + ' is not 1');
        const first = fieldOf('live', t);
        assert.equal(first, null, String(first));
    });

    test('G1 big control MUTCAP: parity passes, the field check fails on the first offender', T, (t) => {
        assert.ok(ENABLED, 'LOGLOGN_BIG=' + JSON.stringify(FLAG) + ' is not 1');
        const n = liveCount(MUT_FROM);
        assert.equal(n, MUT_COUNT, 'MUTCAP count ' + n + ' != ' + MUT_COUNT);
        assertParityClean(parityOf('mutcap', t));
        assert.equal(fieldOf('mutcap', t), 'StratifiedBitset U=2147483647 _lo 1073741822 want 1073741823');
    });

    test('G1 big control MUTHI: field check and parity both fail on their first offender', T, (t) => {
        assert.ok(ENABLED, 'LOGLOGN_BIG=' + JSON.stringify(FLAG) + ' is not 1');
        const n = liveCount(MUT_FROM);
        assert.equal(n, MUT_COUNT, 'MUTHI count ' + n + ' != ' + MUT_COUNT);
        assert.equal(fieldOf('muthi', t), 'StratifiedBitset U=2147483647 _lo 4294967295 want 1073741823');
        const p = parityOf('muthi', t);
        assert.ok(p.diffs > 0, 'MUTHI parity passed');
        assert.equal(p.first.U, 2147483647, 'first offender U ' + p.first.U);
        assert.ok(rowIs(p.first.want, 'p1 add', 2147483647), 'first offender row [' + p.first.want + ']');
        assert.ok(p.first.want.includes(' e RangeError'), 'fixture row [' + p.first.want + '] is not a RangeError');
    });
}
