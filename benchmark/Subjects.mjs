/**
 * @zakkster/lite-loglogn -- benchmark subjects (the five members, the two lite-logn
 * foils, the native-Set counter-foil, and the seeded keys / queries they share).
 *
 * Repo-only dev infra. NOT part of the published tarball (not in package.json
 * files[]), NOT loaded by LogLogN.js. This is the ONE place a benchmark instance
 * is constructed and filled, so every kernel (latency, witness, memory, churn)
 * measures the SAME object over the SAME keys:
 *
 *   ctorArgs / construct   the constructor arguments and an EMPTY instance. The
 *                          RoaringSet pools come from Matrix.roaringPools (rule R);
 *                          this file is that rule's only caller.
 *   seedKeys               n DISTINCT keys < universe, deterministic in the seed.
 *   makeSubject            a member filled with the n keys + a seeded query ring.
 *   makeBaseline           'Scapegoat' / 'SortedArray' over the same keys + ring.
 *   makeCounterFoil        a native Set (has() only) beside the member's has() lane.
 *   makeChurn              delete-then-add at peak n (the live count never exceeds n).
 *   traceHash / answerHash the fixed-seed determinism hashes.
 *
 * A subject is `{obj, op, sink, answers, bytes, keys, ring, ctor}`:
 *   obj      the filled instance (obj.size === n)
 *   op()     ONE strict successor of the next ring entry; allocates nothing
 *   sink()   the running integer checksum op() writes (cold; proves op() ran)
 *   answers  answers(out: Float64Array(ring.length)): the strict successor of every
 *            ring entry, undefined written as -1
 *   bytes    obj.byteLength (a foil: the bytes of its typed-array stores, or "n/a")
 *   keys     the n stored keys (Uint32Array)
 *   ring     the queries (Uint32Array, a power-of-two length)
 *   ctor     { name, args }: how obj was constructed (printed by the report)
 *
 * Independent streams (LEDGER #27): keys, queries, trace ops, trace keys and the
 * base of a clustered churn draw are each drawn from their OWN Harness.prng
 * stream, seeded by streamSeed(seed, salt). No two of them share a stream.
 *
 * Call sites: the member lane, the Scapegoat lane and the SortedArray lane are
 * three separate function literals, so in a one-member child process each
 * `successor` call site sees one receiver class.
 *
 * Fails closed: an unknown member or foil name throws; a (member, universe, n)
 * point Matrix.supportsUniverse does not allow throws BEFORE anything is
 * allocated; an unknown option key throws with a did-you-mean hint.
 */

import { StratifiedBitset, XFastTrie, YFastTrie, vEBTree, RoaringSet } from '../LogLogN.js';
import { Scapegoat, SortedArray } from '@zakkster/lite-logn';
import { NA, SUBJECTS, COUNTER_FOIL, BYTE_BUDGET, roaringPools, supportsUniverse } from './Matrix.mjs';
import { prng, foldHash, DEFAULT_SEED } from './Harness.mjs';

/** Query-ring length of a `quick` subject (in-process gate sizes). A power of two. */
export const RING_QUICK = 1024;

/** Query-ring length of a full subject. A power of two. */
export const RING_FULL = 16384;

/**
 * The fixed geometry of traceHash: universe 2^20, a pool of 4096 keys (the live
 * count never exceeds it). traceHash cuts a pool index from the top 12 bits of a
 * draw and a uniform key from the top 20: its two shifts are these two constants.
 */
export const TRACE_UNIVERSE = 2 ** 20;
export const TRACE_POOL = 4096;

/** The most keys seedKeys returns (an allocation cap: 2^25 keys = 128 MiB of Uint32). */
export const SEED_KEYS_MAX = 2 ** 25;

/** The most spare keys makeChurn draws beside the n live ones. */
export const CHURN_SPARE_MAX = 65536;

/** Stream salts: one per independent PRNG stream (ASCII tags: keys, ring, tops, tkey, clus). */
const SALT_KEYS = 0x6b657973;
const SALT_RING = 0x72696e67;
const SALT_TRACE_OPS = 0x746f7073;
const SALT_TRACE_KEYS = 0x746b6579;
const SALT_CLUSTER = 0x636c7573;

/** The key distributions of makeChurn (its third, positional argument). Private; the first is the default. */
const CHURN_DISTRIBUTIONS = ['uniform', 'clustered', 'stride'];

/** seedKeys dedupes with a bitmap up to this universe (2^29 bits = 64 MiB), above it with a hash table. */
const BITMAP_DEDUPE_MAX_U = 2 ** 29;

/**
 * Typed-array bytes per key of the two foils, for the BYTE_BUDGET guard only:
 * Scapegoat 40 n + 40, SortedArray 16 n (census.txt "(b) foils": Scapegoat n 1000
 * -> 40,040 B, SortedArray n 1000 -> 16,000 B; lite-logn 1.5.1).
 */
const SCAPEGOAT_BYTES_PER_KEY = 40;
const SORTED_ARRAY_BYTES_PER_KEY = 16;

/** The option keys makeSubject / makeBaseline / makeCounterFoil / makeChurn accept. */
const OPT_KEYS = ['seed', 'universe', 'n', 'quick', 'deep'];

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
 * Cold. The seed as a uint32: undefined -> Harness.DEFAULT_SEED, else an integer
 * in [0, 2^32 - 1] or an error (never a silent coercion).
 * @param {*} seed
 * @returns {number}
 */
function seedOf(seed) {
    if (seed === undefined) return DEFAULT_SEED;
    if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0 || seed > 4294967295) {
        throw new Error('[bench] seed must be a uint32 integer in [0, 2^32-1]; got ' + String(seed));
    }
    return seed;
}

/**
 * Cold. The key distribution of makeChurn: undefined -> 'uniform' (the default
 * draw); one of CHURN_DISTRIBUTIONS, compared by ===, -> itself; any other value
 * throws (an unknown kind is an error, never a silent uniform draw).
 * @param {*} v
 * @returns {'uniform'|'clustered'|'stride'}
 */
function churnDistOf(v) {
    if (v === undefined) return CHURN_DISTRIBUTIONS[0];
    for (let i = 0; i < CHURN_DISTRIBUTIONS.length; i++) {
        if (v === CHURN_DISTRIBUTIONS[i]) return CHURN_DISTRIBUTIONS[i];
    }
    throw new Error('[bench] makeChurn: unknown distribution: ' + String(v) + '; valid values: ' +
        CHURN_DISTRIBUTIONS.join(', '));
}

/**
 * Cold. Reads the one options door: a PLAIN object with only the keys
 * {seed, universe, n, quick, deep}. `universe` and `n` are required (their ranges
 * are checked where the point is built); `quick` / `deep` are booleans.
 * @param {*} opts
 * @returns {{seed:number, universe:number, n:number, quick:boolean, deep:boolean}}
 */
function readOpts(opts) {
    if (opts === null || typeof opts !== 'object' || Array.isArray(opts)) {
        throw new TypeError('[bench] opts must be a plain object {seed, universe, n, quick, deep}');
    }
    const proto = Object.getPrototypeOf(opts);
    if (proto !== Object.prototype && proto !== null) {
        throw new TypeError('[bench] opts must be a plain object {seed, universe, n, quick, deep}');
    }
    for (const key of Reflect.ownKeys(opts)) {
        if (!OPT_KEYS.includes(key)) throw new Error('[bench] unknown option: ' + String(key) + optionHint(key));
    }
    if (opts.quick !== undefined && typeof opts.quick !== 'boolean') {
        throw new TypeError('[bench] opts.quick must be a boolean; got ' + typeof opts.quick);
    }
    if (opts.deep !== undefined && typeof opts.deep !== 'boolean') {
        throw new TypeError('[bench] opts.deep must be a boolean; got ' + typeof opts.deep);
    }
    return {
        seed: seedOf(opts.seed),
        universe: opts.universe,
        n: opts.n,
        quick: opts.quick === true,
        deep: opts.deep === true,
    };
}

/**
 * Cold. The seed of one independent stream: murmur3 fmix32 of (seed ^ salt). A
 * bijection of the seed, so two seeds never share a stream start.
 * @param {number} seed uint32
 * @param {number} salt
 * @returns {number} uint32
 */
function streamSeed(seed, salt) {
    let h = (seed ^ salt) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Cold. Fails closed unless Matrix.supportsUniverse allows the point. An unknown
 * member throws `[bench] unhandled member` from the Matrix; a known member at a
 * point that reads "n/a" (universe or n out of bounds, or over BYTE_BUDGET)
 * throws here, before anything is allocated.
 */
function requirePoint(member, universe, n) {
    if (supportsUniverse(member, universe, n) !== true) {
        throw new Error('[bench] unsupported point for ' + member + ': universe ' + String(universe) +
            ', n ' + String(n) + ' (Matrix.supportsUniverse reads n/a)');
    }
}

/**
 * The constructor arguments of a benchmark instance (plan AD-6):
 *   StratifiedBitset / vEBTree   [universe]
 *   XFastTrie / YFastTrie        [universe, n]                  (capacity n)
 *   RoaringSet                   [universe, maxSmall, maxLarge] (Matrix.roaringPools, rule R)
 * `seed` is validated and NOT forwarded: XFastTrie / YFastTrie are built with the
 * engine's default level seeds (the layout the census filled, plan AD-15), and
 * byteLength does not depend on a seed.
 * @param {string} member
 * @param {number} universe
 * @param {number} n the key count the instance is sized for
 * @param {number} [seed]
 * @returns {number[]}
 */
export function ctorArgs(member, universe, n, seed) {
    requirePoint(member, universe, n);
    seedOf(seed);
    if (member === 'StratifiedBitset' || member === 'vEBTree') return [universe];
    if (member === 'XFastTrie' || member === 'YFastTrie') return [universe, n];
    if (member === 'RoaringSet') {
        const pools = roaringPools(universe, n);
        return [universe, pools[0], pools[1]];
    }
    throw new Error('[bench] unhandled member: ' + String(member));
}

/** Cold. `new` at one site per class. */
function build(member, args) {
    if (member === 'StratifiedBitset') return new StratifiedBitset(args[0]);
    if (member === 'XFastTrie') return new XFastTrie(args[0], args[1]);
    if (member === 'YFastTrie') return new YFastTrie(args[0], args[1]);
    if (member === 'vEBTree') return new vEBTree(args[0]);
    if (member === 'RoaringSet') return new RoaringSet(args[0], args[1], args[2]);
    throw new Error('[bench] unhandled member: ' + String(member));
}

/**
 * An EMPTY instance of `member` sized for n keys of [0, universe) (no fill).
 * @param {string} member
 * @param {number} universe
 * @param {number} n
 * @param {number} [seed]
 * @returns {object}
 */
export function construct(member, universe, n, seed) {
    return build(member, ctorArgs(member, universe, n, seed));
}

/**
 * Cold. Fails closed unless n distinct keys of [0, universe) can be drawn:
 * universe an integer in [1, 2^32], n an integer in [1, min(universe,
 * SEED_KEYS_MAX)]. Checked before any allocation.
 */
function checkKeyPoint(universe, n) {
    if (typeof universe !== 'number' || !Number.isInteger(universe) || universe < 1 || universe > 4294967296) {
        throw new Error('[bench] universe must be an integer in [1, 2^32]; got ' + String(universe));
    }
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > universe || n > SEED_KEYS_MAX) {
        throw new Error('[bench] n must be an integer in [1, min(universe, ' + SEED_KEYS_MAX +
            ')]; got ' + String(n));
    }
}

/**
 * n DISTINCT keys of [0, universe), deterministic in the seed, from the KEYS
 * stream (Harness.prng seeded by streamSeed(seed, keys)). A key is the top bits
 * of a draw: floor(draw / 2^32 * universe).
 *
 * Sparse (2n <= universe): rejection sampling; a duplicate draw is skipped (a
 * bitmap up to universe 2^29, an open-addressed table above). In this branch the
 * first k keys of seedKeys(U, n) are seedKeys(U, k). Dense (2n > universe): a
 * partial Fisher-Yates over the identity of [0, universe).
 * @param {number} universe integer in [1, 2^32]
 * @param {number} n integer in [1, min(universe, SEED_KEYS_MAX)]
 * @param {number} [seed] uint32; default Harness.DEFAULT_SEED
 * @returns {Uint32Array}
 */
export function seedKeys(universe, n, seed) {
    checkKeyPoint(universe, n);
    const next = prng(streamSeed(seedOf(seed), SALT_KEYS));
    const keys = new Uint32Array(n);
    if (2 * n > universe) {
        const perm = new Uint32Array(universe);
        for (let i = 0; i < universe; i++) perm[i] = i;
        for (let i = 0; i < n; i++) {
            const j = i + Math.floor(next() / 4294967296 * (universe - i));
            const t = perm[i];
            perm[i] = perm[j];
            perm[j] = t;
            keys[i] = perm[i];
        }
        return keys;
    }
    let i = 0;
    if (universe <= BITMAP_DEDUPE_MAX_U) {
        const seen = new Uint32Array(Math.ceil(universe / 32));
        while (i < n) {
            const k = Math.floor(next() / 4294967296 * universe);
            const w = k >>> 5;
            const b = 1 << (k & 31);
            if ((seen[w] & b) !== 0) continue;
            seen[w] |= b;
            keys[i++] = k;
        }
        return keys;
    }
    let bits = 4;
    while (2 ** bits < 2 * n) bits++;
    const mask = 2 ** bits - 1;
    const tab = new Uint32Array(2 ** bits);
    const occ = new Uint8Array(2 ** bits);
    while (i < n) {
        const k = Math.floor(next() / 4294967296 * universe);
        let h = Math.imul(k, 0x9e3779b1) >>> (32 - bits);
        let dup = false;
        while (occ[h] !== 0) {
            if (tab[h] === k) { dup = true; break; }
            h = (h + 1) & mask;
        }
        if (dup) continue;
        occ[h] = 1;
        tab[h] = k;
        keys[i++] = k;
    }
    return keys;
}

/**
 * Cold. The query ring: `len` queries from the RING stream (never the keys
 * stream). Every 4th entry is a PRESENT key (so a strict and a non-strict
 * successor differ on it); the others are uniform over [0, universe). Entry 0 is
 * the LARGEST stored key, whose strict successor is undefined (so the -1 answer
 * is always exercised).
 * @param {Uint32Array} keys
 * @param {number} universe
 * @param {number} seed uint32
 * @param {number} len a power of two
 * @returns {Uint32Array}
 */
function makeRing(keys, universe, seed, len) {
    const next = prng(streamSeed(seed, SALT_RING));
    const n = keys.length;
    const ring = new Uint32Array(len);
    let maxKey = 0;
    for (let i = 0; i < n; i++) if (keys[i] > maxKey) maxKey = keys[i];
    for (let j = 0; j < len; j++) {
        const r = next();
        ring[j] = (j & 3) === 0 ? keys[Math.floor(r / 4294967296 * n)] : Math.floor(r / 4294967296 * universe);
    }
    ring[0] = maxKey;
    return ring;
}

// ---------------------------------------------------------------------------
// Lanes. op() is the timed body: one call on the structure, the ring cursor
// advanced by a power-of-two mask, the result folded into an integer sink. No
// closure, array or string is created per op. `x | 0` turns undefined into 0
// without a branch; the `& 0x3fffffff` keeps the sink (a closure slot) a small
// integer on every engine. For keys < 2^30 (every timed lane, Matrix.TIMED_U_MAX)
// the sum never leaves the int32 range, so no tier boxes it.
//
// The three successor lanes are textually separate ON PURPOSE (one feedback slot
// set per receiver class): do not merge them into one helper.
// ---------------------------------------------------------------------------

/** One strict successor per op, on a MEMBER. */
function memberSuccessorLane(obj, ring) {
    const mask = ring.length - 1;
    let i = 0;
    let sink = 0;
    return {
        op() {
            sink = (sink + (obj.successor(ring[i]) | 0)) & 0x3fffffff;
            i = (i + 1) & mask;
        },
        sink() { return sink; },
    };
}

/** One strict successor per op, on a lite-logn Scapegoat. */
function scapegoatSuccessorLane(obj, ring) {
    const mask = ring.length - 1;
    let i = 0;
    let sink = 0;
    return {
        op() {
            sink = (sink + (obj.successor(ring[i]) | 0)) & 0x3fffffff;
            i = (i + 1) & mask;
        },
        sink() { return sink; },
    };
}

/** One strict successor per op, on a lite-logn SortedArray. */
function sortedArraySuccessorLane(obj, ring) {
    const mask = ring.length - 1;
    let i = 0;
    let sink = 0;
    return {
        op() {
            sink = (sink + (obj.successor(ring[i]) | 0)) & 0x3fffffff;
            i = (i + 1) & mask;
        },
        sink() { return sink; },
    };
}

/** One has() per op, on a MEMBER (the counter-foil comparison). The sink counts hits. */
function memberHasLane(obj, ring) {
    const mask = ring.length - 1;
    let i = 0;
    let sink = 0;
    return {
        op() {
            if (obj.has(ring[i])) sink = (sink + 1) & 0x3fffffff;
            i = (i + 1) & mask;
        },
        sink() { return sink; },
    };
}

/** One has() per op, on a native Set (the counter-foil). The sink counts hits. */
function setHasLane(set, ring) {
    const mask = ring.length - 1;
    let i = 0;
    let sink = 0;
    return {
        op() {
            if (set.has(ring[i])) sink = (sink + 1) & 0x3fffffff;
            i = (i + 1) & mask;
        },
        sink() { return sink; },
    };
}

/**
 * Delete-then-add on a MEMBER: delete live[i], add spare[j], swap the two slots.
 * The live count goes n -> n - 1 -> n, never above n (the peak the instance was
 * sized for). `live` and `spare` are disjoint and stay disjoint. The sink counts
 * the deletes that found their key (it equals the op count when nothing is wrong).
 */
function memberChurnLane(obj, live, spare) {
    const n = live.length;
    const m = spare.length;
    let i = 0;
    let j = 0;
    let sink = 0;
    return {
        op() {
            const d = live[i];
            const a = spare[j];
            if (obj.delete(d)) sink = (sink + 1) & 0x3fffffff;
            obj.add(a);
            live[i] = a;
            spare[j] = d;
            i = i + 1 === n ? 0 : i + 1;
            j = j + 1 === m ? 0 : j + 1;
        },
        sink() { return sink; },
    };
}

/** Delete-then-add of the SAME key on a MEMBER (a full universe has no spare key). */
function memberChurnSameLane(obj, live) {
    const n = live.length;
    let i = 0;
    let sink = 0;
    return {
        op() {
            const d = live[i];
            if (obj.delete(d)) sink = (sink + 1) & 0x3fffffff;
            obj.add(d);
            i = i + 1 === n ? 0 : i + 1;
        },
        sink() { return sink; },
    };
}

/** Delete-then-add on a lite-logn Scapegoat (insert is set(key, value)). */
function scapegoatChurnLane(obj, live, spare) {
    const n = live.length;
    const m = spare.length;
    let i = 0;
    let j = 0;
    let sink = 0;
    return {
        op() {
            const d = live[i];
            const a = spare[j];
            if (obj.delete(d)) sink = (sink + 1) & 0x3fffffff;
            obj.set(a, a);
            live[i] = a;
            spare[j] = d;
            i = i + 1 === n ? 0 : i + 1;
            j = j + 1 === m ? 0 : j + 1;
        },
        sink() { return sink; },
    };
}

/** Delete-then-add of the SAME key on a lite-logn Scapegoat. */
function scapegoatChurnSameLane(obj, live) {
    const n = live.length;
    let i = 0;
    let sink = 0;
    return {
        op() {
            const d = live[i];
            if (obj.delete(d)) sink = (sink + 1) & 0x3fffffff;
            obj.set(d, d);
            i = i + 1 === n ? 0 : i + 1;
        },
        sink() { return sink; },
    };
}

/**
 * Cold. answers(out): the strict successor of every ring entry, undefined as -1.
 * `out` is a caller-owned Float64Array of exactly ring.length (a key can be
 * >= 2^31, which an Int32Array cannot hold: plan AD-7).
 */
function successorAnswers(obj, ring) {
    return function answers(out) {
        if (!(out instanceof Float64Array) || out.length !== ring.length) {
            throw new TypeError('[bench] answers(out): out must be a Float64Array of ring.length (' + ring.length + ')');
        }
        for (let j = 0; j < ring.length; j++) {
            const r = obj.successor(ring[j]);
            out[j] = r === undefined ? -1 : r;
        }
    };
}

/** Cold. answers(out) of a membership lane: 1 when the ring entry is present, else 0. */
function hasAnswers(obj, ring) {
    return function answers(out) {
        if (!(out instanceof Float64Array) || out.length !== ring.length) {
            throw new TypeError('[bench] answers(out): out must be a Float64Array of ring.length (' + ring.length + ')');
        }
        for (let j = 0; j < ring.length; j++) out[j] = obj.has(ring[j]) ? 1 : 0;
    };
}

/** Cold. Adds every key and fails closed unless the instance then holds exactly keys.length keys. */
function fillMember(obj, keys, member) {
    const n = keys.length;
    for (let i = 0; i < n; i++) obj.add(keys[i]);
    if (obj.size !== n) {
        throw new Error('[bench] fill of ' + member + ' left size ' + String(obj.size) + ', expected ' + n);
    }
}

/**
 * The bytes of every DISTINCT ArrayBuffer an object owns through its own fields
 * (two views on one buffer count once), or NA when that cannot be stated: any
 * plain Array / Map / Set / WeakMap / WeakSet field, a function field, or an
 * object nested deeper than one level is an unverified store, so the answer is
 * "n/a" -- never a partial sum. A nested own object IS walked one level (the
 * lite-logn Scapegoat keeps its free list in a NodePool object; with it the
 * figure is the census one: 40,040 B at n 1000, census.txt "(b) foils").
 * @param {object} obj
 * @returns {number|'n/a'}
 */
export function backingBytes(obj) {
    if (obj === null || typeof obj !== 'object') throw new TypeError('[bench] backingBytes: expected an object');
    const seen = new Set();
    let total = 0;
    let unverified = false;
    const visit = (o, depth) => {
        for (const key of Reflect.ownKeys(o)) {
            const v = o[key];
            if (v === null || typeof v !== 'object') {
                if (typeof v === 'function') unverified = true;
                continue;
            }
            if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer) {
                const buf = v instanceof ArrayBuffer ? v : v.buffer;
                if (!seen.has(buf)) {
                    seen.add(buf);
                    total += buf.byteLength;
                }
            } else if (Array.isArray(v) || v instanceof Map || v instanceof Set ||
                v instanceof WeakMap || v instanceof WeakSet || depth > 0) {
                unverified = true;
            } else {
                visit(v, depth + 1);
            }
        }
    };
    visit(obj, 0);
    return unverified ? NA : total;
}

/**
 * A member filled with n seeded keys, with its successor lane over a seeded ring.
 * @param {string} member one of Matrix.SUBJECTS
 * @param {{seed?:number, universe:number, n:number, quick?:boolean, deep?:boolean}} opts
 * @returns {{obj:object, op:() => void, sink:() => number, answers:(out:Float64Array) => void,
 *   bytes:number, keys:Uint32Array, ring:Uint32Array, ctor:{name:string, args:number[]}}}
 */
export function makeSubject(member, opts) {
    const o = readOpts(opts);
    const args = ctorArgs(member, o.universe, o.n, o.seed);
    const keys = seedKeys(o.universe, o.n, o.seed);
    const ring = makeRing(keys, o.universe, o.seed, o.quick ? RING_QUICK : RING_FULL);
    const obj = build(member, args);
    fillMember(obj, keys, member);
    const lane = memberSuccessorLane(obj, ring);
    return {
        obj, op: lane.op, sink: lane.sink, answers: successorAnswers(obj, ring),
        bytes: obj.byteLength, keys, ring, ctor: { name: member, args },
    };
}

/**
 * A lite-logn foil over the SAME keys + ring a member gets from the same opts (a
 * fresh instance; the keys and the ring are recomputed from the seed, equal value
 * for value). 'Scapegoat' is filled with set(key, key); 'SortedArray' is built
 * with the static SortedArray.build(keys, keys). `bytes` is backingBytes(obj).
 * @param {'Scapegoat'|'SortedArray'} name
 * @param {{seed?:number, universe:number, n:number, quick?:boolean, deep?:boolean}} opts
 * @returns the subject shape (see the file header)
 */
export function makeBaseline(name, opts) {
    if (name !== 'Scapegoat' && name !== 'SortedArray') {
        throw new Error('[bench] unhandled baseline: ' + String(name));
    }
    const o = readOpts(opts);
    checkKeyPoint(o.universe, o.n);
    const perKey = name === 'Scapegoat' ? SCAPEGOAT_BYTES_PER_KEY : SORTED_ARRAY_BYTES_PER_KEY;
    if (perKey * (o.n + 1) > BYTE_BUDGET) {
        throw new Error('[bench] unsupported point for ' + name + ': n ' + o.n + ' is over Matrix.BYTE_BUDGET');
    }
    const keys = seedKeys(o.universe, o.n, o.seed);
    const ring = makeRing(keys, o.universe, o.seed, o.quick ? RING_QUICK : RING_FULL);
    let obj;
    let lane;
    let ctor;
    if (name === 'Scapegoat') {
        obj = new Scapegoat(o.n);
        for (let i = 0; i < o.n; i++) obj.set(keys[i], keys[i]);
        lane = scapegoatSuccessorLane(obj, ring);
        ctor = { name: 'Scapegoat', args: [o.n] };
    } else {
        obj = SortedArray.build(keys, keys);
        lane = sortedArraySuccessorLane(obj, ring);
        ctor = { name: 'SortedArray.build', args: [o.n] };
    }
    if (obj.size !== o.n) {
        throw new Error('[bench] fill of ' + name + ' left size ' + String(obj.size) + ', expected ' + o.n);
    }
    return {
        obj, op: lane.op, sink: lane.sink, answers: successorAnswers(obj, ring),
        bytes: backingBytes(obj), keys, ring, ctor,
    };
}

/**
 * The counter-foil lane of a member (plan AD-3), or NA (the string) for a member
 * that carries none. For StratifiedBitset it is a native Set over the same keys:
 * has() only -- a Set has no successor -- with `bytes` NA (a Set states no byte
 * size). `member` is the member's own has() lane over the same keys + ring, so
 * the two are compared on the one op both can answer. answers(out) writes 1 / 0
 * per ring entry.
 * @param {string} member one of Matrix.SUBJECTS
 * @param {{seed?:number, universe:number, n:number, quick?:boolean, deep?:boolean}} opts
 * @returns {'n/a' | {obj:Set<number>, op:() => void, sink:() => number, answers:(out:Float64Array) => void,
 *   bytes:'n/a', keys:Uint32Array, ring:Uint32Array, ctor:{name:string, args:number[]}, member:object}}
 */
export function makeCounterFoil(member, opts) {
    if (!SUBJECTS.includes(member)) throw new Error('[bench] unhandled member: ' + String(member));
    const foil = COUNTER_FOIL[member];
    if (foil === NA) return NA;
    if (foil !== 'Set') throw new Error('[bench] unhandled counter-foil: ' + String(foil));
    const o = readOpts(opts);
    const args = ctorArgs(member, o.universe, o.n, o.seed);
    const keys = seedKeys(o.universe, o.n, o.seed);
    const ring = makeRing(keys, o.universe, o.seed, o.quick ? RING_QUICK : RING_FULL);
    const obj = build(member, args);
    fillMember(obj, keys, member);
    const set = new Set();
    for (let i = 0; i < o.n; i++) set.add(keys[i]);
    if (set.size !== o.n) throw new Error('[bench] fill of Set left size ' + set.size + ', expected ' + o.n);
    const own = memberHasLane(obj, ring);
    const lane = setHasLane(set, ring);
    return {
        obj: set, op: lane.op, sink: lane.sink, answers: hasAnswers(set, ring),
        bytes: NA, keys, ring, ctor: { name: 'Set', args: [] },
        member: {
            obj, op: own.op, sink: own.sink, answers: hasAnswers(obj, ring),
            bytes: obj.byteLength, keys, ring, ctor: { name: member, args },
        },
    };
}

/**
 * Cold. The live keys and the spare keys of makeChurn as [keys, spare]: two fresh
 * Uint32Array of distinct keys < o.universe, disjoint from each other, with
 * keys.length === o.n. `spareLen` is the number of spare keys asked for; only
 * `stride` may return fewer.
 *
 *   uniform    seedKeys(universe, n + spareLen, seed), the KEYS stream: the first
 *              n are live, the rest spare.
 *   clustered  ONE run of W = n + spareLen consecutive integers from the base
 *              floor(draw / 2^32 * (universe - W + 1)), in [0, universe - W]; the
 *              draw is the first of the CLUSTER stream. The first n are live, the
 *              next spareLen spare. With W === universe the base is 0.
 *   stride     no draw: the seed is not used. seq(i) = (i % cc) * 65536 +
 *              floor(i / cc) over cc = min(max(1, floor(universe / 65536)), n)
 *              chunks of 2^16 keys: one key per chunk first, then round-robin.
 *              keys = seq[0, n), spare = seq[n, n + spareLen): the next passes
 *              over the same chunks. cc chunks hold cap = (cc === 1 ? universe :
 *              cc * 65536) keys: n > cap throws, and spareLen is cut to cap - n.
 * @param {'uniform'|'clustered'|'stride'} dist from churnDistOf
 * @param {{seed:number, universe:number, n:number}} o a checked point (checkKeyPoint)
 * @param {number} spareLen integer in [0, o.universe - o.n]
 * @returns {[Uint32Array, Uint32Array]} [keys, spare]
 */
function churnDraw(dist, o, spareLen) {
    if (dist === 'clustered') {
        const width = o.n + spareLen;
        const draw = prng(streamSeed(o.seed, SALT_CLUSTER))();
        const base = Math.floor(draw / 4294967296 * (o.universe - width + 1));
        const keys = new Uint32Array(o.n);
        const spare = new Uint32Array(spareLen);
        for (let i = 0; i < o.n; i++) keys[i] = base + i;
        for (let j = 0; j < spareLen; j++) spare[j] = base + o.n + j;
        return [keys, spare];
    }
    if (dist === 'stride') {
        const cc = Math.min(Math.max(1, Math.floor(o.universe / 65536)), o.n);
        const cap = cc === 1 ? o.universe : cc * 65536;
        if (o.n > cap) {
            throw new Error('[bench] makeChurn: stride holds at most ' + cap + ' keys at universe ' +
                String(o.universe) + ' (' + cc + ' chunks of 65536); got n ' + String(o.n));
        }
        const cut = Math.min(spareLen, cap - o.n);
        const keys = new Uint32Array(o.n);
        const spare = new Uint32Array(cut);
        for (let i = 0; i < o.n; i++) keys[i] = (i % cc) * 65536 + Math.floor(i / cc);
        for (let j = 0; j < cut; j++) spare[j] = ((o.n + j) % cc) * 65536 + Math.floor((o.n + j) / cc);
        return [keys, spare];
    }
    const all = seedKeys(o.universe, o.n + spareLen, o.seed);
    const keys = all.slice(0, o.n);
    const spare = all.slice(o.n);
    return [keys, spare];
}

/**
 * The churn lane (D2 / D6 / D8): the structure filled to its PEAK n, then op() =
 * delete one live key, add one spare key. The live count never exceeds n, so the
 * instance is the same size as makeSubject's at the same (universe, n) and rule R
 * holds (plan AD-6). `name` is a member, or 'Scapegoat' (the primary foil);
 * 'SortedArray' is refused: its writes are O(n) and Matrix.strongBaselineFor
 * reads "n/a" on churn cells. `keys` (the live keys) and `spare` are MUTATED by
 * op(). With universe === n there is no spare key and op() re-adds the key it
 * deleted (`spare` is empty).
 *
 * `distribution` is the THIRD, POSITIONAL argument (not an opts key: an opts key
 * `distribution` throws "unknown option"). It picks how the live and the spare
 * keys are laid out in [0, universe); the instance, its constructor arguments and
 * `bytes` do not depend on it:
 *   'uniform'    the default (undefined reads as 'uniform'): n + spare.length
 *                distinct seeded uniform keys (seedKeys); the first n are live.
 *   'clustered'  n consecutive integers from a seeded random base; the spare keys
 *                are the consecutive integers right above them, so the base is in
 *                [0, universe - n - spare.length].
 *   'stride'     one key per 2^16 chunk first (i * 65536), then round-robin over
 *                the same chunks; the spare keys are the next passes of that
 *                round-robin. stride ignores the seed (validated, never drawn
 *                from). It throws when n is over what its chunks hold, and
 *                `spare` is shorter (or empty) when the chunks have less room.
 * Any other value throws `[bench] makeChurn: unknown distribution` -- never a
 * silent uniform draw. D2 / D6 / D8 draw uniform: they pass two arguments.
 * @param {string} name one of Matrix.SUBJECTS, or 'Scapegoat'
 * @param {{seed?:number, universe:number, n:number, quick?:boolean, deep?:boolean}} opts
 * @param {'uniform'|'clustered'|'stride'} [distribution] the key distribution; default 'uniform'
 * @returns {{obj:object, op:() => void, sink:() => number, bytes:number|'n/a', keys:Uint32Array,
 *   spare:Uint32Array, ctor:{name:string, args:number[]}}}
 */
export function makeChurn(name, opts, distribution) {
    const isMember = SUBJECTS.includes(name);
    if (!isMember && name !== 'Scapegoat') {
        if (name === 'SortedArray') {
            throw new Error('[bench] makeChurn: SortedArray is n/a on churn cells (O(n) writes)');
        }
        throw new Error('[bench] unhandled member: ' + String(name));
    }
    const dist = churnDistOf(distribution);
    const o = readOpts(opts);
    let args;
    if (isMember) args = ctorArgs(name, o.universe, o.n, o.seed);
    checkKeyPoint(o.universe, o.n);
    if (!isMember) {
        if (SCAPEGOAT_BYTES_PER_KEY * (o.n + 1) > BYTE_BUDGET) {
            throw new Error('[bench] unsupported point for Scapegoat: n ' + o.n + ' is over Matrix.BYTE_BUDGET');
        }
        args = [o.n];
    }
    const drawn = churnDraw(dist, o, Math.min(o.n, o.universe - o.n, SEED_KEYS_MAX - o.n, CHURN_SPARE_MAX));
    const keys = drawn[0];
    const spare = drawn[1];
    const spareLen = spare.length;
    let obj;
    let lane;
    if (isMember) {
        obj = build(name, args);
        fillMember(obj, keys, name);
        lane = spareLen > 0 ? memberChurnLane(obj, keys, spare) : memberChurnSameLane(obj, keys);
    } else {
        obj = new Scapegoat(o.n);
        for (let i = 0; i < o.n; i++) obj.set(keys[i], keys[i]);
        if (obj.size !== o.n) {
            throw new Error('[bench] fill of Scapegoat left size ' + String(obj.size) + ', expected ' + o.n);
        }
        lane = spareLen > 0 ? scapegoatChurnLane(obj, keys, spare) : scapegoatChurnSameLane(obj, keys);
    }
    return {
        obj, op: lane.op, sink: lane.sink,
        bytes: isMember ? obj.byteLength : backingBytes(obj),
        keys, spare, ctor: { name, args },
    };
}

/**
 * The fixed-seed determinism hash of a member: a Harness.foldHash over the
 * RESULTS of `ops` seeded mixed operations on a fresh instance at
 * (TRACE_UNIVERSE, TRACE_POOL). The op kinds come from the TRACE-OPS stream and
 * the keys from the TRACE-KEYS stream (two streams, never one). add / delete draw
 * from a pool of TRACE_POOL distinct keys, so the live count never exceeds the
 * capacity; queries draw a pool key or a uniform key.
 *
 *   top 3 bits of the op draw: 0-2 add, 3-4 delete, 5 successor, 6 predecessor,
 *   7 has / min / max. Folded per op: the kind, then the result (add -> size,
 *   delete / has -> 1 or 0, successor / predecessor / min / max -> key, or -1).
 *
 * Only results are folded, so the five members give the SAME hash for one seed.
 * @param {string} member one of Matrix.SUBJECTS
 * @param {number} seed uint32
 * @param {number} ops integer >= 1
 * @returns {number} uint32
 */
export function traceHash(member, seed, ops) {
    const s = seedOf(seed);
    if (typeof ops !== 'number' || !Number.isInteger(ops) || ops < 1) {
        throw new Error('[bench] traceHash: ops must be an integer >= 1; got ' + String(ops));
    }
    const obj = construct(member, TRACE_UNIVERSE, TRACE_POOL, s);
    const pool = seedKeys(TRACE_UNIVERSE, TRACE_POOL, s);
    const nextOp = prng(streamSeed(s, SALT_TRACE_OPS));
    const nextKey = prng(streamSeed(s, SALT_TRACE_KEYS));
    let h = 0x811c9dc5;
    for (let t = 0; t < ops; t++) {
        const od = nextOp();
        const kd = nextKey();
        const kind = od >>> 29;
        const pick = (od >>> 28) & 1;
        const pk = pool[kd >>> 20];                  // top 12 bits: a pool key
        const q = pick === 1 ? pk : kd >>> 12;       // a pool key, or the top 20 bits: uniform over the universe
        let v;
        if (kind <= 2) {
            obj.add(pk);
            v = obj.size;
        } else if (kind <= 4) {
            v = obj.delete(pk) ? 1 : 0;
        } else if (kind === 5) {
            const r = obj.successor(q);
            v = r === undefined ? -1 : r;
        } else if (kind === 6) {
            const r = obj.predecessor(q);
            v = r === undefined ? -1 : r;
        } else if (pick === 1) {
            v = obj.has(pk) ? 1 : 0;
        } else {
            const r = ((od >>> 27) & 1) === 1 ? obj.max() : obj.min();
            v = r === undefined ? -1 : r;
        }
        h = foldHash(foldHash(h, kind), v);
    }
    return foldHash(h, obj.size) >>> 0;
}

/**
 * The hash of a subject's answers: allocates a Float64Array(subject.ring.length),
 * calls subject.answers(out) and folds the ring length, then every answer as two
 * words (its low 32 bits, then 1 for a negative answer else 0 -- so the -1 of
 * "undefined" never collides with the key 2^32 - 1). Fails closed when answers()
 * leaves a slot unwritten. Equal for a member and a foil that agree on every
 * query of the same ring.
 * @param {{ring:Uint32Array, answers:(out:Float64Array) => void}} subject
 * @returns {number} uint32
 */
export function answerHash(subject) {
    if (subject === null || typeof subject !== 'object' || !(subject.ring instanceof Uint32Array) ||
        typeof subject.answers !== 'function') {
        throw new TypeError('[bench] answerHash: expected a subject {ring: Uint32Array, answers(out)}');
    }
    const len = subject.ring.length;
    const out = new Float64Array(len).fill(NaN);
    subject.answers(out);
    let h = foldHash(0x811c9dc5, len);
    for (let j = 0; j < len; j++) {
        const v = out[j];
        if (v !== v) throw new Error('[bench] answerHash: answers() left slot ' + j + ' unwritten');
        h = foldHash(foldHash(h, v), v < 0 ? 1 : 0);
    }
    return h >>> 0;
}
