/**
 * @zakkster/lite-loglogn -- benchmark memory kernel (kit dimension D3; RESEARCH.md
 * dimension 4, the co-headline: plan AD-1, AD-9, AD-18).
 *
 * Repo-only dev infra. NOT part of the published tarball (not in package.json
 * files[]), NOT loaded by LogLogN.js. Cold and UNTIMED: nothing here reads a clock.
 *
 *   pointBytes      the byteLength of an EMPTY instance at (universe, n), or "n/a"
 *   foilBytes       the typed-array bytes of a foil (Subjects.backingBytes), or "n/a"
 *   stability       queries, delete 7/8 + refill, clear() + refill cycles on a
 *                   FILLED instance: high water, growth, buffer identity
 *   memoryCell      the D3 cell of one member: a filled anchor, the load-factor
 *                   curve, stability, bytes vs U and vs n, the foil bytes
 *   smallestAt      per sweep point, the member with the fewest bytes
 *   memorySummary   the text lines of the run summary
 *   memoryPanel     the report section (two line charts + five tables)
 *
 * Every byte figure is what the REAL instance reports (obj.byteLength): this file
 * holds no size model and compares against none. The sweeps are CONSTRUCT-ONLY --
 * each member allocates its whole store in its constructor -- with one instance
 * alive at a time. The RoaringSet pools come from Subjects.ctorArgs (rule R lives
 * in Matrix.roaringPools; it is not restated here).
 *
 * "n/a" is always the STRING (Matrix.NA), never 0 / null / NaN: a point outside a
 * member's bounds or over Matrix.BYTE_BUDGET, a foil that states no byte size, a
 * sweep point no member can build. Fails closed: an unknown member throws
 * `[bench] unhandled member`; an unknown option key throws; a kernel throw is a
 * failed cell (nothing here catches one).
 *
 * Reference figures for the grids below (never restated here as numbers):
 * .handoff/evidence/bench-adopt/census.txt, section (c).
 */

import { construct, makeSubject, makeBaseline, backingBytes } from './Subjects.mjs';
import {
    NA, SUBJECTS, BASELINE, STRONG_BASELINE, COUNTER_FOIL, DIMENSION_TITLES, supportsUniverse,
} from './Matrix.mjs';
import { prng, DEFAULT_SEED } from './Harness.mjs';
import { sparseTax } from './Template.mjs';

/** The anchor point of a memory cell (the defaults of opts.universe / opts.n). */
const ANCHOR_UNIVERSE = 2 ** 20;
const ANCHOR_N = 2 ** 14;

/** quick grid: universes at the anchor n; key counts at the anchor universe. */
const QUICK_VS_U = [2 ** 16, 2 ** 20, 2 ** 24];
const QUICK_VS_N = [2 ** 8, 2 ** 10, 2 ** 12, 2 ** 14, 2 ** 16];

/**
 * full grid: universes 2^16..2^28 step 4x plus 2^30, at the anchor n; key counts
 * 2^8..2^20 step 4x at universe 2^24. A universe above a member's cap is not
 * dropped from the grid: pointBytes reads it "n/a".
 */
const FULL_VS_U = [2 ** 16, 2 ** 18, 2 ** 20, 2 ** 22, 2 ** 24, 2 ** 26, 2 ** 28, 2 ** 30];
const FULL_VS_N = [2 ** 8, 2 ** 10, 2 ** 12, 2 ** 14, 2 ** 16, 2 ** 18, 2 ** 20];
const FULL_VS_N_UNIVERSE = 2 ** 24;

/** The load factors of the curve, held on the ONE anchor instance. */
const LOAD_FACTORS = [0.25, 0.5, 0.75, 1.0];

/** stability defaults. */
const STABILITY_QUERIES = 100000;
const STABILITY_CYCLES = 64;

/** The most queries / cycles stability accepts (a loop bound, not a measurement). */
const STABILITY_MAX = 2 ** 30;

/** Length of the query ring of stability. A power of two. */
const QUERY_RING = 4096;

/** Stream salt of the stability queries (ASCII tag: memq). Its own PRNG stream. */
const SALT_QUERIES = 0x6d656d71;

/** The option keys of memoryCell (the Subjects door) and of stability. */
const CELL_OPT_KEYS = ['seed', 'universe', 'n', 'quick', 'deep'];
const STABILITY_OPT_KEYS = ['queries', 'cycles', 'seed'];

/** Series colours of the two charts, by position in payload.subjects. */
const PALETTE = ['#2563eb', '#dc2626', '#059669', '#d97706', '#7c3aed', '#0891b2'];

// ---------------------------------------------------------------------------
// Cold helpers: options, validation, text.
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

/**
 * Cold. The one options door of this file: undefined -> no key set; else a PLAIN
 * object (no prototype keys, not an array) holding only `allowed` keys. An unknown
 * key is an error with a did-you-mean hint, never a silent ignore.
 * @param {*} opts
 * @param {string[]} allowed
 * @param {string} what the caller, for the message
 * @returns {object} opts, or an empty object
 */
function readPlain(opts, allowed, what) {
    if (opts === undefined) return {};
    if (opts === null || typeof opts !== 'object' || Array.isArray(opts)) {
        throw new TypeError('[bench] ' + what + ': opts must be a plain object {' + allowed.join(', ') + '}');
    }
    const proto = Object.getPrototypeOf(opts);
    if (proto !== Object.prototype && proto !== null) {
        throw new TypeError('[bench] ' + what + ': opts must be a plain object {' + allowed.join(', ') + '}');
    }
    for (const key of Reflect.ownKeys(opts)) {
        if (allowed.includes(key)) continue;
        let hint = '; valid keys: ' + allowed.join(', ');
        if (typeof key === 'string') {
            const lower = key.toLowerCase();
            for (const k of allowed) {
                if (editDistance(lower, k.toLowerCase()) <= 2) {
                    hint = '; did you mean "' + k + '"?';
                    break;
                }
            }
        }
        throw new Error('[bench] ' + what + ': unknown option: ' + String(key) + hint);
    }
    return opts;
}

/** Cold. The seed as a uint32: undefined -> Harness.DEFAULT_SEED, else an integer in [0, 2^32 - 1] or an error. */
function seedOf(seed) {
    if (seed === undefined) return DEFAULT_SEED;
    if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0 || seed > 4294967295) {
        throw new Error('[bench] seed must be a uint32 integer in [0, 2^32-1]; got ' + String(seed));
    }
    return seed;
}

/** Cold. A loop count: undefined -> the default, else an integer in [0, STABILITY_MAX] or an error. */
function countOf(v, dflt, name) {
    if (v === undefined) return dflt;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > STABILITY_MAX) {
        throw new Error('[bench] stability: ' + name + ' must be an integer in [0, 2^30]; got ' + String(v));
    }
    return v;
}

/** Cold. Fails closed on a member name that is not one of Matrix.SUBJECTS. */
function requireMember(member) {
    if (!SUBJECTS.includes(member)) throw new Error('[bench] unhandled member: ' + String(member));
}

/** Cold. obj.byteLength as a finite number >= 0, or an error (NaN and undefined fail closed). */
function readBytes(obj, what) {
    const b = obj.byteLength;
    if (typeof b !== 'number' || !(b >= 0) || b === Infinity) {
        throw new Error('[bench] ' + what + ': byteLength must be a finite number >= 0; got ' + String(b));
    }
    return b;
}

/** Cold. obj.size as an integer >= 0, or an error. */
function readSize(obj, what) {
    const s = obj.size;
    if (typeof s !== 'number' || !Number.isInteger(s) || s < 0) {
        throw new Error('[bench] ' + what + ': size must be an integer >= 0; got ' + String(s));
    }
    return s;
}

/** Cold. True iff v is a byte figure a table may rank: a finite number > 0. */
function isBytes(v) {
    return typeof v === 'number' && v > 0 && v !== Infinity;
}

/**
 * Cold. A number as text: an integer as it is, a fraction to a few digits. A
 * value that is not a finite number is printed through String() UNCHANGED ("n/a"
 * stays "n/a"; a missing field shows as the word it is, so a gate can see it).
 */
function fmt(x) {
    if (typeof x !== 'number' || !Number.isFinite(x)) return String(x);
    if (Number.isInteger(x)) return String(x);
    const a = x < 0 ? -x : x;
    if (a >= 100) return x.toFixed(1);
    if (a >= 1) return x.toFixed(3);
    return x.toPrecision(3);
}

/** Cold. A positive power of two as "2^k" (k may be negative); anything else through fmt. */
function pow2(x) {
    if (typeof x !== 'number' || !Number.isFinite(x) || !(x > 0)) return String(x);
    const k = Math.log2(x);
    return Number.isInteger(k) ? '2^' + k : fmt(x);
}

/** Cold. HTML text escape. */
function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Cold. An HTML table: every header and cell escaped. */
function table(headers, rows) {
    let h = '<tr>';
    for (const c of headers) h += '<th>' + esc(c) + '</th>';
    h += '</tr>';
    let b = '';
    for (const r of rows) {
        b += '<tr>';
        for (const c of r) b += '<td>' + esc(c) + '</td>';
        b += '</tr>';
    }
    return '<table>' + h + b + '</table>';
}

// ---------------------------------------------------------------------------
// (1) pointBytes, (2) foilBytes.
// ---------------------------------------------------------------------------

/**
 * The byteLength of an EMPTY instance of `member` sized for n keys of
 * [0, universe): construct-only (Subjects.construct, no fill), the instance
 * dropped before returning. The string "n/a" when Matrix.supportsUniverse does
 * not allow the point -- asked FIRST, so nothing is allocated for it. An unknown
 * member throws `[bench] unhandled member`.
 * @param {string} member one of Matrix.SUBJECTS
 * @param {number} universe
 * @param {number} n
 * @returns {number|'n/a'}
 */
export function pointBytes(member, universe, n) {
    if (supportsUniverse(member, universe, n) !== true) return NA;
    let obj = construct(member, universe, n);
    const bytes = obj.byteLength;
    obj = null;
    if (!isBytes(bytes)) {
        throw new Error('[bench] pointBytes: ' + member + ' reported byteLength ' + String(bytes));
    }
    return bytes;
}

/**
 * The bytes of a foil's typed-array stores: Subjects.backingBytes (the fail-closed
 * walk; this function walks nothing itself), so any plain Array / Map / Set /
 * function field reads "n/a" and two views on one buffer count once. An object
 * that IS a native collection (a Set, a Map, a WeakSet, a WeakMap, an Array)
 * states no byte size: "n/a", never 0.
 * @param {object} obj
 * @returns {number|'n/a'}
 */
export function foilBytes(obj) {
    if (obj instanceof Set || obj instanceof Map || obj instanceof WeakSet || obj instanceof WeakMap ||
        Array.isArray(obj)) {
        return NA;
    }
    return backingBytes(obj);
}

// ---------------------------------------------------------------------------
// (3) stability.
// ---------------------------------------------------------------------------

/** Cold. The seed of the stability query stream: murmur3 fmix32 of (seed ^ salt). */
function querySeed(seed) {
    let h = (seed ^ SALT_QUERIES) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Cold. The query ring of stability: QUERY_RING seeded queries built from the
 * stored keys alone (stability is not told the universe). Even entries are a
 * PRESENT key; odd entries are the midpoint of two stored keys. Both lie in
 * [0, largest stored key], so every query is inside the instance's universe.
 * @param {Uint32Array} keys
 * @param {number} seed uint32
 * @returns {Uint32Array}
 */
function queryRing(keys, seed) {
    const next = prng(querySeed(seed));
    const n = keys.length;
    const ring = new Uint32Array(QUERY_RING);
    for (let j = 0; j < QUERY_RING; j++) {
        const a = keys[Math.floor(next() / 4294967296 * n)];
        const b = keys[Math.floor(next() / 4294967296 * n)];
        ring[j] = (j & 1) === 0 ? a : Math.floor((a + b) / 2);
    }
    return ring;
}

/**
 * The one query loop of this file: `queries` strict successor calls over the
 * ring. The keys stay in a Uint32Array, the answer is folded into an int32 sink
 * (`| 0` turns undefined into 0 without a branch), nothing is allocated per op.
 * @param {object} obj
 * @param {Uint32Array} ring a power-of-two length
 * @param {number} queries
 * @returns {number} the sink (int32)
 */
function runQueries(obj, ring, queries) {
    const mask = ring.length - 1;
    let sink = 0;
    for (let q = 0; q < queries; q++) {
        sink = (sink + (obj.successor(ring[q & mask]) | 0)) | 0;
    }
    return sink;
}

/** Cold. Adds every DISTINCT ArrayBuffer reachable through the own fields of `o` (one nested level) to `out`. */
function collectBuffers(o, depth, out) {
    for (const key of Reflect.ownKeys(o)) {
        const v = o[key];
        if (v === null || typeof v !== 'object') continue;
        if (ArrayBuffer.isView(v)) {
            out.add(v.buffer);
        } else if (v instanceof ArrayBuffer) {
            out.add(v);
        } else if (depth === 0 && !Array.isArray(v) && !(v instanceof Map) && !(v instanceof Set) &&
            !(v instanceof WeakMap) && !(v instanceof WeakSet)) {
            collectBuffers(v, 1, out);
        }
    }
}

/**
 * Cold. The distinct ArrayBuffer OBJECTS an instance holds through its own fields
 * and the own fields of one nested level (the reach of Subjects.backingBytes).
 * This collects identities, not bytes: it is how stability sees a buffer replaced.
 * @param {object} obj
 * @returns {Set<ArrayBufferLike>}
 */
function ownBuffers(obj) {
    const out = new Set();
    collectBuffers(obj, 0, out);
    return out;
}

/**
 * Does a FILLED instance keep its backing store through queries, a deep delete and
 * clear()? `obj` holds exactly `keys` on entry and on exit. Phases, in order:
 *
 *   1. `queries` seeded strict successor calls (exactly that many);
 *   2. delete the first floor(7n / 8) keys, then add them back;
 *   3. `cycles` x (clear(), then add every key).
 *
 * obj.byteLength is read at entry, after each phase step and after every clear /
 * refill; obj.size after every clear and every refill.
 *
 *   highWaterBytes   the largest byteLength read
 *   growthBytes      highWaterBytes - the byteLength at entry
 *   bytesAfterClear  the byteLength after the LAST clear() ("n/a" with cycles 0)
 *   sizeAfterClear   the LARGEST size read right after a clear() ("n/a" with cycles 0)
 *   sizeAfterRefill  the SMALLEST size read after a refill
 *   buffersReplaced  how many of the ArrayBuffers held at entry (own fields, one
 *                    nested level) are no longer held at exit
 *
 * It reports what the instance says; it holds no expected size. Fails closed: keys
 * must be a non-empty Uint32Array and obj.size === keys.length on entry.
 * @param {object} obj add / delete / successor / clear / size / byteLength
 * @param {Uint32Array} keys the keys obj holds
 * @param {{queries?:number, cycles?:number, seed?:number}} [opts]
 * @returns {{queries:number, cycles:number, highWaterBytes:number, bytesAfterClear:number|'n/a',
 *   sizeAfterClear:number|'n/a', sizeAfterRefill:number, growthBytes:number, buffersReplaced:number}}
 */
export function stability(obj, keys, opts) {
    const o = readPlain(opts, STABILITY_OPT_KEYS, 'stability');
    const queries = countOf(o.queries, STABILITY_QUERIES, 'queries');
    const cycles = countOf(o.cycles, STABILITY_CYCLES, 'cycles');
    const seed = seedOf(o.seed);
    if (obj === null || typeof obj !== 'object') throw new TypeError('[bench] stability: obj must be an object');
    if (!(keys instanceof Uint32Array) || keys.length === 0) {
        throw new TypeError('[bench] stability: keys must be a non-empty Uint32Array');
    }
    const n = keys.length;
    if (readSize(obj, 'stability') !== n) {
        throw new Error('[bench] stability: obj must hold the ' + n + ' keys on entry; its size is ' + String(obj.size));
    }
    const ring = queryRing(keys, seed);
    const held = ownBuffers(obj);
    const entryBytes = readBytes(obj, 'stability');
    let high = entryBytes;
    let b = 0;
    let s = 0;

    runQueries(obj, ring, queries);
    b = readBytes(obj, 'stability');
    if (b > high) high = b;

    const drop = Math.floor(n * 7 / 8);
    for (let i = 0; i < drop; i++) obj.delete(keys[i]);
    b = readBytes(obj, 'stability');
    if (b > high) high = b;
    for (let i = 0; i < drop; i++) obj.add(keys[i]);
    b = readBytes(obj, 'stability');
    if (b > high) high = b;
    let sizeAfterRefill = readSize(obj, 'stability');

    let sizeAfterClear = NA;
    let bytesAfterClear = NA;
    for (let c = 0; c < cycles; c++) {
        obj.clear();
        s = readSize(obj, 'stability');
        if (sizeAfterClear === NA || s > sizeAfterClear) sizeAfterClear = s;
        b = readBytes(obj, 'stability');
        bytesAfterClear = b;
        if (b > high) high = b;
        for (let i = 0; i < n; i++) obj.add(keys[i]);
        s = readSize(obj, 'stability');
        if (s < sizeAfterRefill) sizeAfterRefill = s;
        b = readBytes(obj, 'stability');
        if (b > high) high = b;
    }

    const now = ownBuffers(obj);
    let buffersReplaced = 0;
    for (const buf of held) if (!now.has(buf)) buffersReplaced++;

    return {
        queries, cycles,
        highWaterBytes: high,
        bytesAfterClear,
        sizeAfterClear,
        sizeAfterRefill,
        growthBytes: high - entryBytes,
        buffersReplaced,
    };
}

// ---------------------------------------------------------------------------
// (4) memoryCell.
// ---------------------------------------------------------------------------

/** Cold. One sweep point: {universe, n, density, bytes | "n/a"}. */
function sweepPoint(member, universe, n) {
    return { universe, n, density: n / universe, bytes: pointBytes(member, universe, n) };
}

/**
 * The D3 cell of one member.
 *
 *   anchor     Subjects.makeSubject at (opts.universe, opts.n) -- a FILLED instance:
 *              peakBackingBytes = its byteLength, bytesPerLive = bytes / size,
 *              bytesPerSlot = bytes / universe.
 *   stability  stability() on that instance (the defaults: see STABILITY_*).
 *   curve      the SAME instance cleared and refilled to round(n * lf) keys at
 *              load factors 0.25 / 0.5 / 0.75 / 1.0.
 *   baselines  the primary and the strong foil at the anchor (Subjects.makeBaseline
 *              + foilBytes); a member with a counter-foil adds it with bytes "n/a"
 *              (a native Set states no byte size).
 *   vsU / vsN  pointBytes over the grid: quick -> QUICK_VS_U at the anchor n and
 *              QUICK_VS_N at the anchor universe; otherwise FULL_VS_U at the anchor
 *              n and FULL_VS_N at FULL_VS_N_UNIVERSE. `deep` is accepted (the
 *              Subjects door) and changes nothing here.
 *
 * The anchor instance is dropped before the foils are built, and each foil before
 * the sweeps: one instance alive at a time. `_check` = peakBackingBytes,
 * bytesPerLive and every numeric sweep figure (all must be finite and > 0).
 * @param {string} member one of Matrix.SUBJECTS
 * @param {{seed?:number, universe?:number, n?:number, quick?:boolean, deep?:boolean}} [opts]
 * @returns {{member:string, universe:number, n:number, quick:boolean, peakBackingBytes:number,
 *   bytesPerLive:number, bytesPerSlot:number,
 *   loadFactorCurve:{loadFactor:number, live:number, bytesPerLive:number}[], stability:object,
 *   vsU:{universe:number, n:number, density:number, bytes:number|'n/a'}[],
 *   vsN:{universe:number, n:number, density:number, bytes:number|'n/a'}[],
 *   baselines:{name:string, role:string, bytes:number|'n/a'}[], _check:number[]}}
 */
export function memoryCell(member, opts) {
    requireMember(member);
    const o = readPlain(opts, CELL_OPT_KEYS, 'memoryCell');
    const seed = seedOf(o.seed);
    const universe = o.universe === undefined ? ANCHOR_UNIVERSE : o.universe;
    const n = o.n === undefined ? ANCHOR_N : o.n;
    if (o.quick !== undefined && typeof o.quick !== 'boolean') {
        throw new TypeError('[bench] memoryCell: opts.quick must be a boolean; got ' + typeof o.quick);
    }
    if (o.deep !== undefined && typeof o.deep !== 'boolean') {
        throw new TypeError('[bench] memoryCell: opts.deep must be a boolean; got ' + typeof o.deep);
    }
    const quick = o.quick === true;
    const subjectOpts = { seed, universe, n, quick, deep: o.deep === true };

    let subject = makeSubject(member, subjectOpts);
    let obj = subject.obj;
    let keys = subject.keys;
    const peakBackingBytes = obj.byteLength;
    if (!isBytes(peakBackingBytes)) {
        throw new Error('[bench] memoryCell: ' + member + ' reported byteLength ' + String(peakBackingBytes));
    }
    const live = readSize(obj, 'memoryCell');
    if (live < 1) throw new Error('[bench] memoryCell: ' + member + ' holds no key after its fill');
    // Buffer identity is stated only when the own-field walk (the reach of
    // stability's identity check) covers every byte the instance reports: a store
    // in a plain Array field, two levels deep or private would otherwise read
    // "0 replaced" unseen. The walk may read MORE than byteLength (a table the
    // getter does not count); less, or "n/a", fails the cell.
    const walked = backingBytes(obj);
    if (walked === NA || walked < peakBackingBytes) {
        throw new Error('[bench] memoryCell: the own-field walk of ' + member + ' reads ' + String(walked) +
            ' B, which does not cover its byteLength ' + peakBackingBytes +
            '; buffer identity cannot be stated');
    }
    const bytesPerLive = peakBackingBytes / live;
    const bytesPerSlot = peakBackingBytes / universe;

    const stab = stability(obj, keys, { seed });

    const loadFactorCurve = [];
    for (const lf of LOAD_FACTORS) {
        const target = Math.max(1, Math.round(n * lf));
        obj.clear();
        for (let i = 0; i < target; i++) obj.add(keys[i]);
        const held = readSize(obj, 'memoryCell');
        if (held !== target) {
            throw new Error('[bench] memoryCell: load factor ' + lf + ' of ' + member + ' left size ' + held +
                ', expected ' + target);
        }
        loadFactorCurve.push({ loadFactor: lf, live: held, bytesPerLive: readBytes(obj, 'memoryCell') / held });
    }
    subject = null;
    obj = null;
    keys = null;

    const baselines = [];
    let foil = makeBaseline(BASELINE[member], subjectOpts);
    baselines.push({ name: BASELINE[member], role: 'primary', bytes: foilBytes(foil.obj) });
    foil = null;
    foil = makeBaseline(STRONG_BASELINE[member], subjectOpts);
    baselines.push({ name: STRONG_BASELINE[member], role: 'strong', bytes: foilBytes(foil.obj) });
    foil = null;
    if (COUNTER_FOIL[member] !== NA) {
        baselines.push({ name: COUNTER_FOIL[member], role: 'counter', bytes: NA });
    }

    const uGrid = quick ? QUICK_VS_U : FULL_VS_U;
    const nGrid = quick ? QUICK_VS_N : FULL_VS_N;
    const nGridUniverse = quick ? universe : FULL_VS_N_UNIVERSE;
    const vsU = [];
    const vsN = [];
    const check = [peakBackingBytes, bytesPerLive];
    for (const u of uGrid) {
        const p = sweepPoint(member, u, n);
        vsU.push(p);
        if (p.bytes !== NA) check.push(p.bytes);
    }
    for (const k of nGrid) {
        const p = sweepPoint(member, nGridUniverse, k);
        vsN.push(p);
        if (p.bytes !== NA) check.push(p.bytes);
    }

    return {
        member, universe, n, quick,
        peakBackingBytes, bytesPerLive, bytesPerSlot,
        loadFactorCurve,
        stability: stab,
        vsU, vsN,
        baselines,
        _check: check,
    };
}

// ---------------------------------------------------------------------------
// (5) smallestAt.
// ---------------------------------------------------------------------------

/** Cold. Fails closed unless `points` is an array of {universe, n, bytes: a number > 0 or "n/a"}. */
function requirePoints(points, member, axis, what) {
    if (!Array.isArray(points)) {
        throw new TypeError('[bench] ' + what + ': the cell of ' + member + ' has no ' + axis + '[]');
    }
    for (const p of points) {
        if (p === null || typeof p !== 'object' ||
            typeof p.universe !== 'number' || !Number.isInteger(p.universe) || p.universe < 1 ||
            typeof p.n !== 'number' || !Number.isInteger(p.n) || p.n < 1) {
            throw new TypeError('[bench] ' + what + ': ' + axis + ' of ' + member +
                ' holds a point without an integer universe and n');
        }
        if (p.bytes !== NA && !isBytes(p.bytes)) {
            throw new Error('[bench] ' + what + ': ' + axis + ' bytes of ' + member + ' at (' + p.universe + ', ' +
                p.n + ') must be a number > 0 or "n/a"; got ' + String(p.bytes));
        }
    }
}

/** Cold. The sweep point of `points` at (universe, n), or undefined. */
function findPoint(points, universe, n) {
    for (const p of points) if (p.universe === universe && p.n === n) return p;
    return undefined;
}

/**
 * Cold. The winners of one axis: every (universe, n) any cell lists, in first-seen
 * order; per point the member with the fewest numeric bytes. `ordered` is the
 * cells in Matrix.SUBJECTS order, so a strict `<` leaves a tie with the earlier.
 */
function winnersOf(cells, ordered, axis) {
    const out = [];
    for (const c of cells) {
        for (const p of c[axis]) {
            if (findPoint(out, p.universe, p.n) !== undefined) continue;
            let member = NA;
            let bytes = NA;
            for (const d of ordered) {
                const q = findPoint(d[axis], p.universe, p.n);
                if (q === undefined || q.bytes === NA) continue;
                if (bytes === NA || q.bytes < bytes) {
                    bytes = q.bytes;
                    member = d.member;
                }
            }
            out.push({ universe: p.universe, n: p.n, density: p.n / p.universe, member, bytes });
        }
    }
    return out;
}

/**
 * Per sweep point, the member with the fewest bytes among the cells given.
 *
 *   vsN / vsU  one row per (universe, n) any cell lists: {universe, n, density,
 *              member, bytes}. A tie goes to the member earlier in Matrix.SUBJECTS;
 *              a point every cell reads "n/a" has member "n/a" and bytes "n/a".
 *   ranges     per member given: {from, to} = the smallest and the largest vsN
 *              density it wins, or the string "n/a" (never 0) when it wins none.
 *
 * density is n / universe, computed here. Fails closed: cells must be a non-empty
 * array of cells of DISTINCT known members, each with vsN[] and vsU[] whose bytes
 * are a number > 0 or "n/a".
 * @param {object[]} cells memory cells
 * @returns {{vsN:object[], vsU:object[], ranges:Object<string, {from:number, to:number}|'n/a'>}}
 */
export function smallestAt(cells) {
    if (!Array.isArray(cells) || cells.length === 0) {
        throw new TypeError('[bench] smallestAt: cells must be a non-empty array of memory cells');
    }
    const members = [];
    for (const c of cells) {
        if (c === null || typeof c !== 'object') throw new TypeError('[bench] smallestAt: a cell must be an object');
        requireMember(c.member);
        if (members.includes(c.member)) throw new Error('[bench] smallestAt: duplicate cell for ' + c.member);
        members.push(c.member);
        requirePoints(c.vsN, c.member, 'vsN', 'smallestAt');
        requirePoints(c.vsU, c.member, 'vsU', 'smallestAt');
    }
    const ordered = cells.slice().sort((a, b) => SUBJECTS.indexOf(a.member) - SUBJECTS.indexOf(b.member));
    const vsN = winnersOf(cells, ordered, 'vsN');
    const vsU = winnersOf(cells, ordered, 'vsU');
    const ranges = {};
    for (const m of members) {
        let range = NA;
        for (const w of vsN) {
            if (w.member !== m) continue;
            if (range === NA) {
                range = { from: w.density, to: w.density };
            } else {
                if (w.density < range.from) range.from = w.density;
                if (w.density > range.to) range.to = w.density;
            }
        }
        ranges[m] = range;
    }
    return { vsN, vsU, ranges };
}

// ---------------------------------------------------------------------------
// (6) memorySummary, memoryPanel.
// ---------------------------------------------------------------------------

/** Cold. Fails closed unless `cell` has the parts the summary and the panel read. */
function requireCell(cell, what) {
    if (cell === null || typeof cell !== 'object') throw new TypeError('[bench] ' + what + ': a cell must be an object');
    requireMember(cell.member);
    requirePoints(cell.vsU, cell.member, 'vsU', what);
    requirePoints(cell.vsN, cell.member, 'vsN', what);
    if (!Array.isArray(cell.loadFactorCurve)) {
        throw new TypeError('[bench] ' + what + ': the cell of ' + cell.member + ' has no loadFactorCurve[]');
    }
    if (cell.stability === null || typeof cell.stability !== 'object') {
        throw new TypeError('[bench] ' + what + ': the cell of ' + cell.member + ' has no stability');
    }
    if (!Array.isArray(cell.baselines)) {
        throw new TypeError('[bench] ' + what + ': the cell of ' + cell.member + ' has no baselines[]');
    }
}

/**
 * Cold. How a member's bytes move along one sweep, READ off the points (no fit):
 * "one value", "strictly rises", "never falls", "strictly falls", "never rises",
 * "not monotone", or "n/a" with fewer than two numeric points. Text only.
 * @param {{bytes:number|'n/a'}[]} points validated by requirePoints
 * @returns {string}
 */
function growthRead(points) {
    let numeric = 0;
    let na = 0;
    let lo = 0;
    let hi = 0;
    let prev = 0;
    let up = 0;
    let down = 0;
    let flat = 0;
    for (const p of points) {
        const b = p.bytes;
        if (b === NA) {
            na++;
            continue;
        }
        if (numeric === 0) {
            lo = b;
            hi = b;
        } else {
            if (b > prev) up++; else if (b < prev) down++; else flat++;
            if (b < lo) lo = b;
            if (b > hi) hi = b;
        }
        prev = b;
        numeric++;
    }
    let cls = NA;
    if (numeric >= 2) {
        if (up === 0 && down === 0) cls = 'one value';
        else if (down === 0) cls = flat === 0 ? 'strictly rises' : 'never falls';
        else if (up === 0) cls = flat === 0 ? 'strictly falls' : 'never rises';
        else cls = 'not monotone';
    }
    let text = cls;
    if (numeric >= 1) {
        text += ' (' + (lo === hi ? fmt(lo) : fmt(lo) + '..' + fmt(hi)) + ' B over ' + numeric +
            (numeric === 1 ? ' point' : ' points');
        if (na > 0) text += ', ' + na + ' n/a';
        text += ')';
    } else if (na > 0) {
        text += ' (' + na + ' n/a)';
    }
    return text;
}

/** Cold. Template.sparseTax of a cell as text ("n/a" stays "n/a"). */
function taxText(cell) {
    const tax = sparseTax(cell.loadFactorCurve);
    return tax === NA ? NA : fmt(tax) + 'x';
}

/** Cold. One winner row as text: "<member> <bytes> B", or "n/a". */
function winnerText(w) {
    return w.member === NA ? NA : w.member + ' ' + fmt(w.bytes) + ' B';
}

/**
 * The text lines of the memory summary. Per member: the anchor bytes, bytes per
 * live key and per universe slot, Template.sparseTax of its load-factor curve, and
 * how its bytes move vs U and vs n (read off the points, no fit). Then the member
 * with the fewest bytes at every vs-n and vs-U point, each winning member's
 * density range, and the members that win no vs-n point. Every figure is read
 * from the cells; no line holds a claim the cells do not carry.
 * @param {object[]} results memory cells (one per member)
 * @returns {string[]}
 */
export function memorySummary(results) {
    if (!Array.isArray(results)) throw new TypeError('[bench] memorySummary: results must be an array of memory cells');
    const lines = [];
    if (results.length === 0) {
        lines.push('D3 memory: n/a (no cell)');
        return lines;
    }
    for (const c of results) requireCell(c, 'memorySummary');
    const best = smallestAt(results);
    for (const c of results) {
        lines.push('D3 ' + c.member + ': ' + fmt(c.peakBackingBytes) + ' B at U ' + pow2(c.universe) + ', n ' +
            pow2(c.n) + '; ' + fmt(c.bytesPerLive) + ' B/live; ' + fmt(c.bytesPerSlot) + ' B/slot; sparse tax ' +
            taxText(c) + '; vs U ' + growthRead(c.vsU) + '; vs n ' + growthRead(c.vsN));
    }
    for (const w of best.vsN) {
        lines.push('D3 fewest bytes at n/U ' + pow2(w.density) + ' (U ' + pow2(w.universe) + ', n ' + pow2(w.n) +
            '): ' + winnerText(w));
    }
    for (const w of best.vsU) {
        lines.push('D3 fewest bytes at U ' + pow2(w.universe) + ' (n ' + pow2(w.n) + '): ' + winnerText(w));
    }
    const none = [];
    for (const c of results) {
        const r = best.ranges[c.member];
        if (r === NA) {
            none.push(c.member);
        } else {
            lines.push('D3 ' + c.member + ' has the fewest bytes for n/U ' +
                (r.from === r.to ? pow2(r.from) : pow2(r.from) + '..' + pow2(r.to)));
        }
    }
    if (none.length > 0) lines.push('D3 no vs-n point won: ' + none.join(', '));
    return lines;
}

/**
 * Cold. The numeric series of one chart: per cell the points whose bytes are a
 * number, as {x, y} with a RAW x >= 1 and a pre-logged y = log2(bytes) (plan
 * AD-19: the line builder plots x as log10(max(1, x)) and y linearly, so a
 * pre-logged x would be logged twice and an x below 1 would collapse onto one
 * column). x is the universe, or with `byDensity` the INVERSE density
 * universe / n (>= 1 because n <= universe). An "n/a" point is table text, never
 * a mark; a member with no numeric point has no series.
 */
function logSeries(present, axis, byDensity) {
    const series = [];
    for (const e of present) {
        const points = [];
        for (const p of e.cell[axis]) {
            if (p.bytes === NA) continue;
            points.push({ x: byDensity ? p.universe / p.n : p.universe, y: Math.log2(p.bytes) });
        }
        if (points.length > 0) series.push({ name: e.member, color: PALETTE[e.index % PALETTE.length], points });
    }
    return series;
}

/** Cold. The rows of the every-point table of one axis: axis, U, n, n/U, then the bytes of every subject. */
function pointRows(subjects, cellOf, present, axis, label) {
    const seen = [];
    const rows = [];
    for (const e of present) {
        for (const p of e.cell[axis]) {
            if (findPoint(seen, p.universe, p.n) !== undefined) continue;
            seen.push(p);
            const row = [label, pow2(p.universe), pow2(p.n), pow2(p.n / p.universe)];
            for (const m of subjects) {
                const cell = cellOf[m];
                const q = cell === undefined ? undefined : findPoint(cell[axis], p.universe, p.n);
                row.push(q === undefined ? NA : fmt(q.bytes));
            }
            rows.push(row);
        }
    }
    return rows;
}

/**
 * The D3 section of the report: the memory panel (it takes the place of the kit's
 * D3 section, plan AD-9).
 *
 * Reads `payload.subjects` (member names) and `payload.results[member + '/D3']`
 * (a memory cell). A subject with no D3 cell reads "n/a" in every table and has no
 * chart series. Hands `renderSvg` two {type: 'line'} specs whose points are
 * numeric, with a RAW x >= 1 and a pre-logged y (plan AD-19: the line builder
 * itself plots log10 of x) -- log2(bytes) over U, and log2(bytes) over the
 * inverse density U / n, so density falls to the right -- then five tables (the
 * tables keep density = n / U): the anchor row of every
 * member, every sweep point (an "n/a" as text), the member with the fewest bytes
 * per point, each member's density range, and the foil bytes. A chart with no
 * numeric point is not drawn ("n/a" is printed instead).
 * @param {{subjects:string[], results:Object<string, object>}} payload
 * @param {(spec:object) => string} renderSvg
 * @returns {string} HTML
 */
export function memoryPanel(payload, renderSvg) {
    if (payload === null || typeof payload !== 'object') {
        throw new TypeError('[bench] memoryPanel: payload must be an object');
    }
    if (typeof renderSvg !== 'function') throw new TypeError('[bench] memoryPanel: renderSvg must be a function');
    const subjects = payload.subjects;
    if (!Array.isArray(subjects)) throw new TypeError('[bench] memoryPanel: payload.subjects must be an array');
    const results = payload.results;
    if (results === null || typeof results !== 'object') {
        throw new TypeError('[bench] memoryPanel: payload.results must be an object');
    }

    const present = [];
    const cells = [];
    const cellOf = {};
    for (let i = 0; i < subjects.length; i++) {
        const m = subjects[i];
        requireMember(m);
        const cell = results[m + '/D3'];
        if (cell === undefined || cell === null) continue;
        requireCell(cell, 'memoryPanel');
        if (cell.member !== m) {
            throw new Error('[bench] memoryPanel: results["' + m + '/D3"] is the cell of ' + cell.member);
        }
        present.push({ member: m, index: i, cell });
        cells.push(cell);
        cellOf[m] = cell;
    }

    let html = '<section><h2>' + esc('D3 -- ' + DIMENSION_TITLES.D3) + '</h2>' +
        '<p class="note">' + esc(
            'Backing bytes are the byteLength the real instance reports. The anchor row is a FILLED instance; ' +
            'the vs-U and vs-n points are construct-only (each member allocates its whole store in its ' +
            'constructor), one instance alive at a time. RoaringSet pools are sized to n (rule R, ' +
            'Matrix.roaringPools). Stability = seeded strict-successor queries, delete 7/8 + refill, then ' +
            'clear() + refill cycles on the anchor instance; growth and replaced buffers are read from that ' +
            'instance. Sparse tax = bytes/live at load 0.25 over bytes/live at load 1.0. n/a = the point is ' +
            'outside the member\'s bounds or over the byte budget, or the foil states no byte size; it is ' +
            'never 0. Both charts plot log2(bytes) over a log10 x axis: U in the first, the inverse density ' +
            'U / n in the second (density n / U falls to the right); an n/a point is a table row, not a mark.') +
        '</p>';

    const seriesU = logSeries(present, 'vsU', false);
    html += '<h3>' + esc('Bytes vs universe') + '</h3>';
    html += seriesU.length > 0
        ? '<div class="chart">' + renderSvg({
            type: 'line', title: 'D3 memory: bytes vs universe', xlabel: 'U (plotted as log10)',
            ylabel: 'log2 bytes',
            series: seriesU,
        }) + '</div>'
        : '<p class="note">' + NA + '</p>';
    const seriesN = logSeries(present, 'vsN', true);
    html += '<h3>' + esc('Bytes vs density') + '</h3>';
    html += seriesN.length > 0
        ? '<div class="chart">' + renderSvg({
            type: 'line', title: 'D3 memory: bytes vs density',
            xlabel: 'U / n (plotted as log10; density n / U falls to the right)', ylabel: 'log2 bytes',
            series: seriesN,
        }) + '</div>'
        : '<p class="note">' + NA + '</p>';

    const anchorRows = [];
    for (const m of subjects) {
        const c = cellOf[m];
        if (c === undefined) {
            anchorRows.push([m, NA, NA, NA, NA, NA, NA, NA, NA, NA, NA, NA, NA, NA, NA, NA]);
            continue;
        }
        const st = c.stability;
        let curve = '';
        for (let k = 0; k < c.loadFactorCurve.length; k++) {
            curve += (k === 0 ? '' : ' / ') + fmt(c.loadFactorCurve[k].bytesPerLive);
        }
        anchorRows.push([m, pow2(c.universe), pow2(c.n), fmt(c.peakBackingBytes), fmt(c.bytesPerLive),
            fmt(c.bytesPerSlot), taxText(c), curve === '' ? NA : curve, fmt(st.highWaterBytes),
            fmt(st.growthBytes), fmt(st.bytesAfterClear), fmt(st.sizeAfterClear), fmt(st.sizeAfterRefill),
            fmt(st.buffersReplaced), fmt(st.queries), fmt(st.cycles)]);
    }
    html += '<h3>' + esc('Anchor (filled) + stability') + '</h3>' + table(
        ['member', 'U', 'n', 'peak bytes', 'B/live', 'B/slot', 'sparse tax', 'B/live @ 0.25 / 0.5 / 0.75 / 1.0',
            'high water', 'growth B', 'bytes after clear', 'max size after clear', 'min size after refill',
            'buffers replaced', 'queries', 'clear cycles'], anchorRows);

    const head = ['axis', 'U', 'n', 'n/U'];
    for (const m of subjects) head.push(m + ' B');
    html += '<h3>' + esc('Every point (construct-only)') + '</h3>' + table(head,
        pointRows(subjects, cellOf, present, 'vsU', 'vs U').concat(
            pointRows(subjects, cellOf, present, 'vsN', 'vs n')));

    const winnerRows = [];
    const rangeRows = [];
    if (cells.length > 0) {
        const best = smallestAt(cells);
        for (const w of best.vsU) {
            winnerRows.push(['vs U', pow2(w.universe), pow2(w.n), pow2(w.density), w.member, fmt(w.bytes)]);
        }
        for (const w of best.vsN) {
            winnerRows.push(['vs n', pow2(w.universe), pow2(w.n), pow2(w.density), w.member, fmt(w.bytes)]);
        }
        for (const m of subjects) {
            const r = cellOf[m] === undefined ? NA : best.ranges[m];
            rangeRows.push(r === NA ? [m, NA, NA] : [m, pow2(r.from), pow2(r.to)]);
        }
    } else {
        for (const m of subjects) rangeRows.push([m, NA, NA]);
    }
    html += '<h3>' + esc('Fewest bytes per point') + '</h3>' +
        (winnerRows.length > 0
            ? table(['axis', 'U', 'n', 'n/U', 'member', 'bytes'], winnerRows)
            : '<p class="note">' + NA + '</p>') +
        table(['member', 'fewest bytes from n/U', 'to n/U'], rangeRows);

    const foilRows = [];
    for (const m of subjects) {
        const c = cellOf[m];
        if (c === undefined) {
            foilRows.push([m, NA, NA, NA, NA, NA]);
            continue;
        }
        for (const b of c.baselines) {
            foilRows.push([m, pow2(c.universe), pow2(c.n), String(b.name), String(b.role), fmt(b.bytes)]);
        }
    }
    html += '<h3>' + esc('Foil bytes at the anchor') + '</h3>' +
        table(['member', 'U', 'n', 'foil', 'role', 'bytes'], foilRows);

    return html + '</section>';
}
