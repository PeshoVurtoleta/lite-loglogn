/**
 * @zakkster/lite-loglogn -- RoaringSet forEach oracle worker (0.8.0, PLAN-rfe task 6; contract
 * PROPOSAL-roaring-foreach sections 3, 4, 7).
 * Not a test file: the npm glob `test/*.test.js` never matches it. Inert when merely imported (LANES and
 * startForEachJob are exported for RoaringForEach.test.js and RoaringForEachMutants.test.js); the lanes run only
 * inside a node:worker_threads Worker with workerData.roaringForEachJob === true.
 *
 * workerData: { roaringForEachJob: true, src (null = the shipped ../LogLogN.js, else a module URL of a mutated
 * copy), lanes: string[] (names from LANES), wRange: [from, to) scenarios of lane W }.
 * Posts { phase: 'loaded', fails: [] } once the module is imported, then ONE message per lane
 * ({ phase: <lane>, fails: string[] }), then { phase: 'done' }. A wrong answer is a named FAIL row
 * ('FAIL <row id> <detail>'); a lane that throws (a vacuous lane included) is 'FAIL threw <lane> ...'.
 *
 * Oracle: expected visits are typed tables (T, S, N, X, G), the list of keys the builder was told to add (R), or
 * the min() / successor() loop on a twin set (W, P, N). Never forEach and never has().
 * Lanes: R read-only sets of all seven kinds; T typed writes; W seeded writing callbacks (W and P are sections 2
 * and 3 of .handoff/research/roaring-foreach/f0-proof.mjs, PRNG and scripts verbatim); P a metadata page and slot
 * that move to another chunk; S single-key chunks; N nested walks; X a throwing fn; G a non-function argument.
 * Every seed is a literal.
 */

import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

export const LANES = ['R', 'T', 'W', 'P', 'S', 'N', 'X', 'G'];

const WORKER_URL = new URL(import.meta.url);

/**
 * Runs the lanes in one Worker under a kill timer. Never rejects. Resolves
 * { fails: string[], kill: null | 'row' | 'hang' | 'error' }. kill is null only when the module loaded, every
 * requested lane reported, and no FAIL row exists. A hang, a worker error, a non-zero exit or a missing lane
 * result adds its own 'FAIL job:' row.
 */
export function startForEachJob(src, lanes = LANES, ms = 60000, wRange = [0, 2000]) {
    return new Promise((resolve) => {
        const fails = [];
        const seen = new Set();
        let settled = false;
        let w = null;
        let timer = null;
        const finish = (how, row) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (row !== undefined) fails.push(row);
            const missing = ['loaded', ...lanes].filter((p) => !seen.has(p));
            if (missing.length > 0) fails.push('FAIL job: no result for ' + missing.join(', '));
            const kill = how !== null ? how : missing.length > 0 ? 'error' : fails.length > 0 ? 'row' : null;
            if (w !== null) w.terminate().catch(() => {});
            resolve({ fails, kill });
        };
        try {
            w = new Worker(WORKER_URL, { workerData: { roaringForEachJob: true, src, lanes: [...lanes], wRange } });
        } catch (e) {
            finish('error', 'FAIL job: worker did not start: ' + String(e && e.message));
            return;
        }
        timer = setTimeout(() => finish('hang', 'FAIL job: hang, no end after ' + ms + ' ms; reported: ' +
            [...seen].join(', ')), ms);
        w.on('message', (m) => {
            if (m.phase === 'done') { finish(null); return; }
            seen.add(m.phase);
            for (const f of m.fails) fails.push(f);
        });
        w.on('error', (e) => finish('error', 'FAIL job: worker error: ' + String(e && e.stack)));
        w.on('exit', (code) => finish(code === 0 ? null : 'error',
            code === 0 ? undefined : 'FAIL job: worker exit ' + code));
    });
}

// --- helpers ------------------------------------------------------------------------------------------------

const MAX_PER_ROW = 4;
const U32 = 4294967296;
const CAP_HIT = Symbol('cap');

/** FAIL-row collector: at most MAX_PER_ROW detail rows per id, then a count. */
function collector() {
    const n = new Map();
    const fails = [];
    return {
        fails,
        add(id, detail) {
            const c = (n.get(id) || 0) + 1;
            n.set(id, c);
            if (c <= MAX_PER_ROW) fails.push('FAIL ' + id + ' ' + detail);
        },
        close() {
            for (const [id, c] of n) if (c > MAX_PER_ROW) fails.push('FAIL ' + id + ' ... ' + c + ' failures in all');
            return fails;
        },
    };
}

/** Coverage floor: a lane that did not reach what it claims to test is a FAIL (it throws). */
function floor(ok, what) {
    if (!ok) throw new Error('VACUOUS: ' + what);
}

/** null when the two visit lists are equal, else where they part. */
function diff(got, want) {
    const n = Math.max(got.length, want.length);
    for (let i = 0; i < n; i++) {
        if (got[i] !== want[i]) return 'visit ' + i + ' got ' + got[i] + ' want ' + want[i] + ' (' + got.length + ' / ' + want.length + ' visits)';
    }
    return null;
}

/** The successor loop, the reference walk. */
function loop(s, fn) {
    for (let k = s.min(); k !== undefined; k = s.successor(k)) fn(k, s);
}

/** walk(s, fn), stopped after cap visits so that a runaway walk of a mutant ends. Returns the visits. */
function visits(s, walk, fn, cap = 200000) {
    const out = [];
    try {
        walk(s, (k) => {
            out.push(k);
            if (out.length > cap) throw CAP_HIT;
            if (fn !== undefined) fn(k, out);
        });
    } catch (e) {
        if (e !== CAP_HIT) throw e;
    }
    return out;
}

const each = (s, fn) => s.forEach(fn);

/** Every own field (typed arrays by an FNV-1a of their bytes) and dump(). */
function snapshot(s) {
    const out = [];
    for (const key of Object.keys(s)) {
        const v = s[key];
        if (ArrayBuffer.isView(v)) {
            const b = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
            let h = 0x811c9dc5;
            for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 0x01000193);
            out.push(key + ':' + (h >>> 0));
        } else out.push(key + '=' + String(v));
    }
    return out.join(';') + JSON.stringify(s.dump());
}

const kindsOf = (s) => s.dump().chunks.map((c) => c.kind).join(',');

function setOf(RS, shape, keys) {
    const s = new RS(...shape);
    for (const x of keys) s.add(x);
    return s;
}

// --- lane R: read-only ----------------------------------------------------------------------------------------

const KINDS = ['single', 'small', 'array', 'bitmap', 'runs', 'smallRuns', 'full'];
const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));
// local keys (single adds) or half-open local ranges; single, bitmap, runs, smallRuns and full end at local key 65535
const PLAN_R = {
    single: { keys: [65535] },
    small: { keys: [0, 7, 9, 1000, 32768, 65534] },
    array: { keys: seq(100, (i) => i * 3) },
    bitmap: { keys: [...seq(4100, (i) => i * 2), 65535] },
    runs: { ranges: [...seq(40, (i) => [i * 1000, i * 1000 + 100]), [65436, 65536]] },
    smallRuns: { ranges: [[10, 40], [65500, 65536]] },
    full: { ranges: [[0, 65536]] },
};

function fillR(s, chunk, kind, model) {
    const b = chunk * 65536;
    for (const x of PLAN_R[kind].keys || []) { s.add(b + x); model.push(b + x); }
    for (const [lo, hi] of PLAN_R[kind].ranges || []) {
        s.addRange(b + lo, b + hi);
        for (let x = lo; x < hi; x++) model.push(b + x);
    }
}

function laneR(RS, F) {
    let sets = 0;
    let top = 0;
    const seen = new Set();
    const check = (label, paged, s, parts) => {
        const model = [];
        for (const [c, kind] of parts) fillR(s, c, kind, model);
        model.sort((a, b) => a - b);
        floor(s.paged === paged, label + ' layout');
        const want = parts.slice().sort((a, b) => a[0] - b[0]).map((p) => p[1]).join(',');
        floor(kindsOf(s) === want, label + ' kinds ' + kindsOf(s) + ' want ' + want);
        for (const [, kind] of parts) seen.add((paged ? 'paged ' : 'direct ') + kind);
        const before = snapshot(s);
        const got = [];
        let badArgs = 0;
        const r = s.forEach(function () {
            if (arguments.length !== 2 || arguments[1] !== s) badArgs++;
            got.push(arguments[0]);
            if (got.length > 200000) throw CAP_HIT;
            return false;
        });
        const d = diff(got, model);
        if (d !== null) F.add('R ' + label, d);
        if (badArgs !== 0) F.add('R ' + label, 'arguments: ' + badArgs + ' calls without (key, set)');
        if (r !== undefined) F.add('R ' + label, 'returned ' + String(r));
        if (snapshot(s) !== before) F.add('R ' + label, 'state changed by a read-only walk');
        if (model[model.length - 1] === U32 - 1) top++;
        sets++;
    };
    const DIRECT = [U32, 3, 3];
    for (const [shape, paged] of [[DIRECT, false], [[U32, 4, 4, 2, 1], true]]) {
        for (const kind of KINDS) for (const c of [0, 65535]) {
            check((paged ? 'paged ' : 'direct ') + kind + ' chunk ' + c, paged, new RS(...shape), [[c, kind]]);
        }
    }
    // one mixed set per layout; the paged one needs four pages of two chunks
    const mixed = [[0, 'small'], [1, 'array'], [2, 'bitmap'], [3, 'runs'], [4, 'smallRuns'], [65534, 'single'], [65535, 'full']];
    check('direct mixed', false, new RS(...DIRECT), mixed);
    check('paged mixed', true, new RS(U32, 4, 4, 4, 1), mixed);
    // the second bitmap sits in slab 0 and slab 1 still holds its old array: a walk past word 2047 reads that
    check('direct two-bitmaps', false, new RS(...DIRECT), [[0, 'bitmap'], [1, 'bitmap']]);
    floor(sets === 31, 'sets ' + sets);
    floor(seen.size === 14, 'layout x kind ' + seen.size);
    // chunk 65535: single, bitmap, runs, smallRuns, full in both layouts, and the two mixed sets
    floor(top === 12, 'walks ending at 4294967295: ' + top);
}

// --- lane T: typed rows ---------------------------------------------------------------------------------------

const FOUR = [10, 20, 30, 70000];
const fullButFour = () => {
    const a = [];
    for (let x = 0; x < 65536; x++) if (x !== 4) a.push(x);
    return a;
};

// [id, at key, write, expected visits, keys of the start set (default FOUR)]
const ROWS_T = [
    ['delete-ahead', 10, (s) => s.delete(20), [10, 30, 70000]],
    ['delete-current', 20, (s) => s.delete(20), [10, 20, 30, 70000]],
    ['add-ahead', 10, (s) => s.add(15), [10, 15, 20, 30, 70000]],
    ['add-new-chunk', 30, (s) => s.add(140000), [10, 20, 30, 70000, 140000]],
    ['add-below', 20, (s) => s.add(5), [10, 20, 30, 70000]],
    ['clear', 20, (s) => s.clear(), [10, 20]],
    ['clear-refill', 20, (s) => { s.clear(); s.add(9); s.add(25); }, [10, 20, 25]],
    ['addRange', 20, (s) => s.addRange(25, 29), [10, 20, 25, 26, 27, 28, 30, 70000]],
    ['runOptimize', 50, (s) => s.runOptimize(), seq(100, (i) => i), seq(100, (i) => i)],
    ['delete-in-full', 3, (s) => s.delete(4), fullButFour(), null],
    ['restart-at-top', 65534, (s) => s.delete(65530), [65530, 65534, 65535], [65530, 65534, 65535]],
    ['fill-chunk', 20, (s) => s.addRange(0, 65536), [10, 20, ...seq(65515, (i) => i + 21), 70000]],
    ['empty-chunk', 10, (s) => { s.delete(10); s.delete(20); s.delete(30); }, [10, 70000]],
];

function laneT(RS, F) {
    for (const [id, at, write, want, start] of ROWS_T) {
        const s = new RS(1048576, 4, 4);
        if (start === null) s.addRange(0, 65536);
        else for (const x of start || FOUR) s.add(x);
        if (id === 'runOptimize') floor(kindsOf(s) === 'array', id + ' start kind ' + kindsOf(s));
        if (id === 'delete-in-full') floor(kindsOf(s) === 'full', id + ' start kind ' + kindsOf(s));
        let fired = 0;
        const got = visits(s, each, (k) => {
            if (k !== at) return;
            fired++;
            write(s);
            if (id === 'runOptimize') floor(kindsOf(s) === 'smallRuns', id + ' kind after ' + kindsOf(s));
        });
        const d = diff(got, want);
        if (d !== null) F.add('T ' + id, d);
        else floor(fired === 1, id + ' wrote ' + fired + ' times');
        if (id === 'add-below' && s.has(5) !== true) F.add('T ' + id, 'has(5) false after the walk');
    }
    floor(ROWS_T.length === 13, 'rows');
}

// --- lanes W and P: verbatim from f0-proof.mjs -----------------------------------------------------------------

let s0 = 0x1234567;
const rnd = () => { s0 ^= s0 << 13; s0 ^= s0 >>> 17; s0 ^= s0 << 5; return s0 >>> 0; };
const SHAPES = [ // [U, maxS, maxL, maxPages, pageBits]
    [4 * 65536, 4, 4], [4294967296, 3, 3], [4294967296, 4, 4, 2, 1], [1 << 26, 0, 6], [1 << 26, 3, 4, 1, 2]];

function fill(s, c, kind) { // builds chunk c in the wanted kind; throws RangeError when a pool is empty
    const b = c * 65536;
    if (kind === 'single') s.add(b + rnd() % 65536);
    else if (kind === 'small') { for (let i = 0, n = 2 + rnd() % 8; i < n; i++) s.add(b + rnd() % 40); }
    else if (kind === 'array') { for (let i = 0, n = 66 + rnd() % 20; i < n; i++) s.add(b + i * (1 + rnd() % 3)); }
    else if (kind === 'bitmap') { for (let i = 0; i < 4097 + rnd() % 3; i++) s.add(b + i * 2); }
    else if (kind === 'runs') { for (let i = 0; i < 34; i++) s.addRange(b + i * 200, b + i * 200 + 100 + rnd() % 5); }
    else if (kind === 'smallRuns') { for (let i = 0, n = 1 + rnd() % 3; i < n; i++) s.addRange(b + i * 40, b + i * 40 + 20 + rnd() % 10); }
    else s.addRange(b, b + 65536);
}

function build(RS, sh, plan, seed) {
    const s = new RS(...sh);
    s0 = seed;
    for (const [c, kind] of plan) try { fill(s, c, kind); } catch (e) { if (!(e instanceof RangeError)) throw e; }
    return s;
}

function apply(s, ops) {
    for (const [o, a, b] of ops) {
        try {
            if (o === 0) s.add(a); else if (o === 1) s.delete(a); else if (o === 2) s.addRange(a, b); else if (o === 3) s.runOptimize(); else s.clear();
        } catch (e) { if (!(e instanceof RangeError)) throw e; }
    }
}

/** Scenarios [from, to); stops at the first FAIL. */
function laneW(RS, F, [from, to]) {
    let writes = 0;
    let moved = 0;
    let paged = 0;
    const hits = Object.fromEntries(KINDS.map((k) => [k, 0]));
    for (let sc = from; sc < to; sc++) {
        const sh = SHAPES[sc % SHAPES.length], C = Math.min(sh[0] / 65536, 65536);
        s0 = (0x9E3779B1 * (sc + 1)) | 1;
        const cs = [0, 1, 2, 3], plan = [];
        // cheap kinds most of the time; the big ones on a fixed share
        const heavy = sc % 16 === 0, start = rnd() % 4;
        for (let i = 0, n = 1 + rnd() % 3; i < n; i++) plan.push([cs[(start + i) % 4] % C, heavy ? KINDS[rnd() % 7] : KINDS[[0, 1, 1, 5, 5, 2, 4][rnd() % 7]]]);
        const seed = rnd() | 1, wseed = rnd() | 1;
        const A = build(RS, sh, plan, seed), B = build(RS, sh, plan, seed);
        for (const d of A.dump().chunks) hits[d.kind]++;
        if (A.paged) paged++;
        let w = wseed;
        const wr = () => { w ^= w << 13; w ^= w >>> 17; w ^= w << 5; return w >>> 0; };
        const script = (step, k) => { // writes near the current key and in neighbour chunks; deterministic in (wseed, step, k)
            w = (Math.imul(wseed, step + 1) ^ Math.imul(k | 0, 0x01000193)) | 1; wr(); wr();
            if (step > 400 || wr() % 3 !== 0) return [];
            const ops = [], c = Math.floor(k / 65536), lo = k % 65536;
            for (let i = 0, n = 1 + wr() % 6; i < n; i++) {
                const cc = wr() % 4 === 0 ? (wr() % 4) % C : c, near = Math.max(0, Math.min(65535, lo - 3 + wr() % 8)), x = cc * 65536 + (wr() % 4 === 0 ? wr() % 64 : near);
                const q = wr() % 32;
                if (q < 11) ops.push([0, x]); else if (q < 24) ops.push([1, wr() % 3 === 0 ? k : x]);
                else if (q < 27) ops.push([2, x, Math.min(sh[0], x + wr() % 30)]);
                else if (q < 29) ops.push([3]); else if (q === 29) { for (let z = 0; z < 70; z++) ops.push([wr() % 2, cc * 65536 + (wr() % 90)]); }
                else if (q === 30) { for (let z = cc * 65536, e = z + 48; z < e; z++) ops.push([1, z]); ops.push([0, cc * 65536 + wr() % 64]); }
                else if (wr() % 4 === 0) ops.push([4]);
            }
            return ops;
        };
        const wantV = [], CAP = 3000;
        let st = 0;
        for (let k = B.min(); k !== undefined && st < CAP; k = B.successor(k)) { wantV.push(k); const o = script(st++, k); if (o.length) writes++; apply(B, o); }
        const got = []; st = 0;
        try {
            A.forEach((k) => {
                got.push(k);
                if (st >= CAP || got.length > CAP) throw CAP_HIT;
                const kk = A._kind[A._mi(k >>> 16)]; // coverage only: did a write change the current chunk's kind
                const o = script(st++, k); apply(A, o);
                if (A._kind[A._mi(k >>> 16)] !== kk) moved++;
            });
        } catch (e) { if (e !== CAP_HIT) throw e; got.length = Math.min(got.length, CAP); }
        const d = diff(got, wantV);
        if (d !== null) {
            F.add('W scenario', sc + ' shape ' + sh + ': ' + d);
            return;
        }
    }
    const n = to - from;
    for (const k of KINDS) floor(hits[k] >= (n >= 2000 ? 5 : 1), 'kind ' + k + ' built ' + hits[k] + ' times');
    floor(paged >= (n / 5 | 0), 'paged scenarios ' + paged);
    floor(writes >= n, 'write steps ' + writes);
    floor(moved >= n / 20, 'kind changes ' + moved);
}

// One metadata page (2^2 rows). The callback empties chunk 0 and builds the same container in chunk 4, which then
// takes the same page, row and slot. Only a re-read of the chunk's row can see it.
function laneP(RS, F) {
    let directed = 0;
    const per = new Map();
    for (const kind of ['small', 'array', 'bitmap', 'runs', 'smallRuns', 'full']) for (const at of [0, 1, 5]) for (const how of ['clear', 'delete']) {
        if (how === 'delete' && kind === 'full') continue; // a delete turns a full chunk into runs: not the same container
        const run = (walk) => {
            const s = new RS(1 << 26, 3, 4, 1, 2);
            const fillAt = (c) => { s0 = 4242; fill(s, c, kind); };
            fillAt(0);
            floor(s.paged, 'not paged');
            const slot = s._slot[s._mi(0)], row = s._mi(0), k0 = s._kind[row];
            let st = 0;
            return visits(s, walk, () => {
                if (st++ !== at) return;
                if (how === 'clear') s.clear(); else for (let x = 0; x < 65536; x++) s.delete(x);
                fillAt(4);
                if (s._mi(4) === row && s._kind[row] === k0 && s._slot[row] === slot) {
                    directed++;
                    per.set(kind, (per.get(kind) || 0) + 1);
                }
            });
        };
        const want = run(loop);
        const got = run(each);
        const d = diff(got, want);
        if (d !== null) F.add('P ' + kind, 'at ' + at + ' ' + how + ': ' + d);
    }
    if (F.fails.length === 0) {
        floor(directed === 62, 'directed page hits ' + directed);
        floor(per.size === 6, 'kinds with a directed hit ' + per.size);
    }
}

// --- lane S: single-key chunks ----------------------------------------------------------------------------------

function laneS(RS, F) {
    // [id, shape, the one key, write at it, visits, paged]
    const rows = [
        // the key equals the small slot the chunk is promoted to
        ['promote', [4 * 65536, 4, 4], 0, (s) => s.add(5), '0,5', false],
        // the same row holds a SINGLE again, with another key
        ['replaced', [4 * 65536, 4, 4], 5, (s) => { s.delete(5); s.add(9); }, '5,9', false],
        // the old row now holds chunk 4 with the same low key; chunk 0 lives on in the other page
        ['two pages', [1 << 26, 3, 4, 2, 2], 7, (s) => {
            s.clear(); s.add(4 * 65536 + 7); s.add(9);
            floor(s._mi(0) !== s._mi(4), 'two pages: one row');
        }, '7,9,262151', true],
    ];
    for (const [id, shape, first, write, want, paged] of rows) {
        const s = setOf(RS, shape, [first]);
        floor(kindsOf(s) === 'single' && s.paged === paged, id + ' start ' + kindsOf(s));
        const got = visits(s, each, (k, out) => { if (out.length === 1) write(s); }, 100).join();
        if (got !== want) F.add('S ' + id, 'got ' + got + ' want ' + want);
    }
}

// --- lanes N, X, G --------------------------------------------------------------------------------------------

const FIVE = [1, 2, 3, 70000, 70001];
const ALL5 = '1,2,3,70000,70001';
const BIG = [1048576, 4, 4];

function nested(s, walk, del) {
    const inner = [];
    const outer = visits(s, walk, (k) => {
        inner.push(visits(s, walk, (j) => { if (del && k === 2 && j === 2) s.delete(3); }, 100).join());
    }, 100);
    return { outer: outer.join(), inner };
}

function laneN(RS, F) {
    const a = nested(setOf(RS, BIG, FIVE), each, false);
    if (a.outer !== ALL5) F.add('N read', 'outer ' + a.outer);
    if (a.inner.length !== 5 || a.inner.some((v) => v !== ALL5)) F.add('N read', 'inner ' + a.inner.join(' | '));
    const want = nested(setOf(RS, BIG, FIVE), loop, true);
    const got = nested(setOf(RS, BIG, FIVE), each, true);
    // by hand: 3 goes while the inner walk of outer key 2 stands on 2, so it is never seen again
    const less = '1,2,70000,70001';
    floor(want.outer === less && want.inner.join('|') === [ALL5, less, less, less].join('|'), 'the successor loops: ' + want.inner.join(' | '));
    if (got.outer !== want.outer) F.add('N delete', 'outer ' + got.outer + ' want ' + want.outer);
    if (got.inner.join('|') !== want.inner.join('|')) F.add('N delete', 'inner ' + got.inner.join('|') + ' want ' + want.inner.join('|'));
}

function laneX(RS, F) {
    const s = setOf(RS, BIG, FIVE);
    const before = snapshot(s);
    const sentinel = { sentinel: true };
    const seen = [];
    let caught;
    try {
        s.forEach((k) => {
            seen.push(k);
            if (seen.length === 3) throw sentinel;
        });
    } catch (e) {
        caught = e;
    }
    if (caught !== sentinel) F.add('X throw', 'caught ' + String(caught && caught.message || caught));
    if (seen.join() !== '1,2,3') F.add('X throw', 'visits ' + seen.join());
    if (snapshot(s) !== before) F.add('X state', 'changed by a walk that threw');
    const all = () => visits(s, each, undefined, 100).join();
    if (all() !== ALL5) F.add('X after', 'forEach ' + all());
    s.add(4);
    if (all() !== '1,2,3,4,70000,70001') F.add('X after', 'add ' + all());
    s.delete(2);
    if (all() !== '1,3,4,70000,70001') F.add('X after', 'delete ' + all());
}

function laneG(RS, F) {
    let spy = 0;
    const hit = () => { spy++; };
    // [id, the arguments, the type the message names]
    const rows = [
        ['none', [], 'undefined'], ['undefined', [undefined], 'undefined'], ['null', [null], 'null'],
        ['object', [{}], 'object'], ['array', [[]], 'object'], ['string', ['x'], 'string'], ['number', [5], 'number'],
        ['nan', [NaN], 'number'], ['boolean', [true], 'boolean'], ['symbol', [Symbol('s')], 'symbol'],
        ['bigint', [1n], 'bigint'], ['spies', [{ call: hit, apply: hit, bind: hit }], 'object'],
    ];
    let cases = 0;
    for (const [state, keys] of [['empty', []], ['full', [10, 70000]]]) {
        for (const [label, args, type] of rows) {
            const s = setOf(RS, BIG, keys);
            const before = snapshot(s);
            const id = 'G ' + label + '-' + state;
            const want = '[lite-loglogn] RoaringSet forEach expected a function; got ' + type;
            let err = null;
            try {
                s.forEach(...args);
            } catch (e) {
                err = e;
            }
            if (err === null) F.add(id, 'no throw');
            else if (!(err instanceof TypeError) || err.message !== want) F.add(id, 'threw ' + err.name + ': ' + err.message);
            if (snapshot(s) !== before) F.add(id, 'state changed');
            cases++;
        }
    }
    if (spy !== 0) F.add('G spies', 'call / apply / bind ran ' + spy + ' times');
    floor(cases === 24, 'cases ' + cases);
}

const RUN = { R: laneR, T: laneT, W: laneW, P: laneP, S: laneS, N: laneN, X: laneX, G: laneG };

if (!isMainThread && workerData !== null && typeof workerData === 'object' && workerData.roaringForEachJob === true) {
    const { src, lanes, wRange } = workerData;
    const mod = await import(src === null ? new URL('../LogLogN.js', import.meta.url).href : src);
    parentPort.postMessage({ phase: 'loaded', fails: [] });
    for (const lane of lanes) {
        const F = collector();
        try {
            RUN[lane](mod.RoaringSet, F, wRange);
        } catch (e) {
            F.add('threw ' + lane, String(e && e.stack || String(e)));
        }
        parentPort.postMessage({ phase: lane, fails: F.close() });
    }
    parentPort.postMessage({ phase: 'done', fails: [] });
}
