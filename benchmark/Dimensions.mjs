/**
 * @zakkster/lite-loglogn -- the eight benchmark dimensions (plan AD-23, the seam).
 *
 * Repo-only dev infra: not in the published tarball, never loaded by LogLogN.js.
 * Each Dk(member, opts) returns one plain JSON-safe cell
 *   { dim, member, baseline, unit, universe, _check: number[], ...fields }
 * with the field names the kit report reads (lite-o1 cf38e24 Dimensions.mjs).
 *
 *   D1  latency of strict successor vs Scapegoat (primary) and SortedArray (strong)
 *       over the SAME keys + ring, plus `witness` (Witness.witnessCell)
 *   D2  amortized cost of a long delete-then-add trace at peak n (Subjects.makeChurn)
 *   D3  the memory kernel (Memory.memoryCell), spread into the cell
 *   D4  cache PROXY: ordered walk per element over a working-set sweep, and has()
 *       in ascending vs seeded order; bands are Template.bandOf (NOMINAL)
 *   D5  bundle size + tree-shaking (esbuild min + gzip)   D6  GC pressure + allocCurve
 *   D7  key types, universe sweep, load factors           D8  Matrix.WORKLOADS
 *
 * opts = {seed, universe, n, quick, deep}; an unknown key throws. Only the keys
 * the caller GAVE reach a kernel, so an omitted universe / n falls to that
 * kernel's own grid and an explicit one overrides, in `quick` too. A timed cell's
 * own point defaults to the memory anchor (universe 2^20, n 2^14), so D1 `bytes`
 * and D3 `peakBackingBytes` describe the same instance (plan AD-10). D1 D2 D4
 * D7 D8 carry `bytes`: the byteLength of the instance that was timed.
 *
 * `_check` holds the numbers that must be finite and > 0. A value that does not
 * apply is the string "n/a" (Matrix.NA), never 0 or null. A kernel throw is a
 * failed cell, never "n/a". Timed windows allocate nothing: keys, rings and
 * checkpoint clocks sit in typed arrays prepared cold, every lane folds into an
 * integer sink, timed lanes stop at Matrix.TIMED_U_MAX, one instance is alive at
 * a time. Every size below is nominal (`quick` = in-process gate sizes).
 */

import { getHeapSpaceStatistics } from 'node:v8';
import { PerformanceObserver, constants } from 'node:perf_hooks';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import {
    NA, SUBJECTS, COUNTER_FOIL, TIMED_U_MAX, UNIVERSE_SWEEP, UNIVERSE_CAP, WORKLOADS,
    baselineFor, strongBaselineFor, supportsUniverse, supportsKeyType, supportsWorkload,
} from './Matrix.mjs';
import {
    makeSubject, makeBaseline, makeCounterFoil, makeChurn, answerHash, backingBytes, construct, seedKeys,
} from './Subjects.mjs';
import {
    DEFAULT_SEED, warm, gcNow, hasGc, percentile, timeNsPerOp, collect, median, bootstrapCI, mannWhitney,
} from './Harness.mjs';
import { CACHE_BANDS, bandOf } from './Template.mjs';
import { witnessCell } from './Witness.mjs';
import { memoryCell } from './Memory.mjs';

/** The one options door of every dimension (the Subjects keys). */
const OPT_KEYS = ['seed', 'universe', 'n', 'quick', 'deep'];

/** A timed cell's own point when the caller gives none: the memory kernel's anchor (plan AD-18 (4)). */
const ANCHOR_UNIVERSE = 2 ** 20;
const ANCHOR_N = 2 ** 14;

/** D1 lanes: ops per sample, samples per lane, samples of the forced-GC lane. */
const QUICK_BATCH = 256;
const QUICK_SAMPLES = 32;
const QUICK_GC_SAMPLES = 8;
const FULL_BATCH = 2000;
const FULL_SAMPLES = 200;
const FULL_GC_SAMPLES = 50;

/** D2: delete-then-add pairs in the trace (checkpoints at 1024, doubling, then the total). */
const QUICK_TRACE = 2 ** 14;
const FULL_TRACE = 2 ** 20;
const TRACE_WARM = 4096;

/** D4: the working-set sweep (live keys at the cell's universe), its walk reps and has() lanes. */
const D4_QUICK_NS = [2 ** 8, 2 ** 10, 2 ** 12];
const D4_FULL_NS = [2 ** 10, 2 ** 12, 2 ** 14, 2 ** 16, 2 ** 18];
const D4_DEEP_NS = [2 ** 20, 2 ** 22];
const D4_QUICK_REPS = 20;
const D4_FULL_REPS = 200;
const D4_QUICK_BATCH = 256;
const D4_QUICK_SAMPLES = 12;
const D4_FULL_BATCH = 4000;
const D4_FULL_SAMPLES = 40;

/** The dimensions whose cells must state `universe` and `bytes` (plan AD-23 (3)). */
const SPACE_DIMS = ['D1', 'D2', 'D4', 'D7', 'D8'];

// ---- shared, cold -----------------------------------------------------------

/** Fails closed on a name that is not one of Matrix.SUBJECTS. */
function requireMember(member) {
    if (!SUBJECTS.includes(member)) throw new Error('[bench] unhandled member: ' + String(member));
}

/** Levenshtein distance of two short strings. */
function editDistance(a, b) {
    let prev = [];
    for (let j = 0; j <= b.length; j++) prev.push(j);
    for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        for (let j = 1; j <= b.length; j++) {
            cur.push(Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
        }
        prev = cur;
    }
    return prev[b.length];
}

/** The did-you-mean tail of an unknown-option error (the Subjects wording). */
function optionHint(key) {
    if (typeof key === 'string' && key.length <= 32) {
        const lower = key.toLowerCase();
        for (const k of OPT_KEYS) if (editDistance(lower, k) <= 2) return '; did you mean "' + k + '"?';
    }
    return '; valid keys: ' + OPT_KEYS.join(', ');
}

/**
 * Reads opts: undefined, or a PLAIN object holding only OPT_KEYS. Returns a fresh
 * object with ONLY the keys the caller gave (a key set to undefined is not
 * given): this is what a kernel is handed. The VALUES are checked by the kernel
 * that reads them (Subjects, Witness and Memory each fail closed).
 */
function readOpts(opts) {
    const given = {};
    if (opts === undefined) return given;
    const proto = opts === null || typeof opts !== 'object' || Array.isArray(opts) ? undefined : Object.getPrototypeOf(opts);
    if (proto !== Object.prototype && proto !== null) {
        throw new TypeError('[bench] opts must be a plain object {seed, universe, n, quick, deep}');
    }
    for (const key of Reflect.ownKeys(opts)) {
        if (!OPT_KEYS.includes(key)) throw new Error('[bench] unknown option: ' + String(key) + optionHint(key));
        if (opts[key] !== undefined) given[key] = opts[key];
    }
    return given;
}

/**
 * The (universe, n) point of a TIMED cell: the given keys plus the anchor
 * defaults. Throws above Matrix.TIMED_U_MAX (written so NaN fails closed); the
 * ranges of universe and n are checked by Subjects where the instance is built.
 */
function pointOf(given, dim) {
    const universe = given.universe === undefined ? ANCHOR_UNIVERSE : given.universe;
    if (!(universe <= TIMED_U_MAX)) {
        throw new Error('[bench] ' + dim + ': universe must be a number <= Matrix.TIMED_U_MAX (' + TIMED_U_MAX +
            '), the bound of a timed lane; got ' + String(universe));
    }
    return { ...given, universe, n: given.n === undefined ? ANCHOR_N : given.n };
}

/**
 * A latency distribution (the kit's distOf): two warm rounds, then `samples`
 * readings of ns/op over `batch` ops each; a sub-tick reading is replaced by the
 * smallest finite one, as Harness.collect does. `samples` (sorted) stays
 * internal: it feeds the bootstrap CI and Mann-Whitney and is not serialised.
 */
function distOf(op, batch, samples, forceGc) {
    warm(op, batch, 2);
    const out = new Float64Array(samples);
    let minFinite = Infinity;
    for (let s = 0; s < samples; s++) {
        if (forceGc) gcNow();
        const v = timeNsPerOp(op, batch);
        out[s] = v;
        if (v < minFinite) minFinite = v;
    }
    if (!isFinite(minFinite)) minFinite = 1e-3;
    for (let s = 0; s < samples; s++) if (!isFinite(out[s])) out[s] = minFinite;
    out.sort();
    return {
        p50: percentile(out, 50), p90: percentile(out, 90), p99: percentile(out, 99),
        p999: percentile(out, 99.9),
        p9999: samples >= 10000 ? percentile(out, 99.99) : NA, // too few samples for a distinct reading
        max: out[samples - 1],
        samples: out,
    };
}

/** The public projection of a dist: the percentiles, without the raw samples. */
function pubDist(d) {
    return { p50: d.p50, p90: d.p90, p99: d.p99, p999: d.p999, p9999: d.p9999, max: d.max };
}

// ---- D1: latency distribution of strict successor + the witness -------------

/** One foil over the same keys + ring: checked against the member's answers, then timed. */
function foilLane(name, member, point, hash, batch, samples) {
    const foil = makeBaseline(name, point);
    if (answerHash(foil) !== hash) {
        throw new Error('[bench] D1: ' + name + ' disagrees with ' + member + ' on the query ring');
    }
    return { dist: distOf(foil.op, batch, samples, false), bytes: foil.bytes };
}

/**
 * D1. `subject` / `subjectGc` / `baselineDist` / `strongBaselineDist` are
 * {p50, p90, p99, p999, p9999, max} in ns/op; `subjectGc` forces a GC before each
 * sample and is a plain second pass when `gcForced` is false (no --expose-gc).
 * `counterFoil` is the has() comparison against a native Set (StratifiedBitset
 * only; "n/a" for the other four). `perOpTail` and `attribution` read "n/a":
 * strict successor has no amortized step, and spike attribution is
 * Matrix.NOT_ADOPTED. `_check` = the kit's ten values, then witness._check.
 * @param {string} member one of Matrix.SUBJECTS
 * @param {{seed?:number, universe?:number, n?:number, quick?:boolean, deep?:boolean}} [opts]
 */
export function D1(member, opts) {
    requireMember(member);
    const given = readOpts(opts);
    const point = pointOf(given, 'D1');
    const quick = given.quick === true;
    const batch = quick ? QUICK_BATCH : FULL_BATCH;
    const samples = quick ? QUICK_SAMPLES : FULL_SAMPLES;

    let subject = makeSubject(member, point);
    const bytes = subject.bytes;
    const hash = answerHash(subject);
    const subj = distOf(subject.op, batch, samples, false);
    const subjGc = distOf(subject.op, batch, quick ? QUICK_GC_SAMPLES : FULL_GC_SAMPLES, true);
    subject = null;
    gcNow();

    const primary = foilLane(baselineFor(member, 'D1'), member, point, hash, batch, samples);
    const strongName = strongBaselineFor(member, 'D1');
    const strong = strongName === NA ? NA : foilLane(strongName, member, point, hash, batch, samples);

    let counterFoil = NA;
    let counter = makeCounterFoil(member, point);
    if (counter !== NA) {
        if (answerHash(counter) !== answerHash(counter.member)) {
            throw new Error('[bench] D1: ' + COUNTER_FOIL[member] + ' disagrees with ' + member + ' on has()');
        }
        const own = distOf(counter.member.op, batch, samples, false);
        const foil = distOf(counter.op, batch, samples, false);
        counterFoil = {
            name: COUNTER_FOIL[member], op: 'has', subject: pubDist(own), foil: pubDist(foil),
            vs: mannWhitney(own.samples, foil.samples), bytes: counter.bytes,
        };
    }
    counter = null;
    gcNow();

    const witness = witnessCell(member, given);
    return {
        dim: 'D1', member, baseline: baselineFor(member, 'D1'), unit: 'ns/op',
        universe: point.universe, n: point.n, quick, bytes, op: 'successor', answerHash: hash,
        subject: pubDist(subj), subjectGc: pubDist(subjGc), gcForced: hasGc(),
        baselineDist: pubDist(primary.dist), baselineBytes: primary.bytes,
        strongBaseline: strongName,
        strongBaselineDist: strong === NA ? NA : pubDist(strong.dist),
        strongBaselineBytes: strong === NA ? NA : strong.bytes,
        counterFoil, perOpTail: NA, attribution: NA,
        ci: bootstrapCI(subj.samples, given.seed === undefined ? DEFAULT_SEED : given.seed),
        vsPrimary: mannWhitney(subj.samples, primary.dist.samples),
        vsStrong: strong === NA ? NA : mannWhitney(subj.samples, strong.dist.samples),
        witness,
        _check: [
            subj.p50, subj.p90, subj.p99, subj.p999, subj.max, subjGc.p50, subjGc.max,
            primary.dist.p50, primary.dist.p99, primary.dist.max,
        ].concat(witness._check),
    };
}

// ---- D2: amortized cost over a long delete-then-add trace at peak n ---------

/**
 * One churn trace of `name` (a member, or the primary foil): cumulative ns per
 * delete-then-add pair at power-of-two checkpoints. The checkpoint clocks go
 * into a Float64Array prepared before the first op. Fails closed unless every
 * delete found its key and the live count is back at n.
 */
function churnTrace(name, point, total) {
    const churn = makeChurn(name, point);
    const op = churn.op;
    const warmOps = total < TRACE_WARM ? total : TRACE_WARM;
    warm(op, warmOps, 2);
    const marks = [];
    for (let m = 1024; m < total; m *= 2) marks.push(m);
    marks.push(total);
    const clock = new Float64Array(marks.length + 1);
    let done = 0;
    clock[0] = performance.now();
    for (let k = 0; k < marks.length; k++) {
        const end = marks[k];
        for (; done < end; done++) op();
        clock[k + 1] = performance.now();
    }
    const ops = 2 * warmOps + total;
    if (churn.obj.size !== point.n || churn.sink() !== ops) {
        throw new Error('[bench] D2: churn of ' + name + ' left size ' + String(churn.obj.size) + ' (expected ' +
            point.n + '); ' + churn.sink() + ' of ' + ops + ' deletes found their key');
    }
    const points = [];
    for (let k = 0; k < marks.length; k++) {
        points.push({ ops: marks[k], nsPerOp: ((clock[k + 1] - clock[0]) * 1e6) / marks[k] });
    }
    const first = points[0].nsPerOp;
    return {
        points, drift: first > 0 ? points[points.length - 1].nsPerOp / first : NA,
        bytes: churn.bytes,
        bytesAfter: SUBJECTS.includes(name) ? churn.obj.byteLength : backingBytes(churn.obj),
    };
}

/**
 * D2. `points` = [{ops, nsPerOp}] of the member (one op = one delete + one add;
 * the live count never exceeds n), `drift` = last / first. `baselinePoints` /
 * `baselineDrift` are the same trace on the primary foil. `strongBaseline` reads
 * "n/a" (SortedArray writes are O(n)); `boundary` reads "n/a" (no tag lanes:
 * Matrix.NOT_ADOPTED). `bytesAfter` is the member's byteLength after the trace.
 * Same (member, opts) as D1.
 */
export function D2(member, opts) {
    requireMember(member);
    const given = readOpts(opts);
    const point = pointOf(given, 'D2');
    const quick = given.quick === true;
    const total = quick ? QUICK_TRACE : FULL_TRACE;
    const mine = churnTrace(member, point, total);
    gcNow();
    const foil = churnTrace(baselineFor(member, 'D2'), point, total);
    return {
        dim: 'D2', member, baseline: baselineFor(member, 'D2'), unit: 'ns/op',
        universe: point.universe, n: point.n, quick, bytes: mine.bytes, bytesAfter: mine.bytesAfter,
        op: 'delete+add', points: mine.points, drift: mine.drift, boundary: NA,
        strongBaseline: strongBaselineFor(member, 'D2'),
        baselinePoints: foil.points, baselineDrift: foil.drift, baselineBytes: foil.bytes,
        _check: mine.points.map((p) => p.nsPerOp).concat([total], foil.points.map((p) => p.nsPerOp)),
    };
}

// ---- D3: memory, the kernel's cell spread (plan AD-9: no kit D3 body) -------

/**
 * D3 = {...Memory.memoryCell(member, the given opts), dim, member, baseline, unit}.
 * `_check` is the kernel's. The cell states `peakBackingBytes`, not `bytes`.
 */
export function D3(member, opts) {
    requireMember(member);
    const cell = memoryCell(member, readOpts(opts));
    return { ...cell, dim: 'D3', member, baseline: baselineFor(member, 'D3'), unit: 'bytes' };
}

// ---- D4: cache behaviour, PROXY ONLY (no hardware counter; NOMINAL bands) ---

/** One has() per op over `order` (every entry is a stored key). The sink counts hits. */
function hasLane(obj, order) {
    const n = order.length;
    let i = 0;
    let hits = 0;
    return {
        op() {
            if (obj.has(order[i])) hits = (hits + 1) & 0x3fffffff;
            i = i + 1 === n ? 0 : i + 1;
        },
        sink() { return hits; },
    };
}

/**
 * ns per element of the ordered walk min() -> successor -> ... -> undefined,
 * `reps` passes after one warm pass. The integer sink is the visit count, which
 * must equal reps x size. A sub-tick window throws: no figure is made up.
 */
function walkNsPerElem(obj, reps) {
    let count = 0;
    for (let k = obj.min(); k !== undefined; k = obj.successor(k)) count = (count + 1) | 0;
    count = 0;
    const t0 = performance.now();
    for (let r = 0; r < reps; r++) {
        for (let k = obj.min(); k !== undefined; k = obj.successor(k)) count = (count + 1) | 0;
    }
    const dt = performance.now() - t0;
    if (count !== reps * obj.size) {
        throw new Error('[bench] D4: the ordered walk visited ' + count + ' keys, expected ' + reps * obj.size);
    }
    if (!(dt > 0)) throw new Error('[bench] D4: the ordered walk of ' + count + ' keys read a sub-tick window');
    return (dt * 1e6) / count;
}

/** One working-set point: a fresh filled instance at n keys, walked, then probed in ascending and seeded order. */
function cachePoint(member, point, n, quick) {
    const subject = makeSubject(member, { ...point, n });
    const obj = subject.obj;
    const baseReps = quick ? D4_QUICK_REPS : D4_FULL_REPS;
    const nsPerElem = walkNsPerElem(obj, Math.max(2, Math.round(baseReps / Math.max(1, n / 1000))));
    const batch = quick ? D4_QUICK_BATCH : D4_FULL_BATCH;
    const samples = quick ? D4_QUICK_SAMPLES : D4_FULL_SAMPLES;
    const dense = hasLane(obj, subject.keys.slice().sort());
    const random = hasLane(obj, subject.keys);
    const denseNsPerOp = median(collect(dense.op, batch, samples));
    const randomNsPerOp = median(collect(random.op, batch, samples));
    const ops = (samples + 2) * batch;
    if (dense.sink() !== ops || random.sink() !== ops) {
        throw new Error('[bench] D4: has() of ' + member + ' missed a stored key at n ' + n);
    }
    return {
        workingSet: n, nsPerElem, band: bandOf(subject.bytes), bytes: subject.bytes,
        denseNsPerOp, randomNsPerOp, ratio: denseNsPerOp > 0 ? randomNsPerOp / denseNsPerOp : NA,
    };
}

/**
 * D4. `strideSweep` = [{workingSet, nsPerElem, band, bytes}] over n live keys at
 * the cell's universe (a grid n the member cannot hold there goes to `dropped`);
 * `tiers` = per NOMINAL band the last sweep point's {denseNsPerOp, randomNsPerOp,
 * ratio}, or "n/a" for a band no point reached. `denseNsPerOp` / `randomNsPerOp`
 * / `gap` / `bytes` / `band` are the cell's own (universe, n). dense = has() over
 * the stored keys in ascending order, random = the same keys in seeded order.
 * Same (member, opts) as D1.
 */
export function D4(member, opts) {
    requireMember(member);
    const given = readOpts(opts);
    const point = pointOf(given, 'D4');
    const quick = given.quick === true;
    const deep = given.deep === true && !quick;
    const grid = quick ? D4_QUICK_NS : (deep ? D4_FULL_NS.concat(D4_DEEP_NS) : D4_FULL_NS);
    const strideSweep = [];
    const dropped = [];
    const tiers = { L1: NA, L2: NA, L3: NA, DRAM: NA };
    for (const n of grid) {
        if (supportsUniverse(member, point.universe, n) !== true) {
            dropped.push({ workingSet: n, reason: 'Matrix.supportsUniverse reads n/a at universe ' + point.universe });
            continue;
        }
        const c = cachePoint(member, point, n, quick);
        strideSweep.push({ workingSet: c.workingSet, nsPerElem: c.nsPerElem, band: c.band, bytes: c.bytes });
        tiers[c.band] = { denseNsPerOp: c.denseNsPerOp, randomNsPerOp: c.randomNsPerOp, ratio: c.ratio };
        gcNow();
    }
    const own = cachePoint(member, point, point.n, quick);
    return {
        dim: 'D4', member, baseline: baselineFor(member, 'D4'), unit: 'ns',
        universe: point.universe, n: point.n, quick, bytes: own.bytes, band: own.band,
        cacheBands: { L1: CACHE_BANDS.L1, L2: CACHE_BANDS.L2, L3: CACHE_BANDS.L3 },
        proxy: true, deep, strideSweep, dropped, tiers,
        denseNsPerOp: own.denseNsPerOp, randomNsPerOp: own.randomNsPerOp, gap: own.ratio,
        _check: strideSweep.map((p) => p.nsPerElem).concat([own.nsPerElem, own.denseNsPerOp, own.randomNsPerOp]),
    };
}

// ---- D5: bundle size + tree-shaking (esbuild minify + gzip) -----------------

/** The package root: esbuild resolves './LogLogN.js' from here. */
const PKG_DIR = fileURLToPath(new URL('..', import.meta.url));

/**
 * D5 (async). `single` / `all` = {min, gzip} bytes of a one-member import and of
 * the whole-module import; `ratio` = single.gzip / all.gzip. No baseline and no
 * universe (both "n/a"). The one relation stated is `singleLessThanAll` (min AND
 * gzip); no percentage threshold. esbuild is a devDependency, loaded here only,
 * and its service is stopped before the cell returns.
 */
export async function D5(member, opts) {
    requireMember(member);
    readOpts(opts);
    const esbuild = await import('esbuild');
    const sources = ['export { ' + member + " } from './LogLogN.js';\n", "export * from './LogLogN.js';\n"];
    const sizes = [];
    try {
        for (const contents of sources) {
            const res = await esbuild.build({
                stdin: { contents, resolveDir: PKG_DIR, loader: 'js' },
                bundle: true, minify: true, format: 'esm', write: false, treeShaking: true, legalComments: 'none',
            });
            const code = res.outputFiles[0].text;
            sizes.push({ min: Buffer.byteLength(code), gzip: gzipSync(Buffer.from(code)).length });
        }
    } finally {
        if (typeof esbuild.stop === 'function') await esbuild.stop();
    }
    const single = sizes[0];
    const all = sizes[1];
    return {
        dim: 'D5', member, baseline: baselineFor(member, 'D5'), unit: 'bytes', universe: NA,
        single, all, ratio: all.gzip > 0 ? single.gzip / all.gzip : NA,
        singleLessThanAll: single.min < all.min && single.gzip < all.gzip,
        _check: [single.min, single.gzip, all.min, all.gzip],
    };
}

// ---- allocCurve + D6: allocation rate and GC pressure -----------------------

/** allocCurve: ops per new-space window (the curve's x) and windows per point (window 0 is not measured). */
const ALLOC_OPS = [2 ** 12, 2 ** 14, 2 ** 16];
const ALLOC_QUICK_WINDOWS = 9;
const ALLOC_FULL_WINDOWS = 17;
/**
 * The excess over the empty-op baseline a window must stay UNDER to read zero:
 * one 16 B HeapNumber per ALLOC_BOX_EVERY ops (the bound of test/torture.mjs),
 * and never less than ALLOC_FLOOR_BYTES (64 such boxes).
 */
const ALLOC_BOX_EVERY = 1024;
const ALLOC_FLOOR_BYTES = 1024;

/** D6: peak n of the churn sweep at the cell's universe, and ops under the GC observer per point. */
const D6_QUICK_NS = [2 ** 8, 2 ** 11, 2 ** 14];
const D6_FULL_NS = [2 ** 10, 2 ** 12, 2 ** 14, 2 ** 16];
const D6_QUICK_OPS = 2 ** 16;
const D6_FULL_OPS = 2 ** 20;
const D6_WARM_OPS = 2 ** 16;
const GC_SETTLE_MS = 30;

/** The empty-op baseline of the new-space lane: an integer sink in a typed-array slot, no box. */
const ALLOC_SINK = new Int32Array(1);
function emptyOp(i) { ALLOC_SINK[0] = (ALLOC_SINK[0] + (i & 1)) | 0; }

/** new_space used bytes; throws when V8 reports no such space (fails closed). */
function newSpaceUsed() {
    const spaces = getHeapSpaceStatistics();
    for (let j = 0; j < spaces.length; j++) {
        if (spaces[j].space_name === 'new_space') return spaces[j].space_used_size;
    }
    throw new Error('[bench] allocCurve: v8.getHeapSpaceStatistics() reports no new_space');
}

/**
 * Bytes the ops of one window allocated, from four new-space reads: a0, a before
 * the ops, z, z1 after them. z - a holds the ops AND one readout; the LOWER of the
 * two readouts beside it (a - a0, z1 - z) comes off. NaN = the window
 * scavenged (a read below the one before it).
 */
export function windowGrowth(a0, a, z, z1) {
    if (!(a >= a0 && z >= a && z1 >= z)) return NaN;
    return z - a - Math.min(a - a0, z1 - z);
}

/**
 * The new-space lane of test/torture.mjs: warm, then per window gc() (empties
 * the young generation), read new_space, run `ops` calls, read again. No GC is
 * forced between the two reads. Window 0 is not measured (it can run
 * unoptimized code). A window that ends below its start scavenged: counted in
 * `scavenged`, never measured. `min` is -1 when no window was measured.
 *
 * The readout allocates too, and its cost steps with its tier (about 2,870 B,
 * later about 1,790 B): a step between the baseline lane and the op lane is as
 * large as the limit. So each window reads twice on both sides (windowGrowth): one
 * step that moves both halves of the readout the same way can only raise its
 * window, and the min drops it; two flips in one window can lower it (lowest min
 * measured: -16 B).
 */
function newSpaceLane(fn, ops, windows) {
    for (let i = 0; i < ops * 2; i++) fn(i);
    let min = -1;
    let valid = 0;
    let scavenged = 0;
    for (let w = 0; w < windows; w++) {
        globalThis.gc();
        const a0 = newSpaceUsed();
        const a = newSpaceUsed();
        for (let i = 0; i < ops; i++) fn(i);
        const z = newSpaceUsed();
        const z1 = newSpaceUsed();
        if (w === 0) continue;
        const grown = windowGrowth(a0, a, z, z1);
        if (grown !== grown) { scavenged++; continue; }
        valid++;
        if (valid === 1 || grown < min) min = grown;
    }
    return { min, valid, scavenged };
}

/**
 * The allocation-rate curve of `op` (SYNC; the allocation part of D6, plan AD-24
 * (5)): per window size, the min new-space growth over the windows minus the same
 * reading of an empty op, as B/op. Needs a global gc: without it this THROWS (it
 * never reports zeroAlloc unmeasured). `zeroAlloc` is true only when every point
 * was measured and stayed under its limit; a point whose windows scavenged (an
 * op allocating a young generation's worth) reads bytesPerOp "n/a" and makes
 * zeroAlloc false; a scavenge that leaves the window above its start is not
 * seen, so a large reading is a lower bound. opts = the dimension keys; only
 * `quick` is read.
 * @param {(i:number) => void} op
 * @param {{quick?:boolean}} [opts]
 * @returns {{zeroAlloc:boolean, points:{ops:number, bytesPerOp:number|'n/a', excessBytes:number|'n/a',
 *   limitBytes:number, valid:number, scavenged:number, laneBytes:number, baseBytes:number}[],
 *   windows:number, unit:string}}
 */
export function allocCurve(op, opts) {
    if (typeof op !== 'function') throw new TypeError('[bench] allocCurve: op must be a function');
    const given = readOpts(opts);
    if (!hasGc()) throw new Error('[bench] allocCurve: needs --expose-gc');
    const windows = given.quick === true ? ALLOC_QUICK_WINDOWS : ALLOC_FULL_WINDOWS;
    const need = (windows - 1) >>> 1;
    const points = [];
    let zeroAlloc = true;
    for (const ops of ALLOC_OPS) {
        const base = newSpaceLane(emptyOp, ops, windows);
        if (base.valid < need) {
            throw new Error('[bench] allocCurve: the empty-op baseline was not measured at ' + ops + ' ops (' +
                base.valid + ' of ' + (windows - 1) + ' windows valid)');
        }
        const lane = newSpaceLane(op, ops, windows);
        const limitBytes = Math.max(ALLOC_FLOOR_BYTES, (16 * ops) / ALLOC_BOX_EVERY);
        const measured = lane.valid >= need;
        const excessBytes = measured ? Math.max(0, lane.min - base.min) : NA;
        if (!measured || !(excessBytes < limitBytes)) zeroAlloc = false;
        points.push({
            ops, bytesPerOp: measured ? excessBytes / ops : NA, excessBytes, limitBytes,
            valid: lane.valid, scavenged: lane.scavenged, laneBytes: lane.min, baseBytes: base.min,
        });
    }
    return { zeroAlloc, points, windows, unit: 'B/op' };
}

/** Runs fn under a 'gc' PerformanceObserver. GC entries arrive asynchronously: it settles before reading. */
async function withGcObserver(fn) {
    let major = 0;
    let minor = 0;
    let totalMs = 0;
    let maxMs = 0;
    const obs = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
            const kind = e.detail && e.detail.kind != null ? e.detail.kind : e.kind;
            if (kind === constants.NODE_PERFORMANCE_GC_MAJOR) major++; else minor++;
            totalMs += e.duration;
            if (e.duration > maxMs) maxMs = e.duration;
        }
    });
    obs.observe({ entryTypes: ['gc'] });
    fn();
    await new Promise((r) => setTimeout(r, GC_SETTLE_MS));
    obs.disconnect();
    return { major, minor, totalMs, maxMs };
}

/**
 * D6 (async). Per peak n of the churn sweep (Subjects.makeChurn at the cell's
 * universe; an explicit opts.n replaces the sweep by that one n): `ops`
 * delete-then-add pairs under a GC observer (opsPerMs, gcMajor / gcMinor, pause),
 * then allocCurve of the same lane (`bytesPerOp` = its most sensitive point,
 * `alloc` = the whole curve). `maxMajor` and `zeroAlloc` are over every point.
 * Needs --expose-gc: without it the cell throws. Allocation and pause figures
 * are not in `_check` (0 is the right answer there); throughput and op counts are.
 */
export async function D6(member, opts) {
    requireMember(member);
    const given = readOpts(opts);
    const point = pointOf(given, 'D6');
    if (!hasGc()) throw new Error('[bench] D6: needs --expose-gc');
    const quick = given.quick === true;
    const ops = quick ? D6_QUICK_OPS : D6_FULL_OPS;
    const grid = given.n !== undefined ? [given.n] : (quick ? D6_QUICK_NS : D6_FULL_NS);
    const clock = new Float64Array(1);
    const points = [];
    const dropped = [];
    let maxMajor = 0;
    let maxPauseMsPerMillion = 0;
    let zeroAlloc = true;
    for (const n of grid) {
        if (supportsUniverse(member, point.universe, n) !== true) {
            dropped.push({ n, reason: 'Matrix.supportsUniverse reads n/a at universe ' + point.universe });
            continue;
        }
        const churn = makeChurn(member, { ...point, n });
        const op = churn.op;
        warm(op, D6_WARM_OPS, 1);
        gcNow();
        const gc = await withGcObserver(() => {
            const t0 = performance.now();
            for (let i = 0; i < ops; i++) op();
            clock[0] = performance.now() - t0;
        });
        if (!(clock[0] > 0)) throw new Error('[bench] D6: ' + ops + ' ops read a sub-tick window');
        const alloc = allocCurve(op, given);
        if (churn.obj.size !== n) {
            throw new Error('[bench] D6: churn of ' + member + ' left size ' + String(churn.obj.size) + ', expected ' + n);
        }
        const pauseMsPerMillion = (gc.totalMs / ops) * 1e6;
        if (gc.major > maxMajor) maxMajor = gc.major;
        if (pauseMsPerMillion > maxPauseMsPerMillion) maxPauseMsPerMillion = pauseMsPerMillion;
        if (!alloc.zeroAlloc) zeroAlloc = false;
        points.push({
            n, ops, bytesPerOp: alloc.points[alloc.points.length - 1].bytesPerOp, opsPerMs: ops / clock[0],
            gcMajor: gc.major, gcMinor: gc.minor, gcPauseMs: gc.totalMs, gcMaxMs: gc.maxMs, pauseMsPerMillion,
            zeroAlloc: alloc.zeroAlloc, bytes: churn.bytes, alloc: alloc.points,
        });
    }
    return {
        dim: 'D6', member, baseline: baselineFor(member, 'D6'), unit: 'B/op',
        universe: point.universe, quick, op: 'delete+add', gcExposed: true,
        points, dropped, maxMajor, maxPauseMsPerMillion, zeroAlloc,
        _check: points.map((p) => p.opsPerMs).concat(points.map((p) => p.ops)),
    };
}

// ---- D7: scalability across key types, universes and load factors -----------

/** D7: load factors of the capacity n, the near-full fill, and the largest universe a `quick` cell builds. */
const D7_LOAD_FACTORS = [0.3, 0.5, 0.7, 0.9];
const D7_NEAR_FULL = 0.99;
const D7_QUICK_U_MAX = 2 ** 24;

/** Median ns/op of one lane, at the has()-lane sizes of D4. */
function laneNs(op, quick) {
    return median(collect(op, quick ? D4_QUICK_BATCH : D4_FULL_BATCH, quick ? D4_QUICK_SAMPLES : D4_FULL_SAMPLES));
}

/** One strict successor per op over `ring`, on an instance filled by this file (the load-factor lane). */
function successorLane(obj, ring) {
    const n = ring.length;
    let i = 0;
    let sink = 0;
    return {
        op() {
            sink = (sink + (obj.successor(ring[i]) | 0)) & 0x3fffffff;
            i = i + 1 === n ? 0 : i + 1;
        },
        sink() { return sink; },
    };
}

/** Why a universe-sweep point reads "n/a". */
function whyNoPoint(member, universe) {
    if (universe > UNIVERSE_CAP[member]) return 'above Matrix.UNIVERSE_CAP (' + UNIVERSE_CAP[member] + ')';
    if (universe > TIMED_U_MAX) return 'above Matrix.TIMED_U_MAX (' + TIMED_U_MAX + '): a timed lane stops there';
    return 'Matrix.supportsUniverse reads n/a (n above the capacity bound, or over Matrix.BYTE_BUDGET)';
}

/**
 * D7. `keyTypes.int` = strict-successor ns/op at the cell's point; string and
 * object keys read "n/a" (`keyTypeReason`). `universeSweep` = [{universe, n,
 * bytes, nsPerOp}] over Matrix.UNIVERSE_SWEEP at the cell's n (up to 2^24 on
 * `quick`), then the engine cap and cap + 1; a point that cannot be built or
 * timed reads "n/a" with a `reason`. `loadFactors` = [{loadFactor, live,
 * nsPerOp}] on ONE instance sized for n and filled in steps; `nearFullNs` is the
 * 99% fill. The load-factor lane queries the n seeded keys in seeded order, so
 * the stored share of its queries equals the load factor: a reading that falls
 * as the fill rises shows the query mix, not the fill. No member resizes:
 * `justResizedNs` reads "n/a".
 */
export function D7(member, opts) {
    requireMember(member);
    const given = readOpts(opts);
    const point = pointOf(given, 'D7');
    const quick = given.quick === true;

    let subject = makeSubject(member, point);
    const bytes = subject.bytes;
    const intNs = laneNs(subject.op, quick);
    subject = null;
    const baselineIntNs = laneNs(makeBaseline(baselineFor(member, 'D7'), point).op, quick);

    const universeSweep = [];
    const sweep = UNIVERSE_SWEEP.filter((u) => !quick || u <= D7_QUICK_U_MAX)
        .concat([UNIVERSE_CAP[member], UNIVERSE_CAP[member] + 1]);
    for (const universe of sweep) {
        if (universe > TIMED_U_MAX || supportsUniverse(member, universe, point.n) !== true) {
            universeSweep.push({ universe, n: point.n, bytes: NA, nsPerOp: NA, reason: whyNoPoint(member, universe) });
            continue;
        }
        const s = makeSubject(member, { ...point, universe });
        universeSweep.push({ universe, n: point.n, bytes: s.bytes, nsPerOp: laneNs(s.op, quick) });
        gcNow();
    }

    const obj = construct(member, point.universe, point.n, given.seed);
    const keys = seedKeys(point.universe, point.n, given.seed);
    const lane = successorLane(obj, keys);
    const loadFactors = [];
    let nearFullNs = NA;
    let live = 0;
    for (const lf of D7_LOAD_FACTORS.concat([D7_NEAR_FULL])) {
        const target = Math.max(1, Math.round(point.n * lf));
        for (; live < target; live++) obj.add(keys[live]);
        if (obj.size !== target) {
            throw new Error('[bench] D7: load factor ' + lf + ' of ' + member + ' left size ' + String(obj.size) +
                ', expected ' + target);
        }
        const ns = laneNs(lane.op, quick);
        if (lf === D7_NEAR_FULL) nearFullNs = ns; else loadFactors.push({ loadFactor: lf, live: target, nsPerOp: ns });
    }

    const check = [intNs, baselineIntNs, nearFullNs];
    for (const l of loadFactors) check.push(l.nsPerOp);
    for (const p of universeSweep) if (p.nsPerOp !== NA) check.push(p.nsPerOp);
    return {
        dim: 'D7', member, baseline: baselineFor(member, 'D7'), unit: 'ns/op',
        universe: point.universe, n: point.n, quick, bytes,
        keyTypes: {
            int: supportsKeyType(member, 'int') === true ? intNs : NA,
            string: supportsKeyType(member, 'string'), object: supportsKeyType(member, 'object'),
        },
        keyTypeReason: 'every member is a set of integers in [0, U): string and object keys do not apply',
        baselineIntNs, universeSweep, loadFactors, nearFullNs, justResizedNs: NA, resizes: false,
        _check: check,
    };
}

// ---- D8: workload micro-benchmarks over Matrix.WORKLOADS --------------------

/** D8: timed drains of the min-drain workload (one more, untimed, runs first). */
const D8_QUICK_DRAINS = 3;
const D8_FULL_DRAINS = 9;

/** Gap-finding: successor(x) - x per op (a query with no successor adds nothing). */
function gapLane(obj, ring) {
    const mask = ring.length - 1;
    let i = 0;
    let sink = 0;
    return {
        op() {
            const x = ring[i];
            const s = obj.successor(x);
            if (s !== undefined) sink = (sink + (s - x)) & 0x3fffffff;
            i = (i + 1) & mask;
        },
        sink() { return sink; },
    };
}

/**
 * ns per (min + delete) of draining a full instance: the median of `drains`
 * drains after one untimed drain, refilled (untimed) in between. Every drain must
 * remove exactly keys.length keys.
 */
function drainNs(obj, keys, drains) {
    const n = keys.length;
    const out = new Float64Array(drains);
    for (let d = -1; d < drains; d++) {
        let count = 0;
        const t0 = performance.now();
        for (let k = obj.min(); k !== undefined; k = obj.min()) {
            obj.delete(k);
            count = (count + 1) | 0;
        }
        const dt = performance.now() - t0;
        if (count !== n || !(dt > 0)) {
            throw new Error('[bench] D8: a min-drain removed ' + count + ' of ' + n + ' keys in ' + dt + ' ms');
        }
        if (d >= 0) out[d] = (dt * 1e6) / n;
        for (let i = 0; i < n; i++) obj.add(keys[i]);
    }
    return median(out);
}

/**
 * D8. One key per name in Matrix.WORKLOADS, each {nsPerOp} or "n/a"
 * (Matrix.supportsWorkload): successor (the D1 lane), ordered (ns per element of
 * the min -> successor walk), gap, minDrain (ns per min + delete), churn
 * (delete-then-add at peak n) and membership (has() beside the native-Set
 * counter-foil: {nsPerOp, foil, foilNsPerOp}). `bytes` is the timed instance's.
 */
export function D8(member, opts) {
    requireMember(member);
    const given = readOpts(opts);
    const point = pointOf(given, 'D8');
    const quick = given.quick === true;
    const run = {};
    for (const name of WORKLOADS) run[name] = supportsWorkload(member, name) === true;

    let subject = makeSubject(member, point);
    const bytes = subject.bytes;
    const reps = Math.max(2, Math.round((quick ? D4_QUICK_REPS : D4_FULL_REPS) / Math.max(1, point.n / 1000)));
    const out = {
        successor: run.successor ? { nsPerOp: laneNs(subject.op, quick) } : NA,
        ordered: run.ordered ? { nsPerOp: walkNsPerElem(subject.obj, reps) } : NA,
        gap: run.gap ? { nsPerOp: laneNs(gapLane(subject.obj, subject.ring).op, quick) } : NA,
        minDrain: run.minDrain
            ? { nsPerOp: drainNs(subject.obj, subject.keys, quick ? D8_QUICK_DRAINS : D8_FULL_DRAINS) } : NA,
        churn: NA, membership: NA,
    };
    subject = null;
    gcNow();
    if (run.churn) out.churn = { nsPerOp: laneNs(makeChurn(member, point).op, quick) };
    if (run.membership) {
        const counter = makeCounterFoil(member, point);
        out.membership = {
            nsPerOp: laneNs(counter.member.op, quick), foil: COUNTER_FOIL[member], foilNsPerOp: laneNs(counter.op, quick),
        };
    }
    const check = [];
    for (const name of WORKLOADS) {
        if (!(name in out)) throw new Error('[bench] D8: unhandled workload ' + name);
        if (out[name] !== NA) check.push(out[name].nsPerOp);
    }
    if (out.membership !== NA) check.push(out.membership.foilNsPerOp);
    return {
        dim: 'D8', member, baseline: baselineFor(member, 'D8'), unit: 'ns/op',
        universe: point.universe, n: point.n, quick, bytes, ...out,
        _check: check,
    };
}

// ---- gates and dispatch -----------------------------------------------------

/**
 * The vacuity gate (the kit function): throws on a non-object, a missing or
 * empty `_check`, a `_check` value that is not a finite number > 0, or an EMPTY
 * array under points / strideSweep / loadFactors / loadFactorCurve.
 */
export function vacuityCheck(result) {
    if (!result || typeof result !== 'object') {
        throw new Error('[bench] vacuous: null/non-object result');
    }
    const chk = result._check;
    if (!Array.isArray(chk) || chk.length === 0) {
        throw new Error('[bench] vacuous: ' + result.dim + '/' + result.member + ' returned no _check values');
    }
    for (const v of chk) {
        if (typeof v !== 'number' || !isFinite(v) || v <= 0) {
            throw new Error('[bench] vacuous: ' + result.dim + '/' + result.member +
                ' impossible value ' + String(v));
        }
    }
    for (const key of ['points', 'strideSweep', 'loadFactors', 'loadFactorCurve']) {
        if (Array.isArray(result[key]) && result[key].length === 0) {
            throw new Error('[bench] vacuous: ' + result.dim + '/' + result.member +
                ' empty array ' + key);
        }
    }
    return true;
}

/**
 * The space gate: a D1 / D2 / D4 / D7 / D8 cell must state the universe it ran at
 * (a positive integer) and the bytes of the instance it timed (finite, > 0).
 * Another dimension's cell passes; a non-object throws.
 */
export function spaceCheck(cell) {
    if (!cell || typeof cell !== 'object') throw new Error('[bench] space: null/non-object result');
    if (!SPACE_DIMS.includes(cell.dim)) return true;
    const at = cell.dim + '/' + cell.member;
    if (typeof cell.universe !== 'number' || !Number.isInteger(cell.universe) || cell.universe < 1) {
        throw new Error('[bench] space: ' + at + ' universe must be a positive integer; got ' + String(cell.universe));
    }
    if (typeof cell.bytes !== 'number' || !isFinite(cell.bytes) || !(cell.bytes > 0)) {
        throw new Error('[bench] space: ' + at + ' bytes must be a finite number > 0; got ' + String(cell.bytes));
    }
    return true;
}

/**
 * Runs one dimension by id and returns its cell only after vacuityCheck and
 * spaceCheck both passed. Async because D5 and D6 are.
 * @returns {Promise<object>}
 */
export async function runDimension(member, dim, opts) {
    requireMember(member);
    let cell;
    switch (dim) {
        case 'D1': cell = D1(member, opts); break;
        case 'D2': cell = D2(member, opts); break;
        case 'D3': cell = D3(member, opts); break;
        case 'D4': cell = D4(member, opts); break;
        case 'D5': cell = await D5(member, opts); break;
        case 'D6': cell = await D6(member, opts); break;
        case 'D7': cell = D7(member, opts); break;
        case 'D8': cell = D8(member, opts); break;
        default: throw new Error('[bench] unknown dimension ' + String(dim));
    }
    vacuityCheck(cell);
    spaceCheck(cell);
    return cell;
}
