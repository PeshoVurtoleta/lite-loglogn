/**
 * @zakkster/lite-loglogn -- D1 witness gate (benchmark/Witness.mjs).
 *
 * Repo-only. Written FROM THE SPEC (P/.handoff/PLAN-bench-adopt.md GROUP B
 * ASSERTIONS B1..B7 + addenda AD-17 / AD-20 / AD-21 / AD-22, which win on any
 * disagreement), as an oracle independent of the coder. No expected value is read
 * from Witness.mjs: the least-squares fit, the crossover rows, the strict-successor
 * oracle, the keys hash, the bytes and every printed cell are computed in this
 * file from INJECTED inputs. AXIS_MARGIN is pinned to the literal 0.005.
 *
 * LAW 1: every checker is a function rows(impl) -> failed row names; the real
 * export must give [] and a stub control must name the row that fails.
 * LAW 2: a cell's own fit / crossover recomputed over the cell's own numbers proves
 * arithmetic, not wiring. The wiring is gated by a FAKE CLOCK (an own-property
 * performance.now stub, removed in `finally`) driven through the two seams
 * (`baseline` op wrappers, `onBuild` successor counters): the lane a sample was
 * taken on, the lane order per rep, the median-of-samples, the lane -> slot map,
 * the per-point instance, the bytes and the keys hash are all derived from the
 * injected table, never from the cell.
 *
 * Gated here: fitAxes rows (incl. NaN r2 on duplicate widths), crossover rows
 * (0 / null / negative / Infinity entries are not wins; a bad ns throws), shapeErr
 * (every JSDoc clause, one break each, each with a blind-stub control), the options
 * door (prototype chain, ...), witnessCell in quick AND full AND deep AND
 * LOGLOGN_W32 modes, dropped points, deterministic hashes (exact keysHash over ALL
 * keys), exact counts (_check, onBuild, baseline calls), foil disagreement
 * (non-strict, ring length / type / content, stale answers), witnessSummary and
 * witnessPanel text cell by cell, and ONE --expose-gc child (B6: a new-space
 * ALLOCATION lane ported from test/torture.mjs + a leak lane).
 *
 * Read, not gated: the Scapegoat build cap SCAPEGOAT_N_MAX = 1e6 (a point above
 * it needs n >= 3e6 members: minutes of build time, no cheap seam); the wording
 * of dropped[].reason beyond "non-empty"; the words inside the parentheses of a
 * summary `axis n/a (...)`; timing values (REPORTED, never gated: a verdict that
 * depends on measured medians is compared with my own rule over the cell's own
 * numbers, never with a literal). B6 measures the op Subjects builds (the function
 * Witness hands to Harness.collect), not a wrapper Witness could put around it: an
 * allocation added inside Witness's own timed loop is not seen by this file.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as Witness from '../benchmark/Witness.mjs';
import * as Subjects from '../benchmark/Subjects.mjs';
import { SUBJECTS } from '../benchmark/Matrix.mjs';

const CHILD = process.env.BENCH_WITNESS_CHILD === '1';
if (CHILD && process.env.NODE_TEST_CONTEXT !== undefined) throw new Error('BENCH_WITNESS_CHILD=1 is ambient: refusing to run the gate as its own child');
const T = CHILD ? () => {} : test;
const SEED = 0x02f6e2b1;
const DEFAULT_SEED = 0x9e3779b1;                     // Harness.DEFAULT_SEED, pinned as a literal
const FOILS = ['Scapegoat', 'SortedArray'];

// ---- own reference oracles (LAW 2) ----------------------------------------
function lsq(xs, ys) {
    const n = xs.length;
    let mx = 0, my = 0;
    for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
    mx /= n; my /= n;
    let sxx = 0, sxy = 0, syy = 0;
    for (let i = 0; i < n; i++) {
        sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); syy += (ys[i] - my) ** 2;
    }
    const slope = sxy / sxx, intercept = my - slope * mx;
    let res = 0;
    for (let i = 0; i < n; i++) res += (ys[i] - (intercept + slope * xs[i])) ** 2;
    return { slope, intercept, r2: 1 - res / syy };
}
const fin = (r) => Number.isFinite(r.slope) && Number.isFinite(r.intercept) && Number.isFinite(r.r2);
function refFit(ws, ys) {
    const na = (reason) => ({ axis: 'n/a', loglog: 'n/a', log: 'n/a', reason });
    if (ws.length !== ys.length || ws.length < 3) return na('points');
    if (!ws.every((w) => Number.isFinite(w) && w > 0) || !ys.every(Number.isFinite)) return na('non-finite');
    if (ys.every((y) => y === ys[0])) return na('flat');
    const loglog = lsq(ws.map(Math.log2), ys), log = lsq(ws, ys);
    if (!fin(loglog) || !fin(log)) return na('non-finite');
    const d = loglog.r2 - log.r2;
    const axis = Math.abs(d) < 0.005 ? 'n/a' : d > 0 ? 'log2(w)' : 'w';
    return { axis, loglog, log, reason: axis === 'n/a' ? 'tie' : '' };
}
const isFP = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;
// a win needs two finite numbers > 0 (AD-17 (3)); `loose` = the broken rule used by a control stub
function refCross(ns, m, f, flags = {}) {
    if (ns.length === 0 || m.length !== ns.length || f.length !== ns.length) throw new Error('bad');
    if (!flags.noNsCheck && !ns.every(isFP)) throw new Error('bad ns');
    const ok = flags.loose ? (v) => typeof v === 'number' : isFP;
    const win = ns.map((_, i) => ok(m[i]) && ok(f[i]) && m[i] < f[i]);
    let k = -1;
    for (let i = ns.length - 1; i >= 0 && win[i]; i--) k = i;
    let nonMonotone = false, nonWinAfter = false;      // a win with a non-win after it
    for (let i = ns.length - 1; i >= 0; i--) { if (!win[i]) nonWinAfter = true; else if (nonWinAfter) nonMonotone = true; }
    return { n: k < 0 ? 'n/a' : ns[k], atFirst: k === 0, nonMonotone };
}
function upperBound(sorted, x) {            // first index with sorted[i] > x
    let lo = 0, hi = sorted.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (sorted[mid] > x) hi = mid; else lo = mid + 1; }
    return lo;
}
function lowerBound(sorted, x) {            // first index with sorted[i] >= x
    let lo = 0, hi = sorted.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (sorted[mid] >= x) hi = mid; else lo = mid + 1; }
    return lo;
}
function xorshift(seed) {                   // 32-bit exact, one stream per call
    let s = seed >>> 0 || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s; };
}
function rowRunner() {
    const failed = [];
    const row = (name, fn) => { try { if (!fn()) failed.push(name); } catch { failed.push(name); } };
    return { failed, row };
}
const isNA = (r) => r.axis === 'n/a' && r.loglog === 'n/a' && r.log === 'n/a';
const near = (a, b, tol) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const throwsOf = (fn) => { try { fn(); } catch { return true; } return false; };
// FNV-1a fold of the keys from the documented start value (own copy, not Harness.foldHash)
function refKeysHash(keys) {
    let h = 0x811c9dc5;
    for (let i = 0; i < keys.length; i++) { h = (h ^ (keys[i] | 0)) >>> 0; h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
}
// LOGLOGN_W32 is set / deleted around a call and ALWAYS restored (the fast rows never see an ambient one)
function withW32(value, fn) {
    const had = Object.prototype.hasOwnProperty.call(process.env, 'LOGLOGN_W32');
    const old = process.env.LOGLOGN_W32;
    if (value === undefined) delete process.env.LOGLOGN_W32; else process.env.LOGLOGN_W32 = value;
    try { return fn(); } finally { if (had) process.env.LOGLOGN_W32 = old; else delete process.env.LOGLOGN_W32; }
}

// ---- cell cache: one quick cell per (member, seed, tag) --------------------
const cache = new Map();
function getCell(member, seed = SEED, tag = '') {
    const k = member + '|' + seed + '|' + tag;
    if (!cache.has(k)) cache.set(k, Witness.witnessCell(member, { quick: true, seed }));
    return cache.get(k);
}

// ---- B1: fitAxes ------------------------------------------------------------
const WS = [16, 20, 24, 28, 32];
const LW = WS.map(Math.log2);
// A blend y = (1-t) * 2 log2 w + t * 2 w + 3, bisected on the r2 gap of MY fit.
const blend = (t) => WS.map((w, i) => 3 + (1 - t) * 2 * LW[i] + t * 2 * w);
const gap = (y) => lsq(LW, y).r2 - lsq(WS, y).r2;          // t=0 -> +0.0104, t=1 -> -0.0104
function seriesAtGap(target) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (gap(blend(mid)) > target) lo = mid; else hi = mid; }
    return blend((lo + hi) / 2);
}
const TIE = seriesAtGap(0), INSIDE = seriesAtGap(0.003), OUT_LOG = seriesAtGap(0.007), OUT_W = seriesAtGap(-0.007);

function fitRows(fit) {
    const { failed, row } = rowRunner();
    const yl = WS.map((w) => 3 + 2 * Math.log2(w)), yw = WS.map((w) => 3 + 2 * w);
    row('log-axis', () => fit(WS, yl).axis === 'log2(w)');
    row('log-loglog-r2', () => fit(WS, yl).loglog.r2 >= 1 - 1e-9);
    row('log-log-r2', () => { const r = fit(WS, yl).log.r2; return r >= 0.989 && r <= 0.990; });
    row('log-slope', () => { const r = fit(WS, yl); return near(r.loglog.slope, 2, 1e-9) && near(r.loglog.intercept, 3, 1e-9); });
    row('log-other-fit', () => { const r = fit(WS, yl), e = lsq(WS, yl); return near(r.log.slope, e.slope, 1e-9) && near(r.log.intercept, e.intercept, 1e-9); });
    row('log-reason', () => fit(WS, yl).reason === '');
    row('w-axis', () => fit(WS, yw).axis === 'w');
    row('w-log-r2', () => fit(WS, yw).log.r2 >= 1 - 1e-9);
    row('w-loglog-r2', () => { const r = fit(WS, yw).loglog.r2, e = lsq(LW, yw).r2; return near(r, e, 1e-9) && r > 0.985 && r < 0.995; });
    row('w-slope', () => near(fit(WS, yw).log.slope, 2, 1e-9));
    const naCase = (name, ws, ys, reason) => {
        row(name + '-axis', () => fit(ws, ys).axis === 'n/a');
        row(name + '-fits', () => { const r = fit(ws, ys); return r.loglog === 'n/a' && r.log === 'n/a' && r.loglog !== 0 && r.log !== 0; });
        row(name + '-reason', () => fit(ws, ys).reason === reason);
    };
    naCase('flat', WS, [7, 7, 7, 7, 7], 'flat');
    naCase('two', [16, 20], [1, 2], 'points');
    naCase('nan', WS, [1, 2, NaN, 4, 5], 'non-finite');
    naCase('mismatch', WS, [1, 2, 3, 4], 'points');
    naCase('dup-w', [16, 16, 16, 16], [1, 2, 4, 8], 'non-finite');          // sxx = 0: a NaN r2 must never name an axis
    row('nonpositive-w', () => isNA(fit([0, 8, 16, 32], [1, 2, 3, 4])) && isNA(fit([-4, 8, 16, 32], [1, 2, 3, 4])));
    row('inf-w', () => isNA(fit([8, Infinity, 16, 32], [1, 2, 3, 4])));
    row('three-points-ok', () => fit([16, 32, 64], [11, 13, 15]).axis === 'log2(w)');   // 3 + 2 log2 w
    row('tie-axis', () => fit(WS, TIE).axis === 'n/a');
    row('tie-fits-numeric', () => { const r = fit(WS, TIE); return typeof r.loglog.r2 === 'number' && typeof r.log.r2 === 'number'; });
    row('tie-reason', () => fit(WS, TIE).reason === 'tie');
    row('inside-margin', () => fit(WS, INSIDE).axis === 'n/a');
    row('outside-margin-log', () => fit(WS, OUT_LOG).axis === 'log2(w)');
    row('outside-margin-w', () => fit(WS, OUT_W).axis === 'w');
    return failed;
}
const stubSwapped = (ws, ys) => {
    const r = refFit(ws, ys), flip = { 'log2(w)': 'w', w: 'log2(w)', 'n/a': 'n/a' };
    return { axis: flip[r.axis], loglog: r.log, log: r.loglog, reason: r.reason };
};
const stubConstant = () => ({ axis: 'log2(w)', loglog: { slope: 0, intercept: 0, r2: 1 }, log: { slope: 0, intercept: 0, r2: 1 }, reason: '' });
const stubZeroFit = (ws, ys) => { const r = refFit(ws, ys); return r.axis === 'n/a' && r.loglog === 'n/a' ? { ...r, loglog: 0, log: 0 } : r; };
const stubNoMargin = (ws, ys) => {                 // tie margin ignored
    const r = refFit(ws, ys);
    return r.reason === 'tie' ? { ...r, axis: r.loglog.r2 >= r.log.r2 ? 'log2(w)' : 'w', reason: '' } : r;
};
const stubWideMargin = (ws, ys) => {               // margin 0.01 instead of 0.005
    const r = refFit(ws, ys);
    return r.loglog !== 'n/a' && Math.abs(r.loglog.r2 - r.log.r2) < 0.01 ? { ...r, axis: 'n/a', reason: 'tie' } : r;
};
const stubNoFiniteGuard = (ws, ys) => {            // a NaN r2 names an axis, the fits stay numeric (NaN)
    if (ws.length >= 3 && ws.length === ys.length && ws.every((w) => w === ws[0]) && ys.some((y) => y !== ys[0])) {
        const nanFit = { slope: NaN, intercept: NaN, r2: NaN };
        return { axis: 'w', loglog: nanFit, log: nanFit, reason: '' };
    }
    return refFit(ws, ys);
};

T('doors: AXIS_MARGIN is the literal 0.005', () => { assert.equal(Witness.AXIS_MARGIN, 0.005); });
T('B1 the bisected tie series are what they claim (own fit)', () => {
    assert.ok(Math.abs(gap(TIE)) < 1e-6, 'tie gap ' + gap(TIE));
    assert.ok(Math.abs(gap(INSIDE) - 0.003) < 1e-6);
    assert.ok(Math.abs(gap(OUT_LOG) - 0.007) < 1e-6 && Math.abs(gap(OUT_W) + 0.007) < 1e-6);
    assert.ok(Math.abs(lsq(LW, WS.map((w) => 3 + 2 * Math.log2(w))).r2 - 1) < 1e-12);
    const r2 = lsq(WS, WS.map((w) => 3 + 2 * Math.log2(w))).r2;
    assert.ok(r2 > 0.989 && r2 < 0.990, 'hand-derived 0.98962, got ' + r2);
});
T('B1 fitAxes: every row passes on the real export and on my reference', () => {
    assert.deepEqual(fitRows(Witness.fitAxes), []);
    assert.deepEqual(fitRows(refFit), []);
});
T('B1 controls: each stub is rejected by the named row', () => {
    const sw = fitRows(stubSwapped), co = fitRows(stubConstant), zr = fitRows(stubZeroFit);
    assert.ok(sw.includes('log-axis') && sw.includes('w-axis'), 'swapped: ' + sw);
    assert.ok(co.includes('w-axis') && co.includes('flat-axis') && co.includes('log-slope'), 'constant: ' + co);
    assert.ok(zr.includes('flat-fits') && zr.includes('two-fits') && zr.includes('nan-fits'), 'zero: ' + zr);
    assert.ok(fitRows(stubNoMargin).includes('tie-axis'));
    assert.ok(fitRows(stubWideMargin).includes('outside-margin-log'));
    assert.deepEqual(fitRows(stubNoFiniteGuard), ['dup-w-axis', 'dup-w-fits', 'dup-w-reason']);
});

// ---- B2: crossover ----------------------------------------------------------
const NS = [1e3, 1e4, 1e5, 1e6], M50 = [50, 50, 50, 50];
function crossRows(cross) {
    const { failed, row } = rowRunner();
    const eq = (a, b, c, ns = NS) => { const r = cross(ns, a, b); return r.n === c.n && r.atFirst === c.atFirst && r.nonMonotone === c.nonMonotone; };
    const NONE = { n: 'n/a', atFirst: false, nonMonotone: false };
    row('r1-1e5', () => eq(M50, [20, 40, 60, 80], { n: 1e5, atFirst: false, nonMonotone: false }));
    row('r2-none', () => eq(M50, [10, 20, 30, 40], NONE));
    row('r3-atFirst', () => eq(M50, [60, 70, 80, 90], { n: 1e3, atFirst: true, nonMonotone: false }));
    row('r4-nonMonotone', () => eq(M50, [60, 40, 60, 80], { n: 1e5, atFirst: false, nonMonotone: true }));
    row('r5-last-na', () => eq(M50, [20, 40, 60, 'n/a'], { n: 'n/a', atFirst: false, nonMonotone: true }));
    row('r6-equal-no-win', () => eq(M50, [50, 50, 50, 50], NONE));
    row('r6b-equal-then-win', () => eq(M50, [50, 50, 50, 60], { n: 1e6, atFirst: false, nonMonotone: false }));
    row('r7-member-na', () => eq([50, 50, 'n/a', 50], [60, 60, 60, 60], { n: 1e6, atFirst: false, nonMonotone: true }));
    row('r7b-foil-na', () => eq(M50, [60, 'n/a', 60, 60], { n: 1e5, atFirst: false, nonMonotone: true }));
    row('r8-element-of-ns', () => [[10, 20, 30, 40], [60, 70, 80, 90], [20, 40, 60, 80]].every((f) => {
        const n = cross(NS, M50, f).n; return n === 'n/a' || NS.includes(n);
    }));
    row('r8b-never-zero-null', () => { const n = cross(NS, M50, [10, 20, 30, 40]).n; return n !== 0 && n !== null && n !== undefined; });
    // AD-17 (3): an entry is a finite number > 0 or 'n/a'; anything else is not a win
    row('zero-member-no-win', () => eq([0, 0, 0, 0], [5, 5, 5, 5], NONE));
    row('negative-member-no-win', () => eq([-1, -1, -1, -1], [5, 5, 5, 5], NONE));
    row('null-member-no-win', () => eq([null, null, null, null], [5, 5, 5, 5], NONE));
    row('inf-foil-no-win', () => eq([1, 1, 1, 1], [Infinity, Infinity, Infinity, Infinity], NONE));
    row('zero-before-wins', () => eq([0, 50, 50, 50], [5, 60, 60, 60], { n: 1e4, atFirst: false, nonMonotone: false }));
    row('throws-empty', () => throwsOf(() => cross([], [], [])));
    row('throws-mismatch-foil', () => throwsOf(() => cross(NS, M50, [1, 2, 3])));
    row('throws-mismatch-member', () => throwsOf(() => cross(NS, [1, 2], [1, 2, 3, 4])));
    row('throws-ns-nan', () => throwsOf(() => cross([1e3, NaN, 1e5, 1e6], M50, [60, 60, 60, 60])));
    row('throws-ns-zero', () => throwsOf(() => cross([0, 1e4, 1e5, 1e6], M50, [60, 60, 60, 60])));
    row('throws-ns-inf', () => throwsOf(() => cross([1e3, 1e4, 1e5, Infinity], M50, [60, 60, 60, 60])));
    row('throws-ns-na', () => throwsOf(() => cross([1e3, 'n/a', 1e5, 1e6], M50, [60, 60, 60, 60])));
    return failed;
}
const stubFirstWin = (ns, m, f) => {
    const i = ns.findIndex((_, j) => m[j] < f[j]);
    return { n: i < 0 ? 'n/a' : ns[i], atFirst: i === 0, nonMonotone: false };
};
const stubZero = (ns, m, f) => { const r = refCross(ns, m, f); return { ...r, n: r.n === 'n/a' ? 0 : r.n }; };
const stubLe = (ns, m, f) => refCross(ns, m.map((x) => x - 0.5), f);      // equal counts as a win
const stubNoMono = (ns, m, f) => ({ ...refCross(ns, m, f), nonMonotone: false });
const stubNoFirst = (ns, m, f) => ({ ...refCross(ns, m, f), atFirst: false });
const stubLooseWin = (ns, m, f) => refCross(ns, m, f, { loose: true });
const stubNoNsCheck = (ns, m, f) => refCross(ns, m, f, { noNsCheck: true });

T('B2 crossover: the plan rows + AD-17 fields pass on the real export and my reference', () => {
    assert.deepEqual(crossRows(Witness.crossover), []);
    assert.deepEqual(crossRows(refCross), []);
});
T('B2 controls: first-win, `|| 0`, <=, no-nonMonotone, no-atFirst, loose-win, no-ns-check stubs are rejected', () => {
    assert.ok(crossRows(stubFirstWin).includes('r4-nonMonotone'));
    assert.ok(crossRows(stubZero).includes('r2-none') && crossRows(stubZero).includes('r8b-never-zero-null'));
    assert.ok(crossRows(stubLe).includes('r6-equal-no-win'));
    assert.ok(crossRows(stubNoMono).includes('r4-nonMonotone'));
    assert.ok(crossRows(stubNoFirst).includes('r3-atFirst'));
    const lo = crossRows(stubLooseWin);
    assert.ok(lo.includes('zero-member-no-win') && lo.includes('negative-member-no-win') &&
        lo.includes('inf-foil-no-win') && lo.includes('zero-before-wins'), 'loose: ' + lo);
    assert.deepEqual(crossRows(stubNoNsCheck), ['throws-ns-nan', 'throws-ns-zero', 'throws-ns-inf', 'throws-ns-na']);
});
T('B2 seeded differential vs my reference, with a coverage floor', () => {
    const nextM = xorshift(0xa5a5a5a5), nextF = xorshift(0x1badf00d), nextL = xorshift(0xc0ffee11);   // independent streams
    const cov = { na: 0, first: 0, mono: 0, ks: new Set() };
    for (let c = 0; c < 400; c++) {
        const len = 1 + (nextL() % 7), ns = [], m = [], f = [];
        const val = (r) => { const v = r(); return v % 5 === 0 ? 'n/a' : 1 + (v >>> 8) % 3; };
        for (let i = 0; i < len; i++) { ns.push(10 * (i + 1)); m.push(val(nextM)); f.push(val(nextF)); }
        const want = refCross(ns, m, f), got = Witness.crossover(ns, m, f);
        assert.deepEqual(got, want, JSON.stringify({ ns, m, f }));
        if (want.n === 'n/a') cov.na++; else cov.ks.add(ns.indexOf(want.n));
        if (want.atFirst) cov.first++;
        if (want.nonMonotone) cov.mono++;
    }
    assert.ok(cov.na >= 40 && cov.first >= 5 && cov.mono >= 40 && cov.ks.size >= 4, JSON.stringify([cov.na, cov.first, cov.mono, cov.ks.size]));
});

// ---- synthetic cells: every number injected, nothing timed -------------------
// stamp(member, k, o) -> a complete witness cell whose numbers are all derived from k, so a printed cell
// can be compared with the number that was injected.
function stamp(member, k, o = {}) {
    const W = [12, 16, 20], N = [64, 256, 1024], B = 100 * k;
    const sc = o.sc === undefined ? 256 : o.sc, sa = o.sa === undefined ? 1024 : o.sa;
    const ns = (base) => ({ med: base + 5.625, min: base + 4.5, max: base + 6.75 });
    const u = W.map((w, i) => ({
        w, universe: 2 ** w, n: 256, bytes: 1000 * k + i + 1, ns: ns(B + 10 * i), reps: [B + 10 * i + 4.5, B + 10 * i + 6.75],
        keysHash: 1234567 + i, answerHash: 7654321 + i,
    }));
    const np = N.map((n, i) => ({
        n, universe: 2 ** 20, bytes: 2000 * k + i + 1, ns: ns(B + 20 * i), reps: [B + 20 * i + 4.5, B + 20 * i + 6.75],
        keysHash: 2234567 + i, answerHash: 8654321 + i,
        foils: {
            Scapegoat: { bytes: 3000 * k + i + 1, ns: ns(B + 30 * i) },
            SortedArray: { bytes: 4000 * k + i + 1, ns: ns(B + 40 * i) },
        },
    }));
    const axis = o.axis === undefined ? 'log2(w)' : o.axis;
    const cell = {
        member, seed: SEED, quick: true, deep: false,
        uSweep: {
            n: 256, widths: W.slice(), points: u,
            fit: {
                axis, loglog: { slope: 1.2345, intercept: 2.5, r2: 0.98765 }, log: { slope: 0.0345, intercept: 1.5, r2: 0.91234 },
                reason: o.reason === undefined ? (axis === 'n/a' ? 'tie' : '') : o.reason, repAxes: [axis, axis],
            },
            dropped: [],
        },
        nSweep: {
            universe: 2 ** 20, w: 20, points: np,
            crossover: {
                Scapegoat: { n: sc, atFirst: o.atFirst === true, nonMonotone: false },
                SortedArray: { n: sa, atFirst: false, nonMonotone: false },
            },
            dropped: [],
        },
        _check: [],
    };
    for (const p of u) cell._check.push(p.ns.med, p.bytes);
    for (const p of np) cell._check.push(p.ns.med, p.bytes);
    for (const p of np) cell._check.push(p.foils.Scapegoat.ns.med, p.foils.SortedArray.ns.med);
    return cell;
}

// ---- B3: witnessCell shape ----------------------------------------------------
const finPos = (x) => typeof x === 'number' && Number.isFinite(x) && x > 0;
function cellRows(c, member, seed) {
    const { failed, row } = rowRunner();
    const U = c.uSweep, N = c.nSweep, pts = [...U.points, ...N.points];
    row('identity', () => c.member === member && c.seed === seed && c.quick === true && c.deep === false);
    row('u-widths', () => JSON.stringify(U.widths) === '[12,16,20]' && U.n === 256);
    row('u-points', () => U.points.length === 3 && [12, 16, 20].every((w, i) => U.points[i].w === w &&
        U.points[i].universe === 2 ** w && U.points[i].n === 256));
    row('n-points', () => N.points.length === 3 && [64, 256, 1024].every((n, i) => N.points[i].n === n &&
        N.points[i].universe === 2 ** 20) && N.universe === 2 ** 20 && N.w === 20);
    row('integer-universe', () => pts.every((p) => Number.isInteger(p.universe)));
    row('bytes', () => pts.every((p) => finPos(p.bytes)));
    row('order', () => pts.every((p) => finPos(p.ns.min) && p.ns.min <= p.ns.med && p.ns.med <= p.ns.max));
    row('reps', () => pts.every((p) => p.reps.length === 2 && p.reps.every(finPos) &&
        p.reps.every((r) => r >= p.ns.min && r <= p.ns.max)));
    // med = the median of the reps (R = 2: mean of the two middles); min / max = their extremes
    row('median-of-reps', () => pts.every((p) => near(p.ns.med, (p.reps[0] + p.reps[1]) / 2, 1e-9) &&
        p.ns.min === Math.min(...p.reps) && p.ns.max === Math.max(...p.reps)));
    row('hashes', () => pts.every((p) => Number.isInteger(p.keysHash) && p.keysHash >= 0 && p.keysHash <= 0xffffffff &&
        Number.isInteger(p.answerHash) && p.answerHash >= 0 && p.answerHash <= 0xffffffff));
    row('foils', () => N.points.every((p) => FOILS.every((f) => finPos(p.foils[f].bytes) && finPos(p.foils[f].ns.med) &&
        p.foils[f].ns.min <= p.foils[f].ns.med && p.foils[f].ns.med <= p.foils[f].ns.max)));
    row('crossover-element', () => FOILS.every((f) => { const n = N.crossover[f].n; return n === 'n/a' || [64, 256, 1024].includes(n); }));
    row('dropped', () => Array.isArray(U.dropped) && U.dropped.length === 0 && Array.isArray(N.dropped) && N.dropped.length === 0);
    row('fit-shape', () => ['log2(w)', 'w', 'n/a'].includes(U.fit.axis) && Array.isArray(U.fit.repAxes) && U.fit.repAxes.length === 2);
    // EXACT: 2 numbers per point of both sweeps, then one med per foil entry that is not 'n/a'
    row('check-length', () => {
        const foilMeds = N.points.reduce((s, p) => s + FOILS.filter((f) => p.foils[f] !== 'n/a').length, 0);
        return c._check.length === 2 * (U.points.length + N.points.length) + foilMeds && c._check.length === 18 && c._check.every(finPos);
    });
    row('check-points-in-order', () => pts.every((p, i) => c._check[2 * i] === p.ns.med && c._check[2 * i + 1] === p.bytes));
    row('check-foils-tail', () => {
        const tail = c._check.slice(2 * pts.length).slice().sort((a, b) => a - b);
        const want = N.points.flatMap((p) => FOILS.map((f) => p.foils[f].ns.med)).sort((a, b) => a - b);
        return JSON.stringify(tail) === JSON.stringify(want);
    });
    row('shapeErr-empty', () => Witness.shapeErr(c) === '');
    return failed;
}

T('B3 quick cell x5 members: every shape row (EXACT _check), shapeErr empty', () => {
    for (const m of SUBJECTS) assert.deepEqual(cellRows(getCell(m), m, SEED), [], m);
});
T('B3 row-checker controls: broken clones fail the named row', () => {
    const base = getCell('YFastTrie');
    const mut = (fn) => { const c = structuredClone(base); fn(c); return cellRows(c, 'YFastTrie', SEED); };
    assert.ok(mut((c) => { c.uSweep.points = []; }).includes('u-points'));
    assert.ok(mut((c) => { delete c.nSweep.points[1].bytes; }).includes('bytes'));
    assert.ok(mut((c) => { c.nSweep.points[0].ns.min = c.nSweep.points[0].ns.max * 2; }).includes('order'));
    assert.ok(mut((c) => { c.uSweep.points[2].universe = 1.5; }).includes('integer-universe'));
    assert.ok(mut((c) => { c._check = c._check.slice(0, 17); }).includes('check-length'));
    assert.ok(mut((c) => { c._check = c._check.concat([c._check[0]]); }).includes('check-length'));
    assert.ok(mut((c) => { c._check[0] = c._check[1]; }).includes('check-points-in-order'));
    assert.ok(mut((c) => { c._check[c._check.length - 1] = c._check[0]; }).includes('check-foils-tail'));
    assert.ok(mut((c) => { c.nSweep.points[0].foils.Scapegoat = 'n/a'; }).includes('foils'));
    assert.ok(mut((c) => { c.deep = true; }).includes('identity'));
});

// shapeErr: ONE break per clone, each with a blind-stub control that fails that row alone (LAW 1)
const BREAKS = {
    'crossover-zero': [(c) => { c.nSweep.crossover.Scapegoat.n = 0; }, /crossover|\bn\b/i],
    'crossover-null': [(c) => { c.nSweep.crossover.SortedArray.n = null; }, /crossover|\bn\b/i],
    'crossover-off-grid': [(c) => { c.nSweep.crossover.Scapegoat.n = 99999; }, /crossover|\bn\b/i],
    'u-points-empty': [(c) => { c.uSweep.points = []; }, /points/i],
    'n-points-empty': [(c) => { c.nSweep.points = []; }, /points/i],
    'u-bytes-missing': [(c) => { delete c.uSweep.points[0].bytes; }, /bytes/i],
    'n-bytes-zero': [(c) => { c.nSweep.points[1].bytes = 0; }, /bytes/i],
    'u-universe-fraction': [(c) => { c.uSweep.points[1].universe = 1.5; }, /universe/i],
    'n-universe-fraction': [(c) => { c.nSweep.points[1].universe = 1048576.5; }, /universe/i],
    'u-min-gt-med': [(c) => { c.uSweep.points[0].ns.min = c.uSweep.points[0].ns.med * 2; }, /min|med/i],
    'n-med-gt-max': [(c) => { c.nSweep.points[2].ns.max = c.nSweep.points[2].ns.med / 2; }, /max|med/i],
    'foil-med-gt-max': [(c) => { const f = c.nSweep.points[0].foils.SortedArray.ns; f.max = f.med / 2; }, /max|med/i],
    'keysHash-2^32': [(c) => { c.uSweep.points[0].keysHash = 4294967296; }, /hash/i],
    'keysHash-negative': [(c) => { c.nSweep.points[0].keysHash = -1; }, /hash/i],
    'keysHash-fraction': [(c) => { c.nSweep.points[0].keysHash = 1.5; }, /hash/i],
    'answerHash-string': [(c) => { c.nSweep.points[2].answerHash = '7'; }, /hash/i],
    'fit-nonfinite': [(c) => { c.uSweep.fit.loglog.slope = NaN; }, /fit|loglog|slope/i],
    'check-empty': [(c) => { c._check = []; }, /_check/],
    'check-zero': [(c) => { c._check[3] = 0; }, /_check/],
    'check-nan': [(c) => { c._check[5] = NaN; }, /_check/],
    'seed-bad': [(c) => { c.seed = -1; }, /seed/i],
    'member-empty': [(c) => { c.member = ''; }, /member/i],
};
function shapeRows(impl) {
    const { failed, row } = rowRunner();
    row('base-empty', () => impl(stamp('YFastTrie', 1)) === '');
    for (const [name, [fn, why]] of Object.entries(BREAKS)) {
        row(name, () => {
            const c = stamp('YFastTrie', 1);
            fn(c);
            c.__break = name;                            // ignored by shapeErr, read by the blind stub
            const e = impl(c);
            return typeof e === 'string' && e.length > 0 && why.test(e);
        });
    }
    row('never-throws', () => [null, undefined, 42, 'x', [], {}, { member: 'x' }].every((v) => { const e = impl(v); return typeof e === 'string' && e.length > 0; }));
    return failed;
}
T('B3 shapeErr: the valid stamped cell and the real quick cells are accepted; every break row is named', () => {
    assert.deepEqual(shapeRows(Witness.shapeErr), []);
    for (const m of SUBJECTS) assert.equal(Witness.shapeErr(getCell(m)), '', m);
});
T('B3 shapeErr: min == med == max (a flat point) and a foil bytes "n/a" are VALID', () => {
    const c = stamp('YFastTrie', 1);
    c.uSweep.points[0].ns = { med: 5, min: 5, max: 5 };
    c.nSweep.points[1].foils.SortedArray.ns = { med: 7, min: 7, max: 7 };
    c.nSweep.points[2].foils.Scapegoat.bytes = 'n/a';
    assert.equal(Witness.shapeErr(c), '');
});
T('B3 shapeErr controls: a stub blind to ONE break fails that row alone', () => {
    for (const name of Object.keys(BREAKS)) {
        const blind = (c) => (c !== null && typeof c === 'object' && c.__break === name ? '' : Witness.shapeErr(c));
        assert.deepEqual(shapeRows(blind), [name], name);
    }
    assert.deepEqual(shapeRows(() => ''), [...Object.keys(BREAKS), 'never-throws']);
});

// ---- options door --------------------------------------------------------------
function doorRows(call) {
    const { failed, row } = rowRunner();
    const built = [];
    const o = (extra) => ({ quick: true, seed: SEED, onBuild: (x) => built.push(x), ...extra });
    const bad = (name, member, opts, re) => row(name, () => {
        const before = built.length;
        let err = null;
        try { call(member, opts); } catch (e) { err = e; }
        return err !== null && re.test(err.message) && built.length === before;     // throws before anything is built
    });
    bad('unknown-member', 'NoSuchMember', o(), /unhandled member/);
    bad('unknown-key', 'YFastTrie', o({ quik: true }), /quik/);
    bad('proto-chain', 'YFastTrie', Object.assign(Object.create({ n: 99999 }), o()), /plain object/);
    class Opts { constructor() { Object.assign(this, o()); } }
    bad('class-instance', 'YFastTrie', new Opts(), /plain object/);
    bad('array', 'YFastTrie', [], /plain object/);
    bad('null', 'YFastTrie', null, /plain object/);
    bad('quick-not-boolean', 'YFastTrie', o({ quick: 1 }), /quick/);
    bad('deep-not-boolean', 'YFastTrie', o({ deep: 'yes' }), /deep/);
    bad('onBuild-not-function', 'YFastTrie', { quick: true, onBuild: 5 }, /onBuild/);
    bad('baseline-not-function', 'YFastTrie', o({ baseline: {} }), /baseline/);
    bad('seed-negative', 'YFastTrie', o({ seed: -1 }), /seed/);
    bad('seed-fraction', 'YFastTrie', o({ seed: 1.5 }), /seed/);
    bad('seed-2^32', 'YFastTrie', o({ seed: 4294967296 }), /seed/);
    bad('universe-one', 'YFastTrie', o({ universe: 1 }), /universe/);
    bad('universe-fraction', 'YFastTrie', o({ universe: 1024.5 }), /universe/);
    bad('universe-too-big', 'YFastTrie', o({ universe: 4294967297 }), /universe/);
    bad('n-zero', 'YFastTrie', o({ n: 0 }), /\bn\b/);
    bad('n-fraction', 'YFastTrie', o({ n: 2.5 }), /\bn\b/);
    return failed;
}
T('door: every bad member / option throws before any build; control: an option-blind stub fails every row', () => {
    assert.deepEqual(doorRows(Witness.witnessCell), []);
    const blind = doorRows(() => undefined);                // never throws: every row must fail
    assert.ok(blind.length >= 17, 'blind stub must fail the rows: ' + blind.length);
});

// ---- the FAKE CLOCK (blocker 1: lane wiring) -----------------------------------
const BATCH = 4096, SAMPLES = 5, REPS = 2;
const OFFS = [4, -1, 0, -0.5, 30];                         // median offset 0, min -1: a rep must be the MEDIAN sample
function tableAxis(ws, ys) { const r = refFit(ws, ys); return r.axis; }
// [point][rep] = ns/op handed to that rep of that lane; member has 3 U rows then 3 n rows
const TABLE_DISSENT = {                                    // med names log2(w); rep 0 log2(w), rep 1 w
    member: [[1000, 10], [9000, 20], [10000, 100], [500, 520], [200, 220], [100, 120]],
    Scapegoat: [[300, 320], [300, 320], [300, 320]],
    SortedArray: [[50, 60], [150, 160], [700, 720]],
};
const TABLE_AGREE = {                                      // both reps and the med name log2(w)
    member: [[1000, 1500], [9000, 9500], [10000, 10500], [90, 110], [95, 105], [100, 120]],
    Scapegoat: [[300, 320], [300, 320], [300, 320]],
    SortedArray: [[50, 60], [150, 160], [700, 720]],
};
// med = a bisected TIE of the two axes (my own fit); the two reps straddle it (med +- DELTA) and name an axis
const W3 = [12, 16, 20];
const tieMed = (() => {
    const lz = W3.map((w) => Math.log2(w) - 4), wz = W3.map((w) => (w - 16) / 4);
    const at = (t) => W3.map((_, i) => 5000 + 1000 * ((1 - t) * lz[i] * 2.5 + t * wz[i]));
    const g = (y) => lsq(W3.map(Math.log2), y).r2 - lsq(W3, y).r2;
    let lo = 0, hi = 1;
    for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (g(at(mid)) > 0) lo = mid; else hi = mid; }
    return at((lo + hi) / 2);
})();
const DELTA = [-2500, 2500, 0];
const TABLE_TIE = {
    member: [...W3.map((_, i) => [tieMed[i] + DELTA[i], tieMed[i] - DELTA[i]]), [100, 100], [100, 100], [100, 100]],
    Scapegoat: [[300, 320], [300, 320], [300, 320]],
    SortedArray: [[500, 520], [500, 520], [500, 520]],
};

// the member med (250) sits between each foil's med and that foil's other extreme: only the MED columns give this crossover
const TABLE_STRADDLE = {
    member: [[1000, 1500], [9000, 9500], [10000, 10500], [100, 400], [100, 400], [100, 400]],
    Scapegoat: [[200, 290], [200, 290], [200, 290]],       // med 245 <= 250: never a win (its max 290 would be one; so would the member min 100)
    SortedArray: [[240, 300], [240, 300], [240, 300]],     // med 270 > 250: a win at every n (its min 240 would not be one)
};
// TABLE_DISSENT with the two reps of the U rows swapped: rep 0 dissents, rep 1 agrees with the med fit
const TABLE_DISSENT_FIRST = { ...TABLE_DISSENT, member: TABLE_DISSENT.member.map((t, i) => (i < 3 ? [t[1], t[0]] : t)) };

function drive(member, table, seed = SEED, extra = {}) {
    const log = [], k = { member: 0, Scapegoat: 0, SortedArray: 0 }, calls = { member: 0, Scapegoat: 0, SortedArray: 0 };
    const bcalls = [];                                     // every baseline(name, opts) call, in order
    let builds = 0, lane = 'member', open = false;
    const fakeNow = () => {
        if (!open) { open = true; lane = 'member'; return 0; }
        open = false;
        const i = k[lane]++;
        const p = Math.floor(i / (REPS * SAMPLES)), r = Math.floor(i / SAMPLES) % REPS, s = i % SAMPLES;
        log.push(lane);
        return ((table[lane][p][r] + OFFS[s]) * BATCH) / 1e6;
    };
    const baseline = (name, o) => {
        bcalls.push({ name, ...o });
        const b = Subjects.makeBaseline(name, o), op = b.op;
        return { ...b, op: () => { lane = name; if (open) calls[name]++; op(); } };
    };
    const onBuild = (obj) => {
        builds++;
        if (obj.constructor.name !== member) return;
        const real = obj.successor;
        obj.successor = function (x) { if (open) calls.member++; return real.call(this, x); };
    };
    Object.defineProperty(performance, 'now', { value: fakeNow, configurable: true, writable: true });
    try { return { cell: Witness.witnessCell(member, { quick: true, seed, baseline, onBuild, ...extra }), log, calls, bcalls, builds }; }
    finally { delete performance.now; }
}
const meanOf = (a) => (a[0] + a[1]) / 2;
function checkDrive(member, table, run) {
    const { cell, log, calls, bcalls, builds } = run;
    assert.equal(Object.prototype.hasOwnProperty.call(performance, 'now'), false, 'the clock stub is removed');
    const per = REPS * SAMPLES;
    // lane of every sample: the U-sweep times the member only; every n-sweep point times each lane once per rep
    assert.deepEqual(log.slice(0, 3 * per), new Array(3 * per).fill('member'), 'U-sweep times the member only');
    const rest = log.slice(3 * per);
    assert.equal(rest.length, 3 * 3 * per, 'n-sweep sample count');
    for (let p = 0; p < 3; p++) {
        const pt = rest.slice(p * 3 * per, (p + 1) * 3 * per), firsts = [];
        for (let r = 0; r < REPS; r++) {
            const rep = pt.slice(r * 3 * SAMPLES, (r + 1) * 3 * SAMPLES);
            const lanes = [0, 1, 2].map((j) => { const blk = rep.slice(j * SAMPLES, (j + 1) * SAMPLES); assert.equal(new Set(blk).size, 1, 'one lane per collect'); return blk[0]; });
            assert.deepEqual([...lanes].sort(), ['Scapegoat', 'SortedArray', 'member'], 'every lane once per rep');
            firsts.push(lanes[0]);
        }
        assert.notEqual(firsts[0], firsts[1], 'the lane order must rotate between reps (point ' + p + ')');
    }
    // the op a lane times: successor calls inside the timed windows, per lane (an empty fn / a swapped op reads 0 or too few)
    assert.equal(calls.member, 6 * REPS * SAMPLES * BATCH, 'member successor calls inside timed windows');
    assert.equal(calls.Scapegoat, 3 * REPS * SAMPLES * BATCH);
    assert.equal(calls.SortedArray, 3 * REPS * SAMPLES * BATCH);
    // exact instance counts: 3 U points x (member + check foil) + 3 n points x (member + 2 foils)
    assert.equal(builds, 15, 'onBuild calls per quick cell');
    assert.deepEqual(bcalls.map((b) => b.name), ['SortedArray', 'SortedArray', 'SortedArray', 'Scapegoat', 'SortedArray', 'Scapegoat', 'SortedArray', 'Scapegoat', 'SortedArray']);
    // every point is built at ITS universe / n
    const want = [[2 ** 12, 256], [2 ** 16, 256], [2 ** 20, 256], [2 ** 20, 64], [2 ** 20, 64], [2 ** 20, 256], [2 ** 20, 256], [2 ** 20, 1024], [2 ** 20, 1024]];
    bcalls.forEach((b, i) => {
        assert.equal(b.universe, want[i][0], 'baseline call ' + i + ' universe');
        assert.equal(b.n, want[i][1], 'baseline call ' + i + ' n');
        assert.equal(b.seed, SEED); assert.equal(b.quick, true);
    });
    const pts = [...cell.uSweep.points, ...cell.nSweep.points];
    const chk = (ns, reps, w, at) => {
        if (reps) assert.ok(reps.length === 2 && near(reps[0], w[0], 1e-9) && near(reps[1], w[1], 1e-9), at + ' reps ' + reps + ' want ' + w);
        assert.ok(near(ns.med, meanOf(w), 1e-9) && near(ns.min, Math.min(...w), 1e-9) && near(ns.max, Math.max(...w), 1e-9), at + ' ns ' + JSON.stringify(ns) + ' want ' + w);
    };
    pts.forEach((p, i) => chk(p.ns, p.reps, table.member[i], 'member@' + i));
    cell.nSweep.points.forEach((p, i) => { for (const f of FOILS) chk(p.foils[f].ns, null, table[f][i], f + '@' + i); });
    // bytes: the member from Subjects at ITS point, the foils from Subjects.makeBaseline
    pts.forEach((p, i) => {
        const s = Subjects.makeSubject(member, { seed: SEED, universe: p.universe, n: p.n, quick: true });
        assert.equal(p.bytes, s.obj.byteLength, 'bytes = byteLength @' + i);
        assert.equal(p.keysHash, refKeysHash(s.keys), 'keysHash over ALL keys @' + i);
        assert.equal(p.answerHash, Subjects.answerHash(s), 'answerHash @' + i);
    });
    cell.nSweep.points.forEach((p) => FOILS.forEach((f) => {
        assert.equal(p.foils[f].bytes, Subjects.makeBaseline(f, { seed: SEED, universe: p.universe, n: p.n, quick: true }).bytes, f + ' bytes');
    }));
    // crossover from the injected med columns (own rule)
    const ns3 = [64, 256, 1024], mem = [3, 4, 5].map((i) => meanOf(table.member[i]));
    for (const f of FOILS) assert.deepEqual(cell.nSweep.crossover[f], refCross(ns3, mem, table[f].map(meanOf)), 'crossover ' + f);
    // _check: exact order of the points, then the foil meds
    const exp = [];
    for (const p of pts) exp.push(p.ns.med, p.bytes);
    for (let i = 0; i < 3; i++) for (const f of FOILS) exp.push(meanOf(table[f][i]));
    assert.equal(cell._check.length, 18);
    cell._check.forEach((v, i) => assert.ok(near(v, exp[i], 1e-9), '_check[' + i + ']'));
    assert.equal(Witness.shapeErr(cell), '');
    return cell;
}
const ws3 = [12, 16, 20];
const uCol = (table, r) => table.member.slice(0, 3).map((t) => t[r]);
const uMed = (table) => table.member.slice(0, 3).map(meanOf);

for (const member of SUBJECTS) {
    T('B3 fake clock ' + member + ': lane order, lane -> slot, median of samples, op counts, per-point build, bytes, keysHash; reps-disagree', () => {
        assert.equal([...OFFS].sort((a, b) => a - b)[2], 0);
        const run = drive(member, TABLE_DISSENT);
        const cell = checkDrive(member, TABLE_DISSENT, run);
        assert.equal(cell.seed, SEED);
        assert.deepEqual(cell.nSweep.crossover.Scapegoat, { n: 256, atFirst: false, nonMonotone: false });
        assert.deepEqual(cell.nSweep.crossover.SortedArray, { n: 1024, atFirst: false, nonMonotone: false });
        const prem = [tableAxis(ws3, uCol(TABLE_DISSENT, 0)), tableAxis(ws3, uCol(TABLE_DISSENT, 1)), tableAxis(ws3, uMed(TABLE_DISSENT))];
        assert.deepEqual(prem, ['log2(w)', 'w', 'log2(w)'], 'premise: rep 0 log2(w), rep 1 w, med log2(w)');
        assert.deepEqual(cell.uSweep.fit.repAxes, [prem[0], prem[1]]);
        assert.equal(cell.uSweep.fit.axis, 'n/a');
        assert.equal(cell.uSweep.fit.reason, 'reps-disagree');
    });
}
T('B3 fake clock: a med fit that NAMES an axis with every rep agreeing keeps its axis (reason empty)', () => {
    const run = drive('StratifiedBitset', TABLE_AGREE);
    const cell = checkDrive('StratifiedBitset', TABLE_AGREE, run);
    const prem = [tableAxis(ws3, uCol(TABLE_AGREE, 0)), tableAxis(ws3, uCol(TABLE_AGREE, 1)), tableAxis(ws3, uMed(TABLE_AGREE))];
    assert.deepEqual(prem, ['log2(w)', 'log2(w)', 'log2(w)'], 'premise');
    assert.deepEqual(cell.uSweep.fit.repAxes, ['log2(w)', 'log2(w)']);
    assert.equal(cell.uSweep.fit.axis, 'log2(w)');
    assert.equal(cell.uSweep.fit.reason, '');
    const e = refFit(ws3, uMed(TABLE_AGREE));
    assert.ok(near(cell.uSweep.fit.loglog.r2, e.loglog.r2, 1e-9) && near(cell.uSweep.fit.log.slope, e.log.slope, 1e-9));
});
T('B3 fake clock: a med fit that is a TIE keeps reason "tie" when a rep dissents (AD-20 (1) / AD-21), axis n/a', () => {
    const run = drive('XFastTrie', TABLE_TIE);
    const cell = run.cell;
    const med = uMed(TABLE_TIE), e = refFit(ws3, med);
    assert.equal(e.reason, 'tie', 'premise: the med fit is a tie (gap ' + (e.loglog.r2 - e.log.r2) + ')');
    const reps = [tableAxis(ws3, uCol(TABLE_TIE, 0)), tableAxis(ws3, uCol(TABLE_TIE, 1))];
    assert.ok(reps.some((a) => a !== 'n/a'), 'premise: a rep names an axis ' + reps);
    assert.deepEqual(cell.uSweep.fit.repAxes, reps);
    assert.equal(cell.uSweep.fit.axis, 'n/a');
    assert.equal(cell.uSweep.fit.reason, 'tie');
    assert.ok(typeof cell.uSweep.fit.loglog.r2 === 'number' && typeof cell.uSweep.fit.log.r2 === 'number', 'a tie keeps numeric fits');
    assert.ok(near(cell.uSweep.fit.loglog.r2, e.loglog.r2, 1e-9));
    // the n rows hold the member at 100 against Scapegoat 310 and SortedArray 510 at every point: a win everywhere, from the first n
    assert.deepEqual(cell.nSweep.crossover.Scapegoat, { n: 64, atFirst: true, nonMonotone: false });
    assert.deepEqual(cell.nSweep.crossover.SortedArray, { n: 64, atFirst: true, nonMonotone: false });
});

T('B3 fake clock: the crossover is taken over the MED columns (not the member min, not a foil min / max)', () => {
    const cell = checkDrive('vEBTree', TABLE_STRADDLE, drive('vEBTree', TABLE_STRADDLE));
    assert.deepEqual(cell.nSweep.crossover.Scapegoat, { n: 'n/a', atFirst: false, nonMonotone: false });
    assert.deepEqual(cell.nSweep.crossover.SortedArray, { n: 64, atFirst: true, nonMonotone: false });
});
T('B3 fake clock: a dissent in the FIRST rep alone reads reps-disagree (every rep is compared with the med fit)', () => {
    const cell = checkDrive('RoaringSet', TABLE_DISSENT_FIRST, drive('RoaringSet', TABLE_DISSENT_FIRST));
    const prem = [tableAxis(ws3, uCol(TABLE_DISSENT_FIRST, 0)), tableAxis(ws3, uCol(TABLE_DISSENT_FIRST, 1)), tableAxis(ws3, uMed(TABLE_DISSENT_FIRST))];
    assert.deepEqual(prem, ['w', 'log2(w)', 'log2(w)'], 'premise: rep 0 w, rep 1 log2(w), med log2(w)');
    assert.deepEqual(cell.uSweep.fit.repAxes, ['w', 'log2(w)']);
    assert.equal(cell.uSweep.fit.axis, 'n/a');
    assert.equal(cell.uSweep.fit.reason, 'reps-disagree');
});
T('B3 fake clock: a dropped last grid n is not a win -- the crossover runs over the WHOLE grid (n/a, nonMonotone), never over the measured points alone', () => {
    const table = { member: [[1000, 1500], [9000, 9500], [10000, 10500], [100, 120], [100, 120]], Scapegoat: [[300, 320], [300, 320]], SortedArray: [[500, 520], [500, 520]] };
    const { cell } = drive('XFastTrie', table, SEED, { universe: 512 });
    assert.equal(Object.prototype.hasOwnProperty.call(performance, 'now'), false, 'the clock stub is removed');
    assert.deepEqual(cell.nSweep.points.map((p) => p.n), [64, 256]);
    assert.deepEqual(cell.nSweep.dropped.map((d) => [d.n, d.lane]), [[1024, 'XFastTrie']]);
    // the member (110) beats both foils (310, 510) at the two measured n; at n 1024 it is not measured
    for (const f of FOILS) assert.deepEqual(cell.nSweep.crossover[f], { n: 'n/a', atFirst: false, nonMonotone: true }, f);
});

// ---- modes: full / deep / W32 / dropped points (blocker 2) -----------------------
const full = {};
// The REAL clock, counted: every performance.now() call (open / close of a window) and every op call, inside a window or not.
function countedCell(member, opts) {
    const k = { now: 0, member: 0, memberOpen: 0, foil: { Scapegoat: 0, SortedArray: 0 }, foilOpen: { Scapegoat: 0, SortedArray: 0 } };
    let open = false;
    const real = performance.now.bind(performance);
    const baseline = (name, o) => {
        const b = Subjects.makeBaseline(name, o), op = b.op;
        return { ...b, op: () => { k.foil[name]++; if (open) k.foilOpen[name]++; op(); } };
    };
    const onBuild = (obj) => {
        if (obj.constructor.name !== member) return;
        const r = obj.successor;
        obj.successor = function (x) { k.member++; if (open) k.memberOpen++; return r.call(this, x); };
    };
    Object.defineProperty(performance, 'now', { value: () => { k.now++; open = !open; return real(); }, configurable: true, writable: true });
    try { return { cell: Witness.witnessCell(member, { ...opts, baseline, onBuild }), k }; } finally { delete performance.now; }
}
function fullCell() {                                      // non-quick, cheap: StratifiedBitset n 16 at universe 4096
    if (!full.a) { full.a = withW32(undefined, () => countedCell('StratifiedBitset', { universe: 4096, n: 16 })); }
    return full.a.cell;
}
function deepW32Cell() {                                   // non-quick + deep + LOGLOGN_W32=1 on RoaringSet
    if (!full.b) full.b = withW32('1', () => Witness.witnessCell('RoaringSet', { universe: 4096, n: 16, deep: true }));
    return full.b;
}
T('modes: a full cell times batch 8192 x samples 31 x reps 5 with 2 warm rounds, per lane and point (counted real clock)', () => {
    fullCell();
    const k = full.a.k, collects = 5 * (4 + 2);              // reps x (4 U points + 2 n points) of the member
    assert.equal(k.now, 2 * 31 * (collects + 2 * 5 * 2), 'clock reads: 2 per sample');       // + 2 foils x 2 n points x 5 reps
    assert.equal(k.memberOpen, collects * 31 * 8192, 'member ops inside windows');
    assert.ok(k.member >= collects * (31 + 2) * 8192, 'member ops incl. the 2 warm rounds (the pre-pass answers() add more, so a lower bound)');
    for (const f of FOILS) {
        assert.equal(k.foilOpen[f], 2 * 5 * 31 * 8192, f + ' ops inside windows');
        assert.equal(k.foil[f], 2 * 5 * (31 + 2) * 8192, f + ' ops incl. warm');
    }
});
T('modes: a full (non-quick) cell: widths 16/20/24/28, 5 reps per point, grid 1e3..1e6 with dropped points above the universe', () => {
    const c = fullCell();
    assert.equal(c.quick, false);
    assert.equal(c.deep, false);
    assert.equal(c.member, 'StratifiedBitset');
    assert.equal(c.seed, DEFAULT_SEED);
    assert.deepEqual(c.uSweep.widths, [16, 20, 24, 28]);
    assert.deepEqual(c.uSweep.points.map((p) => p.w), [16, 20, 24, 28]);
    assert.ok(c.uSweep.points.every((p) => p.n === 16 && p.universe === 2 ** p.w));
    assert.equal(c.uSweep.n, 16);
    assert.deepEqual(c.uSweep.dropped, []);
    for (const p of [...c.uSweep.points, ...c.nSweep.points]) {
        assert.equal(p.reps.length, 5, 'FULL_REPS');
        assert.ok(p.reps.every(finPos));
    }
    assert.equal(c.uSweep.fit.repAxes.length, 5);
    // n over the grid 1e3 3e3 1e4 3e4 1e5 3e5 1e6; a set of distinct integers in [0, 4096) holds at most 4096 keys
    assert.equal(c.nSweep.universe, 4096);
    assert.equal(c.nSweep.w, 12);
    assert.deepEqual(c.nSweep.points.map((p) => p.n), [1e3, 3e3]);
    assert.deepEqual(c.nSweep.dropped.map((d) => d.n), [1e4, 3e4, 1e5, 3e5, 1e6]);
    for (const d of c.nSweep.dropped) {
        assert.equal(d.lane, 'StratifiedBitset');
        assert.ok(typeof d.reason === 'string' && d.reason.length > 0 && !/NaN|undefined/.test(d.reason));
    }
    for (const p of c.nSweep.points) FOILS.forEach((f) => assert.ok(p.foils[f] !== 'n/a' && finPos(p.foils[f].ns.med)));
    // the member is not measured above n 3e3 ('n/a' there), so it never wins at the last grid n: crossover 'n/a' against both foils
    const grid = [1e3, 3e3, 1e4, 3e4, 1e5, 3e5, 1e6];
    for (const f of FOILS) {
        const memberMed = grid.map((n) => { const p = c.nSweep.points.find((q) => q.n === n); return p ? p.ns.med : 'n/a'; });
        const foilMed = grid.map((n) => { const p = c.nSweep.points.find((q) => q.n === n); return p ? p.foils[f].ns.med : 'n/a'; });
        assert.deepEqual(c.nSweep.crossover[f], refCross(grid, memberMed, foilMed), f);
        assert.equal(c.nSweep.crossover[f].n, 'n/a', f);
        assert.equal(c.nSweep.crossover[f].atFirst, false, f);
    }
    assert.equal(c._check.length, 2 * (4 + 2) + 2 * 2);
    assert.equal(Witness.shapeErr(c), '');
});
T('modes: deep adds n 3e6 and 1e7 to the grid (dropped here), cell.deep true; LOGLOGN_W32=1 adds the w 32 lane at universe 2^32', () => {
    const c = deepW32Cell();
    assert.equal(c.quick, false);
    assert.equal(c.deep, true);
    assert.deepEqual(c.nSweep.points.map((p) => p.n), [1e3, 3e3]);
    assert.deepEqual(c.nSweep.dropped.map((d) => d.n), [1e4, 3e4, 1e5, 3e5, 1e6, 3e6, 1e7]);
    assert.ok(c.nSweep.dropped.every((d) => d.lane === 'RoaringSet' && typeof d.reason === 'string' && d.reason.length > 0));
    assert.deepEqual(c.uSweep.widths, [16, 20, 24, 28, 32]);
    assert.deepEqual(c.uSweep.points.map((p) => p.w), [16, 20, 24, 28, 32]);
    assert.equal(c.uSweep.points[4].universe, 2 ** 32);
    assert.ok(c.uSweep.points.every((p) => p.reps.length === 5));
    assert.equal(Witness.shapeErr(c), '');
});
T('modes: quick + deep:true keeps the quick grid and reads deep false; the ambient LOGLOGN_W32 never reaches a quick cell', () => {
    const c = withW32('1', () => Witness.witnessCell('StratifiedBitset', { quick: true, deep: true, seed: SEED }));
    assert.equal(c.deep, false);
    assert.equal(c.quick, true);
    assert.deepEqual(c.uSweep.widths, [12, 16, 20]);
    assert.deepEqual(c.nSweep.points.map((p) => p.n), [64, 256, 1024]);
    assert.deepEqual(c.nSweep.dropped, []);
    assert.deepEqual(cellRows(withW32(undefined, () => Witness.witnessCell('StratifiedBitset', { quick: true, deep: false, seed: SEED })), 'StratifiedBitset', SEED), []);
});
T('modes: a quick U point the member cannot hold (n 8192 > universe 2^12) is dropped with a reason; < 3 points -> fit "n/a" / reason points', () => {
    const c = Witness.witnessCell('XFastTrie', { quick: true, seed: SEED, n: 8192 });
    assert.equal(c.uSweep.dropped.length, 1);
    assert.equal(c.uSweep.dropped[0].w, 12);
    assert.equal(c.uSweep.dropped[0].universe, 4096);
    assert.ok(typeof c.uSweep.dropped[0].reason === 'string' && c.uSweep.dropped[0].reason.length > 0);
    assert.deepEqual(c.uSweep.points.map((p) => p.w), [16, 20]);
    assert.deepEqual(c.uSweep.widths, [12, 16, 20]);
    assert.equal(c.uSweep.fit.axis, 'n/a');
    assert.equal(c.uSweep.fit.loglog, 'n/a');
    assert.equal(c.uSweep.fit.log, 'n/a');
    assert.equal(c.uSweep.fit.reason, 'points');
    assert.deepEqual(c.nSweep.dropped, []);
    assert.equal(Witness.shapeErr(c), '');
});
T('modes: a quick n point above the universe (n 1024 > 512) is dropped with lane = the member; crossover reads n/a', () => {
    const c = Witness.witnessCell('XFastTrie', { quick: true, seed: SEED, universe: 512 });
    assert.equal(c.nSweep.dropped.length, 1);
    assert.equal(c.nSweep.dropped[0].n, 1024);
    assert.equal(c.nSweep.dropped[0].lane, 'XFastTrie');
    assert.ok(typeof c.nSweep.dropped[0].reason === 'string' && c.nSweep.dropped[0].reason.length > 0);
    assert.deepEqual(c.nSweep.points.map((p) => p.n), [64, 256]);
    assert.equal(c.nSweep.w, 9);
    // n and atFirst are structural (the member is not measured at the last grid n). nonMonotone depends on the MEASURED medians, so it
    // is compared with my own rule over the cell's own numbers, never with a literal (the fake clock above gates it with injected ones)
    const grid3 = [64, 256, 1024], col = (g) => grid3.map((n) => { const p = c.nSweep.points.find((q) => q.n === n); return p ? g(p) : 'n/a'; });
    for (const f of FOILS) {
        assert.equal(c.nSweep.crossover[f].n, 'n/a', f);
        assert.equal(c.nSweep.crossover[f].atFirst, false, f);
        assert.deepEqual(c.nSweep.crossover[f], refCross(grid3, col((p) => p.ns.med), col((p) => p.foils[f].ns.med)), f);
    }
    assert.deepEqual(c.uSweep.dropped, []);
    assert.equal(c._check.length, 2 * (3 + 2) + 2 * 2);
    assert.equal(Witness.shapeErr(c), '');
});
T('modes: the full-mode DEFAULTS are n 4096 (U-sweep) and universe 2^28 (n-sweep, first grid n 1000), read at the baseline seam; Subjects is handed quick false', () => {
    const seen = [], STOP = new Error('stop: the n-sweep is not run past its first foil');
    const baseline = (name, o) => { seen.push([name, o.universe, o.n, o.quick, o.deep, o.seed]); if (name === 'Scapegoat') throw STOP; return Subjects.makeBaseline(name, o); };
    assert.throws(() => withW32(undefined, () => Witness.witnessCell('RoaringSet', { baseline })), (e) => e === STOP);
    assert.deepEqual(seen, [
        ['SortedArray', 2 ** 16, 4096, false, false, DEFAULT_SEED], ['SortedArray', 2 ** 20, 4096, false, false, DEFAULT_SEED],
        ['SortedArray', 2 ** 24, 4096, false, false, DEFAULT_SEED], ['SortedArray', 2 ** 28, 4096, false, false, DEFAULT_SEED],
        ['Scapegoat', 2 ** 28, 1000, false, false, DEFAULT_SEED]]);
});
T('modes: the --w32 argv flag alone (LOGLOGN_W32 unset) adds the w 32 lane; process.argv is put back', () => {
    const seen = [], STOP = new Error('stop: the n-sweep is not run past its first foil');
    const baseline = (name, o) => { if (name === 'Scapegoat') throw STOP; seen.push(o.universe); return Subjects.makeBaseline(name, o); };
    const at = process.argv.length;
    process.argv.push('--w32');
    try { assert.throws(() => withW32(undefined, () => Witness.witnessCell('RoaringSet', { universe: 4096, n: 16, baseline })), (e) => e === STOP); }
    finally { process.argv.length = at; }
    assert.deepEqual(seen, [2 ** 16, 2 ** 20, 2 ** 24, 2 ** 28, 2 ** 32]);
    assert.equal(process.argv.includes('--w32'), false, 'argv put back');
});
T('B3 opts n / universe override both sweeps; deep defaults false', () => {
    const c = Witness.witnessCell('StratifiedBitset', { quick: true, seed: SEED, n: 128, universe: 2 ** 18 });
    assert.equal(c.uSweep.n, 128);
    assert.ok(c.uSweep.points.every((p) => p.n === 128));
    assert.equal(c.nSweep.universe, 2 ** 18);
    assert.equal(c.nSweep.w, 18);
    assert.ok(c.nSweep.points.every((p) => p.universe === 2 ** 18));
    assert.equal(c.deep, false);
    assert.equal(Witness.shapeErr(c), '');
    // a universe that is not a power of two: w = the smallest w with 2^w >= U
    const odd = Witness.witnessCell('StratifiedBitset', { quick: true, seed: SEED, universe: 1000 });
    assert.equal(odd.nSweep.universe, 1000);
    assert.equal(odd.nSweep.w, 10);
    assert.deepEqual(odd.nSweep.points.map((p) => p.n), [64, 256]);
});

// ---- B3 real-data consistency (arithmetic over the cell's own numbers; the wiring is the fake clock above) ----
T('B3 real data: U-sweep fit equals my own least-squares fit of the per-point med (reason: tie stays tie)', () => {
    for (const m of SUBJECTS) {
        const U = getCell(m).uSweep, ws = U.points.map((p) => p.w), meds = U.points.map((p) => p.ns.med);
        const e = refFit(ws, meds);
        const repAx = [0, 1].map((r) => refFit(ws, U.points.map((p) => p.reps[r])).axis);
        assert.deepEqual(U.fit.repAxes, repAx, m + ' repAxes');
        const agree = repAx.every((a) => a === e.axis);
        const named = e.axis !== 'n/a';
        assert.equal(U.fit.axis, named && !agree ? 'n/a' : e.axis, m + ' axis (med ' + e.axis + ', reps ' + repAx + ')');
        assert.equal(U.fit.reason, named && !agree ? 'reps-disagree' : e.reason, m + ' reason');
        assert.ok(near(U.fit.loglog.r2, e.loglog.r2, 1e-9) && near(U.fit.log.r2, e.log.r2, 1e-9), m);
        assert.ok(near(U.fit.loglog.slope, e.loglog.slope, 1e-9) && near(U.fit.log.intercept, e.log.intercept, 1e-9), m);
    }
});
T('B3 real data: nSweep crossover equals my crossover over the same cell data', () => {
    for (const m of SUBJECTS) {
        const N = getCell(m).nSweep, ns = N.points.map((p) => p.n), mem = N.points.map((p) => p.ns.med);
        for (const f of FOILS) {
            const want = refCross(ns, mem, N.points.map((p) => p.foils[f].ns.med));
            assert.deepEqual(N.crossover[f], want, m + '/' + f);
        }
    }
});

// ---- B4: determinism, oracle, foil agreement -----------------------------------
const allPts = (c) => [...c.uSweep.points, ...c.nSweep.points];
T('B4 same seed twice: equal keysHash and answerHash at every point of both sweeps', () => {
    for (const m of SUBJECTS) {
        const a = allPts(getCell(m)), b = allPts(getCell(m, SEED, 'again'));
        assert.equal(a.length, 6);
        a.forEach((p, i) => { assert.equal(p.keysHash, b[i].keysHash, m + ' keys@' + i); assert.equal(p.answerHash, b[i].answerHash, m + ' ans@' + i); });
    }
});
T('B4 seed ^ 1 differs at every point (keysHash and answerHash)', () => {
    for (const m of ['StratifiedBitset', 'RoaringSet']) {
        const a = allPts(getCell(m)), b = allPts(getCell(m, SEED ^ 1));
        a.forEach((p, i) => { assert.notEqual(p.keysHash, b[i].keysHash, m + ' keys@' + i); assert.notEqual(p.answerHash, b[i].answerHash, m + ' ans@' + i); });
    }
});
T('B4 every point: keysHash = my FNV fold over ALL keys of ITS (universe, n) point; answers = my strict-successor oracle; answerHash = Subjects.answerHash', () => {
    for (const m of SUBJECTS) {
        const c = getCell(m);
        for (const p of allPts(c)) {
            const s = Subjects.makeSubject(m, { seed: SEED, universe: p.universe, n: p.n, quick: true });
            assert.ok(s.keys.length > 8, 'more than the first 8 keys are hashed');
            assert.equal(p.keysHash, refKeysHash(s.keys), m + ' keysHash U ' + p.universe + ' n ' + p.n);
            assert.equal(p.answerHash, Subjects.answerHash(s), m + ' answerHash U ' + p.universe + ' n ' + p.n);
            assert.equal(p.bytes, s.obj.byteLength, m + ' bytes U ' + p.universe + ' n ' + p.n);
            const sorted = Uint32Array.from(s.keys).sort();
            const out = new Float64Array(s.ring.length).fill(NaN);
            s.answers(out);
            let hit = 0;
            for (let j = 0; j < out.length; j++) {
                const i = upperBound(sorted, s.ring[j]);
                assert.equal(out[j], i < sorted.length ? sorted[i] : -1, m + ' ring ' + j);
                if (sorted[lowerBound(sorted, s.ring[j])] === s.ring[j]) hit++;
            }
            assert.ok(hit > 0, 'the ring must hit stored keys or strict vs >= is vacuous');
        }
    }
});
T('B4 keysHash tail: two key sets that differ ONLY after index 8 hash differently (the reference fold sees it)', () => {
    const a = Uint32Array.from({ length: 32 }, (_, i) => i * 7 + 1), b = a.slice();
    b[20] ^= 1;
    assert.notEqual(refKeysHash(a), refKeysHash(b));
    // and the cell's hash is the all-keys one: a cell built over keys whose prefix is shared is not the prefix hash
    const p = allPts(getCell('StratifiedBitset'))[0];
    const s = Subjects.makeSubject('StratifiedBitset', { seed: SEED, universe: p.universe, n: p.n, quick: true });
    assert.notEqual(p.keysHash, refKeysHash(s.keys.subarray(0, 8)));
});
T('B4 keysHash is a function of the keys alone: members agree at a shared point, n or U differences show', () => {
    const ref = allPts(getCell('StratifiedBitset'));
    for (const m of SUBJECTS) allPts(getCell(m)).forEach((p, i) => assert.equal(p.keysHash, ref[i].keysHash, m + '@' + i));
    assert.notEqual(ref[0].keysHash, ref[1].keysHash);          // U 2^12 vs 2^16, same n
    assert.notEqual(ref[3].keysHash, ref[4].keysHash);          // n 64 vs 256
});
function nonStrictBaseline(pred, stats) {
    return (name, o) => {
        const b = Subjects.makeBaseline(name, o);
        if (!pred(o)) return b;
        const sorted = Uint32Array.from(b.keys).sort();
        return {
            ...b,
            answers(out) {
                for (let j = 0; j < b.ring.length; j++) {
                    const i = lowerBound(sorted, b.ring[j]);          // >= x : the NON-strict successor
                    out[j] = i < sorted.length ? sorted[i] : -1;
                    const s = upperBound(sorted, b.ring[j]);
                    if (i !== s) stats.diffs++;
                }
            },
        };
    };
}
const FOIL_RE = /\[bench\] witness: foil disagrees/;
T('B4 control: a non-strict (>= x) baseline makes witnessCell throw "foil disagrees" (any / U-only / n-only)', () => {
    const variants = { any: () => true, 'u-only': (o) => o.universe < 2 ** 20, 'n-only': (o) => o.n === 1024 };
    for (const [name, pred] of Object.entries(variants)) {
        const stats = { diffs: 0 };
        assert.throws(() => Witness.witnessCell('YFastTrie', { quick: true, seed: SEED, baseline: nonStrictBaseline(pred, stats) }), FOIL_RE, name);
        assert.ok(stats.diffs > 0, name + ': the control must actually differ');
    }
    for (const m of SUBJECTS) {
        assert.throws(() => Witness.witnessCell(m, { quick: true, seed: SEED, baseline: nonStrictBaseline(() => true, { diffs: 0 }) }),
            (e) => /foil disagrees/.test(e.message) && e.message.includes(m), m);
    }
});
// each foil defect is ONE must-throw row; the intact baseline passes (the control)
function brokenFoil(pred, patch) {
    return (name, o) => { const b = Subjects.makeBaseline(name, o); return pred(name, o) ? { ...b, ...patch(b) } : b; };
}
T('B4 foil ring defects each throw "foil disagrees" (content, length, type); the intact baseline is accepted', () => {
    const any = () => true;
    assert.throws(() => Witness.witnessCell('YFastTrie', { quick: true, seed: SEED,
        baseline: brokenFoil(any, (b) => { const r = b.ring.slice(); r[5] ^= 1; return { ring: r }; }) }), FOIL_RE, 'content');
    assert.throws(() => Witness.witnessCell('YFastTrie', { quick: true, seed: SEED,
        baseline: brokenFoil((n, o) => n === 'Scapegoat' && o.n === 256, (b) => { const r = b.ring.slice(); r[1000] ^= 1; return { ring: r }; }) }), FOIL_RE, 'content, late index, n-sweep foil');
    assert.throws(() => Witness.witnessCell('YFastTrie', { quick: true, seed: SEED,
        baseline: brokenFoil(any, (b) => ({ ring: b.ring.slice(1) })) }), FOIL_RE, 'length');
    assert.throws(() => Witness.witnessCell('YFastTrie', { quick: true, seed: SEED,
        baseline: brokenFoil(any, (b) => ({ ring: Array.from(b.ring) })) }), FOIL_RE, 'type');
    const ok = Witness.witnessCell('YFastTrie', { quick: true, seed: SEED, baseline: brokenFoil(() => false, () => ({})) });
    assert.equal(Witness.shapeErr(ok), '');
});
T('B4 stale answers: a foil whose answers() writes NOTHING must throw "foil disagrees", not pass on the previous foil\'s data', () => {
    // at an n-sweep point the Scapegoat foil is checked first and leaves the right answers in the shared scratch;
    // the SortedArray foil that writes nothing must still be rejected (the scratch is NaN-filled per foil)
    const silent = brokenFoil((name, o) => name === 'SortedArray' && o.n === 64, () => ({ answers() {} }));
    assert.throws(() => Witness.witnessCell('YFastTrie', { quick: true, seed: SEED, baseline: silent }), FOIL_RE);
    const silentU = brokenFoil((name, o) => name === 'SortedArray' && o.n === 256, () => ({ answers() {} }));
    assert.throws(() => Witness.witnessCell('YFastTrie', { quick: true, seed: SEED, baseline: silentU }), FOIL_RE, 'U-sweep check foil');
    const nanAnswers = brokenFoil((name, o) => name === 'Scapegoat', () => ({ answers(out) { out.fill(NaN); } }));
    assert.throws(() => Witness.witnessCell('YFastTrie', { quick: true, seed: SEED, baseline: nanAnswers }), FOIL_RE, 'NaN answers are never equal');
    // an answer that differs ONLY at the last ring index (1023 of 1024): every entry of the ring is compared
    const lastOnly = brokenFoil((name, o) => name === 'SortedArray' && o.n === 1024, (b) => ({ answers(out) { b.answers(out); out[out.length - 1] += 1; } }));
    assert.throws(() => Witness.witnessCell('YFastTrie', { quick: true, seed: SEED, baseline: lastOnly }),
        (e) => FOIL_RE.test(e.message) && e.message.includes('1023'), 'last ring index');
});
T('B4 a foil whose bytes are not a number > 0 reads "n/a" (never 0 / NaN); the cell stays valid', () => {
    for (const bad of [0, NaN, -5, 'n/a', undefined, null, Infinity]) {
        const c = Witness.witnessCell('YFastTrie', { quick: true, seed: SEED, baseline: brokenFoil((n) => n === 'Scapegoat', () => ({ bytes: bad })) });
        for (const p of c.nSweep.points) {
            assert.equal(p.foils.Scapegoat.bytes, 'n/a', String(bad));
            assert.ok(finPos(p.foils.SortedArray.bytes));
        }
        assert.equal(Witness.shapeErr(c), '', String(bad));
    }
});
T('B4 opts.baseline is CALLED per point and onBuild sees EXACTLY 15 instances per quick cell (6 member, 3 Scapegoat, 6 SortedArray)', () => {
    const calls = [], built = [];
    const base = (name, o) => { calls.push(name); return Subjects.makeBaseline(name, o); };
    const c = Witness.witnessCell('YFastTrie', { quick: true, seed: SEED, baseline: base, onBuild: (o) => built.push(o) });
    assert.equal(calls.length, 9);
    assert.equal(calls.filter((n) => n === 'SortedArray').length, 6);
    assert.equal(calls.filter((n) => n === 'Scapegoat').length, 3);
    assert.deepEqual(allPts(c).map((p) => [p.keysHash, p.answerHash]), allPts(getCell('YFastTrie')).map((p) => [p.keysHash, p.answerHash]));
    assert.equal(built.length, 15);
    assert.equal(new Set(built).size, built.length);
    assert.ok(built.every((o) => o !== null && typeof o === 'object'));
    const names = built.map((o) => o.constructor.name);
    assert.equal(names.filter((n) => n === 'YFastTrie').length, 6);
    assert.equal(names.filter((n) => n === 'Scapegoat').length, 3);
    assert.equal(names.filter((n) => n === 'SortedArray').length, 6);
});

// ---- B5: witnessSummary ----------------------------------------------------------
function fixture(member, axis, scape, sorted) {
    const c = stamp(member, 1, { axis });
    c.nSweep.crossover.Scapegoat.n = scape;                // set directly: undefined / NaN / null / 0 are injected as they are
    c.nSweep.crossover.SortedArray.n = sorted;
    return c;
}
const lineOf = (lines, member) => { const l = lines.filter((x) => x.startsWith('D1 witness ' + member + ':')); return l.length === 1 ? l[0] : ''; };   // '' = not exactly one line
const segs = (line) => line.split(' | ');
function sumRows(summary) {
    const { failed, row } = rowRunner();
    const A = 'StratifiedBitset', B = 'XFastTrie', C = 'YFastTrie', D = 'vEBTree', E = 'RoaringSet';
    const runsA = [fixture(A, 'w', 3e4, 5e4), fixture(A, 'w', 1e5, 5e4), fixture(A, 'log2(w)', 'n/a', 5e4)];
    const runsB = [fixture(B, 'w', 'n/a', 7e4), fixture(B, 'w', 'n/a', 7e4), fixture(B, 'w', 'n/a', 7e4)];
    const runsD = [fixture(D, 'w', 3e4, 5e4), fixture(D, 'w', 'n/a', 5e4)];
    const one = fixture(C, 'log2(w)', 2e4, 5e4), runsE = [fixture(E, 'log2(w)', 1e3, 1e3), fixture(E, 'log2(w)', 1e3, 1e3), fixture(E, 'log2(w)', 1e3, 1e3)];
    const lines = summary([runsA[0], runsB[0], one, runsD[0], runsE[0]], { [A]: runsA, [B]: runsB, [D]: runsD, [E]: runsE });
    row('one-line-per-member', () => lines.length === 6 && [A, B, C, D, E].every((m) => lines.filter((l) => l.startsWith('D1 witness ' + m + ':')).length === 1));
    const a = lineOf(lines, A), b = lineOf(lines, B), c = lineOf(lines, C), d = lineOf(lines, D), e = lineOf(lines, E);
    row('a-axes-differ', () => segs(a)[0].startsWith('D1 witness ' + A + ': axis n/a') && !segs(a)[0].includes('axis w'));
    row('a-range-exact', () => segs(a)[1] === 'crossover vs Scapegoat 30000..100000 n/a 1/3');
    row('a-other-foil-single', () => segs(a)[2] === 'crossover vs SortedArray 50000');
    row('a-no-preliminary', () => !a.includes('PRELIMINARY'));
    row('a-runs-count', () => segs(a)[3] === 'runs 3' && segs(d)[3] === 'runs 2');            // regression pin of the printed run count
    row('b-axes-agree', () => segs(b)[0] === 'D1 witness ' + B + ': axis w');
    row('b-all-na', () => segs(b)[1] === 'crossover vs Scapegoat n/a 3/3');
    row('b-other-foil', () => segs(b)[2] === 'crossover vs SortedArray 70000');
    row('e-single-value-no-range', () => segs(e)[1] === 'crossover vs Scapegoat 1000' && segs(e)[2] === 'crossover vs SortedArray 1000');
    row('e-agree-log2', () => segs(e)[0] === 'D1 witness ' + E + ': axis log2(w)');
    row('d-k-of-K-two-runs', () => segs(d)[1] === 'crossover vs Scapegoat 30000 n/a 1/2' && segs(d)[2] === 'crossover vs SortedArray 50000' && segs(d)[0].endsWith('axis w'));
    row('c-preliminary-one-run', () => segs(c)[0] === 'D1 witness ' + C + ': axis log2(w)' && segs(c)[1] === 'crossover vs Scapegoat 20000' && c.includes('PRELIMINARY'));
    row('no-preliminary-multi', () => !b.includes('PRELIMINARY') && !d.includes('PRELIMINARY') && !e.includes('PRELIMINARY'));
    row('one-preliminary-only', () => lines.filter((l) => l.includes('PRELIMINARY')).length === 1);
    row('no-nan', () => lines.every((l) => !/NaN|undefined/.test(l)));
    row('pointer-line', () => /npm test/.test(lines[lines.length - 1]) && !lines[lines.length - 1].startsWith('D1 witness ' + A));
    row('order-results-first', () => lines.slice(0, 5).map((l) => l.split(':')[0]).join() === [A, B, C, D, E].map((m) => 'D1 witness ' + m).join());
    row('no-runs-arg', () => {
        const l = summary([runsA[0]], undefined);
        return segs(lineOf(l, A))[1] === 'crossover vs Scapegoat 30000' && lineOf(l, A).includes('PRELIMINARY') && !l.some((x) => /NaN|undefined/.test(x));
    });
    // a witnessRuns list that is EMPTY for a member keeps the primary run (JSDoc)
    row('empty-runs-list-keeps-primary', () => {
        const l = summary([runsA[0], one], { [A]: [], [C]: [one] });
        const la = lineOf(l, A);
        return segs(la)[0] === 'D1 witness ' + A + ': axis w' && segs(la)[1] === 'crossover vs Scapegoat 30000' && la.includes('PRELIMINARY') && l.length === 3;
    });
    // the primary is counted ONCE (witnessRuns holds ALL runs, the primary included)
    row('primary-not-twice', () => {
        const l = summary([runsA[0]], { [A]: runsA });
        return segs(lineOf(l, A))[1] === 'crossover vs Scapegoat 30000..100000 n/a 1/3';
    });
    // atFirst / nonMonotone are flagged after the number (an upper bound, a bent crossover)
    row('atFirst-flagged', () => {
        const f = fixture(A, 'w', 64, 5e4); f.nSweep.crossover.Scapegoat.atFirst = true;
        const s1 = segs(lineOf(summary([f], undefined), A))[1];
        return s1.startsWith('crossover vs Scapegoat 64') && s1 !== 'crossover vs Scapegoat 64' && /first|upper/i.test(s1);
    });
    row('nonMonotone-flagged', () => {
        const f = fixture(A, 'w', 256, 5e4); f.nSweep.crossover.Scapegoat.nonMonotone = true;
        const s1 = segs(lineOf(summary([f], undefined), A))[1];
        return s1.startsWith('crossover vs Scapegoat 256') && s1 !== 'crossover vs Scapegoat 256' && /monoton/i.test(s1);
    });
    // a witnessRuns-only member is appended after the results
    row('runs-only-member-appended', () => {
        const l = summary([runsA[0]], { [A]: runsA, [B]: runsB });
        return l.length === 3 && l[1].startsWith('D1 witness ' + B + ':') && segs(l[1])[1] === 'crossover vs Scapegoat n/a 3/3';
    });
    // a crossover n that is 0 / null / negative / NaN is "n/a", never a number
    for (const bad of [0, null, -5, NaN, undefined]) {
        row('bad-crossover-' + String(bad) + '-single', () => {
            const l = summary([fixture(A, 'w', bad, 5e4)], undefined);
            return segs(lineOf(l, A))[1] === 'crossover vs Scapegoat n/a 1/1' && segs(lineOf(l, A))[2] === 'crossover vs SortedArray 50000' && !l.some((x) => /NaN|undefined|null/.test(x));
        });
        row('bad-crossover-' + String(bad) + '-mixed', () => {
            const runs = [fixture(A, 'w', bad, 5e4), fixture(A, 'w', 5000, 5e4)];
            const l = summary([runs[0]], { [A]: runs });
            return segs(lineOf(l, A))[1] === 'crossover vs Scapegoat 5000 n/a 1/2';
        });
    }
    // every run reads axis n/a: the common axis is n/a, never a named axis (one run, and two runs)
    row('all-na-axis', () => {
        const na = [fixture(A, 'n/a', 3e4, 5e4), fixture(A, 'n/a', 3e4, 5e4)];
        const s2 = segs(lineOf(summary([na[0]], { [A]: na }), A))[0], s1 = segs(lineOf(summary([na[0]], undefined), A))[0];
        return [s1, s2].every((s) => s.startsWith('D1 witness ' + A + ': axis n/a') && !/axis (w|log2\(w\))/.test(s));
    });
    return failed;
}
const stubLastWins = (results, runs) => {
    const out = [];
    for (const c of results) {
        const last = ((runs && runs[c.member]) || [c]).slice(-1)[0];
        out.push('D1 witness ' + c.member + ': axis ' + last.uSweep.fit.axis + ' ' + FOILS.map((f) => 'crossover vs ' + f + ' ' + last.nSweep.crossover[f].n).join(' | '));
    }
    return out;
};
// the real summary with one defect: a crossover that is not a positive finite number is printed
const stubPrintsZero = (results, runs) => Witness.witnessSummary(results, runs).map((l) => l.replace(/crossover vs Scapegoat n\/a 1\/1/, 'crossover vs Scapegoat 0'));
T('B5 witnessSummary: every row (exact segments) passes on the real export', () => {
    assert.deepEqual(sumRows(Witness.witnessSummary), []);
});
T('B5 control: a last-wins stub summary and a prints-zero stub are rejected by named rows', () => {
    const r = sumRows(stubLastWins);
    assert.ok(r.includes('a-range-exact') && r.includes('a-axes-differ') && r.includes('c-preliminary-one-run'), r.join());
    const z = sumRows(stubPrintsZero);
    assert.ok(z.includes('bad-crossover-0-single') && z.includes('bad-crossover-null-single'), z.join());
    // the real summary with one defect: a member whose every run reads n/a is printed with a named axis
    const stubNamesNA = (results, runs) => Witness.witnessSummary(results, runs).map((l) => l.replace(': axis n/a (tie)', ': axis w (tie)'));
    assert.deepEqual(sumRows(stubNamesNA), ['all-na-axis']);
});
T('B5 witnessSummary of real cells (no fixtures) prints no NaN / undefined and one line per member', () => {
    const lines = Witness.witnessSummary(SUBJECTS.map((m) => getCell(m)));
    for (const m of SUBJECTS) assert.ok(/PRELIMINARY/.test(lineOf(lines, m)), m);
    assert.ok(lines.every((l) => typeof l === 'string' && !/NaN|undefined/.test(l)));
    assert.ok(lines.slice(0, 5).every((l) => !l.includes('REPORTED')), 'no wide lane in a quick cell');
});
T('B5 witnessSummary: a run holding a U point above 2^30 (LOGLOGN_W32) carries REPORTED; a run without does not; bad inputs throw', () => {
    const w = deepW32Cell();
    const l = Witness.witnessSummary([w]);
    assert.ok(lineOf(l, 'RoaringSet').includes('REPORTED'), lineOf(l, 'RoaringSet'));
    assert.ok(!Witness.witnessSummary([fullCell()]).some((x) => x.includes('REPORTED')));
    const stampedWide = stamp('XFastTrie', 2);
    stampedWide.uSweep.points[2].universe = 2 ** 32;
    assert.ok(lineOf(Witness.witnessSummary([stamp('XFastTrie', 2)]), 'XFastTrie').includes('REPORTED') === false);
    assert.ok(lineOf(Witness.witnessSummary([stampedWide]), 'XFastTrie').includes('REPORTED'));
    // the boundary: a lane AT 2^30 (Matrix.TIMED_U_MAX) is timed, one key above it is REPORTED
    const atMax = stamp('XFastTrie', 2), above = stamp('XFastTrie', 2);
    atMax.uSweep.points[2].universe = 2 ** 30;
    above.uSweep.points[2].universe = 2 ** 30 + 1;
    assert.ok(!lineOf(Witness.witnessSummary([atMax]), 'XFastTrie').includes('REPORTED'), 'U = 2^30 is a timed lane');
    assert.ok(lineOf(Witness.witnessSummary([above]), 'XFastTrie').includes('REPORTED'), 'U = 2^30 + 1 is REPORTED');
    const lane = (c) => tablesOf(Witness.witnessPanel({ subjects: ['XFastTrie'], results: { 'XFastTrie/D1': { witness: c } } }, recorder().render))
        .find((t) => t.head[0] === 'w').rows[2][7];
    assert.equal(lane(atMax), 'timed');
    assert.ok(/REPORTED/.test(lane(above)));
    assert.throws(() => Witness.witnessSummary('x'), TypeError);
    assert.throws(() => Witness.witnessSummary([{}]), /no member/);
    assert.throws(() => Witness.witnessSummary([], []), TypeError);
    assert.throws(() => Witness.witnessSummary([], { A: 5 }), TypeError);
});

// ---- witnessPanel (blocker 3: text cell by cell) ----------------------------------------
function recorder() { const specs = []; return { specs, render: (spec) => { specs.push(spec); return '<svg data-stub="' + specs.length + '"></svg>'; } }; }
function leaves(x, acc) {
    if (typeof x === 'number') acc.nums.push(x);
    else if (typeof x === 'string') acc.strs.push(x);
    else if (x !== null && typeof x === 'object') for (const k of Object.keys(x)) leaves(x[k], acc);
    return acc;
}
const payloadOf = (cells, runs) => {
    const results = {};
    for (const m of Object.keys(cells)) results[m + '/D1'] = { witness: cells[m] };
    return { subjects: SUBJECTS, results, witnessRuns: runs };
};
// <table> -> {head, rows: [[cell text]]}
function tablesOf(html) {
    const out = [];
    for (const t of html.matchAll(/<table>(.*?)<\/table>/g)) {
        const rows = [];
        for (const r of t[1].matchAll(/<tr>(.*?)<\/tr>/g)) {
            const th = [...r[1].matchAll(/<th>(.*?)<\/th>/g)].map((x) => x[1]);
            const td = [...r[1].matchAll(/<td>(.*?)<\/td>/g)].map((x) => x[1]);
            rows.push(th.length > 0 ? { th } : { td });
        }
        out.push({ head: rows[0].th, rows: rows.slice(1).map((x) => x.td) });
    }
    return out;
}
const countNA = (html) => (html.match(/<td>n\/a<\/td>/g) || []).length;
const noZeroCells = (html) => !/<td>(0|0\.0+)<\/td>|<td><\/td>|NaN|undefined|Infinity/.test(html);
const numCell = (text, want, tol) => /^-?\d+(\.\d+)?$/.test(text) && Math.abs(Number(text) - want) <= tol;
// the injected members of the baseline panel: [axis, sc, sa]
const PANEL = {
    StratifiedBitset: ['w', 256, 1024],              // crossover values are grid ns of the stamped cell (64 / 256 / 1024)
    XFastTrie: ['log2(w)', 'n/a', 64],
    YFastTrie: ['n/a', 64, 'n/a'],
    vEBTree: ['w', 1024, 256],
    RoaringSet: ['log2(w)', 'n/a', 'n/a'],
};
const panelCells = () => { const c = {}; SUBJECTS.forEach((m, i) => { const [axis, sc, sa] = PANEL[m]; c[m] = stamp(m, i + 1, { axis, sc, sa }); }); return c; };
const naIn = (m) => PANEL[m].filter((v) => v === 'n/a').length;
function verdictRowsOf(html) { const t = tablesOf(html).find((x) => x.head[0] === 'member'); assert.ok(t, 'verdict table'); return t.rows; }
function checkVerdictRow(row, m, cell, runs) {
    const [axis, sc, sa] = PANEL[m], fit = cell.uSweep.fit;
    assert.equal(row.length, 9, m + ' cells');
    assert.equal(row[0], m);
    assert.equal(row[1], axis, m + ' axis cell');
    assert.equal(row[2], fit.reason === '' ? 'none' : fit.reason, m + ' reason cell');       // regression pin of the printed word
    assert.ok(numCell(row[3], fit.loglog.r2, 5e-5), m + ' r2 loglog ' + row[3]);
    assert.ok(numCell(row[4], fit.log.r2, 5e-5), m + ' r2 log ' + row[4]);
    assert.ok(numCell(row[5], fit.loglog.slope, 5e-4), m + ' slope ' + row[5]);
    for (const [i, v] of [[6, sc], [7, sa]]) {
        if (v === 'n/a') assert.equal(row[i], 'n/a', m + ' crossover cell ' + i);
        else assert.ok(row[i] === String(v) || row[i].startsWith(String(v) + ' '), m + ' crossover cell ' + i + ' ' + row[i]);
    }
    assert.equal(row[8], String(runs), m + ' runs cell');
}
T('witnessPanel: the verdict table prints the INJECTED numbers cell by cell; the n/a count is exactly the injected one; no zero cells', () => {
    const cells = panelCells(), rec = recorder();
    for (const m of SUBJECTS) assert.equal(Witness.shapeErr(cells[m]), '', 'premise ' + m);   // the stamped cells are valid cells
    const html = Witness.witnessPanel(payloadOf(cells, undefined), rec.render);
    const rows = verdictRowsOf(html);
    assert.equal(rows.length, 5);
    SUBJECTS.forEach((m, i) => checkVerdictRow(rows[i], m, cells[m], 1));
    // every `n/a` cell of the page is an injected verdict (axis / crossover); nothing else in these tables is n/a
    const want = SUBJECTS.reduce((s, m) => s + naIn(m), 0);
    assert.equal(countNA(html), want, 'n/a cells');
    assert.ok(noZeroCells(html), 'no 0 / 0.00 / empty cell, no NaN');
    assert.equal(rec.specs.length, 10, 'two charts per member');
});
T('witnessPanel: a member WITHOUT a witness is one row `<td>m</td><td>n/a</td>...` (8 n/a cells); no block for it; the count rises by exactly 8', () => {
    const cells = panelCells();
    const base = Witness.witnessPanel(payloadOf(cells, undefined), recorder().render);
    const cut = { ...cells }; delete cut.YFastTrie;
    const rec = recorder();
    const html = Witness.witnessPanel(payloadOf(cut, undefined), rec.render);
    assert.ok(html.includes('<td>YFastTrie</td><td>n/a</td>'), 'the row text');
    const row = verdictRowsOf(html).find((r) => r[0] === 'YFastTrie');
    assert.deepEqual(row, ['YFastTrie', 'n/a', 'n/a', 'n/a', 'n/a', 'n/a', 'n/a', 'n/a', 'n/a']);
    assert.equal(verdictRowsOf(html).length, 5, 'still one row per subject');
    assert.ok(!html.includes('<h3>YFastTrie</h3>') && base.includes('<h3>YFastTrie</h3>'));
    // YFastTrie had 2 injected n/a cells (axis, SortedArray) in the baseline; the missing row has 8
    assert.equal(countNA(html), countNA(base) - naIn('YFastTrie') + 8, 'n/a cells');
    assert.ok(noZeroCells(html));
    assert.equal(rec.specs.length, 8);
    const none = Witness.witnessPanel({ subjects: SUBJECTS, results: {}, witnessRuns: undefined }, recorder().render);
    assert.equal(countNA(none), 8 * 5, 'five members, eight n/a cells each');
    assert.ok(noZeroCells(none));
    for (const m of SUBJECTS) assert.ok(none.includes('<td>' + m + '</td><td>n/a</td>'), m);
});
T('witnessPanel: an injected n/a crossover / axis / point is TEXT: the count rises by the exact number, charts lose exactly the point, nothing prints 0', () => {
    const cells = panelCells(), base = Witness.witnessPanel(payloadOf(cells, undefined), recorder().render);
    const baseSpecs = recorder(); Witness.witnessPanel(payloadOf(cells, undefined), baseSpecs.render);
    const pts = (specs) => specs.reduce((s, sp) => s + sp.series.reduce((t, se) => t + se.points.length, 0), 0);
    // (a) one crossover verdict n/a: +1 cell
    const a = panelCells(); a.StratifiedBitset.nSweep.crossover.Scapegoat.n = 'n/a';
    const ha = Witness.witnessPanel(payloadOf(a, undefined), recorder().render);
    assert.equal(countNA(ha), countNA(base) + 1);
    assert.deepEqual(verdictRowsOf(ha)[0].slice(6, 8), ['n/a', '1024']);
    // (b) crossover n 0 / null: an n/a verdict, never a printed 0
    for (const bad of [0, null, -3, NaN]) {
        const b = panelCells(); b.StratifiedBitset.nSweep.crossover.SortedArray.n = bad;
        const hb = Witness.witnessPanel(payloadOf(b, undefined), recorder().render);
        assert.equal(verdictRowsOf(hb)[0][7], 'n/a', 'crossover ' + String(bad));
        assert.equal(countNA(hb), countNA(base) + 1, String(bad));
        assert.ok(noZeroCells(hb));
    }
    // (c) one U point with n/a ns + bytes: 4 n/a cells (bytes, med, min, max), the U chart loses exactly that point
    const c = panelCells(); const p = c.XFastTrie.uSweep.points[1];
    p.ns = { med: 'n/a', min: 'n/a', max: 'n/a' }; p.reps = ['n/a', 'n/a']; p.bytes = 'n/a';
    const recC = recorder(); const hc = Witness.witnessPanel(payloadOf(c, undefined), recC.render);
    assert.equal(countNA(hc), countNA(base) + 4);
    assert.equal(pts(recC.specs), pts(baseSpecs.specs) - 1, 'the chart drops the n/a point');
    assert.ok(noZeroCells(hc));
    const ut = tablesOf(hc).filter((t) => t.head[0] === 'w')[1];     // the second member with a U table is XFastTrie
    assert.deepEqual(ut.rows[1].slice(3, 7), ['n/a', 'n/a', 'n/a', 'n/a']);
    for (const s of recC.specs) { const l = leaves(s, { nums: [], strs: [] }); assert.ok(l.nums.every(Number.isFinite) && !l.strs.includes('n/a')); }
    // (d) a foil entry 'n/a' at an n point: its ns + bytes cells are n/a (+2), the chart loses one point
    const d = panelCells(); d.vEBTree.nSweep.points[0].foils.Scapegoat = 'n/a';
    const recD = recorder(); const hd = Witness.witnessPanel(payloadOf(d, undefined), recD.render);
    assert.equal(countNA(hd), countNA(base) + 2);
    assert.equal(pts(recD.specs), pts(baseSpecs.specs) - 1);
    assert.ok(noZeroCells(hd));
});
T('witnessPanel: chart specs are {type:line} with the injected numbers only; the primary run and witnessRuns count are printed', () => {
    const cells = panelCells(), rec = recorder();
    const runs = { StratifiedBitset: [fixture('StratifiedBitset', 'w', 3e4, 5e4), fixture('StratifiedBitset', 'w', 1e5, 5e4), fixture('StratifiedBitset', 'w', 'n/a', 5e4)] };
    const html = Witness.witnessPanel(payloadOf(cells, runs), rec.render);
    for (const s of rec.specs) {
        assert.equal(s.type, 'line');
        const l = leaves(s, { nums: [], strs: [] });
        assert.ok(l.nums.length > 0 && l.nums.every(Number.isFinite), 'finite numbers');
        assert.ok(!l.strs.includes('n/a'), 'no n/a inside a chart spec');
    }
    // U chart of the first member: y = the injected med of each point
    const u0 = rec.specs[0].series[0].points.map((p) => p.y);
    assert.deepEqual(u0, cells.StratifiedBitset.uSweep.points.map((p) => p.ns.med));
    const rows = verdictRowsOf(html);
    assert.equal(rows[0][8], '3', 'runs cell of a member with 3 runs');
    assert.equal(rows[1][8], '1');
    assert.ok(html.includes('crossover vs Scapegoat 30000..100000 n/a 1/3'), 'the summary note carries the run range');
    assert.ok(noZeroCells(html));
});
T('witnessPanel: the U table, the n-sweep table and BOTH chart specs carry the injected numbers cell by cell (x = universe / n, y = the med of the named lane)', () => {
    const cells = panelCells(), rec = recorder();
    const html = Witness.witnessPanel(payloadOf(cells, undefined), rec.render);
    const nts = tablesOf(html).filter((t) => t.head[0] === 'n'), uts = tablesOf(html).filter((t) => t.head[0] === 'w');
    assert.equal(nts.length, 5);
    assert.equal(uts.length, 5);
    assert.equal(rec.specs.length, 10);
    SUBJECTS.forEach((m, i) => {
        const c = cells[m];
        assert.deepEqual(nts[i].head, ['n', 'universe', 'bytes', 'ns/op med', 'min', 'max', 'Scapegoat ns/op', 'Scapegoat bytes', 'SortedArray ns/op', 'SortedArray bytes'], m);
        assert.equal(nts[i].rows.length, 3);
        c.nSweep.points.forEach((p, j) => {
            const r = nts[i].rows[j], at = m + ' n row ' + j + ': ' + r;
            assert.deepEqual([r[0], r[1], r[2], r[7], r[9]], [String(p.n), String(p.universe), String(p.bytes), String(p.foils.Scapegoat.bytes), String(p.foils.SortedArray.bytes)], at);
            assert.ok(numCell(r[3], p.ns.med, 0.0051) && numCell(r[4], p.ns.min, 0.0051) && numCell(r[5], p.ns.max, 0.0051), at);
            assert.ok(numCell(r[6], p.foils.Scapegoat.ns.med, 0.0051) && numCell(r[8], p.foils.SortedArray.ns.med, 0.0051), at);
        });
        assert.equal(uts[i].rows.length, 3);
        c.uSweep.points.forEach((p, j) => {
            const r = uts[i].rows[j], at = m + ' U row ' + j + ': ' + r;
            assert.deepEqual([r[0], r[1], r[2], r[3], r[7]], [String(p.w), String(p.universe), String(p.n), String(p.bytes), 'timed'], at);
            assert.ok(numCell(r[4], p.ns.med, 0.0051) && numCell(r[5], p.ns.min, 0.0051) && numCell(r[6], p.ns.max, 0.0051), at);
        });
        const u = rec.specs[2 * i], n = rec.specs[2 * i + 1];
        assert.deepEqual(u.series.map((s) => s.name), [m]);
        assert.deepEqual(u.series[0].points, c.uSweep.points.map((p) => ({ x: p.universe, y: p.ns.med })), m + ' U chart');
        assert.deepEqual(n.series.map((s) => s.name), [m, 'Scapegoat', 'SortedArray']);
        assert.deepEqual(n.series[0].points, c.nSweep.points.map((p) => ({ x: p.n, y: p.ns.med })), m + ' n chart, member');
        FOILS.forEach((f, k) => assert.deepEqual(n.series[k + 1].points, c.nSweep.points.map((p) => ({ x: p.n, y: p.foils[f].ns.med })), m + ' n chart, ' + f));
    });
});
T('witnessPanel: a real LOGLOGN_W32 cell labels the 2^32 lane REPORTED, the others timed (panel table); a dropped point is a table row', () => {
    const w = deepW32Cell(), html = Witness.witnessPanel({ subjects: ['RoaringSet'], results: { 'RoaringSet/D1': { witness: w } } }, recorder().render);
    const ut = tablesOf(html).find((t) => t.head[0] === 'w');
    assert.equal(ut.rows.length, 5);
    ut.rows.forEach((r, i) => {
        const p = w.uSweep.points[i];
        assert.equal(r[0], String(p.w));
        assert.equal(r[1], String(p.universe));
        assert.equal(r[2], '16');
        assert.equal(r[3], String(p.bytes));
        assert.ok(numCell(r[4], p.ns.med, 0.0051) && numCell(r[5], p.ns.min, 0.0051) && numCell(r[6], p.ns.max, 0.0051), 'ns cells ' + r);
        if (p.universe > 2 ** 30) assert.ok(/REPORTED/.test(r[7]), 'lane ' + r[7]); else assert.equal(r[7], 'timed');
    });
    assert.deepEqual(ut.rows.map((r) => /REPORTED/.test(r[7])), [false, false, false, false, true]);
    const dt = tablesOf(html).find((t) => t.head[0] === 'sweep');
    assert.equal(dt.rows.length, 7);
    assert.deepEqual(dt.rows.map((r) => r[0]), new Array(7).fill('n-sweep'));
    dt.rows.forEach((r, i) => { assert.ok(r[1].includes(String(w.nSweep.dropped[i].n)), r[1]); assert.equal(r[2], 'RoaringSet'); assert.ok(r[3].length > 0 && r[3] !== 'n/a'); });
    // a quick cell with a dropped U point
    const c = Witness.witnessCell('XFastTrie', { quick: true, seed: SEED, n: 8192 });
    const h2 = Witness.witnessPanel({ subjects: ['XFastTrie'], results: { 'XFastTrie/D1': { witness: c } } }, recorder().render);
    const d2 = tablesOf(h2).find((t) => t.head[0] === 'sweep');
    assert.equal(d2.rows.length, 1);
    assert.equal(d2.rows[0][0], 'U-sweep');
    assert.ok(d2.rows[0][1].includes('12'));
    assert.ok(d2.rows[0][3].length > 0 && !/[<>&"]/.test(c.uSweep.dropped[0].reason), 'premise: a reason with nothing to escape');
    assert.equal(d2.rows[0][3], c.uSweep.dropped[0].reason, 'the printed reason is the reason of the cell');
    assert.ok(!tablesOf(html).concat(tablesOf(h2)).some((t) => t.rows.some((r) => r.includes('0.00'))));
});
T('witnessPanel: a subject name and a reason are HTML-escaped (no raw < > & " from the data)', () => {
    const nasty = '<i>&"x';
    const c = stamp('YFastTrie', 1);
    c.uSweep.dropped = [{ w: 28, universe: 2 ** 28, reason: 'a<b & "c"' }];
    const html = Witness.witnessPanel({ subjects: [nasty, 'YFastTrie'], results: { 'YFastTrie/D1': { witness: c } } }, recorder().render);
    assert.ok(html.includes('<td>&lt;i&gt;&amp;&quot;x</td><td>n/a</td>'), 'escaped subject cell');
    assert.ok(!html.includes('<i>') && !html.includes('a<b'), 'no raw markup');
    assert.ok(html.includes('a&lt;b &amp; &quot;c&quot;'), 'escaped reason');
});
T('witnessPanel: real quick cells print no NaN / undefined / zero cell; bad inputs throw', () => {
    const cells = {}; for (const m of SUBJECTS) cells[m] = getCell(m);
    const html = Witness.witnessPanel(payloadOf(cells, undefined), recorder().render);
    // real timings: a measured slope or r2 may honestly print 0.000 / 0.0000, so the zero rule is applied to the point tables only
    // (an ns/op or a byte count is never 0); the injected panels above gate the zero rule on every table
    assert.ok(!/<td><\/td>|NaN|undefined|Infinity/.test(html), 'no empty cell, no NaN / undefined / Infinity');
    assert.ok(!tablesOf(html).filter((t) => t.head[0] !== 'member').some((t) => t.rows.some((r) => r.some((x) => /^(0|0\.0+)$/.test(x)))), 'no zero in a point table');
    assert.equal(verdictRowsOf(html).length, 5);
    assert.ok(tablesOf(html).filter((t) => t.head[0] === 'w').every((t) => t.rows.every((r) => r[7] === 'timed')));
    assert.throws(() => Witness.witnessPanel(null, recorder().render), TypeError);
    assert.throws(() => Witness.witnessPanel({ subjects: [] }, 5), TypeError);
});

// ---- B6: one --expose-gc child (the allocation lane is ported from test/torture.mjs) ----------------------
// Semi-space pin (torture.mjs semiFlagErr): the new-space window is calibrated under V8's default young generation.
const SEMI_FLAG = /semi[-_]space|young[-_]generation/;
function semiFlagErr(argv, nodeOptions) {
    if (!Array.isArray(argv)) return 'execArgv is not an array';
    const opts = typeof nodeOptions === 'string' ? nodeOptions.split(/\s+/) : [];
    for (const a of argv.concat(opts)) if (typeof a === 'string' && SEMI_FLAG.test(a)) return 'semi-space flag ' + a;
    return null;
}
const NS_K = 65536;                                          // ops per new-space window
const NS_W = 16;                                             // windows: 16 x 65536 = 2^20 ops (window 0 printed, not floored)
async function childMain() {
    const out = { hasGc: typeof globalThis.gc === 'function' };
    try {
        if (!out.hasGc) throw new Error('--expose-gc is missing in the child');
        out.window = NS_K;
        out.windows = NS_W;
        out.semi = semiFlagErr(process.execArgv, process.env.NODE_OPTIONS);
        out.semiControl = semiFlagErr(['--expose-gc'], '') === null && semiFlagErr(['--max-semi-space-size=4'], '') !== null &&
            semiFlagErr([], '--min-semi-space-size=1') !== null;
        const { getHeapSpaceStatistics } = await import('node:v8');
        const { createLeakTracker } = await import('@zakkster/lite-leak');
        const settle = (ms) => new Promise((r) => setTimeout(r, ms));
        const SINK = new Int32Array(1);
        const newSpaceUsed = () => {
            const a = getHeapSpaceStatistics();
            for (let j = 0; j < a.length; j++) if (a[j].space_name === 'new_space') return a[j].space_used_size;
            return -1;
        };
        // torture.mjs nsLane: gc() BEFORE a window only (never between its two anchors); a window that scavenged
        // (end < start) is discarded; min over windows 1..NS_W-1; null = not measured (valid < NS_W / 2)
        const nsLane = (fn) => {
            for (let i = 0; i < NS_K * 2; i++) fn(i);
            let min = -1, first = -1, valid = 0;
            for (let w = 0; w < NS_W; w++) {
                globalThis.gc();
                const a = newSpaceUsed();
                for (let i = 0; i < NS_K; i++) fn(i);
                const z = newSpaceUsed();
                if (a < 0 || z < 0 || z < a) continue;
                const d = z - a;
                if (w === 0) { first = d; continue; }
                valid++;
                if (min < 0 || d < min) min = d;
            }
            return valid >= (NS_W >>> 1) ? { min, first, valid } : null;
        };
        const emptyFn = function empty(i) { SINK[0] = (SINK[0] + (i & 1)) | 0; };
        const base = nsLane(emptyFn);
        out.base = base;
        const bpo = (fn) => { const r = nsLane(fn); return r === null || base === null ? null : Math.max(0, r.min - base.min) / NS_K; };
        out.timed = {};
        for (const m of SUBJECTS) {
            const s = Subjects.makeSubject(m, { seed: SEED, universe: 2 ** 20, n: 4096, quick: true });
            out.timed[m] = bpo((i) => { s.op(); });
        }
        const cs = Subjects.makeSubject('StratifiedBitset', { seed: SEED, universe: 2 ** 20, n: 4096, quick: true });
        const ring = new Array(64).fill(null);               // escapes (no escape analysis); overwritten within 64 ops (no pretenuring)
        out.control = bpo((i) => { cs.op(); ring[i & 63] = [i]; });
        const noop = () => {};
        const mk = (name) => createLeakTracker({ name, onLeak: () => {}, onError: () => {}, onWarning: () => {} });
        const churn = (tracker, held, cycles, members) => {      // own frame, so no register pins the last instance
            let tracked = 0;
            for (let c = 0; c < cycles; c++) {
                for (const m of members) {
                    Witness.witnessCell(m, { quick: true, seed: 0x1000 + c, onBuild: (o) => { tracker.track(o, noop, 'bw', { audit: true }); tracked++; if (held) held.push(o); } });
                }
            }
            return tracked;
        };
        const drain = async (tracker) => {
            let live = tracker.size();
            for (let g = 0; g < 20 && live > 0; g++) { globalThis.gc(); await settle(25); live = tracker.size(); }
            return live;
        };
        const t1 = mk('bw-free');
        out.tracked = churn(t1, null, 16, SUBJECTS);
        out.size = await drain(t1);
        const t2 = mk('bw-held'), held = [];
        out.heldTracked = churn(t2, held, 1, ['YFastTrie']);
        out.heldSize = await drain(t2);
        out.heldKept = held.length;
    } catch (e) {
        out.error = String(e && e.stack || e);
    }
    process.stdout.write('BWJSON ' + JSON.stringify(out) + '\n');
    process.exitCode = out.error ? 1 : 0;                   // never process.exit() (LEDGER #67)
}
if (CHILD) await childMain();

let childOut = null;
function runChild() {
    if (childOut) return childOut;
    // an EXPLICIT env: nothing inherited (no NODE_OPTIONS, no ambient BENCH_* / LOGLOGN_*)
    const r = spawnSync(process.execPath, ['--expose-gc', fileURLToPath(import.meta.url)], { env: { BENCH_WITNESS_CHILD: '1' }, encoding: 'utf8', timeout: 60000 });
    // classified from the OUTPUT: the marker line + JSON; a timeout or an exit code only decorates the message
    const line = (r.stdout || '').split('\n').filter((l) => l.startsWith('BWJSON ')).pop();
    assert.ok(line, 'child printed no verdict (status ' + r.status + ', signal ' + r.signal + ', ' + (r.error && r.error.message) + '); stderr: ' + String(r.stderr).slice(0, 400));
    childOut = JSON.parse(line.slice(7));
    return childOut;
}
T('B6 semi-space pin: the check is not blind (controls: each semi-space / young-generation flag is caught)', () => {
    assert.equal(semiFlagErr(['--expose-gc'], ''), null);
    assert.notEqual(semiFlagErr(['--expose-gc', '--max-semi-space-size=4'], ''), null);
    assert.notEqual(semiFlagErr(['--expose-gc', '--min-semi-space-size=1'], ''), null);
    assert.notEqual(semiFlagErr(['--expose-gc'], '--max-semi-space-size=16'), null);
    assert.notEqual(semiFlagErr(['--expose-gc'], '--semi-space-growth-factor=2'), null);
    assert.notEqual(semiFlagErr(['--max-young-generation-size-mb=8'], undefined), null);
    assert.notEqual(semiFlagErr('x', ''), null);
});
T('B6 child: --expose-gc present (missing is a FAIL, never a skip), no child error, default new space', () => {
    const o = runChild();
    assert.equal(o.hasGc, true);
    assert.equal(o.error, undefined, String(o.error));
    assert.equal(o.semi, null, 'the child runs under the default young generation');
    assert.equal(o.semiControl, true);
});
T('B6 allocation lane: the witness timed lane reads <= 0.05 B/op in 16 x 65536 new-space windows per member; a transient [i] per op reads >= 16 B/op at the same size', () => {
    // thresholds as test/torture.mjs: the empty-fn baseline (the getHeapSpaceStatistics readout) is subtracted, the min over windows
    // strips its jitter. measured 2026-12-08 (see the run log in the unit report): see the numbers in the message on a failure.
    const o = runChild();
    assert.equal(o.window, 65536, 'window size (the spec: windows of 65536 ops)');
    assert.equal(o.window * o.windows, 2 ** 20, '2^20 ops in all');
    assert.ok(o.base !== null && o.base.valid >= 8, 'empty-fn baseline measured: ' + JSON.stringify(o.base));
    // the ceiling of test/torture.mjs (NS_BASE_MAX = 4096 B per window): a baseline that allocates would calibrate a real box away
    assert.ok(Number.isInteger(o.base.min) && o.base.min >= 0 && o.base.min <= 4096, 'empty-fn baseline window ' + o.base.min + ' B is above the 4096 B ceiling');
    for (const m of SUBJECTS) {
        assert.ok(typeof o.timed[m] === 'number' && Number.isFinite(o.timed[m]), m + ': null (not measured) is a FAIL, never a 0');
        assert.ok(o.timed[m] <= 0.05, m + ' ' + o.timed[m] + ' B/op (baseline window ' + o.base.min + ' B)');
    }
    assert.ok(typeof o.control === 'number' && Number.isFinite(o.control), 'control not measured');
    assert.ok(o.control >= 16, 'control ' + o.control + ' B/op');
});
T('B6 leak lane: EXACTLY 1200 instances tracked (16 cycles x 5 members x 15) and tracker.size() === 0 after gc; a ref-holding control stays > 0', () => {
    const o = runChild();
    assert.equal(o.tracked, 16 * 5 * 15);
    assert.equal(o.size, 0);
    assert.equal(o.heldTracked, 15);
    assert.equal(o.heldKept, 15);
    assert.ok(o.heldSize > 0, 'control must stay > 0, got ' + o.heldSize);
});
