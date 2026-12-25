/**
 * @zakkster/lite-loglogn -- benchmark applicability matrix (member x dimension x baseline).
 *
 * Repo-only dev infra. NOT part of the published tarball (not in package.json
 * files[]), NOT loaded by LogLogN.js. The matrix is the honesty spine of the
 * suite: it declares, for every (member, dimension) cell, WHICH baseline the
 * member is measured against, and it refuses to fake a number for a cell that
 * does not apply. An unsupported cell emits the STRING "n/a" -- NEVER 0 -- so a
 * reader can never confuse "not applicable" with "measured zero" (fail closed;
 * null is not zero). An UNKNOWN member is not "n/a": every lookup helper throws
 * `[bench] unhandled member` (an unknown name is a bug, not an inapplicable cell).
 *
 * This file is IMPORT-FREE: pure data and arithmetic, no module is loaded here.
 * It is modelled on the lite-o1 kit (cf38e24 benchmark/Matrix.mjs) and on the
 * lite-logn adoption; only the per-member data is re-wired.
 *
 * Foils (plan AD-3):
 *   - PRIMARY: lite-logn Scapegoat, the O(log n) balanced ordered set, for all five.
 *   - STRONG:  lite-logn SortedArray (binary search over one contiguous array) on
 *              READ cells; "n/a" on churn cells, because its writes are O(n).
 *   - COUNTER-FOIL: a native Set on StratifiedBitset ONLY -- has() without
 *              successor / predecessor (the order tax). The other four read "n/a".
 *
 * Every LogLogN.js line number below is as of sha256 79cbbcd1...fec9 (the box-free
 * key guard); the llms.txt ones hold since 0.7.0 (bcc6884). Census figures are from
 * .handoff/evidence/bench-adopt/census.txt (plan AD-15).
 */

/** Sentinel for a cell that does not apply. NEVER 0. */
export const NA = 'n/a';

/** The five shipped members, in build order. */
export const SUBJECTS = ['StratifiedBitset', 'XFastTrie', 'YFastTrie', 'vEBTree', 'RoaringSet'];

/** The eight measurement dimensions (the lite-o1 kit ids, kept as they are: plan AD-1). */
export const DIMENSIONS = ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8'];

/**
 * Human titles for the eight dimensions (used by the report + tables). The ids are
 * the KIT ids: D3 is memory and D4 is the cache proxy (plan AD-1). RESEARCH.md
 * :229-255 numbers its own list differently (its item 4 is memory, its item 5 is
 * cache); the D3 title names that ordinal so "dimension 4 (memory)" resolves.
 */
export const DIMENSION_TITLES = {
    D1: 'Latency distribution on strict successor + the O(log log U) witness (U-sweep fit, n-sweep crossover)',
    D2: 'Amortized cost over a long delete-then-add trace at peak n',
    D3: 'Memory footprint + stability (bytes vs U and vs n; RESEARCH.md dimension 4, the co-headline)',
    D4: 'Cache behaviour (PROXY, not a hardware counter)',
    D5: 'Bundle size + tree-shaking (esbuild min + gzip)',
    D6: 'GC pressure + allocation-rate curve',
    D7: 'Scalability across key types + universe sizes + load factors',
    D8: 'Workload micro-benchmarks',
};

/** The PRIMARY foil each member is measured against (plan AD-3): lite-logn Scapegoat for all five. */
export const BASELINE = {
    StratifiedBitset: 'Scapegoat',
    XFastTrie: 'Scapegoat',
    YFastTrie: 'Scapegoat',
    vEBTree: 'Scapegoat',
    RoaringSet: 'Scapegoat',
};

/**
 * The STRONG foil (plan AD-3): lite-logn SortedArray -- a binary search over one
 * contiguous array, the stronger READ rival a careful engineer would write. It is
 * an EXTRA comparison inside an existing cell, never a new cell. It applies to
 * READ cells only: see strongBaselineFor and CHURN_DIMENSIONS.
 */
export const STRONG_BASELINE = {
    StratifiedBitset: 'SortedArray',
    XFastTrie: 'SortedArray',
    YFastTrie: 'SortedArray',
    vEBTree: 'SortedArray',
    RoaringSet: 'SortedArray',
};

/**
 * The dimensions whose kernel is a delete-then-add churn (Subjects.makeChurn):
 * SortedArray's set / delete shift the tail (O(n) per write, lite-logn LogN.js
 * SortedArray class comment), so the strong foil reads "n/a" there instead of
 * turning the cell into an O(n) strawman.
 */
export const CHURN_DIMENSIONS = ['D2', 'D6', 'D8'];

/**
 * The COUNTER-FOIL (plan AD-3): an O(1)-membership-but-UNORDERED rival. Only
 * StratifiedBitset carries one (a native Set: has() only; it cannot answer
 * successor / predecessor / min / max). The comparison is a one-time family
 * illustration of the order tax, so the other four read NA (the string, never 0)
 * rather than repeat it.
 */
export const COUNTER_FOIL = {
    StratifiedBitset: 'Set',
    XFastTrie: NA,
    YFastTrie: NA,
    vEBTree: NA,
    RoaringSet: NA,
};

/**
 * Cold. Fails closed on a name that is not one of SUBJECTS. An unknown member is
 * a bug in the caller, never an inapplicable cell, so it throws instead of
 * reading NA. String() keeps the message safe for a Symbol.
 * @param {*} member
 */
function requireMember(member) {
    if (!SUBJECTS.includes(member)) throw new Error('[bench] unhandled member: ' + String(member));
}

/**
 * Cold. Fails closed on a dimension id that is not one of DIMENSIONS.
 * @param {*} dim
 */
function requireDimension(dim) {
    if (!DIMENSIONS.includes(dim)) throw new Error('[bench] unhandled dimension: ' + String(dim));
}

/**
 * The fairness-audit rationale for EVERY member: the verdict on its PRIMARY foil,
 * the strong foil that hardens the read cells, and the counter-foil (or NA). This
 * is the audit trail a reviewer reads to confirm no member is beating a punching
 * bag. It states why each foil is a fair opponent; it states NO result.
 *
 *   verdict  'FAIR-ALREADY' | 'STRAWMAN' (the kit vocabulary; all five are FAIR-ALREADY)
 *   strong   the STRONG_BASELINE name (read cells only)
 *   counter  the COUNTER_FOIL name, or NA
 *   why      a short factual justification
 */
export const RATIONALE = {
    StratifiedBitset: {
        verdict: 'FAIR-ALREADY', strong: 'SortedArray', counter: 'Set',
        why: 'the primary foil is lite-logn Scapegoat, a deterministic balanced tree in typed-array ' +
            'columns with an O(log n) strict successor: the general ordered set a dev reaches for when ' +
            'the keys are not bounded integers -- a real structure, not a strawman. The strong foil is ' +
            'lite-logn SortedArray (a binary search over one contiguous array), added on read cells so ' +
            'the member also meets the tightest O(log n) read; it reads n/a on churn cells (O(n) ' +
            'writes). The counter-foil is a native Set: has() only, no successor / predecessor -- the ' +
            'order tax, shown once for the family on this member.',
    },
    XFastTrie: {
        verdict: 'FAIR-ALREADY', strong: 'SortedArray', counter: NA,
        why: 'the primary foil is lite-logn Scapegoat (O(log n) strict successor in typed-array ' +
            'columns), the general ordered set this member is an alternative to -- a real structure, ' +
            'not a strawman. The strong foil is lite-logn SortedArray on read cells (n/a on churn ' +
            'cells: O(n) writes). No counter-foil: the Set order-tax illustration is carried once by ' +
            'StratifiedBitset.',
    },
    YFastTrie: {
        verdict: 'FAIR-ALREADY', strong: 'SortedArray', counter: NA,
        why: 'the primary foil is lite-logn Scapegoat (O(log n) strict successor in typed-array ' +
            'columns), the general ordered set this member is an alternative to -- a real structure, ' +
            'not a strawman. The strong foil is lite-logn SortedArray on read cells (n/a on churn ' +
            'cells: O(n) writes); a contiguous binary search is the rival this member is reported ' +
            'against at large n. No counter-foil: carried once by StratifiedBitset.',
    },
    vEBTree: {
        verdict: 'FAIR-ALREADY', strong: 'SortedArray', counter: NA,
        why: 'the primary foil is lite-logn Scapegoat (O(log n) strict successor in typed-array ' +
            'columns), the general ordered set this member is an alternative to -- a real structure, ' +
            'not a strawman. The strong foil is lite-logn SortedArray on read cells (n/a on churn ' +
            'cells: O(n) writes). No counter-foil: carried once by StratifiedBitset.',
    },
    RoaringSet: {
        verdict: 'FAIR-ALREADY', strong: 'SortedArray', counter: NA,
        why: 'the primary foil is lite-logn Scapegoat (O(log n) strict successor in typed-array ' +
            'columns), the general ordered set this member is an alternative to -- a real structure, ' +
            'not a strawman. The strong foil is lite-logn SortedArray on read cells (n/a on churn ' +
            'cells: O(n) writes); it is also the dense-array space rival of a compressed set. No ' +
            'counter-foil: carried once by StratifiedBitset.',
    },
};

// ===========================================================================
// Bench v3 (WIRING): the per-member tables the SHARED Template mechanisms read.
// Plan AD-2: Bench v3 is adopted as PURE PIECES ONLY (OP_CLASS, cache bands,
// Pareto, sparseTax). The two v3 lanes that are NOT adopted are named, with a
// reason per member, in NOT_ADOPTED below -- never silently dropped.
// ===========================================================================

/** The seven hot ops every member ships (llms.txt Hot methods lists). */
export const OPS = ['has', 'add', 'delete', 'successor', 'predecessor', 'min', 'max'];

/**
 * The per-op bound each member STATES, member -> op -> string. Every non-NA value
 * is CUT from llms.txt (verbatim once runs of whitespace are collapsed to one
 * space: a cut may span a line break), and the comment names the llms.txt line --
 * so this table can claim nothing the shipped docs do not (a doc claim is gated,
 * engine-derived, or removed). The strings keep the docs' own units: a big-O
 * where the docs state one, an exact count where the docs state a count
 * (StratifiedBitset: words of `_bits` read R / written Wr, Lc = levels;
 * XFastTrie: level-table touches; YFastTrie: touches, reads, moves).
 *
 * RoaringSet reads NA on every op: llms.txt states its SPACE and its 0 B/op
 * (llms.txt:54-59, :366-432) and NO per-op time bound, so there is nothing to
 * cut. NA is the string, never 0 and never an invented bound.
 */
export const OP_CLASS = Object.freeze({
    StratifiedBitset: Object.freeze({
        has: 'has: R = 1',                                              // llms.txt:117
        add: 'add / delete when the key changes: R = Wr <= Lc',         // llms.txt:118
        delete: 'add / delete when the key changes: R = Wr <= Lc',      // llms.txt:118
        successor: 'O(log_32 U) successor / predecessor',               // llms.txt:39-40
        predecessor: 'O(log_32 U) successor / predecessor',             // llms.txt:39-40
        min: 'min / max read Lc words (Lc = levels <= 7)',              // llms.txt:40
        max: 'min / max read Lc words (Lc = levels <= 7)',              // llms.txt:40
    }),
    XFastTrie: Object.freeze({
        has: 'has: 1',                                                  // llms.txt:164 (level-table touches)
        add: 'O(w) updates',                                            // llms.txt:67
        delete: 'O(w) updates',                                         // llms.txt:67
        successor: 'O(log log U) successor / predecessor',              // llms.txt:67
        predecessor: 'O(log log U) successor / predecessor',            // llms.txt:67
        min: 'min / max: 0',                                            // llms.txt:164 (level-table touches)
        max: 'min / max: 0',                                            // llms.txt:164 (level-table touches)
    }),
    YFastTrie: Object.freeze({
        has: 'queries are O(log log U)',                                // llms.txt:225
        // llms.txt:225-227. The whole sentence is kept: "O(log log U) update" with no
        // qualifier is NOT claimed (llms.txt:227-228).
        add: 'updates are O(log log U) probes plus at most 2w-1 contiguous word moves (O(w)); ' +
            'a split / merge / borrow (at most 2w word moves plus an inner XFastTrie add, delete or both) is AMORTIZED',
        delete: 'updates are O(log log U) probes plus at most 2w-1 contiguous word moves (O(w)); ' +
            'a split / merge / borrow (at most 2w word moves plus an inner XFastTrie add, delete or both) is AMORTIZED',
        successor: 'queries are O(log log U)',                          // llms.txt:225
        predecessor: 'queries are O(log log U)',                        // llms.txt:225
        min: 'min / max: 0, <= 1 (+ hop), 0',                           // llms.txt:243 (touches, reads, moves)
        max: 'min / max: 0, <= 1 (+ hop), 0',                           // llms.txt:243 (touches, reads, moves)
    }),
    vEBTree: Object.freeze({
        has: 'worst-case O(log log U) for has / add / delete / successor / predecessor',         // llms.txt:324
        add: 'worst-case O(log log U) for has / add / delete / successor / predecessor',         // llms.txt:324
        delete: 'worst-case O(log log U) for has / add / delete / successor / predecessor',      // llms.txt:324
        successor: 'worst-case O(log log U) for has / add / delete / successor / predecessor',   // llms.txt:324
        predecessor: 'worst-case O(log log U) for has / add / delete / successor / predecessor', // llms.txt:324
        min: 'O(1) for min / max',                                      // llms.txt:325
        max: 'O(1) for min / max',                                      // llms.txt:325
    }),
    RoaringSet: Object.freeze({
        has: NA, add: NA, delete: NA, successor: NA, predecessor: NA, min: NA, max: NA, // no per-op bound in llms.txt
    }),
});

/**
 * The capacity / load knob each member exposes, or NA when it has none. Members
 * with a knob are the ones a space-time Pareto can sweep; StratifiedBitset and
 * vEBTree are sized by the universe alone (constructor(universe), LogLogN.js:127,
 * :1461), so their Pareto reads NA (the string, never 0).
 *   - XFastTrie / YFastTrie: `capacity` (LogLogN.js:436, :1067).
 *   - RoaringSet: the `maxSmall` / `maxLarge` container pools (LogLogN.js:2120),
 *     sized by roaringPools below.
 */
export const CAPACITY_KNOB = {
    StratifiedBitset: NA,
    XFastTrie: 'capacity',
    YFastTrie: 'capacity',
    vEBTree: NA,
    RoaringSet: 'pools',
};

/**
 * The two Bench v3 lanes this package does NOT adopt (plan AD-2, AD-9), each with
 * a reason for EVERY member. A lane that is not adopted is NAMED with its reason;
 * its report slot reads NA, never 0 and never a blank.
 *
 * spikeAttribution: the kit labels a latency max with a structural tag that the
 *   member KERNEL supplies from an untimed replay lane (Template.attributeMax; a
 *   tag inferred from timing is noise). No tag lane is wired here, so no max is
 *   labelled. The reason records what rare event, if any, the docs name.
 *
 * clearWitness: the kit elevates clear() to a named witness only where clear() is
 *   a pure O(1) reset, and EXCLUDES a member whose clear() fills its store
 *   (lite-o1 cf38e24 benchmark/Matrix.mjs:515, the BitSet row: "clear() is an
 *   O(words) data + summary zero-fill, not a pure O(1) counter reset"). All five
 *   clear() bodies here are fills or walks, so the same rule excludes all five.
 *   Retention through clear() / refill is measured inside D3 (the memory kernel).
 */
export const NOT_ADOPTED = Object.freeze({
    spikeAttribution: Object.freeze({
        StratifiedBitset: 'not adopted (plan AD-2: Bench v3 pure pieces only); no tag lane is wired. The docs name ' +
            'no rare event: every op reads a bounded number of words (llms.txt:115-122).',
        XFastTrie: 'not adopted (plan AD-2: Bench v3 pure pieces only); no tag lane is wired. The docs name a rare ' +
            'event (a cuckoo kick / in-place reseed on add, llms.txt:157-159, :167), so a max here is unlabelled.',
        YFastTrie: 'not adopted (plan AD-2: Bench v3 pure pieces only); no tag lane is wired. The docs name rare ' +
            'events (a bucket split / merge / borrow, AMORTIZED, llms.txt:225-227), so a max here is unlabelled.',
        vEBTree: 'not adopted (plan AD-2: Bench v3 pure pieces only); no tag lane is wired. The docs name no rare ' +
            'event: no hashing, no reseed, no amortized step (llms.txt:325).',
        RoaringSet: 'not adopted (plan AD-2: Bench v3 pure pieces only); no tag lane is wired. The docs name ' +
            'container promote / demote with hysteresis (llms.txt:420-422), so a max here is unlabelled.',
    }),
    clearWitness: Object.freeze({
        StratifiedBitset: 'clear() zero-fills every level of the bit tree (`_bits.fill(0)`, LogLogN.js:320-323): ' +
            'a fill, not an O(1) reset (kit rule, lite-o1 Matrix.mjs:515).',
        XFastTrie: 'clear() zeroes the occupancy column of every level table and rewrites the layout ' +
            '(LogLogN.js:709): a fill, not an O(1) reset (kit rule, lite-o1 Matrix.mjs:515).',
        YFastTrie: 'clear() clears the inner XFastTrie and zero-fills the bucket sizes (LogLogN.js:1266): ' +
            'a fill, not an O(1) reset (kit rule, lite-o1 Matrix.mjs:515).',
        vEBTree: 'clear() zero-fills the whole tree and rewrites every header (`_t.fill(0)` + `_init()`, ' +
            'LogLogN.js:1978-1982): a fill, not an O(1) reset (kit rule, lite-o1 Matrix.mjs:515).',
        RoaringSet: 'clear() walks every live chunk and zero-fills the top pyramid (LogLogN.js:2891): ' +
            'a walk plus a fill, not an O(1) reset (kit rule, lite-o1 Matrix.mjs:515).',
    }),
});

// ===========================================================================
// Universe, capacity and byte bounds (plan AD-8, AD-14, AD-15). Everything a
// kernel needs to decide "may this (member, U, n) point be built" lives here, so
// no kernel restates an engine bound.
// ===========================================================================

/**
 * The universes the kernels sweep: strictly increasing powers of two, the census
 * (a) rows up to TIMED_U_MAX (census.txt "(a) UNIVERSE BOUNDS", rows 2^16, 2^20,
 * 2^24, 2^28, 2^30).
 */
export const UNIVERSE_SWEEP = [2 ** 16, 2 ** 20, 2 ** 24, 2 ** 28, 2 ** 30];

/**
 * The largest universe each constructor accepts: 2^32 for all five (plan
 * AD-15(1); 2^32 + 1 is a RangeError at LogLogN.js:128-129, :437-438, :1068-1069,
 * :1462-1463, :2121-2122). This is the ENGINE bound, not a bench budget: the
 * byte budget below is a separate test.
 */
export const UNIVERSE_CAP = {
    StratifiedBitset: 2 ** 32,
    XFastTrie: 2 ** 32,
    YFastTrie: 2 ** 32,
    vEBTree: 2 ** 32,
    RoaringSet: 2 ** 32,
};

/** The smallest universe each constructor accepts (plan AD-15(1), the same lines as UNIVERSE_CAP). */
export const UNIVERSE_MIN = {
    StratifiedBitset: 1,
    XFastTrie: 2,
    YFastTrie: 2,
    vEBTree: 2,
    RoaringSet: 1,
};

/**
 * The fixed part of the XFastTrie / YFastTrie capacity bound: capacity is an
 * integer in [1, min(universe, 2^24)] (LogLogN.js:442, :1073; plan AD-15(1)).
 * See nCapFor for the rule per member.
 */
export const N_CAP = 2 ** 24;

/**
 * The largest universe of a timed or allocation lane (plan AD-8): keys stay below
 * 2^30, the range the 0 B/op statements are scoped to (llms.txt:53, :59).
 */
export const TIMED_U_MAX = 2 ** 30;

/**
 * The most bytes one benchmark instance may hold: 1 GiB, the census guard of plan
 * AD-14 (a point is constructed only when its bytes are <= this; one instance
 * alive at a time). A point above it reads NA through supportsUniverse.
 */
export const BYTE_BUDGET = 2 ** 30;

/**
 * MIRROR of the module-private engine constant `const DEMOTE_SMALL = 32;` at
 * LogLogN.js:1988 (it is not exported, so it cannot be read from the module
 * namespace; a test binds this mirror to the engine source text). A large-slot
 * array container returns to a small slot only when a delete leaves <=
 * DEMOTE_SMALL keys (LogLogN.js:2072-2075), so under churn a chunk can hold a
 * large slot with as few as DEMOTE_SMALL + 1 keys: that is the divisor of rule R.
 */
export const DEMOTE_SMALL = 32;

/**
 * Cold. True iff v is an integer >= lo (a number, never a string or a BigInt).
 * @param {*} v
 * @param {number} lo
 * @returns {boolean}
 */
function isIntFrom(v, lo) {
    return typeof v === 'number' && Number.isInteger(v) && v >= lo;
}

/**
 * Rule R (plan AD-4, AD-6, AD-15(2)): the RoaringSet container pools sized to the
 * key count n, exactly:
 *
 *   C        = ceil(U / 65536)                (the number of 2^16-key chunks)
 *   maxSmall = max(1, min(C, floor(n / 2), 65535))
 *   maxLarge = max(1, min(C, floor(n / (DEMOTE_SMALL + 1)), 65534))
 *
 * 65535 / 65534 are the constructor's own caps (LogLogN.js:2126-2135). The census
 * filled 27 (U, n) points x 3 key distributions under this rule with 0 throws
 * (census.txt "(e) RULE-R NO-THROW PROBE"). Subjects.ctorArgs is the ONLY caller;
 * no kernel restates the rule. Fails closed on a universe outside [1, 2^32] or an
 * n that is not an integer >= 1.
 * @param {number} universe
 * @param {number} n the key count the pools are sized for
 * @returns {[number, number]} [maxSmall, maxLarge]
 */
export function roaringPools(universe, n) {
    if (!isIntFrom(universe, 1) || universe > 4294967296) {
        throw new Error('[bench] roaringPools: universe must be an integer in [1, 2^32]; got ' + String(universe));
    }
    if (!isIntFrom(n, 1)) {
        throw new Error('[bench] roaringPools: n must be an integer >= 1; got ' + String(n));
    }
    const chunks = Math.ceil(universe / 65536);
    const maxSmall = Math.max(1, Math.min(chunks, Math.floor(n / 2), 65535));
    const maxLarge = Math.max(1, Math.min(chunks, Math.floor(n / (DEMOTE_SMALL + 1)), 65534));
    return [maxSmall, maxLarge];
}

/**
 * The most keys a member can hold at a universe: min(U, N_CAP) for XFastTrie and
 * YFastTrie (their capacity bound, LogLogN.js:442, :1073); U for the other three
 * (a set of distinct integers in [0, U) has at most U of them).
 * @param {string} member
 * @param {number} universe
 * @returns {number}
 */
export function nCapFor(member, universe) {
    requireMember(member);
    if (member === 'XFastTrie' || member === 'YFastTrie') return universe < N_CAP ? universe : N_CAP;
    return universe;
}

/** Cold. w = ceil(log2 U): the smallest w with 2^w >= U (an exact integer loop). */
function bitsOf(universe) {
    let w = 0;
    let p = 1;
    while (p < universe) { p *= 2; w++; }
    return w;
}

/** Cold. StratifiedBitset bytes: 4 x the words of every level (layout comment LogLogN.js:110-114). */
function sbBytes(universe) {
    let w = Math.ceil(universe / 32);
    let sum = w;
    while (w > 1) { w = Math.ceil(w / 32); sum += w; }
    return 4 * sum;
}

/** Cold. XFastTrie bytes: 13 TS + 12 (C + 1) + 16 (w + 1) + 16 (LogLogN.js:63, llms.txt:172-173). */
function xftBytes(universe, capacity) {
    const w = bitsOf(universe);
    let ts = 0;
    for (let L = 1; L <= w; L++) {
        const need = Math.ceil(Math.min(capacity, 2 ** L) * 10 / 72);
        let b = 1;
        while (b < need) b *= 2;
        ts += 8 * b;
    }
    return 13 * ts + 12 * (capacity + 1) + 16 * (w + 1) + 16;
}

/** Cold. YFastTrie bytes: 4 (Cr + 1) K + (Cr + 1) + 16 + the inner XFastTrie(U, Cr) (LogLogN.js:64-66). */
function yftBytes(universe, capacity) {
    const w = bitsOf(universe);
    const k = 2 * w;
    const h = Math.ceil(w / 2);
    const q = 2 + Math.floor(capacity / h);
    const cr = q < universe ? q : universe;
    return 4 * (cr + 1) * k + (cr + 1) + 16 + xftBytes(universe, cr);
}

/** Cold. vEB S(w): the words of an untrimmed node of width w (LogLogN.js:70-73). */
function vebWords(w) {
    if (w <= 8) return Math.ceil(2 ** w / 32);
    const lo = w > 24 ? 16 : 8;
    return 2 + vebWords(w - lo) + 2 ** (w - lo) * vebWords(lo);
}

/** Cold. vEBTree bytes: 4 ceil(2^w / 32) for w <= 8, else 4 (2 + S(hi) + ceil(U / 2^lo) S(lo)) (LogLogN.js:66-73). */
function vebBytes(universe) {
    const w = bitsOf(universe);
    if (w <= 8) return 4 * vebWords(w);
    const lo = w > 24 ? 16 : 8;
    return 4 * (2 + vebWords(w - lo) + Math.ceil(universe / 2 ** lo) * vebWords(lo));
}

/**
 * Cold. RoaringSet bytes, DIRECT layout: 8,460 + 11 C + 130 maxSmall + 8,522
 * (maxLarge + 1) + 2 maxLarge (LogLogN.js:2089-2091). Rule R leaves maxPages at
 * its default (all pages), which is direct at every universe (llms.txt:425).
 */
function roaringBytes(universe, maxSmall, maxLarge) {
    const chunks = Math.ceil(universe / 65536);
    return 8460 + 11 * chunks + 130 * maxSmall + 8522 * (maxLarge + 1) + 2 * maxLarge;
}

/**
 * The bytes a benchmark instance of `member` holds at (universe, n): the value
 * its `byteLength` getter reports after construction with Subjects.ctorArgs
 * (XFastTrie / YFastTrie capacity n; RoaringSet pools by rule R).
 *
 * WHICH KIND OF BOUND: an import-free CLOSED FORM per member, written from the
 * documented layouts cited on each helper above -- not a census-derived table.
 * It is the EXACT figure, so it is trivially an upper bound for the BYTE_BUDGET
 * test. Cross-check (plan AD-15(3)): the census found model === actual byteLength
 * in every cell of census.txt "(a) UNIVERSE BOUNDS" (rows 2^16 .. 2^32, n 4096)
 * and of both "(c) MODEL bytes" grids (quick / full, vsU and vsN). Spot values:
 * (2^20, 2^14) -> 135,300 / 3,604,844 / 603,749 / 131,604 / 155,622 for the five
 * in SUBJECTS order (census.txt "quick vsU" row 2^20).
 *
 * Fails closed: an unknown member throws; a (universe, n) outside the member's
 * constructor bounds throws (ask supportsUniverse first -- it never throws for a
 * known member).
 * @param {string} member
 * @param {number} universe
 * @param {number} n
 * @returns {number} bytes
 */
export function footprintBytes(member, universe, n) {
    requireMember(member);
    if (!isIntFrom(universe, UNIVERSE_MIN[member]) || universe > UNIVERSE_CAP[member] ||
        !isIntFrom(n, 1) || n > nCapFor(member, universe)) {
        throw new Error('[bench] footprintBytes: (universe, n) outside the bounds of ' + member +
            '; got (' + String(universe) + ', ' + String(n) + ')');
    }
    if (member === 'StratifiedBitset') return sbBytes(universe);
    if (member === 'XFastTrie') return xftBytes(universe, n);
    if (member === 'YFastTrie') return yftBytes(universe, n);
    if (member === 'vEBTree') return vebBytes(universe);
    const pools = roaringPools(universe, n);
    return roaringBytes(universe, pools[0], pools[1]);
}

/**
 * The PRIMARY baseline for a (member, dimension) cell, or NA when the dimension
 * has no head-to-head baseline. D5 (bundle size + tree-shaking) is intrinsic to
 * the library -- there is nothing to compare a gzip size against -- so it reads
 * NA by design, not by omission. Fails closed on an unknown member or dimension.
 * @param {string} member
 * @param {string} dim
 * @returns {string} a baseline name, or NA
 */
export function baselineFor(member, dim) {
    requireMember(member);
    requireDimension(dim);
    if (dim === 'D5') return NA;
    return BASELINE[member];
}

/**
 * The STRONG baseline for a (member, dimension) cell: 'SortedArray' on READ
 * cells, NA on churn cells (CHURN_DIMENSIONS: its writes are O(n)) and on D5 (no
 * baseline at all). Fails closed on an unknown member or dimension.
 * @param {string} member
 * @param {string} dim
 * @returns {string} 'SortedArray', or NA
 */
export function strongBaselineFor(member, dim) {
    requireMember(member);
    requireDimension(dim);
    if (dim === 'D5' || CHURN_DIMENSIONS.includes(dim)) return NA;
    return STRONG_BASELINE[member];
}

/** The key types D7 asks about. */
export const KEY_TYPES = ['int', 'string', 'object'];

/**
 * Sub-cell key-type applicability for D7. Every member is a set of integers in
 * [0, U): 'int' is supported; 'string' and 'object' keys are NOT applicable and
 * read NA -- the string, never 0 and never a false that a table could print as a
 * number. Fails closed on an unknown member or key type.
 * @param {string} member
 * @param {'int'|'string'|'object'} keyType
 * @returns {true|'n/a'}
 */
export function supportsKeyType(member, keyType) {
    requireMember(member);
    if (!KEY_TYPES.includes(keyType)) throw new Error('[bench] unhandled key type: ' + String(keyType));
    return keyType === 'int' ? true : NA;
}

/**
 * May a benchmark instance of `member` be built at (universe, n)? true, or NA
 * (the string; never 0, never false) when the point does not apply:
 *   - universe is not an integer in [UNIVERSE_MIN, UNIVERSE_CAP] for the member;
 *   - n is not an integer in [1, nCapFor(member, universe)] (for XFastTrie /
 *     YFastTrie that is the capacity bound min(U, 2^24); for the others, n <= U);
 *   - footprintBytes(member, universe, n) > BYTE_BUDGET (the exact closed form,
 *     see footprintBytes).
 * NEVER throws for a known member, whatever universe and n are (a bad value is
 * NA); an unknown member throws. TIMED_U_MAX is NOT tested here: a universe above
 * it may still be built for a REPORTED, labelled lane (plan AD-8).
 * @param {string} member
 * @param {number} universe
 * @param {number} n
 * @returns {true|'n/a'}
 */
export function supportsUniverse(member, universe, n) {
    requireMember(member);
    if (!isIntFrom(universe, UNIVERSE_MIN[member]) || universe > UNIVERSE_CAP[member]) return NA;
    if (!isIntFrom(n, 1) || n > nCapFor(member, universe)) return NA;
    return footprintBytes(member, universe, n) <= BYTE_BUDGET ? true : NA;
}

/**
 * The D8 workloads (RESEARCH.md:252-255 names them; `churn` and `membership` are
 * the two Subjects lanes beside the successor lane):
 *   successor   strict successor over a seeded query ring (Subjects.makeSubject)
 *   ordered     ordered iteration by repeated successor
 *   minDrain    min() + delete() until empty (a priority queue by integer key)
 *   gap         gap-finding, successor(x) - x
 *   churn       delete-then-add at peak n (Subjects.makeChurn)
 *   membership  has() only, against the native-Set counter-foil (Subjects.makeCounterFoil)
 */
export const WORKLOADS = ['successor', 'ordered', 'minDrain', 'gap', 'churn', 'membership'];

/**
 * D8 workload applicability per member: true, or NA (the string, never 0). All
 * five members ship add / delete / successor / min, so every ordered workload and
 * churn apply to all five. `membership` is the counter-foil lane: it is run for
 * the ONE member that carries a counter-foil (COUNTER_FOIL, plan AD-3) and reads
 * NA for the other four. Fails closed on an unknown member or workload.
 * @param {string} member
 * @param {'successor'|'ordered'|'minDrain'|'gap'|'churn'|'membership'} workload
 * @returns {true|'n/a'}
 */
export function supportsWorkload(member, workload) {
    requireMember(member);
    if (!WORKLOADS.includes(workload)) throw new Error('[bench] unhandled workload: ' + String(workload));
    if (workload === 'membership') return COUNTER_FOIL[member] !== NA ? true : NA;
    return true;
}

/**
 * Every (member, dimension) cell the orchestrator runs -- one child process per
 * cell (clean GC / JIT state). The matrix is exactly SUBJECTS x DIMENSIONS (5 x 8
 * = 40 cells). The strong baseline and the counter-foil are EXTRA comparisons
 * carried INSIDE a cell as metadata; they never add a cell.
 * @returns {{member:string, dim:string, baseline:string, strongBaseline:string, counterFoil:string}[]}
 */
export function cells() {
    const out = [];
    for (const member of SUBJECTS) {
        for (const dim of DIMENSIONS) {
            out.push({
                member, dim,
                baseline: baselineFor(member, dim),
                strongBaseline: strongBaselineFor(member, dim),
                counterFoil: COUNTER_FOIL[member],
            });
        }
    }
    return out;
}
