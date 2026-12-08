/**
 * @zakkster/lite-loglogn -- memory kernel gate (GROUP C, assertions C1..C5 + every exported door).
 *
 * Written FROM THE SPEC (P/.handoff/PLAN-bench-adopt.md GROUP C ASSERTIONS + AD-18 contract), as an
 * oracle independent of benchmark/Memory.mjs. Law 2: every expected value comes from the closed
 * forms in test/helpers/yftSpace.mjs (sbBytes / xftBytes / yftBytes) or from the models restated
 * below; never from Matrix.footprintBytes / Matrix.roaringPools / an instance's byteLength / Memory.mjs.
 * Law 1: the C1 / C2 / C3 / C4 rows are functions over an injectable model / cell / wrapper member and
 * carry a control that must FAIL them; the door tests (pointBytes, foilBytes, smallestAt, summary, panel,
 * stability) are pinned instead by exact expected values built from the test-owned models and literals,
 * and by the mutant table of the C-B2 round (c-b2-mutants.txt), not by one control each.
 *
 * Restated models:
 *   vEBTree  -- layout comment LogLogN.js:66-73: w = ceil(log2 U); bytes = 4 ceil(2^w / 32) for w <= 8,
 *               else 4 (2 + S(hi) + ceil(U / 2^lo) S(lo)); S(w) = ceil(2^w / 32) for w <= 8, else
 *               2 + S(hi) + 2^hi S(lo); lo = w > 24 ? 16 : 8, hi = w - lo.
 *   Roaring  -- LogLogN.js:2085-2086: 8460 + 11 C + 130 maxSmall + 8522 (maxLarge + 1) + 2 maxLarge,
 *               C = ceil(U / 65536); rule R (plan AD-6 / AD-15(2)): maxSmall = max(1, min(C, floor(n / 2),
 *               65535)), maxLarge = max(1, min(C, floor(n / (DEMOTE_SMALL + 1)), 65534)); DEMOTE_SMALL is
 *               the literal 32, bound to the engine by reading LogLogN.js as text (test R0).
 * Cross-check figures: .handoff census.txt (quick vsU n 2^14, quick vsN U 2^20) were read once by hand;
 * the literals below are the plan's own (C1 line, AD-15).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { StratifiedBitset } from '../LogLogN.js';
import { sbBytes, xftBytes, yftBytes, repAtC, sbSized, bitsOf } from './helpers/yftSpace.mjs';
import { SUBJECTS } from '../benchmark/Matrix.mjs';
import { seedKeys, makeBaseline, construct } from '../benchmark/Subjects.mjs';
import { sparseTax } from '../benchmark/Template.mjs';
import {
    pointBytes, foilBytes, stability, memoryCell, smallestAt, memorySummary, memoryPanel,
} from '../benchmark/Memory.mjs';

const MEMBERS = ['StratifiedBitset', 'XFastTrie', 'YFastTrie', 'vEBTree', 'RoaringSet'];
const QU = 2 ** 20;
const QN = 2 ** 14;
const VSU = [2 ** 16, 2 ** 20, 2 ** 24];
const VSN = [2 ** 8, 2 ** 10, 2 ** 12, 2 ** 14, 2 ** 16];
const ANCHOR = { StratifiedBitset: 135300, vEBTree: 131604, XFastTrie: 3604844, YFastTrie: 603749, RoaringSet: 155622 };
const DEMOTE_SMALL = 32;

// ---- test-owned models ----------------------------------------------------------------------
function vebS(w) {
    if (w <= 8) return Math.ceil(2 ** w / 32);
    const lo = w > 24 ? 16 : 8;
    const hi = w - lo;
    return 2 + vebS(hi) + 2 ** hi * vebS(lo);
}
function vebBytes(U) {
    const w = bitsOf(U);
    if (w <= 8) return 4 * Math.ceil(2 ** w / 32);
    const lo = w > 24 ? 16 : 8;
    const hi = w - lo;
    return 4 * (2 + vebS(hi) + Math.ceil(U / 2 ** lo) * vebS(lo));
}
function roaringBytes(U, n) {
    const C = Math.ceil(U / 65536);
    const maxSmall = Math.max(1, Math.min(C, Math.floor(n / 2), 65535));
    const maxLarge = Math.max(1, Math.min(C, Math.floor(n / (DEMOTE_SMALL + 1)), 65534));
    return 8460 + 11 * C + 130 * maxSmall + 8522 * (maxLarge + 1) + 2 * maxLarge;
}
const MODELS = {
    StratifiedBitset: (U) => sbBytes(U),
    XFastTrie: (U, n) => xftBytes(U, n),
    YFastTrie: (U, n) => yftBytes(U, n),
    vEBTree: (U) => vebBytes(U),
    RoaringSet: (U, n) => roaringBytes(U, n),
};
const model = (m, U, n) => MODELS[m](U, n);
// argmin over MEMBERS order (tie -> earlier), models injectable (the C3 control swaps two).
function argminAt(U, n, models = MODELS) {
    let best = null;
    let bytes = Infinity;
    for (const m of MEMBERS) {
        const b = models[m](U, n);
        if (b < bytes) { bytes = b; best = m; }
    }
    return best;
}
const approx = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));

// one cell per member, built ONCE (about 41 MB of construction plus 100k queries + 64 cycles each)
const CELLS = new Map();
function cellOf(m) {
    if (!CELLS.has(m)) CELLS.set(m, memoryCell(m, { quick: true }));
    return CELLS.get(m);
}
const allCells = () => MEMBERS.map(cellOf);

// ---- checker rows as functions over an injectable model / cell (Law 1) --------------------------
// C1 row: every vs point of `cell` equals modelFn at the expected grid; returns mismatch descriptions.
function gridMismatches(cell, member, U0, n0, modelFn = model, gridU = VSU, gridN = VSN) {
    const bad = [];
    const check = (arr, grid, kind) => {
        if (!Array.isArray(arr) || arr.length !== grid.length) { bad.push(kind + ' length'); return; }
        grid.forEach(([U, n], i) => {
            const p = arr[i];
            if (p.universe !== U || p.n !== n) bad.push(kind + '[' + i + '] axes');
            if (p.density !== n / U) bad.push(kind + '[' + i + '] density');
            if (p.bytes !== modelFn(member, U, n)) bad.push(kind + '[' + i + '] bytes ' + String(p.bytes));
        });
    };
    check(cell.vsU, gridU.map((U) => [U, n0]), 'vsU');
    check(cell.vsN, gridN.map((n) => [U0, n]), 'vsN');
    return bad;
}
const series = (cell, key) => cell[key].map((p) => p.bytes);
const allNum = (a) => a.every((v) => typeof v === 'number');
const rises = (a) => allNum(a) && a.every((v, i) => i === 0 || v > a[i - 1]);
const constant = (a) => allNum(a) && a.every((v) => v === a[0]);
const neverFalls = (a) => allNum(a) && a.every((v, i) => i === 0 || v >= a[i - 1]);
// C3 row: winners per vsN n from an injectable model set
const winnersN = (models) => VSN.map((n) => argminAt(QU, n, models));

// ---- wrapper members for stability (real StratifiedBitset inside; own fields walked one level) ---
class Wrap {
    constructor(kind, U) {
        this.inner = new StratifiedBitset(U);
        this.store = new Uint32Array(16);
        this.kind = kind;
        this.succ = 0;
        this.args = [];
        this.deletes = 0;
        this.clears = 0;
        this.extra = 0;
        this.full = 0;
        this.skipped = false;
        if (kind === 'nested') this.holder = { buf: new Uint32Array(16) };
    }
    get size() { return this.inner.size; }
    get byteLength() {
        // 'spike': inflated only while the set is part-full (the delete phase), never at 0 or n
        const spike = this.kind === 'spike' && this.inner.size > 0 && this.inner.size < this.full ? 100 : 0;
        // 'fullspike': inflated only when full again after a clear (the cycle refill read)
        const fs = this.kind === 'fullspike' && this.clears > 0 && this.inner.size === this.full ? 100 : 0;
        return this.inner.byteLength + this.extra + spike + fs;
    }
    add(k) {
        if (this.kind === 'grow') this.extra += 8;
        // 'lossy': the refill after the 2nd clear drops one key
        if (this.kind === 'lossy' && this.clears === 2 && !this.skipped) { this.skipped = true; return false; }
        // 'dropdel': the refill after the delete phase drops one key
        if (this.kind === 'dropdel' && this.deletes > 0 && this.clears === 0 && !this.skipped) { this.skipped = true; return false; }
        return this.inner.add(k);
    }
    delete(k) {
        this.deletes++;
        // 'swapdel': a buffer is replaced during the delete phase (not at clear())
        if (this.kind === 'swapdel' && this.deletes === 1) this.store = new Uint32Array(16);
        return this.inner.delete(k);
    }
    has(k) { return this.inner.has(k); }
    successor(k) { this.succ++; this.args.push(k); return this.inner.successor(k); }
    predecessor(k) { return this.inner.predecessor(k); }
    min() { return this.inner.min(); }
    max() { return this.inner.max(); }
    clear() {
        this.clears++;
        if (this.kind === 'noop') return;
        if (this.kind === 'swap') this.store = new Uint32Array(16);
        if (this.kind === 'nested') this.holder.buf = new Uint32Array(16); // swapped one level down
        this.inner.clear();
        if (this.kind === 'partial' && this.clears === 2) this.inner.add(5); // one key survives the 2nd clear
        if (this.kind === 'drift') this.extra = 8 * this.clears; // bytes drift up with every clear
    }
}
function filledWrap(kind, U = 2 ** 16, n = 500) {
    const w = new Wrap(kind, U);
    const keys = seedKeys(U, n, 7);
    for (let i = 0; i < keys.length; i++) w.add(keys[i]);
    w.full = keys.length;
    return { w, keys, n: keys.length };
}

// ================================ R0: model binding ===========================================
test('R0: DEMOTE_SMALL literal 32 mirrors the engine source; models hit the plan literals', () => {
    const src = readFileSync(new URL('../LogLogN.js', import.meta.url), 'utf8');
    const m = /^const DEMOTE_SMALL = (\d+);$/m.exec(src);
    assert.ok(m, 'LogLogN.js declares const DEMOTE_SMALL');
    assert.equal(DEMOTE_SMALL, Number(m[1]));
    assert.deepEqual([...SUBJECTS], MEMBERS);
    for (const k of MEMBERS) assert.equal(model(k, QU, QN), ANCHOR[k], k + ' model vs plan literal');
    // hand arithmetic for Roaring (U 2^20, n 2^14): C 16, maxSmall 16, maxLarge 16:
    // 8460 + 176 + 2080 + 8522 * 17 + 32 = 155,622
    assert.equal(8460 + 176 + 2080 + 8522 * 17 + 32, 155622);
});

// ================================ C1 ==========================================================
test('C1: all 40 quick points equal the closed form', () => {
    let points = 0;
    for (const m of MEMBERS) {
        const c = cellOf(m);
        assert.equal(c.member, m);
        assert.equal(c.quick, true);
        assert.deepEqual(gridMismatches(c, m, QU, QN), [], m);
        points += c.vsU.length + c.vsN.length;
    }
    assert.equal(points, 40);
});

test('C1: anchor literals, peakBackingBytes, bytesPerLive, bytesPerSlot, density', () => {
    for (const m of MEMBERS) {
        const c = cellOf(m);
        const lit = ANCHOR[m];
        assert.equal(c.universe, QU);
        assert.equal(c.n, QN);
        assert.equal(c.vsU.find((p) => p.universe === QU).bytes, lit, m + ' vsU anchor');
        assert.equal(c.vsN.find((p) => p.n === QN).bytes, lit, m + ' vsN anchor');
        assert.equal(c.peakBackingBytes, lit, m + ' peak');
        assert.ok(approx(c.bytesPerLive, lit / 16384), m + ' bytesPerLive');
        assert.ok(approx(c.bytesPerSlot, lit / 2 ** 20), m + ' bytesPerSlot');
        assert.equal(c.vsU.find((p) => p.universe === QU).density, 16384 / 1048576);
        assert.ok(c.vsN.every((p) => p.density === p.n / QU));
    }
});

test('C1: pointBytes at extra (U, n) points equals the model', () => {
    const extra = [[2 ** 18, 2 ** 12], [2 ** 22, 2 ** 10], [2 ** 16, 2 ** 8], [2 ** 20, 2 ** 15]];
    for (const m of MEMBERS) {
        for (const [U, n] of extra) assert.equal(pointBytes(m, U, n), model(m, U, n), m + ' ' + U + ' ' + n);
    }
});

test('C1 controls: repAtC as the YFT model and a byteLength + 4 wrapper both mismatch', () => {
    const yft = cellOf('YFastTrie');
    const asRep = (m, U, n) => (m === 'YFastTrie' ? repAtC(U, n) : model(m, U, n));
    assert.notDeepEqual(gridMismatches(yft, 'YFastTrie', QU, QN, asRep), []);
    for (const m of MEMBERS) {
        const c = cellOf(m);
        const plus4 = { ...c, vsU: c.vsU.map((p) => ({ ...p, bytes: p.bytes + 4 })), vsN: c.vsN.map((p) => ({ ...p, bytes: p.bytes + 4 })) };
        assert.notDeepEqual(gridMismatches(plus4, m, QU, QN), [], m + ' +4');
    }
});

// ================================ C2 ==========================================================
test('C2: growth class (SB / vEB vsN one value, vsU rises; XFT / YFT vsN rises; Roaring vsN never falls)', () => {
    for (const m of ['StratifiedBitset', 'vEBTree']) {
        const c = cellOf(m);
        assert.equal(c.vsN.length, 5);
        assert.ok(constant(series(c, 'vsN')), m + ' vsN constant');
        assert.ok(rises(series(c, 'vsU')), m + ' vsU rises');
    }
    for (const m of ['XFastTrie', 'YFastTrie']) assert.ok(rises(series(cellOf(m), 'vsN')), m + ' vsN rises');
    assert.ok(neverFalls(series(cellOf('RoaringSet'), 'vsN')));
});

test('C2 controls: sbSized as YFT fails "rises"; YFT series is neither constant nor rising over U', () => {
    assert.equal(rises(VSN.map((n) => sbSized(QU, n))), false);
    assert.equal(constant(VSN.map((n) => yftBytes(QU, n))), false);
    // YFT bytes at n 2^14 fall from U 2^16 (662,231) to 2^20 (603,749): not strictly rising over U
    assert.equal(rises(VSU.map((U) => yftBytes(U, QN))), false);
    // Roaring is not constant over n (78,906 at 2^8 vs 155,622 at 2^10), so "never falls" is not vacuous
    assert.equal(constant(VSN.map((n) => roaringBytes(QU, n))), false);
    assert.equal(neverFalls([5, 4]), false);
});

// ================================ C3 ==========================================================
const WIN_N = ['YFastTrie', 'YFastTrie', 'vEBTree', 'vEBTree', 'vEBTree'];
const WIN_U = ['vEBTree', 'vEBTree', 'YFastTrie'];

test('C3: smallestAt over the five real cells === the expected winners and the argmin of the models', () => {
    assert.deepEqual(winnersN(MODELS), WIN_N);
    assert.deepEqual(VSU.map((U) => argminAt(U, QN)), WIN_U);
    const s = smallestAt(allCells());
    assert.deepEqual(s.vsN.map((p) => p.member), WIN_N);
    assert.deepEqual(s.vsU.map((p) => p.member), WIN_U);
    s.vsN.forEach((p, i) => {
        assert.equal(p.universe, QU);
        assert.equal(p.n, VSN[i]);
        assert.equal(p.density, VSN[i] / QU);
        assert.equal(p.bytes, model(WIN_N[i], QU, VSN[i]));
    });
    s.vsU.forEach((p, i) => {
        assert.equal(p.universe, VSU[i]);
        assert.equal(p.n, QN);
        assert.equal(p.bytes, model(WIN_U[i], VSU[i], QN));
    });
    assert.equal(s.vsN[3].member, 'vEBTree'); // n 2^14: vEB 131,604 < SB 135,300
});

test('C3: ranges (winning vsN densities) and the "n/a" string, never 0', () => {
    const r = smallestAt(allCells()).ranges;
    assert.deepEqual(r.YFastTrie, { from: 2 ** -12, to: 2 ** -10 });
    assert.deepEqual(r.vEBTree, { from: 2 ** -8, to: 2 ** -4 });
    for (const m of ['XFastTrie', 'StratifiedBitset', 'RoaringSet']) {
        assert.strictEqual(r[m], 'n/a', m);
        assert.notStrictEqual(r[m], 0);
    }
});

test('C3 control: swapping the SB / vEB models flips the n 2^14 winner', () => {
    const swapped = { ...MODELS, StratifiedBitset: MODELS.vEBTree, vEBTree: MODELS.StratifiedBitset };
    assert.equal(winnersN(swapped)[3], 'StratifiedBitset');
    assert.notDeepEqual(winnersN(swapped), WIN_N);
});

const pt = (universe, n, bytes) => ({ universe, n, density: n / universe, bytes });
const synth = (member, bytesN, bytesU = []) => ({
    member,
    vsN: [10, 100, 500, 900, 950, 960].map((n, i) => pt(1000, n, bytesN[i])),
    vsU: bytesU.map((b, i) => pt([100, 200][i], 10, b)),
});

test('C3 door: smallestAt on synthetic cells (min, ties, all-n/a point, n/a is not 0, ranges)', () => {
    const A = synth('StratifiedBitset', [300, 50, 700, 'n/a', 800, 'n/a'], [5, 9]);
    const B = synth('XFastTrie', [200, 60, 700, 'n/a', 90, 500], [7, 3]);
    const D = synth('YFastTrie', [999, 999, 999, 'n/a', 999, 700], [8, 8]);
    const C = synth('vEBTree', [400, 55, 650, 'n/a', 500, 600], [9, 9]);
    const s = smallestAt([D, B, C, A]); // argument order is not SUBJECTS order
    assert.deepEqual(s.vsN.map((p) => [p.member, p.bytes]), [
        ['XFastTrie', 200], ['StratifiedBitset', 50], ['vEBTree', 650], ['n/a', 'n/a'], ['XFastTrie', 90], ['XFastTrie', 500],
    ]);
    assert.deepEqual(s.vsN[0], { universe: 1000, n: 10, density: 10 / 1000, member: 'XFastTrie', bytes: 200 });
    assert.deepEqual(s.vsU.map((p) => [p.universe, p.n, p.member, p.bytes]), [[100, 10, 'StratifiedBitset', 5], [200, 10, 'XFastTrie', 3]]);
    assert.deepEqual(s.ranges, {
        StratifiedBitset: { from: 100 / 1000, to: 100 / 1000 },
        XFastTrie: { from: 10 / 1000, to: 960 / 1000 },
        vEBTree: { from: 500 / 1000, to: 500 / 1000 },
        YFastTrie: 'n/a',
    });
    assert.notStrictEqual(s.ranges.YFastTrie, 0);
    // ties: the earlier in SUBJECTS wins, whatever the argument order
    const t1 = smallestAt([synth('vEBTree', [100, 100, 100, 100, 100, 100]), synth('YFastTrie', [100, 100, 100, 100, 100, 100]),
        synth('XFastTrie', [100, 100, 100, 100, 100, 100]), synth('StratifiedBitset', [100, 100, 100, 100, 100, 100])]);
    assert.ok(t1.vsN.every((p) => p.member === 'StratifiedBitset' && p.bytes === 100));
    const t2 = smallestAt([synth('vEBTree', [90, 90, 90, 90, 90, 90]), synth('XFastTrie', [90, 90, 90, 90, 90, 90]),
        synth('StratifiedBitset', [100, 100, 100, 100, 100, 100])]);
    assert.ok(t2.vsN.every((p) => p.member === 'XFastTrie' && p.bytes === 90));
    // only the cells given compete
    const only = smallestAt([A, B]);
    assert.ok(only.vsN.every((p) => p.member !== 'vEBTree' && p.member !== 'YFastTrie'));
});

// ================================ C4 ==========================================================
test('C4: cell.stability on each real member', () => {
    for (const m of MEMBERS) {
        const c = cellOf(m);
        const s = c.stability;
        assert.equal(s.queries, 100000, m);
        assert.equal(s.cycles, 64, m);
        assert.equal(s.growthBytes, 0, m);
        assert.equal(s.buffersReplaced, 0, m);
        assert.equal(s.sizeAfterClear, 0, m);
        assert.equal(s.sizeAfterRefill, 16384, m);
        assert.equal(s.highWaterBytes, ANCHOR[m], m);
        assert.equal(s.highWaterBytes, c.peakBackingBytes, m);
        assert.equal(s.bytesAfterClear, c.peakBackingBytes, m);
    }
});

test('C4: loadFactorCurve 0.25 / 0.5 / 0.75 / 1.0 and sparseTax === 4', () => {
    for (const m of MEMBERS) {
        const c = cellOf(m);
        assert.deepEqual(c.loadFactorCurve.map((p) => p.loadFactor), [0.25, 0.5, 0.75, 1.0], m);
        for (const p of c.loadFactorCurve) {
            assert.equal(p.live, Math.round(16384 * p.loadFactor), m);
            assert.ok(approx(p.bytesPerLive, ANCHOR[m] / p.live), m + ' lf ' + p.loadFactor);
        }
        assert.equal(sparseTax(c.loadFactorCurve), 4, m);
    }
});

test('C4: the quick sweep constructs < 64 MiB (model sum, census 40,978,007 B)', () => {
    let sum = 0;
    for (const m of MEMBERS) {
        for (const U of VSU) sum += model(m, U, QN);
        for (const n of VSN) sum += model(m, QU, n);
    }
    assert.equal(sum, 40978007);
    assert.ok(sum < 64 * 2 ** 20);
    // and the bytes the five real quick cells REPORT sum to the same literal
    let reported = 0;
    for (const m of MEMBERS) for (const p of cellOf(m).vsU.concat(cellOf(m).vsN)) reported += p.bytes;
    assert.equal(reported, 40978007);
});

test('C4 door: stability on a real object (counts, spy on queries and clears, defaults, filled on exit)', () => {
    const { w, keys, n } = filledWrap('ok');
    const s = stability(w, keys, { queries: 1000, cycles: 3, seed: 5 });
    assert.equal(s.queries, 1000);
    assert.equal(s.cycles, 3);
    assert.equal(s.highWaterBytes, sbBytes(2 ** 16));
    assert.equal(s.bytesAfterClear, sbBytes(2 ** 16));
    assert.equal(s.sizeAfterClear, 0);
    assert.equal(s.sizeAfterRefill, n);
    assert.equal(s.growthBytes, 0);
    assert.equal(s.buffersReplaced, 0);
    assert.equal(w.succ, 1000, 'exactly `queries` successor calls');
    assert.equal(w.clears, 3, 'exactly `cycles` clear() calls');
    assert.equal(w.size, n, 'filled on exit');
    for (let i = 0; i < keys.length; i++) assert.ok(w.has(keys[i]));
    const d = filledWrap('ok', 2 ** 16, 100);
    const sd = stability(d.w, d.keys);
    assert.equal(sd.queries, 100000);
    assert.equal(sd.cycles, 64);
    assert.equal(d.w.succ, 100000);
    assert.equal(d.w.clears, 64);
});

test('C4 controls: growing / buffer-swapping / no-op-clear wrappers each move exactly their own field', () => {
    const o = { queries: 500, cycles: 4, seed: 3 };
    const grow = filledWrap('grow');
    const g = stability(grow.w, grow.keys, o);
    assert.ok(g.growthBytes > 0 && g.highWaterBytes > sbBytes(2 ** 16), 'grow');
    assert.equal(g.buffersReplaced, 0);
    assert.equal(g.sizeAfterClear, 0);
    const swap = filledWrap('swap');
    const sw = stability(swap.w, swap.keys, o);
    assert.ok(sw.buffersReplaced > 0, 'swap');
    assert.equal(sw.growthBytes, 0);
    assert.equal(sw.sizeAfterClear, 0);
    const noop = filledWrap('noop');
    const np = stability(noop.w, noop.keys, o);
    assert.ok(np.sizeAfterClear > 0, 'noop clear');
    assert.equal(np.growthBytes, 0);
    assert.equal(np.buffersReplaced, 0);
});

test('C4 door: stability reads the LARGEST size after a clear, the SMALLEST after a refill, the LAST bytes after a clear, every phase for the high water', () => {
    const o = { queries: 100, cycles: 4, seed: 3 };
    const part = filledWrap('partial');
    assert.equal(stability(part.w, part.keys, o).sizeAfterClear, 1, 'largest size after a clear');
    const lossy = filledWrap('lossy');
    assert.equal(stability(lossy.w, lossy.keys, o).sizeAfterRefill, lossy.n - 1, 'smallest size after a refill');
    const drift = filledWrap('drift');
    const d = stability(drift.w, drift.keys, o);
    assert.equal(d.bytesAfterClear, sbBytes(2 ** 16) + 8 * 4, 'bytes after the LAST clear');
    assert.equal(d.highWaterBytes, sbBytes(2 ** 16) + 8 * 4);
    const spike = filledWrap('spike');
    const sp = stability(spike.w, spike.keys, o);
    assert.equal(sp.highWaterBytes, sbBytes(2 ** 16) + 100, 'a spike only in the delete phase is the high water');
    assert.equal(sp.growthBytes, 100);
});

// ================================ C5 ==========================================================
const isNA = (v) => { assert.strictEqual(v, 'n/a'); assert.notStrictEqual(v, 0); };

test('C5: pointBytes returns the string n/a (never 0) and allocates nothing', () => {
    isNA(pointBytes('XFastTrie', 2 ** 16, 2 ** 17));
    isNA(pointBytes('YFastTrie', 2 ** 16, 2 ** 17));
    isNA(pointBytes('XFastTrie', 2 ** 26, 2 ** 24 + 1)); // n above min(U, 2^24)
    isNA(pointBytes('YFastTrie', 2 ** 26, 2 ** 24 + 1));
    for (const m of MEMBERS) {
        isNA(pointBytes(m, 2 ** 33, QN)); // above every universe cap
        isNA(pointBytes(m, 2 ** 32 + 1, QN));
    }
    // a supported neighbour still reads a number (the n/a is not a blanket)
    assert.equal(pointBytes('XFastTrie', 2 ** 16, 2 ** 16), xftBytes(2 ** 16, 2 ** 16));
    assert.throws(() => pointBytes('Nope', 2 ** 16, 8), /unhandled member/);
});

test('C5: foilBytes (native Set, plain Array field, shared buffer counted once, real members)', () => {
    isNA(foilBytes(new Set([1, 2, 3])));
    isNA(foilBytes({ a: new Uint32Array(4), b: [1, 2] }));
    isNA(foilBytes(new Map())); // top-level containers are unverified stores too
    isNA(foilBytes([1, 2]));
    isNA(foilBytes(new WeakSet()));
    const buf = new ArrayBuffer(64);
    assert.equal(foilBytes({ a: new Uint8Array(buf), b: new Uint32Array(buf) }), 64);
    assert.equal(foilBytes({ a: new Uint8Array(buf), b: new Uint32Array(buf, 0, 4), c: new Uint16Array(16) }), 96);
    // every own buffer counts (the level words plus small index arrays), so >= the word closed form, within 1 KiB
    const fsb = foilBytes(new StratifiedBitset(QU));
    assert.ok(fsb >= sbBytes(QU) && fsb < sbBytes(QU) + 1024, 'SB foil ' + fsb);
    const sg = makeBaseline('Scapegoat', { seed: 1, universe: 2 ** 16, n: 1000, quick: true });
    const fb = foilBytes(sg.obj);
    assert.equal(typeof fb, 'number');
    assert.ok(fb > 0);
});

test('C5: cell.baselines (Scapegoat primary + SortedArray strong; Set counter n/a on StratifiedBitset only)', () => {
    for (const m of MEMBERS) {
        const b = cellOf(m).baselines;
        const by = (name) => b.filter((x) => x.name === name);
        assert.equal(by('Scapegoat').length, 1, m);
        assert.equal(by('SortedArray').length, 1, m);
        assert.equal(by('Scapegoat')[0].role, 'primary');
        assert.equal(by('SortedArray')[0].role, 'strong');
        for (const f of ['Scapegoat', 'SortedArray']) {
            const v = by(f)[0].bytes;
            assert.equal(typeof v, 'number', m + ' ' + f);
            // census.txt (b) foils: Scapegoat 40 n + 40 B (40,040 at n 1000), SortedArray 16 n B (16,000 at n 1000)
            assert.equal(v, f === 'Scapegoat' ? 40 * QN + 40 : 16 * QN, m + ' ' + f);
        }
        if (m === 'StratifiedBitset') {
            assert.equal(b.length, 3);
            assert.deepEqual(by('Set'), [{ name: 'Set', role: 'counter', bytes: 'n/a' }]);
        } else {
            assert.equal(b.length, 2, m);
            assert.equal(by('Set').length, 0, m);
        }
    }
});

test('C5: unknown member throws; unknown opts key throws', () => {
    assert.throws(() => memoryCell('Nope', { quick: true }), /unhandled member/);
    assert.throws(() => memoryCell('StratifiedBitset', { quick: true, bogus: 1 }), Error);
});

// ================================ doors: memoryCell overrides, summary, panel ===========================
test('door: memoryCell opts.universe / opts.n override the anchor (grid follows it)', () => {
    const U = 2 ** 16;
    const n = 2 ** 10;
    for (const m of ['StratifiedBitset', 'RoaringSet']) {
        const c = memoryCell(m, { quick: true, universe: U, n });
        assert.equal(c.universe, U);
        assert.equal(c.n, n);
        assert.equal(c.quick, true);
        assert.deepEqual(gridMismatches(c, m, U, n), [], m);
        assert.equal(c.peakBackingBytes, model(m, U, n), m);
        assert.ok(approx(c.bytesPerLive, model(m, U, n) / n));
        assert.ok(approx(c.bytesPerSlot, model(m, U, n) / U));
        assert.equal(c.stability.sizeAfterRefill, n);
        assert.deepEqual(c.loadFactorCurve.map((p) => p.live), [256, 512, 768, 1024]);
        assert.equal(sparseTax(c.loadFactorCurve), 4);
    }
});

test('door: memoryCell _check holds peak, bytesPerLive and every numeric vs bytes, all finite > 0', () => {
    for (const m of MEMBERS) {
        const c = cellOf(m);
        assert.ok(Array.isArray(c._check), m);
        assert.equal(c._check.length, 2 + 8, m);
        assert.ok(c._check.every((v) => Number.isFinite(v) && v > 0), m);
        // peak, bytes/live, then the 3 vsU and 5 vsN model bytes in grid order
        assert.deepEqual(c._check, [ANCHOR[m], ANCHOR[m] / 16384].concat(VSU.map((U) => model(m, U, QN)), VSN.map((n) => model(m, QU, n))), m);
    }
});

const textOf = (lines) => lines.join('\n');
const figure = (v) => new RegExp(String(v) + '|' + String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ','));

test('door: memorySummary (no NaN / undefined, every member, vEBTree is the anchor winner, never SB smallest)', () => {
    const lines = memorySummary(allCells());
    assert.ok(Array.isArray(lines) && lines.length >= 5 && lines.every((l) => typeof l === 'string'));
    const text = textOf(lines);
    assert.ok(!/NaN|undefined/.test(text));
    for (const m of MEMBERS) {
        assert.ok(lines.some((l) => l.includes(m) && /\btax\b[^;]*\b4x?\b/i.test(l)), m + ' carries its sparse tax 4');
        const own = lines.filter((l) => l.includes(m));
        assert.ok(own.length > 0, m + ' named');
        assert.ok(own.some((l) => figure(ANCHOR[m]).test(l)), m + ' anchor bytes in its line');
    }
    const winLines = lines.filter((l) => /fewest|smallest|winner/i.test(l));
    assert.ok(winLines.length > 0, 'a winner line exists');
    assert.ok(winLines.some((l) => l.includes('vEBTree')));
    assert.ok(!lines.some((l) => /StratifiedBitset[^,:]*(fewest|smallest)|(fewest|smallest)[^:]*:\s*StratifiedBitset/i.test(l)), 'SB never claimed smallest');
    // an n/a point must not leak NaN / undefined either
    const clone = structuredClone(cellOf('XFastTrie'));
    clone.vsN[1].bytes = 'n/a';
    const l2 = textOf(memorySummary(MEMBERS.map((m) => (m === 'XFastTrie' ? clone : cellOf(m)))));
    assert.ok(!/NaN|undefined/.test(l2));
});

function runPanel(cells) {
    const specs = [];
    const renderSvg = (spec) => { specs.push(spec); return '<svg data-stub="1"></svg>'; };
    const payload = { subjects: MEMBERS, results: {} };
    MEMBERS.forEach((m, i) => { payload.results[m + '/D3'] = cells[i]; });
    const html = memoryPanel(payload, renderSvg);
    return { html, specs };
}
const count = (s, sub) => s.split(sub).length - 1;

test('door: memoryPanel (two line charts of pre-logged numeric points, every member, table, winners, baselines)', () => {
    const { html, specs } = runPanel(allCells());
    assert.equal(typeof html, 'string');
    assert.ok(!/NaN|undefined/.test(html));
    assert.equal(specs.length, 2);
    assert.equal(count(html, 'data-stub="1"'), 2, 'the stub svg is embedded');
    specs.forEach((sp, ci) => {
        assert.equal(sp.type, 'line');
        assert.deepEqual(sp.series.map((s) => s.name), MEMBERS);
        for (const s of sp.series) {
            assert.equal(s.points.length, ci === 0 ? 3 : 5);
            assert.ok(s.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
        }
    });
    // AD-19: chart 0 = {x: U, y: log2 bytes}, chart 1 = {x: U / n, y: log2 bytes}
    MEMBERS.forEach((m, i) => {
        specs[0].series[i].points.forEach((p, k) => {
            assert.ok(approx(p.x, VSU[k]), m + ' x0');
            assert.ok(approx(p.y, Math.log2(model(m, VSU[k], QN))), m + ' y0');
        });
        specs[1].series[i].points.forEach((p, k) => {
            assert.ok(approx(p.x, QU / VSN[k]), m + ' x1');
            assert.ok(approx(p.y, Math.log2(model(m, QU, VSN[k]))), m + ' y1');
        });
    });
    for (const m of MEMBERS) assert.ok(html.includes(m), m);
    for (const f of ['Scapegoat', 'SortedArray', 'Set']) assert.ok(html.includes(f), f);
    assert.ok(html.includes('vEBTree') && html.includes('YFastTrie'));
});

test('door: memoryPanel never draws an n/a point as a mark; the table prints it as text (control: clean payload)', () => {
    const clean = runPanel(allCells());
    const cells = allCells().map((c) => structuredClone(c));
    cells[1].vsN[1].bytes = 'n/a'; // XFastTrie, n 2^10
    cells[1].vsU[0].bytes = 'n/a'; // XFastTrie, U 2^16
    const dirty = runPanel(cells);
    for (const sp of dirty.specs) {
        for (const s of sp.series) {
            assert.ok(s.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && p.y !== 0), s.name);
        }
    }
    assert.equal(dirty.specs[0].series[1].points.length, 2);
    assert.equal(dirty.specs[1].series[1].points.length, 4);
    assert.equal(clean.specs[0].series[1].points.length, 3, 'control: the clean payload keeps all points');
    assert.ok(count(dirty.html, 'n/a') >= count(clean.html, 'n/a') + 2, 'n/a rendered as text');
    assert.ok(!/NaN|undefined/.test(dirty.html));
});

// ================================ C-B2 fix round: full mode, stability doors, values, output text ==========
const FULL_U = [16, 18, 20, 22, 24, 26, 28, 30].map((k) => 2 ** k);
const FULL_N = [8, 10, 12, 14, 16, 18, 20].map((k) => 2 ** k);
const p2 = (x) => '2^' + Math.log2(x);

test('door: memoryCell WITHOUT opts runs the full grid (quick false, vsU 2^16..2^28 + 2^30, vsN at U 2^24)', () => {
    for (const m of ['RoaringSet', 'YFastTrie']) {
        const c = memoryCell(m);
        assert.equal(c.quick, false, m);
        assert.equal(c.universe, QU);
        assert.equal(c.n, QN);
        assert.deepEqual(gridMismatches(c, m, 2 ** 24, QN, model, FULL_U, FULL_N), [], m);
        assert.equal(c.vsU.length, 8);
        assert.equal(c.vsN.length, 7);
        assert.equal(c._check.length, 2 + 15, m);
        assert.equal(c.peakBackingBytes, ANCHOR[m], m);
    }
});

test('door: foilBytes of a constructed member = every own buffer (model + the off-store arrays)', () => {
    // SB: `_off` Int32Array(levels + 1) = 5 words = 20 B at U 2^20, outside `get byteLength` (LogLogN.js:142, :164).
    // vEB: `_g` 132 B + `_p` Int32Array(8) 32 B = 164 B, outside byteLength (LogLogN.js:1476).
    const extra = { StratifiedBitset: 20, vEBTree: 164, XFastTrie: 0, YFastTrie: 0, RoaringSet: 0 };
    for (const m of MEMBERS) assert.equal(foilBytes(construct(m, QU, QN)), model(m, QU, QN) + extra[m], m);
});

test('door: an n/a vsN point stays in the cell grid (XFT at U 2^12: n 2^14 and 2^16 exceed U)', () => {
    const c = memoryCell('XFastTrie', { quick: true, universe: 2 ** 12, n: 2 ** 10 });
    assert.equal(c.vsN.length, 5);
    VSN.slice(0, 3).forEach((n, i) => assert.equal(c.vsN[i].bytes, xftBytes(2 ** 12, n)));
    assert.strictEqual(c.vsN[3].bytes, 'n/a');
    assert.strictEqual(c.vsN[4].bytes, 'n/a');
    VSU.forEach((U, i) => assert.equal(c.vsU[i].bytes, xftBytes(U, 2 ** 10)));
    assert.deepEqual(c._check, [xftBytes(2 ** 12, 2 ** 10), xftBytes(2 ** 12, 2 ** 10) / 2 ** 10].concat(VSU.map((U) => xftBytes(U, 2 ** 10)), VSN.slice(0, 3).map((n) => xftBytes(2 ** 12, n))));
});

test('C4 door: stability deletes 7/8, queries are a seeded sequence, bad input throws, cycles 0 reads n/a', () => {
    const a = filledWrap('ok');
    stability(a.w, a.keys, { queries: 2000, cycles: 1, seed: 5 });
    assert.equal(a.w.deletes, Math.floor(a.n * 7 / 8));
    assert.equal(a.w.args.length, 2000);
    // 2000 draws over 500 keys: about 430 distinct keys plus ~1000 distinct midpoints; floor 600
    assert.ok(new Set(a.w.args).size >= 600, 'distinct successor arguments');
    assert.ok(a.w.args.every((x) => Number.isInteger(x) && x >= 0 && x < 2 ** 16));
    const run = (seed) => { const x = filledWrap('ok'); stability(x.w, x.keys, { queries: 2000, cycles: 1, seed }); return x.w.args; };
    assert.deepEqual(run(5), a.w.args, 'same seed, same sequence');
    assert.notDeepEqual(run(6), a.w.args, 'another seed, another sequence');
    for (const bad of [-1, 1.5, NaN, '5']) {
        for (const field of ['queries', 'cycles']) {
            const x = filledWrap('ok');
            assert.throws(() => stability(x.w, x.keys, { [field]: bad }), Error, field + ' ' + String(bad));
        }
    }
    const b = filledWrap('ok');
    assert.throws(() => stability(b.w, b.keys, { bogus: 1 }), Error);
    assert.throws(() => stability(b.w, b.keys.subarray(0, b.n - 1), { queries: 10, cycles: 1 }), Error, 'size mismatch at entry');
    const z = filledWrap('ok');
    const s0 = stability(z.w, z.keys, { queries: 10, cycles: 0 });
    assert.strictEqual(s0.bytesAfterClear, 'n/a');
    assert.strictEqual(s0.sizeAfterClear, 'n/a');
    assert.equal(s0.cycles, 0);
    assert.equal(z.w.clears, 0);
});

test('C4 controls: nested swap, swap in the delete phase, full-after-clear spike, dropped refill key', () => {
    const o = { queries: 100, cycles: 3, seed: 3 };
    const nested = filledWrap('nested');
    assert.ok(stability(nested.w, nested.keys, o).buffersReplaced > 0, 'a buffer swapped one level down');
    const swapdel = filledWrap('swapdel');
    assert.ok(stability(swapdel.w, swapdel.keys, o).buffersReplaced > 0, 'a buffer swapped in the delete phase');
    const fs = filledWrap('fullspike');
    const f = stability(fs.w, fs.keys, o);
    assert.equal(f.highWaterBytes, sbBytes(2 ** 16) + 100, 'the cycle refill read is part of the high water');
    assert.equal(f.growthBytes, 100);
    const dd = filledWrap('dropdel');
    assert.equal(stability(dd.w, dd.keys, o).sizeAfterRefill, dd.n - 1, 'the delete-phase refill is read');
});

test('door: smallestAt throws on bytes 0 / NaN / undefined / negative', () => {
    for (const bad of [0, NaN, undefined, -5]) {
        assert.throws(() => smallestAt([synth('StratifiedBitset', [bad, 50, 50, 50, 50, 50], [5, 9])]), Error, 'vsN ' + String(bad));
        assert.throws(() => smallestAt([synth('StratifiedBitset', [50, 50, 50, 50, 50, 50], [bad, 9])]), Error, 'vsU ' + String(bad));
    }
});

// ---- exact output text, built from the test-owned models and literals ----------------------------
function classify(a) {
    let up = 0; let down = 0; let flat = 0;
    for (let i = 1; i < a.length; i++) { if (a[i] > a[i - 1]) up++; else if (a[i] < a[i - 1]) down++; else flat++; }
    if (up === 0 && down === 0) return 'one value';
    if (down === 0) return flat === 0 ? 'strictly rises' : 'never falls';
    if (up === 0) return flat === 0 ? 'strictly falls' : 'never rises';
    return 'not monotone';
}

test('door: memorySummary values (B/live, B/slot, tax exactly 4x, growth words, 5 + 3 winner lines, ranges)', () => {
    const lines = memorySummary(allCells());
    for (const m of MEMBERS) {
        const line = lines.find((l) => l.startsWith('D3 ' + m + ':'));
        assert.ok(line, m);
        const lit = ANCHOR[m];
        assert.ok(line.includes(String(lit) + ' B at U 2^20, n 2^14'), m + ' peak');
        const bpl = Number(/([\d.]+) B\/live/.exec(line)[1]);
        const bps = Number(/([\d.]+) B\/slot/.exec(line)[1]);
        assert.ok(Math.abs(bpl - lit / 16384) <= 0.005 * (lit / 16384), m + ' B/live ' + bpl);
        assert.ok(Math.abs(bps - lit / 2 ** 20) <= 0.005 * (lit / 2 ** 20), m + ' B/slot ' + bps);
        assert.equal(Number(/sparse tax ([\d.]+)x/.exec(line)[1]), 4, m + ' tax');
        const cu = classify(VSU.map((U) => model(m, U, QN)));
        const cn = classify(VSN.map((n) => model(m, QU, n)));
        assert.ok(line.includes('vs U ' + cu + ' (') && line.includes('vs n ' + cn + ' ('), m + ' growth ' + cu + ' / ' + cn);
    }
    assert.deepEqual(['one value', 'not monotone'], [classify([5, 5, 5]), classify([2, 1, 3])]); // classifier control
    VSN.forEach((n, i) => {
        const want = 'D3 fewest bytes at n/U ' + p2(n / QU) + ' (U 2^20, n ' + p2(n) + '): ' + WIN_N[i] + ' ' + model(WIN_N[i], QU, n) + ' B';
        assert.ok(lines.includes(want), want);
    });
    VSU.forEach((U, i) => {
        const want = 'D3 fewest bytes at U ' + p2(U) + ' (n 2^14): ' + WIN_U[i] + ' ' + model(WIN_U[i], U, QN) + ' B';
        assert.ok(lines.includes(want), want);
    });
    assert.ok(lines.includes('D3 YFastTrie has the fewest bytes for n/U 2^-12..2^-10'));
    assert.ok(lines.includes('D3 vEBTree has the fewest bytes for n/U 2^-8..2^-4'));
    assert.ok(lines.includes('D3 no vs-n point won: StratifiedBitset, XFastTrie, RoaringSet'));
});

const tablesOf = (html) => [...html.matchAll(/<table>(.*?)<\/table>/g)].map((t) =>
    [...t[1].matchAll(/<tr>(.*?)<\/tr>/g)].map((r) => [...r[1].matchAll(/<t[dh]>(.*?)<\/t[dh]>/g)].map((c) => c[1])));

function expectedFoilRows(members) {
    const rows = [];
    for (const m of members) {
        rows.push([m, '2^20', '2^14', 'Scapegoat', 'primary', String(40 * QN + 40)]);
        rows.push([m, '2^20', '2^14', 'SortedArray', 'strong', String(16 * QN)]);
        if (m === 'StratifiedBitset') rows.push([m, '2^20', '2^14', 'Set', 'counter', 'n/a']);
    }
    return rows;
}

test('door: memoryPanel table text (every point, winners, ranges, foils, anchor row, xlabel)', () => {
    const cells = allCells().map((c) => structuredClone(c));
    // a DISTINCT sentinel per stability field of StratifiedBitset: each must reach the html
    Object.assign(cells[0].stability, {
        queries: 111111, cycles: 222, highWaterBytes: 3333331, growthBytes: 4444,
        bytesAfterClear: 5555551, sizeAfterClear: 6666, sizeAfterRefill: 7777, buffersReplaced: 88,
    });
    const { html, specs } = runPanel(cells);
    const t = tablesOf(html);
    assert.equal(t.length, 5);
    const body = (i) => t[i].slice(1);
    assert.deepEqual(body(1), VSU.map((U) => ['vs U', p2(U), p2(QN), p2(QN / U), ...MEMBERS.map((m) => String(model(m, U, QN)))])
        .concat(VSN.map((n) => ['vs n', p2(QU), p2(n), p2(n / QU), ...MEMBERS.map((m) => String(model(m, QU, n)))])));
    assert.deepEqual(body(2), VSU.map((U, i) => ['vs U', p2(U), p2(QN), p2(QN / U), WIN_U[i], String(model(WIN_U[i], U, QN))])
        .concat(VSN.map((n, i) => ['vs n', p2(QU), p2(n), p2(n / QU), WIN_N[i], String(model(WIN_N[i], QU, n))])));
    assert.deepEqual(body(3), MEMBERS.map((m) => (m === 'YFastTrie' ? [m, '2^-12', '2^-10'] : m === 'vEBTree' ? [m, '2^-8', '2^-4'] : [m, 'n/a', 'n/a'])));
    assert.deepEqual(body(4), expectedFoilRows(MEMBERS));
    const sb = body(0)[0];
    assert.deepEqual([sb[0], sb[1], sb[2], sb[3], sb[6]], ['StratifiedBitset', '2^20', '2^14', '135300', '4x']);
    assert.deepEqual(sb.slice(8), ['3333331', '4444', '5555551', '6666', '7777', '88', '111111', '222']);
    assert.deepEqual([sb[4], sb[5], sb[7]], ['8.258', '0.129', '33.032 / 16.516 / 11.011 / 8.258']); // 135300 / 16384, / 2^20, / (4096, 8192, 12288, 16384)
    for (const m of MEMBERS.slice(1)) assert.equal(body(0).find((r) => r[0] === m)[6], '4x', m);
    assert.ok(/U \/ n/.test(specs[1].xlabel) && /right/.test(specs[1].xlabel), 'chart 2 xlabel names U / n and the direction');
    assert.ok(/U/.test(specs[0].xlabel));
});

test('door: memoryPanel with one member missing prints n/a (never 0) and draws 4 series', () => {
    const payload = { subjects: MEMBERS, results: {} };
    MEMBERS.forEach((m) => { if (m !== 'vEBTree') payload.results[m + '/D3'] = cellOf(m); });
    const specs = [];
    const html = memoryPanel(payload, (sp) => { specs.push(sp); return '<svg data-stub="1"></svg>'; });
    for (const sp of specs) assert.deepEqual(sp.series.map((x) => x.name), MEMBERS.filter((m) => m !== 'vEBTree'));
    const t = tablesOf(html);
    const veb = (i) => t[i].slice(1).find((r) => r[0] === 'vEBTree');
    assert.deepEqual(veb(0), ['vEBTree', ...Array(15).fill('n/a')]);
    assert.deepEqual(veb(3), ['vEBTree', 'n/a', 'n/a']);
    assert.deepEqual(veb(4), ['vEBTree', 'n/a', 'n/a', 'n/a', 'n/a', 'n/a']);
    for (const r of t[1].slice(1)) assert.equal(r[4 + MEMBERS.indexOf('vEBTree')], 'n/a');
    for (const i of [0, 3, 4]) assert.ok(!veb(i).includes('0'), 'no bare 0 cell in the vEBTree rows');
    assert.ok(!/NaN|undefined/.test(html));
});
