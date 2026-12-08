/**
 * @zakkster/lite-loglogn -- benchmark dimension 1 witness (U-sweep double-log fit
 * + n-sweep crossover against the O(log n) foils).
 *
 * Repo-only dev infra. NOT part of the published tarball (not in package.json
 * files[]), NOT loaded by LogLogN.js. Contract: plan AD-17
 * (.handoff/PLAN-bench-adopt.md).
 *
 * Both sweeps measure the WALL TIME of one strict `successor` per op, through the
 * lanes of Subjects.mjs (one function literal per receiver class) inside
 * Harness.collect. Nothing here counts steps or probes: counts are the
 * DETERMINISTIC gates of `npm test`, and a count is not a time.
 *
 *   U-sweep   n fixed, universe 2^w over a width grid. The per-point medians are
 *             fitted twice, on x = log2(w) (double-log in U) and on x = w (log in
 *             U). The verdict `axis` is the better fit, or "n/a" when the two
 *             fits are closer than AXIS_MARGIN, when a rep disagrees with the
 *             median fit, or when there is too little to fit. Over a short width
 *             grid the two axes are nearly collinear, so "n/a" is the common and
 *             honest output.
 *   n-sweep   universe fixed, n over a grid; the member against a lite-logn
 *             Scapegoat and a lite-logn SortedArray over the SAME keys and the
 *             SAME query ring. `crossover` is the smallest grid n from which the
 *             member wins at every later grid point, else "n/a". It is a grid
 *             value, never interpolated.
 *
 * Order: point-outer, rep-inner. Every instance of a point is built once, checked
 * against the foils (a mismatch throws `[bench] witness: foil disagrees`), timed
 * for R reps with the lane order rotated per rep, then dropped before the next
 * point is built. Between two samples of a point nothing is allocated here.
 *
 * Reading the numbers: `reps` / ns.min / ns.max are the spread WITHIN one run. One
 * run is PRELIMINARY; witnessSummary ranges across the runs it is given. A lane at
 * a universe above Matrix.TIMED_U_MAX (w = 32) is REPORTED and labelled: its keys
 * may leave the small-integer range, which is outside the 0 B/op statements.
 *
 * Fails closed: an unknown member throws `[bench] unhandled member`; an unknown
 * option throws; a point Matrix.supportsUniverse refuses goes to `dropped[]` with
 * a reason; "n/a" is always the string, never 0 / null / NaN; a throw inside a
 * build or a lane is a failed cell and propagates.
 */

import { makeSubject, makeBaseline, answerHash } from './Subjects.mjs';
import {
    NA, SUBJECTS, BYTE_BUDGET, TIMED_U_MAX, UNIVERSE_MIN, UNIVERSE_CAP,
    nCapFor, footprintBytes, supportsUniverse,
} from './Matrix.mjs';
import { DEFAULT_SEED, collect, median, foldHash, gcNow } from './Harness.mjs';
import { fitLogLinear, witnessWidths } from '../test/witness.mjs';

/**
 * Two fits whose r2 differ by less than this are a tie (axis "n/a"). About half
 * of the r2 gap a noiseless pure-log2(w) series leaves between the two axes over
 * w 16..32 (the hand-derived figure is in plan assertion B1).
 */
export const AXIS_MARGIN = 0.005;

/** The two axis verdicts a fit can name. */
const AXIS_LOGLOG = 'log2(w)';
const AXIS_LOG = 'w';

/** The timed foils of the n-sweep, in lane order (lite-logn, built by Subjects.makeBaseline). */
const FOILS = ['Scapegoat', 'SortedArray'];

/** The foil every point of both sweeps is checked against before it is timed. */
const CHECK_FOIL = 'SortedArray';

/**
 * Quick (in-process gate) sizes: widths 12 / 16 / 20 at n 256; n-sweep at
 * universe 2^20 over n 64 / 256 / 1024; 2 reps of 5 samples of 4096 ops.
 */
const QUICK_WIDTHS = [12, 16, 20];
const QUICK_N = 256;
const QUICK_UNIVERSE = 2 ** 20;
const QUICK_NS = [64, 256, 1024];
const QUICK_BATCH = 4096;
const QUICK_SAMPLES = 5;
const QUICK_REPS = 2;

/**
 * Full sizes: widths from witnessWidths (16 / 20 / 24 / 28, plus 32 on `--w32` or
 * LOGLOGN_W32=1) at n 4096; n-sweep at universe 2^28 over the grid of
 * test/witness.mjs WITNESS_NS up to 1e6, with 3e6 and 1e7 only on `deep` (plan
 * AD-5); 5 reps of 31 samples of 8192 ops. Harness.collect runs its own 2 warm-up
 * rounds before the samples of every rep.
 */
const FULL_N = 4096;
const FULL_UNIVERSE = 2 ** 28;
const FULL_NS = [1e3, 3e3, 1e4, 3e4, 1e5, 3e5, 1e6];
const DEEP_NS = [3e6, 1e7];
const FULL_BATCH = 8192;
const FULL_SAMPLES = 31;
const FULL_REPS = 5;

/** The Scapegoat foil is built only up to this n (its build time; test/witness.mjs keeps the same cap). */
const SCAPEGOAT_N_MAX = 1e6;

/** The start value of keysHash (the FNV offset basis Harness.foldHash documents). */
const HASH_START = 0x811c9dc5;

/** The option keys witnessCell accepts: the five Subjects keys plus two Witness-local ones. */
const OPT_KEYS = ['seed', 'universe', 'n', 'quick', 'deep', 'onBuild', 'baseline'];

/** The `reason` values of a fit. */
const REASONS = ['', 'points', 'non-finite', 'flat', 'tie', 'reps-disagree'];

/** Series colours of the panel charts (member, Scapegoat, SortedArray). */
const PANEL_COLORS = ['#2563eb', '#dc2626', '#059669'];

// ---------------------------------------------------------------------------
// Small predicates (cold).
// ---------------------------------------------------------------------------

/** True iff v is a finite number > 0. */
function isPos(v) {
    return typeof v === 'number' && v > 0 && v < Infinity;
}

/** True iff v is an integer >= 1. */
function isPosInt(v) {
    return typeof v === 'number' && Number.isInteger(v) && v >= 1;
}

/** True iff v is an integer in [0, 2^32 - 1]. */
function isU32(v) {
    return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 4294967295;
}

/** True iff v is an Array or a typed array. */
function isList(v) {
    return Array.isArray(v) || (ArrayBuffer.isView(v) && !(v instanceof DataView));
}

/** True iff v is a non-null object that is not an array. */
function isRecord(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// ---------------------------------------------------------------------------
// fitAxes (pure).
// ---------------------------------------------------------------------------

/** Cold. The "nothing to fit" answer: axis and both fits are the string "n/a". */
function noFit(reason) {
    return { axis: NA, loglog: NA, log: NA, reason };
}

/**
 * Fits ns/op against the two candidate axes of a U-sweep and names the better one.
 * `loglog` is the least-squares fit on x = log2(w), `log` the fit on x = w, each
 * `{slope, intercept, r2}`.
 *
 *   fewer than 3 points or a length mismatch      axis "n/a", both fits "n/a", reason 'points'
 *   a w that is not finite and > 0, a y that is
 *   not finite, or a fit that is not finite       axis "n/a", both fits "n/a", reason 'non-finite'
 *   every y equal                                 axis "n/a", both fits "n/a", reason 'flat'
 *   |loglog.r2 - log.r2| < AXIS_MARGIN            axis "n/a", fits numeric,    reason 'tie'
 *   otherwise                                     axis 'log2(w)' or 'w' (the larger r2), reason ''
 *
 * @param {ArrayLike<number>} ws universe bit-widths
 * @param {ArrayLike<number>} ys ns/op at each width
 * @returns {{axis:'log2(w)'|'w'|'n/a', loglog:{slope:number, intercept:number, r2:number}|'n/a',
 *   log:{slope:number, intercept:number, r2:number}|'n/a', reason:string}}
 */
export function fitAxes(ws, ys) {
    if (!isList(ws) || !isList(ys) || ws.length !== ys.length || ws.length < 3) return noFit('points');
    const len = ws.length;
    const xsLog = new Array(len);
    const xsLin = new Array(len);
    const yv = new Array(len);
    let flat = true;
    for (let i = 0; i < len; i++) {
        const w = ws[i];
        const y = ys[i];
        if (!isPos(w)) return noFit('non-finite');
        if (typeof y !== 'number' || !Number.isFinite(y)) return noFit('non-finite');
        xsLog[i] = Math.log2(w);
        xsLin[i] = w;
        yv[i] = y;
        if (y !== ys[0]) flat = false;
    }
    if (flat) return noFit('flat');
    const a = fitLogLinear(xsLog, yv);
    const b = fitLogLinear(xsLin, yv);
    if (!Number.isFinite(a.slope) || !Number.isFinite(a.intercept) || !Number.isFinite(a.r2) ||
        !Number.isFinite(b.slope) || !Number.isFinite(b.intercept) || !Number.isFinite(b.r2)) {
        return noFit('non-finite');
    }
    const loglog = { slope: a.slope, intercept: a.intercept, r2: a.r2 };
    const log = { slope: b.slope, intercept: b.intercept, r2: b.r2 };
    if (Math.abs(loglog.r2 - log.r2) < AXIS_MARGIN) return { axis: NA, loglog, log, reason: 'tie' };
    return { axis: loglog.r2 > log.r2 ? AXIS_LOGLOG : AXIS_LOG, loglog, log, reason: '' };
}

// ---------------------------------------------------------------------------
// crossover (pure).
// ---------------------------------------------------------------------------

/** Cold. A WIN: both entries are finite numbers > 0 and the member is strictly faster. */
function isWin(m, f) {
    return isPos(m) && isPos(f) && m < f;
}

/**
 * The crossover of a member against one foil over a grid: the smallest grid n
 * from which the member wins at EVERY later grid point (the rule test/witness.mjs
 * applies to its gated lanes, restated here because it is module-private there).
 * `member` and `foil` are aligned with `ns`; an entry is a finite ns/op > 0 or the
 * string "n/a" (not measured). Equal is not a win; an "n/a" on either side is not
 * a win.
 *
 * @param {ArrayLike<number>} ns the grid, each a finite number > 0
 * @param {Array<number|'n/a'>} member
 * @param {Array<number|'n/a'>} foil
 * @returns {{n:number|'n/a', atFirst:boolean, nonMonotone:boolean}} n is an
 *   element of ns or the string "n/a" (never 0, null or an interpolated value);
 *   atFirst = the member already wins at ns[0], so n is only an upper bound;
 *   nonMonotone = some win sits before a non-win.
 */
export function crossover(ns, member, foil) {
    if (!isList(ns) || ns.length === 0) {
        throw new Error('[bench] witness: crossover needs a non-empty ns');
    }
    if (!isList(member) || !isList(foil) || member.length !== ns.length || foil.length !== ns.length) {
        throw new Error('[bench] witness: crossover needs member and foil aligned with ns (length ' + ns.length + ')');
    }
    const len = ns.length;
    for (let i = 0; i < len; i++) {
        if (!isPos(ns[i])) {
            throw new Error('[bench] witness: crossover ns[' + i + '] must be a finite number > 0; got ' + String(ns[i]));
        }
    }
    let k = len;
    while (k > 0 && isWin(member[k - 1], foil[k - 1])) k--;
    let seenWin = false;
    let nonMonotone = false;
    for (let i = 0; i < len; i++) {
        if (isWin(member[i], foil[i])) seenWin = true;
        else if (seenWin) nonMonotone = true;
    }
    return { n: k === len ? NA : ns[k], atFirst: k === 0, nonMonotone };
}

// ---------------------------------------------------------------------------
// Options (cold).
// ---------------------------------------------------------------------------

/** Cold. Levenshtein distance of two short strings (did-you-mean only). */
function editDistance(a, b) {
    const m = a.length;
    const n = b.length;
    let prev = new Array(n + 1);
    let cur = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
        cur[0] = i;
        for (let j = 1; j <= n; j++) {
            const sub = prev[j - 1] + (a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1);
            const del = prev[j] + 1;
            const ins = cur[j - 1] + 1;
            cur[j] = sub < del ? (sub < ins ? sub : ins) : (del < ins ? del : ins);
        }
        const t = prev;
        prev = cur;
        cur = t;
    }
    return prev[n];
}

/** Cold. The did-you-mean tail of an unknown-option error. */
function optionHint(key) {
    if (typeof key === 'string') {
        const lower = key.toLowerCase();
        for (const k of OPT_KEYS) {
            if (editDistance(lower, k.toLowerCase()) <= 2) return '; did you mean "' + k + '"?';
        }
    }
    return '; valid keys: ' + OPT_KEYS.join(', ');
}

/**
 * Cold. Reads the one options door of witnessCell: undefined, or a PLAIN object
 * with only the keys of OPT_KEYS. A key left undefined takes its default (quick:
 * n 256, universe 2^20; full: n 4096, universe 2^28). Throws before anything is
 * built.
 * @param {*} opts
 * @returns {{seed:number, universe:number, n:number, quick:boolean, deep:boolean,
 *   onBuild:(Function|undefined), baseline:Function}}
 */
function readOpts(opts) {
    if (opts === undefined) opts = {};
    if (opts === null || typeof opts !== 'object' || Array.isArray(opts)) {
        throw new TypeError('[bench] witness: opts must be a plain object {' + OPT_KEYS.join(', ') + '}');
    }
    const proto = Object.getPrototypeOf(opts);
    if (proto !== Object.prototype && proto !== null) {
        throw new TypeError('[bench] witness: opts must be a plain object {' + OPT_KEYS.join(', ') + '}');
    }
    for (const key of Reflect.ownKeys(opts)) {
        if (!OPT_KEYS.includes(key)) throw new Error('[bench] unknown option: ' + String(key) + optionHint(key));
    }
    if (opts.quick !== undefined && typeof opts.quick !== 'boolean') {
        throw new TypeError('[bench] witness: opts.quick must be a boolean; got ' + typeof opts.quick);
    }
    if (opts.deep !== undefined && typeof opts.deep !== 'boolean') {
        throw new TypeError('[bench] witness: opts.deep must be a boolean; got ' + typeof opts.deep);
    }
    if (opts.onBuild !== undefined && typeof opts.onBuild !== 'function') {
        throw new TypeError('[bench] witness: opts.onBuild must be a function; got ' + typeof opts.onBuild);
    }
    if (opts.baseline !== undefined && typeof opts.baseline !== 'function') {
        throw new TypeError('[bench] witness: opts.baseline must be a function; got ' + typeof opts.baseline);
    }
    const quick = opts.quick === true;
    const seed = opts.seed === undefined ? DEFAULT_SEED : opts.seed;
    if (!isU32(seed)) {
        throw new Error('[bench] seed must be a uint32 integer in [0, 2^32-1]; got ' + String(opts.seed));
    }
    const universe = opts.universe === undefined ? (quick ? QUICK_UNIVERSE : FULL_UNIVERSE) : opts.universe;
    if (!isPosInt(universe) || universe < 2 || universe > 4294967296) {
        throw new Error('[bench] witness: opts.universe must be an integer in [2, 2^32]; got ' + String(opts.universe));
    }
    const n = opts.n === undefined ? (quick ? QUICK_N : FULL_N) : opts.n;
    if (!isPosInt(n)) {
        throw new Error('[bench] witness: opts.n must be an integer >= 1; got ' + String(opts.n));
    }
    return {
        seed, universe, n, quick, deep: opts.deep === true,
        onBuild: opts.onBuild,
        baseline: opts.baseline === undefined ? makeBaseline : opts.baseline,
    };
}

// ---------------------------------------------------------------------------
// Point helpers (cold: they run before and after the timed reps of a point).
// ---------------------------------------------------------------------------

/** Cold. w = ceil(log2 U): the smallest w with 2^w >= U (an exact integer loop). */
function bitsOf(universe) {
    let w = 0;
    let p = 1;
    while (p < universe) { p *= 2; w++; }
    return w;
}

/**
 * Cold. Why Matrix.supportsUniverse refuses a point, in words. The byte figure is
 * the closed form Matrix.footprintBytes (nothing is built to state it).
 */
function dropReason(member, universe, n) {
    if (universe < UNIVERSE_MIN[member] || universe > UNIVERSE_CAP[member]) {
        return 'universe ' + universe + ' is outside the bounds of ' + member + ' [' + UNIVERSE_MIN[member] +
            ', ' + UNIVERSE_CAP[member] + ']';
    }
    const cap = nCapFor(member, universe);
    if (n > cap) return 'n ' + n + ' is above the key cap of ' + member + ' at this universe (' + cap + ')';
    return 'footprint ' + footprintBytes(member, universe, n) + ' B (Matrix.footprintBytes, not built) is over ' +
        'Matrix.BYTE_BUDGET ' + BYTE_BUDGET + ' B';
}

/** Cold. Folds the stored keys into a uint32 (Harness.foldHash from HASH_START). */
function hashKeys(keys) {
    let h = HASH_START;
    for (let i = 0; i < keys.length; i++) h = foldHash(h, keys[i]);
    return h >>> 0;
}

/** Cold. The subject shape a `baseline` function must return. */
function requireFoil(foil, name) {
    if (!isRecord(foil) || !isRecord(foil.obj) || typeof foil.op !== 'function' ||
        typeof foil.answers !== 'function') {
        throw new TypeError('[bench] witness: baseline("' + name + '", opts) must return a subject ' +
            '{obj, op, answers, bytes, ring}');
    }
}

/**
 * Cold. The pre-pass: a foil must be over the SAME query ring as the member and
 * must give the same strict successor for every entry of it. `mine` holds the
 * member's answers; `theirs` is scratch of the same length. Any difference throws
 * `[bench] witness: foil disagrees` with the member, the point and the first index.
 */
function checkFoil(member, name, at, subject, foil, mine, theirs) {
    const ring = subject.ring;
    const len = ring.length;
    const head = '[bench] witness: foil disagrees: ' + member + ' vs ' + name + ' at ' + at;
    if (!(foil.ring instanceof Uint32Array) || foil.ring.length !== len) {
        throw new Error(head + ': the foil ring is not the member ring (length ' + len + ')');
    }
    for (let j = 0; j < len; j++) {
        if (foil.ring[j] !== ring[j]) {
            throw new Error(head + ', ring index ' + j + ': the foil query is ' + foil.ring[j] +
                ', the member query ' + ring[j]);
        }
    }
    theirs.fill(NaN);
    foil.answers(theirs);
    for (let j = 0; j < len; j++) {
        if (!(mine[j] === theirs[j])) {
            throw new Error(head + ', ring index ' + j + ' (query ' + ring[j] + '): member ' + String(mine[j]) +
                ', foil ' + String(theirs[j]));
        }
    }
}

/** Cold. A foil's bytes: a finite number > 0, else the string "n/a". */
function foilBytesOf(bytes) {
    return isPos(bytes) ? bytes : NA;
}

/**
 * The median of one rep's samples, written straight into out[idx]. `scratch` is a
 * caller-owned Float64Array of samples.length: nothing is allocated here.
 */
function medianInto(samples, scratch, out, idx) {
    const len = scratch.length;
    for (let i = 0; i < len; i++) scratch[i] = samples[i];
    scratch.sort();
    const m = len >> 1;
    out[idx] = (len & 1) ? scratch[m] : (scratch[m - 1] + scratch[m]) / 2;
}

/**
 * The timed part of one point: `reps` reps, each timing every lane once through
 * Harness.collect, the lane order rotated by one per rep. out[lane * reps + rep] =
 * the median ns/op of that lane in that rep. The only allocation per (lane, rep)
 * is the sample array Harness.collect returns.
 * @param {Array<() => void>} ops one op per lane
 * @param {number} batch ops per sample
 * @param {number} samples samples per rep
 * @param {number} reps
 * @param {Float64Array} scratch length samples
 * @param {Float64Array} out length ops.length * reps
 */
function timeLanes(ops, batch, samples, reps, scratch, out) {
    const lanes = ops.length;
    for (let r = 0; r < reps; r++) {
        for (let k = 0; k < lanes; k++) {
            const lane = (r + k) % lanes;
            medianInto(collect(ops[lane], batch, samples), scratch, out, lane * reps + r);
        }
    }
}

/** Cold. The reps of one lane as a plain array. */
function repsOf(raw, lane, reps) {
    const out = new Array(reps);
    for (let r = 0; r < reps; r++) out[r] = raw[lane * reps + r];
    return out;
}

/** Cold. {med, min, max} of one lane's reps (the within-run spread). */
function spreadOf(list) {
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < list.length; i++) {
        if (list[i] < min) min = list[i];
        if (list[i] > max) max = list[i];
    }
    return { med: median(list), min, max };
}

// ---------------------------------------------------------------------------
// The two sweeps. One function call per point, so every instance of a point is
// out of scope before the next point is built.
// ---------------------------------------------------------------------------

/** One U-sweep point: the member alone is timed; SortedArray is the untimed check. */
function measureUPoint(member, o, w, universe, batch, samples, reps, scratch) {
    const sopts = { seed: o.seed, universe, n: o.n, quick: o.quick, deep: o.deep };
    let subject = makeSubject(member, sopts);
    if (o.onBuild !== undefined) o.onBuild(subject.obj);
    let ref = o.baseline(CHECK_FOIL, sopts);
    requireFoil(ref, CHECK_FOIL);
    if (o.onBuild !== undefined) o.onBuild(ref.obj);
    const len = subject.ring.length;
    let mine = new Float64Array(len);
    let theirs = new Float64Array(len);
    subject.answers(mine);
    checkFoil(member, CHECK_FOIL, 'U-sweep w ' + w + ', n ' + o.n, subject, ref, mine, theirs);
    ref = null;
    mine = null;
    theirs = null;
    const keysHash = hashKeys(subject.keys);
    const aHash = answerHash(subject);
    const bytes = subject.bytes;
    const ops = [subject.op];
    const raw = new Float64Array(reps);
    gcNow();
    timeLanes(ops, batch, samples, reps, scratch, raw);
    ops.length = 0;
    subject = null;
    const list = repsOf(raw, 0, reps);
    return { w, universe, n: o.n, bytes, ns: spreadOf(list), reps: list, keysHash, answerHash: aHash };
}

/** The U-sweep of one member: n fixed, universe 2^w over `widths`. */
function runUSweep(member, o, widths, batch, samples, reps, scratch) {
    const points = [];
    const dropped = [];
    for (let i = 0; i < widths.length; i++) {
        const w = widths[i];
        const universe = 2 ** w;
        if (supportsUniverse(member, universe, o.n) !== true) {
            dropped.push({ w, universe, reason: dropReason(member, universe, o.n) });
            continue;
        }
        points.push(measureUPoint(member, o, w, universe, batch, samples, reps, scratch));
        gcNow();
    }
    const ws = new Array(points.length);
    const meds = new Array(points.length);
    for (let i = 0; i < points.length; i++) {
        ws[i] = points[i].w;
        meds[i] = points[i].ns.med;
    }
    const fit = fitAxes(ws, meds);
    const repAxes = new Array(reps);
    let agree = true;
    for (let r = 0; r < reps; r++) {
        const ys = new Array(points.length);
        for (let i = 0; i < points.length; i++) ys[i] = points[i].reps[r];
        repAxes[r] = fitAxes(ws, ys).axis;
        if (repAxes[r] !== fit.axis) agree = false;
    }
    if (fit.axis !== NA && !agree) {
        fit.axis = NA;
        fit.reason = 'reps-disagree';
    }
    return {
        n: o.n, widths: widths.slice(), points,
        fit: { axis: fit.axis, loglog: fit.loglog, log: fit.log, reason: fit.reason, repAxes },
        dropped,
    };
}

/** One n-sweep point: the member and every foil that applies at n, over the same keys + ring. */
function measureNPoint(member, o, universe, n, batch, samples, reps, scratch, dropped) {
    const sopts = { seed: o.seed, universe, n, quick: o.quick, deep: o.deep };
    let subject = makeSubject(member, sopts);
    if (o.onBuild !== undefined) o.onBuild(subject.obj);
    const len = subject.ring.length;
    let mine = new Float64Array(len);
    let theirs = new Float64Array(len);
    subject.answers(mine);
    const ops = [subject.op];
    const names = [];
    const bytesOfFoil = [];
    for (let f = 0; f < FOILS.length; f++) {
        const name = FOILS[f];
        if (name === 'Scapegoat' && n > SCAPEGOAT_N_MAX) {
            dropped.push({ n, lane: name, reason: 'n is above the Scapegoat build cap ' + SCAPEGOAT_N_MAX });
            continue;
        }
        let foil = o.baseline(name, sopts);
        requireFoil(foil, name);
        if (o.onBuild !== undefined) o.onBuild(foil.obj);
        checkFoil(member, name, 'n-sweep n ' + n + ', universe ' + universe, subject, foil, mine, theirs);
        ops.push(foil.op);
        names.push(name);
        bytesOfFoil.push(foilBytesOf(foil.bytes));
        foil = null;
    }
    mine = null;
    theirs = null;
    const keysHash = hashKeys(subject.keys);
    const aHash = answerHash(subject);
    const bytes = subject.bytes;
    const raw = new Float64Array(ops.length * reps);
    gcNow();
    timeLanes(ops, batch, samples, reps, scratch, raw);
    ops.length = 0;
    subject = null;
    const list = repsOf(raw, 0, reps);
    const foils = { Scapegoat: NA, SortedArray: NA };
    for (let f = 0; f < names.length; f++) {
        foils[names[f]] = { bytes: bytesOfFoil[f], ns: spreadOf(repsOf(raw, f + 1, reps)) };
    }
    return { n, universe, bytes, ns: spreadOf(list), reps: list, keysHash, answerHash: aHash, foils };
}

/** The n-sweep of one member: universe fixed, n over `grid`. */
function runNSweep(member, o, grid, batch, samples, reps, scratch) {
    const universe = o.universe;
    const points = [];
    const dropped = [];
    const memberMed = new Array(grid.length);
    const foilMed = { Scapegoat: new Array(grid.length), SortedArray: new Array(grid.length) };
    for (let i = 0; i < grid.length; i++) {
        const n = grid[i];
        memberMed[i] = NA;
        foilMed.Scapegoat[i] = NA;
        foilMed.SortedArray[i] = NA;
        if (supportsUniverse(member, universe, n) !== true) {
            dropped.push({ n, lane: member, reason: dropReason(member, universe, n) });
            continue;
        }
        const p = measureNPoint(member, o, universe, n, batch, samples, reps, scratch, dropped);
        gcNow();
        points.push(p);
        memberMed[i] = p.ns.med;
        if (p.foils.Scapegoat !== NA) foilMed.Scapegoat[i] = p.foils.Scapegoat.ns.med;
        if (p.foils.SortedArray !== NA) foilMed.SortedArray[i] = p.foils.SortedArray.ns.med;
    }
    return {
        universe, w: bitsOf(universe), points,
        crossover: {
            Scapegoat: crossover(grid, memberMed, foilMed.Scapegoat),
            SortedArray: crossover(grid, memberMed, foilMed.SortedArray),
        },
        dropped,
    };
}

/**
 * The dimension 1 witness of one member: a U-sweep with its two-axis fit and an
 * n-sweep with its crossover against each foil.
 *
 * opts = the Subjects keys {seed, universe, n, quick, deep} plus two keys that
 * stay in this file (Subjects rejects unknown keys, so they are never forwarded):
 *   onBuild(obj)   called once per instance built -- the member and every foil
 *   baseline       a function with the signature of Subjects.makeBaseline (the
 *                  default); the seam a test swaps a broken foil in through
 * `n` is the key count of the U-sweep, `universe` the universe of the n-sweep;
 * each takes the default of its mode when undefined. `deep` adds n 3e6 and 1e7 to
 * the full grid and is ignored on `quick`. The crossover is taken over the WHOLE
 * grid of the run: a grid n where the member or the foil was not measured is not
 * a win, so a foil that stops before the last grid n reads "n/a".
 * The returned `deep` is the mode that RAN: true only on a non-quick cell called
 * with deep: true; a quick cell returns deep: false whatever it was handed (the
 * `deep` handed in is still forwarded to Subjects unchanged).
 *
 * @param {string} member one of Matrix.SUBJECTS
 * @param {{seed?:number, universe?:number, n?:number, quick?:boolean, deep?:boolean,
 *   onBuild?:(obj:object) => void, baseline?:Function}} [opts]
 * @returns {{member:string, seed:number, quick:boolean, deep:boolean, uSweep:object, nSweep:object,
 *   _check:number[]}} `_check` = ns.med and bytes of every point of both sweeps,
 *   then every foil med. witnessCell does not check it: shapeErr and the caller
 *   judge that every value is finite and > 0
 */
export function witnessCell(member, opts) {
    if (!SUBJECTS.includes(member)) throw new Error('[bench] unhandled member: ' + String(member));
    const o = readOpts(opts);
    const batch = o.quick ? QUICK_BATCH : FULL_BATCH;
    const samples = o.quick ? QUICK_SAMPLES : FULL_SAMPLES;
    const reps = o.quick ? QUICK_REPS : FULL_REPS;
    const widths = o.quick ? QUICK_WIDTHS.slice() : witnessWidths(process.argv.slice(2), process.env);
    const grid = o.quick ? QUICK_NS.slice() : (o.deep ? FULL_NS.concat(DEEP_NS) : FULL_NS.slice());
    const scratch = new Float64Array(samples);
    const uSweep = runUSweep(member, o, widths, batch, samples, reps, scratch);
    const nSweep = runNSweep(member, o, grid, batch, samples, reps, scratch);
    const check = [];
    for (let i = 0; i < uSweep.points.length; i++) check.push(uSweep.points[i].ns.med, uSweep.points[i].bytes);
    for (let i = 0; i < nSweep.points.length; i++) check.push(nSweep.points[i].ns.med, nSweep.points[i].bytes);
    for (let i = 0; i < nSweep.points.length; i++) {
        const foils = nSweep.points[i].foils;
        for (let f = 0; f < FOILS.length; f++) {
            if (foils[FOILS[f]] !== NA) check.push(foils[FOILS[f]].ns.med);
        }
    }
    return { member, seed: o.seed, quick: o.quick, deep: o.deep && !o.quick, uSweep, nSweep, _check: check };
}

// ---------------------------------------------------------------------------
// shapeErr (pure).
// ---------------------------------------------------------------------------

/** Cold. '' or the first violation of an ns {med, min, max}. */
function nsErr(ns, at) {
    if (!isRecord(ns)) return at + '.ns is missing';
    if (!isPos(ns.med) || !isPos(ns.min) || !isPos(ns.max)) return at + '.ns {med, min, max} must be finite and > 0';
    if (ns.min > ns.med) return at + '.ns has min > med';
    if (ns.med > ns.max) return at + '.ns has med > max';
    return '';
}

/** Cold. '' or the first violation of the fields both sweeps' points share. */
function pointErr(p, at) {
    if (!isRecord(p)) return at + ' is not an object';
    if (!isPosInt(p.universe)) return at + '.universe must be an integer >= 1; got ' + String(p.universe);
    if (!isPosInt(p.n)) return at + '.n must be an integer >= 1; got ' + String(p.n);
    if (!isPos(p.bytes)) return at + '.bytes is missing or not > 0; got ' + String(p.bytes);
    const e = nsErr(p.ns, at);
    if (e !== '') return e;
    if (!Array.isArray(p.reps) || p.reps.length === 0) return at + '.reps must be a non-empty array';
    for (let r = 0; r < p.reps.length; r++) {
        if (!isPos(p.reps[r])) return at + '.reps[' + r + '] must be finite and > 0';
    }
    if (!isU32(p.keysHash)) return at + '.keysHash must be a uint32; got ' + String(p.keysHash);
    if (!isU32(p.answerHash)) return at + '.answerHash must be a uint32; got ' + String(p.answerHash);
    return '';
}

/** Cold. '' or the first violation of one fit ("n/a" or {slope, intercept, r2}). */
function oneFitErr(f, at) {
    if (f === NA) return '';
    if (!isRecord(f) || !Number.isFinite(f.slope) || !Number.isFinite(f.intercept) || !Number.isFinite(f.r2)) {
        return at + ' must be "n/a" or a finite {slope, intercept, r2}';
    }
    return '';
}

/** Cold. True iff a is one of the three axis strings. */
function isAxis(a) {
    return a === AXIS_LOGLOG || a === AXIS_LOG || a === NA;
}

/** Cold. '' or the first violation of a U-sweep. */
function uSweepErr(u) {
    if (!isRecord(u)) return 'uSweep is missing';
    if (!isPosInt(u.n)) return 'uSweep.n must be an integer >= 1; got ' + String(u.n);
    if (!Array.isArray(u.widths) || u.widths.length === 0) return 'uSweep.widths must be a non-empty array';
    if (!Array.isArray(u.points) || u.points.length === 0) return 'uSweep.points is empty';
    for (let i = 0; i < u.points.length; i++) {
        const at = 'uSweep.points[' + i + ']';
        const e = pointErr(u.points[i], at);
        if (e !== '') return e;
        if (!isPos(u.points[i].w)) return at + '.w must be finite and > 0; got ' + String(u.points[i].w);
    }
    const fit = u.fit;
    if (!isRecord(fit)) return 'uSweep.fit is missing';
    if (!isAxis(fit.axis)) return 'uSweep.fit.axis must be "log2(w)", "w" or "n/a"; got ' + String(fit.axis);
    if (!REASONS.includes(fit.reason)) return 'uSweep.fit.reason is not a known reason; got ' + String(fit.reason);
    let e = oneFitErr(fit.loglog, 'uSweep.fit.loglog');
    if (e !== '') return e;
    e = oneFitErr(fit.log, 'uSweep.fit.log');
    if (e !== '') return e;
    if (fit.axis !== NA && (fit.loglog === NA || fit.log === NA)) return 'uSweep.fit names an axis without both fits';
    if (!Array.isArray(fit.repAxes)) return 'uSweep.fit.repAxes must be an array';
    for (let r = 0; r < fit.repAxes.length; r++) {
        if (!isAxis(fit.repAxes[r])) return 'uSweep.fit.repAxes[' + r + '] is not an axis; got ' + String(fit.repAxes[r]);
    }
    if (!Array.isArray(u.dropped)) return 'uSweep.dropped must be an array';
    for (let i = 0; i < u.dropped.length; i++) {
        const d = u.dropped[i];
        if (!isRecord(d) || typeof d.reason !== 'string' || d.reason === '') {
            return 'uSweep.dropped[' + i + '] needs a reason';
        }
    }
    return '';
}

/** Cold. '' or the first violation of an n-sweep. */
function nSweepErr(s) {
    if (!isRecord(s)) return 'nSweep is missing';
    if (!isPosInt(s.universe)) return 'nSweep.universe must be an integer >= 1; got ' + String(s.universe);
    if (!isPos(s.w)) return 'nSweep.w must be finite and > 0; got ' + String(s.w);
    if (!Array.isArray(s.points) || s.points.length === 0) return 'nSweep.points is empty';
    for (let i = 0; i < s.points.length; i++) {
        const at = 'nSweep.points[' + i + ']';
        const p = s.points[i];
        const e = pointErr(p, at);
        if (e !== '') return e;
        if (!isRecord(p.foils)) return at + '.foils is missing';
        for (let f = 0; f < FOILS.length; f++) {
            const foil = p.foils[FOILS[f]];
            const fat = at + '.foils.' + FOILS[f];
            if (foil === NA) continue;
            if (!isRecord(foil)) return fat + ' must be "n/a" or {bytes, ns}';
            if (foil.bytes !== NA && !isPos(foil.bytes)) {
                return fat + '.bytes is missing or not > 0 (and not "n/a"); got ' + String(foil.bytes);
            }
            const fe = nsErr(foil.ns, fat);
            if (fe !== '') return fe;
        }
    }
    if (!isRecord(s.crossover)) return 'nSweep.crossover is missing';
    for (let f = 0; f < FOILS.length; f++) {
        const c = s.crossover[FOILS[f]];
        const cat = 'nSweep.crossover.' + FOILS[f];
        if (!isRecord(c)) return cat + ' is missing';
        if (c.n !== NA) {
            let onGrid = false;
            for (let i = 0; i < s.points.length; i++) if (s.points[i].n === c.n) onGrid = true;
            if (!isPos(c.n) || !onGrid) return cat + '.n must be the n of a measured point or "n/a"; got ' + String(c.n);
        }
        if (typeof c.atFirst !== 'boolean') return cat + '.atFirst must be a boolean';
        if (typeof c.nonMonotone !== 'boolean') return cat + '.nonMonotone must be a boolean';
    }
    if (!Array.isArray(s.dropped)) return 'nSweep.dropped must be an array';
    for (let i = 0; i < s.dropped.length; i++) {
        const d = s.dropped[i];
        if (!isRecord(d) || typeof d.reason !== 'string' || d.reason === '') {
            return 'nSweep.dropped[' + i + '] needs a reason';
        }
    }
    return '';
}

/**
 * '' for a valid witness cell, else a non-empty string naming the FIRST
 * violation: a crossover n that is 0 / null / not a measured grid n, an empty
 * points[], a missing or non-positive bytes, a non-integer universe, min > med
 * or med > max, a hash that is not a uint32, a fit that is neither "n/a" nor
 * finite, a `_check` that is empty or holds a value that is not finite and > 0.
 * Never throws.
 * @param {*} cell
 * @returns {string}
 */
export function shapeErr(cell) {
    if (!isRecord(cell)) return 'cell is not an object';
    if (typeof cell.member !== 'string' || cell.member === '') return 'member must be a non-empty string';
    if (!isU32(cell.seed)) return 'seed must be a uint32; got ' + String(cell.seed);
    if (typeof cell.quick !== 'boolean') return 'quick must be a boolean';
    if (typeof cell.deep !== 'boolean') return 'deep must be a boolean';
    let e = uSweepErr(cell.uSweep);
    if (e !== '') return e;
    e = nSweepErr(cell.nSweep);
    if (e !== '') return e;
    if (!Array.isArray(cell._check) || cell._check.length === 0) return '_check must be a non-empty array';
    for (let i = 0; i < cell._check.length; i++) {
        if (!isPos(cell._check[i])) return '_check[' + i + '] must be finite and > 0; got ' + String(cell._check[i]);
    }
    return '';
}

// ---------------------------------------------------------------------------
// witnessSummary (pure; text is made here, at the display boundary).
// ---------------------------------------------------------------------------

/** Cold. The axis a run names, or "n/a" for anything that is not one of the two axes. */
function axisOfRun(cell) {
    const fit = isRecord(cell) && isRecord(cell.uSweep) ? cell.uSweep.fit : undefined;
    const a = isRecord(fit) ? fit.axis : undefined;
    return a === AXIS_LOGLOG || a === AXIS_LOG ? a : NA;
}

/** Cold. The crossover record of a run against one foil, or undefined. */
function crossOfRun(cell, foil) {
    const c = isRecord(cell) && isRecord(cell.nSweep) && isRecord(cell.nSweep.crossover)
        ? cell.nSweep.crossover[foil] : undefined;
    return isRecord(c) ? c : undefined;
}

/** Cold. True iff a run holds a U-sweep point above Matrix.TIMED_U_MAX. */
function hasWideLane(cell) {
    const pts = isRecord(cell) && isRecord(cell.uSweep) ? cell.uSweep.points : undefined;
    if (!Array.isArray(pts)) return false;
    for (let i = 0; i < pts.length; i++) {
        if (isRecord(pts[i]) && isPos(pts[i].universe) && pts[i].universe > TIMED_U_MAX) return true;
    }
    return false;
}

/** Cold. `axis <a>` over the runs of one member: the common axis, else "n/a". */
function axisText(runs) {
    const first = axisOfRun(runs[0]);
    let same = true;
    const seen = [];
    for (let i = 0; i < runs.length; i++) {
        const a = axisOfRun(runs[i]);
        if (a !== first) same = false;
        seen.push(a);
    }
    if (!same) return 'axis ' + NA + ' (runs disagree: ' + seen.join(', ') + ')';
    if (first !== NA) return 'axis ' + first;
    const why = [];
    for (let i = 0; i < runs.length; i++) {
        const fit = isRecord(runs[i]) && isRecord(runs[i].uSweep) ? runs[i].uSweep.fit : undefined;
        const r = isRecord(fit) ? fit.reason : undefined;
        if (typeof r === 'string' && r !== '' && REASONS.includes(r) && !why.includes(r)) why.push(r);
    }
    return 'axis ' + NA + (why.length > 0 ? ' (' + why.join(', ') + ')' : '');
}

/** Cold. `crossover vs <Foil> ...` over the runs of one member. */
function crossText(runs, foil) {
    const total = runs.length;
    let lo = Infinity;
    let hi = -Infinity;
    let missing = 0;
    let first = false;
    let bent = false;
    for (let i = 0; i < total; i++) {
        const c = crossOfRun(runs[i], foil);
        if (c === undefined || !isPos(c.n)) { missing++; continue; }
        if (c.n < lo) lo = c.n;
        if (c.n > hi) hi = c.n;
        if (c.atFirst === true) first = true;
        if (c.nonMonotone === true) bent = true;
    }
    const head = 'crossover vs ' + foil + ' ';
    if (missing === total) return head + NA + ' ' + total + '/' + total;
    let s = head + (lo === hi ? String(lo) : String(lo) + '..' + String(hi));
    if (missing > 0) s += ' ' + NA + ' ' + missing + '/' + total;
    if (first) s += ' (at the first grid n: an upper bound)';
    if (bent) s += ' (non-monotone)';
    return s;
}

/**
 * The text summary of the witness, one line per member plus one pointer line.
 *
 * `results` holds witness cells (the primary run, one per member). `witnessRuns`
 * is optional: {[member]: cell[]} with ALL runs of that member, the primary
 * included; a member absent from it (or with an empty list) has the run(s) found
 * in `results`. A member line holds `axis <a>` -- the common axis when every run
 * agrees, else `axis n/a` -- and, per foil, `crossover vs <Foil> <lo>..<hi>` over
 * the numeric crossovers (one value when lo === hi), followed by ` n/a k/K` when k
 * of the K runs read "n/a". A member with ONE run carries the word PRELIMINARY:
 * the reps inside a run are within-run spread, not a range across runs.
 *
 * @param {object[]} results
 * @param {{[member:string]: object[]}} [witnessRuns]
 * @returns {string[]}
 */
export function witnessSummary(results, witnessRuns) {
    if (!Array.isArray(results)) throw new TypeError('[bench] witnessSummary: results must be an array of witness cells');
    if (witnessRuns !== undefined && !isRecord(witnessRuns)) {
        throw new TypeError('[bench] witnessSummary: witnessRuns must be an object {member: cell[]}');
    }
    const order = [];
    const byMember = new Map();
    for (let i = 0; i < results.length; i++) {
        const cell = results[i];
        if (!isRecord(cell) || typeof cell.member !== 'string' || cell.member === '') {
            throw new TypeError('[bench] witnessSummary: results[' + i + '] is not a witness cell (no member)');
        }
        if (!byMember.has(cell.member)) {
            byMember.set(cell.member, []);
            order.push(cell.member);
        }
        byMember.get(cell.member).push(cell);
    }
    if (witnessRuns !== undefined) {
        for (const m of Object.keys(witnessRuns)) {
            const list = witnessRuns[m];
            if (!Array.isArray(list)) {
                throw new TypeError('[bench] witnessSummary: witnessRuns.' + m + ' must be an array of witness cells');
            }
            if (list.length === 0) continue;
            if (!byMember.has(m)) order.push(m);
            byMember.set(m, list.slice());
        }
    }
    const lines = [];
    for (let i = 0; i < order.length; i++) {
        const m = order[i];
        const runs = byMember.get(m);
        let line = 'D1 witness ' + m + ': ' + axisText(runs);
        for (let f = 0; f < FOILS.length; f++) line += ' | ' + crossText(runs, FOILS[f]);
        line += runs.length === 1
            ? ' | PRELIMINARY (1 run: reps are within-run spread)'
            : ' | runs ' + runs.length;
        let wide = false;
        for (let r = 0; r < runs.length; r++) if (hasWideLane(runs[r])) wide = true;
        if (wide) line += ' | lanes above U 2^30 are REPORTED (keys may leave the small-integer range)';
        lines.push(line);
    }
    lines.push('D1 witness: wall time of strict successor only. Step and probe counts are the DETERMINISTIC ' +
        'gates of `npm test`; a count is not a time, so no count column is printed here.');
    return lines;
}

// ---------------------------------------------------------------------------
// witnessPanel (pure; HTML). Chart specs hold numeric points only; everything
// that is "n/a" is text in a table.
// ---------------------------------------------------------------------------

/** Cold. HTML-escapes a value's string form. */
function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Cold. A finite number > 0 with `digits` decimals, else "n/a". */
function fixedOrNa(v, digits) {
    return isPos(v) ? v.toFixed(digits) : NA;
}

/** Cold. A finite number (any sign) with `digits` decimals, else "n/a". */
function finiteOrNa(v, digits) {
    return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : NA;
}

/** Cold. A finite number > 0 as String(v), else "n/a". */
function countOrNa(v) {
    return isPos(v) ? String(v) : NA;
}

/** Cold. A non-empty string, else "n/a". */
function textOrNa(v) {
    return typeof v === 'string' && v !== '' ? v : NA;
}

/** Cold. One HTML table. */
function tableHtml(headers, rows) {
    let h = '<tr>';
    for (let i = 0; i < headers.length; i++) h += '<th>' + esc(headers[i]) + '</th>';
    h += '</tr>';
    let b = '';
    for (let r = 0; r < rows.length; r++) {
        b += '<tr>';
        for (let c = 0; c < rows[r].length; c++) b += '<td>' + esc(rows[r][c]) + '</td>';
        b += '</tr>';
    }
    return '<table>' + h + b + '</table>';
}

/** Cold. The crossover cell text of the primary run against one foil. */
function crossCell(cell, foil) {
    const c = crossOfRun(cell, foil);
    if (c === undefined || !isPos(c.n)) return NA;
    return String(c.n) + (c.atFirst === true ? ' (first grid n)' : '') + (c.nonMonotone === true ? ' (non-monotone)' : '');
}

/** Cold. The numeric {x, y} points of one series: a point with a non-numeric side is left out. */
function numericPoints(points, xOf, yOf) {
    const out = [];
    for (let i = 0; i < points.length; i++) {
        if (!isRecord(points[i])) continue;
        const x = xOf(points[i]);
        const y = yOf(points[i]);
        if (isPos(x) && isPos(y)) out.push({ x, y });
    }
    return out;
}

/** Cold. The med of a foil at one n-sweep point, or undefined. */
function foilMedOf(p, foil) {
    const f = isRecord(p) && isRecord(p.foils) ? p.foils[foil] : undefined;
    return isRecord(f) && isRecord(f.ns) ? f.ns.med : undefined;
}

/** Cold. The bytes of a foil at one n-sweep point, or undefined. */
function foilBytesAt(p, foil) {
    const f = isRecord(p) && isRecord(p.foils) ? p.foils[foil] : undefined;
    return isRecord(f) ? f.bytes : undefined;
}

/** Cold. The points array of a sweep, or an empty array. */
function pointsOf(sweep) {
    return isRecord(sweep) && Array.isArray(sweep.points) ? sweep.points : [];
}

/** Cold. The dropped array of a sweep, or an empty array. */
function droppedOf(sweep) {
    return isRecord(sweep) && Array.isArray(sweep.dropped) ? sweep.dropped : [];
}

/** Cold. The {med, min, max} of a point, or an empty record. */
function nsOf(p) {
    return isRecord(p) && isRecord(p.ns) ? p.ns : {};
}

/** Cold. The panel block of one member with a witness: two charts and the point tables. */
function memberBlock(member, cell, renderSvg) {
    const uPts = pointsOf(cell.uSweep);
    const nPts = pointsOf(cell.nSweep);
    let html = '<h3>' + esc(member) + '</h3>';

    const uSeries = numericPoints(uPts, (p) => p.universe, (p) => nsOf(p).med);
    if (uSeries.length > 0) {
        html += '<div class="chart">' + renderSvg({
            type: 'line', title: 'D1 witness U-sweep, ' + member,
            xlabel: 'universe U (log10)', ylabel: 'ns/op, strict successor',
            series: [{ name: member, color: PANEL_COLORS[0], points: uSeries }],
        }) + '</div>';
    }
    const uRows = [];
    for (let i = 0; i < uPts.length; i++) {
        const p = uPts[i];
        if (!isRecord(p)) continue;
        const ns = nsOf(p);
        uRows.push([countOrNa(p.w), countOrNa(p.universe), countOrNa(p.n), countOrNa(p.bytes),
            fixedOrNa(ns.med, 2), fixedOrNa(ns.min, 2), fixedOrNa(ns.max, 2),
            isPos(p.universe) && p.universe > TIMED_U_MAX ? 'REPORTED (keys above 2^30)' : 'timed']);
    }
    html += tableHtml(['w', 'universe', 'n', 'bytes', 'ns/op med', 'min', 'max', 'lane'], uRows);

    const nSeries = [];
    const own = numericPoints(nPts, (p) => p.n, (p) => nsOf(p).med);
    if (own.length > 0) nSeries.push({ name: member, color: PANEL_COLORS[0], points: own });
    for (let f = 0; f < FOILS.length; f++) {
        const foil = FOILS[f];
        const pts = numericPoints(nPts, (p) => p.n, (p) => foilMedOf(p, foil));
        if (pts.length > 0) nSeries.push({ name: foil, color: PANEL_COLORS[f + 1], points: pts });
    }
    if (nSeries.length > 0) {
        html += '<div class="chart">' + renderSvg({
            type: 'line', title: 'D1 witness n-sweep, ' + member,
            xlabel: 'n (log10), universe ' + countOrNa(cell.nSweep.universe), ylabel: 'ns/op, strict successor',
            series: nSeries,
        }) + '</div>';
    }
    const nRows = [];
    for (let i = 0; i < nPts.length; i++) {
        const p = nPts[i];
        if (!isRecord(p)) continue;
        const ns = nsOf(p);
        const row = [countOrNa(p.n), countOrNa(p.universe), countOrNa(p.bytes),
            fixedOrNa(ns.med, 2), fixedOrNa(ns.min, 2), fixedOrNa(ns.max, 2)];
        for (let f = 0; f < FOILS.length; f++) {
            row.push(fixedOrNa(foilMedOf(p, FOILS[f]), 2), countOrNa(foilBytesAt(p, FOILS[f])));
        }
        nRows.push(row);
    }
    html += tableHtml(['n', 'universe', 'bytes', 'ns/op med', 'min', 'max',
        'Scapegoat ns/op', 'Scapegoat bytes', 'SortedArray ns/op', 'SortedArray bytes'], nRows);

    const dRows = [];
    const uDrop = droppedOf(cell.uSweep);
    for (let i = 0; i < uDrop.length; i++) {
        if (!isRecord(uDrop[i])) continue;
        dRows.push(['U-sweep', 'w ' + countOrNa(uDrop[i].w), member, textOrNa(uDrop[i].reason)]);
    }
    const nDrop = droppedOf(cell.nSweep);
    for (let i = 0; i < nDrop.length; i++) {
        if (!isRecord(nDrop[i])) continue;
        dRows.push(['n-sweep', 'n ' + countOrNa(nDrop[i].n), textOrNa(nDrop[i].lane), textOrNa(nDrop[i].reason)]);
    }
    if (dRows.length > 0) html += tableHtml(['sweep', 'point', 'lane (reads n/a)', 'reason'], dRows);
    return html;
}

/**
 * The HTML panel of the witness. Reads `payload.subjects` (the member names),
 * `payload.results[member + '/D1'].witness` (the primary run) and
 * `payload.witnessRuns` ({member: cell[]}, optional). Every chart spec handed to
 * `renderSvg` is `{type: 'line', title, xlabel, ylabel, series: [{name, color,
 * points: [{x, y}]}]}` with numeric points only (the spec shape of the lite-o1
 * line chart); a point or a verdict that reads "n/a" is text in a table, never a
 * zero mark. A member with no witness is one table row reading "n/a".
 * @param {{subjects:string[], results:object, witnessRuns?:object}} payload
 * @param {(spec:object) => string} renderSvg
 * @returns {string} one `<section>` of HTML
 */
export function witnessPanel(payload, renderSvg) {
    if (!isRecord(payload) || !Array.isArray(payload.subjects)) {
        throw new TypeError('[bench] witnessPanel: payload must hold a subjects array');
    }
    if (typeof renderSvg !== 'function') throw new TypeError('[bench] witnessPanel: renderSvg must be a function');
    const results = isRecord(payload.results) ? payload.results : {};
    const allRuns = isRecord(payload.witnessRuns) ? payload.witnessRuns : undefined;
    const subjects = payload.subjects;

    const verdictRows = [];
    const cells = [];
    const runsFor = {};
    let blocks = '';
    for (let i = 0; i < subjects.length; i++) {
        const m = String(subjects[i]);
        const d1 = results[m + '/D1'];
        const cell = isRecord(d1) && isRecord(d1.witness) ? d1.witness : undefined;
        if (cell === undefined || !isRecord(cell.uSweep) || !isRecord(cell.nSweep)) {
            verdictRows.push([m, NA, NA, NA, NA, NA, NA, NA, NA]);
            continue;
        }
        const fit = isRecord(cell.uSweep.fit) ? cell.uSweep.fit : {};
        const loglog = isRecord(fit.loglog) ? fit.loglog : {};
        const log = isRecord(fit.log) ? fit.log : {};
        const list = allRuns !== undefined && Array.isArray(allRuns[m]) && allRuns[m].length > 0 ? allRuns[m] : [cell];
        verdictRows.push([m, axisOfRun(cell), fit.reason === '' ? 'none' : textOrNa(fit.reason),
            finiteOrNa(loglog.r2, 4), finiteOrNa(log.r2, 4), finiteOrNa(loglog.slope, 3),
            crossCell(cell, 'Scapegoat'), crossCell(cell, 'SortedArray'), String(list.length)]);
        cells.push({ member: m, uSweep: cell.uSweep, nSweep: cell.nSweep });
        runsFor[m] = list;
        blocks += memberBlock(m, cell, renderSvg);
    }

    let notes = '';
    const lines = witnessSummary(cells, runsFor);
    for (let i = 0; i < lines.length; i++) notes += '<li>' + esc(lines[i]) + '</li>';

    return '<section><h2>' + esc('D1 witness -- U-sweep fit + n-sweep crossover') + '</h2>' +
        '<p class="note">' + esc('Wall time of one strict successor per op (ns/op; median of the reps of the ' +
            'primary run, min and max are the spread within that run). axis = the better of the two fits of the ' +
            'U-sweep, x = log2(w) against x = w with U = 2^w; it reads n/a on a tie, when a rep disagrees, or with ' +
            'too few points. crossover = the smallest grid n from which the member is faster than the foil at ' +
            'every later grid n; a grid value, never interpolated. n/a is text, never a zero. Measured, not gated: ' +
            'one run is PRELIMINARY.') + '</p>' +
        tableHtml(['member', 'axis', 'fit reason', 'r2 on log2(w)', 'r2 on w', 'slope ns per log2(w)',
            'crossover vs Scapegoat', 'crossover vs SortedArray', 'runs'], verdictRows) +
        '<ul class="note">' + notes + '</ul>' +
        blocks + '</section>';
}
