/**
 * @zakkster/lite-loglogn -- RoaringSet rank / select oracle worker (0.8.0 unit 1, PLAN-roaring-rank-select
 * A-1..A-6, A-11 of PLAN-bf84, A-12 of PLAN-xsz).
 * Not a test file: the npm glob `test/*.test.js` never matches it. Inert when merely imported
 * (LANES and startRankJob are exported for RoaringRank.test.js and the later mutant file); the lanes run only
 * inside a node:worker_threads Worker with workerData.roaringRankJob === true.
 *
 * workerData: { roaringRankJob: true, src (null = the shipped ../LogLogN.js, else a module URL: file: or a
 * data: URL of a mutated copy), lanes: string[] (names from LANES) }.
 * Posts { phase: 'loaded', fails: [] } once the module is imported, then ONE message per lane:
 * { phase: <lane>, fails: string[], stats }, then { phase: 'done' }. A wrong answer or a throw is a named FAIL
 * row ('FAIL <row id> <detail>'), never a rejection.
 *
 * Oracle: a sorted Float64Array of the inserted keys with its own lower bound (A-1). Key sets and expected
 * reads are typed literals from A-6; nothing expected is read back from the engine. Reads are counted by the
 * Meter of _roaring-count-worker.mjs (unedited). The three random-key shapes use their own literal seeds and
 * their reads come from a formula over dump() (_top words + live chunks, x2 when paged, + the in-chunk part).
 *
 * The argument at which each A-6 read count is pinned is the one the rung S0 run logged
 * (.handoff/research/roaring-r2/logs/s0-floor.log, "worst rank at / sel at").
 */

import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { Meter } from './_roaring-count-worker.mjs';

export const LANES = ['A-1', 'A-2', 'A-3', 'A-4', 'A-6', 'A-11', 'A-12'];

const WORKER_URL = new URL(import.meta.url);

/**
 * Runs the lanes in one Worker under a kill timer. Never rejects. Resolves
 * { fails: string[], stats: {lane: stats}, kill: null | 'row' | 'hang' | 'error' }.
 * kill is null only when the module loaded, every requested lane reported, and no FAIL row exists.
 * A hang, a worker error, a non-zero exit or a missing lane result adds its own FAIL row.
 */
export function startRankJob(src, lanes = LANES, ms = 120000) {
    return new Promise((resolve) => {
        const fails = [];
        const stats = {};
        const seen = new Set();
        let kill = null;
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
            kill = how !== null ? how : missing.length > 0 ? 'error' : fails.length > 0 ? 'row' : null;
            if (w !== null) w.terminate().catch(() => {});
            resolve({ fails, stats, kill });
        };
        try {
            w = new Worker(WORKER_URL, { workerData: { roaringRankJob: true, src, lanes: [...lanes] } });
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
            if (m.stats !== undefined) stats[m.phase] = m.stats;
        });
        w.on('error', (e) => finish('error', 'FAIL job: worker error: ' + String(e && e.stack)));
        w.on('exit', (code) => finish(code === 0 ? null : 'error',
            code === 0 ? undefined : 'FAIL job: worker exit ' + code));
    });
}

// --- helpers ------------------------------------------------------------------------------------------------

const U16 = 65536;
const U20 = 1048576;
const U32 = 4294967296;
const MAX_PER_ROW = 4;

const prng = (seed) => {
    let s = seed | 0;
    return () => {
        s ^= s << 13;
        s ^= s >>> 17;
        s ^= s << 5;
        return s >>> 0;
    };
};

const str = (v) => (typeof v === 'symbol' || typeof v === 'bigint' ? String(v) : Object.is(v, -0) ? '-0' : String(v));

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
        expect(id, shape, op, arg, got, want) {
            if (!Object.is(got, want)) this.add(id, 'shape=' + shape + ' ' + op + '(' + str(arg) + ') got ' + str(got) + ' want ' + str(want));
        },
        close() {
            for (const [id, c] of n) if (c > MAX_PER_ROW) fails.push('FAIL ' + id + ' ... ' + c + ' failures in all');
            return fails;
        },
    };
}

/** Number of elements of the sorted array strictly less than x. */
function lbRef(a, x) {
    let l = 0;
    let h = a.length;
    while (l < h) {
        const m = (l + h) >>> 1;
        if (a[m] < x) l = m + 1;
        else h = m;
    }
    return l;
}

const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));

// --- one-chunk shapes (A-6 key sets; also the seven kinds of A-1) ------------------------------------------

// keys: single adds; ranges: half-open addRange calls; opt: runOptimize() after. rank / sel: [argument, reads].
const ONE = [
    { name: 'SINGLE', kind: 'single', keys: () => [40000], rank: [0, 3], sel: [0, 4] },
    { name: 'small-64', kind: 'small', keys: () => seq(64, (i) => i * 1000 + 3), rank: [0, 11], sel: [0, 5] },
    { name: 'array-4096', kind: 'array', keys: () => seq(4096, (i) => i * 16 + 1), rank: [0, 13], sel: [0, 5] },
    { name: 'clump', kind: 'array', keys: () => seq(4096, (i) => (i < 2048 ? i : 30000 + 2 * i)), rank: [0, 17], sel: [0, 5] },
    { name: 'bitmap-32768', kind: 'bitmap', keys: () => seq(32768, (i) => i * 2 + 1), rank: [65535, 2051], sel: [32767, 2052] },
    { name: 'poles', kind: 'bitmap', keys: () => seq(4200, (i) => (i < 2100 ? i * 2 : 65535 - (i - 2100) * 2)), rank: [65535, 2051], sel: [4199, 2052] },
    { name: 'runs-2047', kind: 'runs', ranges: () => seq(2047, (i) => [i * 32, i * 32 + 9]), opt: true, rank: [65535, 2073], sel: [18422, 2053] },
    { name: 'smallruns-32', kind: 'smallRuns', ranges: () => seq(32, (i) => [i * 2000, i * 2000 + 900]), opt: true, rank: [65535, 46], sel: [28799, 38] },
    { name: 'FULL', kind: 'full', ranges: () => [[0, U16]], opt: true, rank: [0, 2], sel: [0, 3] },
];

/** Builds through the public API only; returns { s, sorted }. */
function build(RS, U, args, keys, ranges, opt) {
    const s = new RS(U, ...args);
    let total = keys.length;
    for (const [a, b] of ranges) total += b - a;
    const all = new Float64Array(total);
    let n = 0;
    for (const [a, b] of ranges) {
        s.addRange(a, b);
        for (let x = a; x < b; x++) all[n++] = x;
    }
    for (const x of keys) {
        s.add(x);
        all[n++] = x;
    }
    if (opt) s.runOptimize();
    all.sort();
    let m = 0;
    for (let i = 0; i < n; i++) if (m === 0 || all[m - 1] !== all[i]) all[m++] = all[i];
    return { s, sorted: all.slice(0, m) };
}

const buildOne = (RS, sh) => build(RS, U16, [], sh.keys ? sh.keys() : [], sh.ranges ? sh.ranges() : [], sh.opt === true);

const kindsOf = (s) => [...new Set(s.dump().chunks.map((c) => c.kind))].sort().join(',');

// --- A-1: exhaustive, one chunk of each kind ----------------------------------------------------------------

function laneA1(RS, F) {
    let checks = 0;
    for (const sh of ONE) {
        const id = 'A-1 ' + sh.name;
        try {
            const { s, sorted } = buildOne(RS, sh);
            if (kindsOf(s) !== sh.kind) F.add(id + ' kind', 'shape=' + sh.name + ' got ' + kindsOf(s) + ' want ' + sh.kind);
            if (s.size !== sorted.length) F.add(id + ' size', 'shape=' + sh.name + ' got ' + s.size + ' want ' + sorted.length);
            let below = 0;
            for (let x = 0; x <= U16; x++) {
                F.expect(id + ' rank', sh.name, 'rank', x, s.rank(x), below);
                if (below < sorted.length && sorted[below] === x) below++;
                checks++;
            }
            for (let k = 0; k < sorted.length; k++) {
                const x = sorted[k];
                F.expect(id + ' select', sh.name, 'select', k, s.select(k), x);
                F.expect(id + ' select(rank(x))', sh.name, 'select(rank(x))', x, s.select(s.rank(x)), x);
                F.expect(id + ' rank(select(k))', sh.name, 'rank(select(k))', k, s.rank(s.select(k)), k);
                checks += 3;
            }
        } catch (e) {
            F.add(id + ' threw', 'shape=' + sh.name + ': ' + String(e && e.message));
        }
    }
    return { checks };
}

// --- A-2: both layouts at U = 2^32, all seven kinds, then churn ---------------------------------------------

const A2_CHUNKS = [0, 1, 31, 32, 33, 255, 256, 257, 32767, 32768, 65535];
const A2_LOS = [0, 31, 32, 33, 63, 64, 65535];
const A2_NEAR = [2, 30, 34, 254, 258, 32766, 32769, 65534];
// at most one large slot per chunk: 8 churned chunks fit maxLarge = 8 (33 is single, 257 full, 65535 small)
const CHURN = [0, 1, 31, 32, 255, 256, 32767, 32768];
const LAYOUT_ARGS = { direct: [64, 8], paged: [64, 8, 16, 8] };
const ALL_KINDS = ['array', 'bitmap', 'full', 'runs', 'single', 'small', 'smallRuns'];

/** Per-chunk bit model: add / del / range, and the sorted Float64Array of its keys. */
function chunkModel() {
    const m = new Map();
    const get = (c) => {
        let e = m.get(c);
        if (e === undefined) { e = new Uint8Array(U16); m.set(c, e); }
        return e;
    };
    return {
        add(x) { get(x >>> 16)[x & 65535] = 1; },
        del(x) { const e = get(x >>> 16); const had = e[x & 65535] === 1; e[x & 65535] = 0; return had; },
        range(a, b) { for (let x = a; x < b; x++) this.add(x); },
        sorted() {
            const cs = [...m.keys()].sort((a, b) => a - b);
            let n = 0;
            for (const c of cs) { const e = m.get(c); for (let lo = 0; lo < U16; lo++) n += e[lo]; }
            const out = new Float64Array(n);
            let i = 0;
            for (const c of cs) {
                const e = m.get(c);
                for (let lo = 0; lo < U16; lo++) if (e[lo] === 1) out[i++] = c * U16 + lo;
            }
            return out;
        },
    };
}

function fillA2(s, model) {
    const add = (c, lo) => { s.add(c * U16 + lo); model.add(c * U16 + lo); };
    const range = (c, a, b) => { s.addRange(c * U16 + a, c * U16 + b); model.range(c * U16 + a, c * U16 + b); };
    const listed = (c) => { for (const lo of A2_LOS) add(c, lo); };
    listed(0);                                                   // small
    listed(1); for (let i = 0; i < 100; i++) add(1, i * 601 + 5); // array
    add(31, 31);                                                 // single
    listed(32); for (let i = 0; i < 6000; i++) add(32, i * 10 + 1); // bitmap
    add(33, 33);                                                 // single
    listed(255); for (let i = 1; i <= 100; i++) range(255, i * 600, i * 600 + 20); // runs
    listed(256); range(256, 1000, 2000);                         // small runs
    range(257, 0, U16);                                          // full
    listed(32767);                                               // small
    listed(32768); for (let i = 0; i < 100; i++) add(32768, i * 613 + 7); // array
    listed(65535);                                               // small
    s.runOptimize();
}

function checkA2(s, sorted, F, id, shape, qrand, nRand) {
    const size = sorted.length;
    F.expect(id + ' size', shape, 'size', 0, s.size, size);
    const xs = new Set([0, U32 - 1, U32]);
    for (const c of A2_CHUNKS.concat(A2_NEAR)) {
        for (const lo of A2_LOS) {
            for (let d = -1; d <= 1; d++) {
                const x = c * U16 + lo + d;
                if (x >= 0 && x <= U32) xs.add(x);
            }
        }
    }
    const ks = new Set([0, size - 1, size >>> 1]);
    let acc = 0;
    for (const c of A2_CHUNKS) {
        acc = lbRef(sorted, c * U16);
        for (let d = -1; d <= 1; d++) if (acc + d >= 0 && acc + d < size) ks.add(acc + d);
    }
    if (size > 0) {
        for (let i = 0; i < nRand; i++) {
            const k = qrand() % size;
            ks.add(k);
            xs.add(sorted[k]);
            xs.add(sorted[k] + 1);
            xs.add((CHURN[qrand() % CHURN.length] * U16 + (qrand() & 65535)));
            xs.add(qrand());
        }
    }
    let checks = 0;
    for (const x of xs) {
        F.expect(id + ' rank', shape, 'rank', x, s.rank(x), lbRef(sorted, x));
        checks++;
    }
    for (const k of ks) {
        if (k < 0 || k >= size) continue;
        const want = sorted[k];
        F.expect(id + ' select', shape, 'select', k, s.select(k), want);
        F.expect(id + ' rank(select(k))', shape, 'rank(select(k))', k, s.rank(s.select(k)), k);
        F.expect(id + ' select(rank(x))', shape, 'select(rank(x))', want, s.select(s.rank(want)), want);
        checks += 3;
    }
    F.expect(id + ' select(size)', shape, 'select', size, s.select(size), undefined);
    return checks;
}

function laneA2(RS, F) {
    const stats = {};
    for (const layout of ['direct', 'paged']) {
        const id = 'A-2 ' + layout;
        const st = { checks: 0, add: 0, delete: 0, deleted: 0, addRange: 0, runOptimize: 0, checkpoints: 0, kinds: [] };
        stats[layout] = st;
        try {
            const s = new RS(U32, ...LAYOUT_ARGS[layout]);
            const model = chunkModel();
            fillA2(s, model);
            if (s.paged !== (layout === 'paged')) F.add(id + ' paged', 'shape=' + layout + ' got ' + s.paged);
            const first = kindsOf(s);
            if (first !== ALL_KINDS.join(',')) F.add(id + ' kinds', 'shape=' + layout + ' got ' + first + ' want ' + ALL_KINDS.join(','));
            const seen = new Set(s.dump().chunks.map((c) => c.kind));
            const q = prng(layout === 'paged' ? 0x51C0DE1 : 0x2B7E151);
            let sorted = model.sorted();
            st.checks += checkA2(s, sorted, F, id + ' static', layout, q, 800);
            // independent streams: which op, and which key
            const opR = prng(0x1D872B41);
            const keyR = prng(0x6A09E667);
            const loOf = () => (keyR() % 10 < 3 ? A2_LOS[keyR() % A2_LOS.length] : keyR() & 65535);
            const keyOf = () => CHURN[keyR() % CHURN.length] * U16 + loOf();
            for (let i = 1; i <= 20000; i++) {
                const r = opR() % 100;
                if (r < 55) {
                    const x = keyOf();
                    s.add(x);
                    model.add(x);
                    st.add++;
                } else if (r < 85) {
                    let x = keyOf();
                    if (keyR() % 2 === 0 && sorted.length > 0) {
                        const y = sorted[keyR() % sorted.length];
                        if (CHURN.includes(Math.floor(y / U16))) x = y;
                    }
                    const had = model.del(x);
                    F.expect(id + ' delete', layout, 'delete', x, s.delete(x), had);
                    if (had) st.deleted++;
                    st.delete++;
                } else if (r < 95) {
                    const lo = keyOf();
                    const len = 1 + (keyR() % 100 === 0 ? keyR() % U16 : keyR() % 64);
                    const hi = Math.min(lo + len, (Math.floor(lo / U16) + 1) * U16);
                    s.addRange(lo, hi);
                    model.range(lo, hi);
                    st.addRange++;
                } else {
                    s.runOptimize();
                    st.runOptimize++;
                }
                if (i % 100 === 0) {
                    sorted = model.sorted();
                    for (const c of s.dump().chunks) seen.add(c.kind);
                    st.checks += checkA2(s, sorted, F, id + ' churn', layout + ' op=' + i, q, 40);
                    st.checkpoints++;
                }
            }
            st.kinds = [...seen].sort();
        } catch (e) {
            F.add(id + ' threw', 'shape=' + layout + ': ' + String(e && e.message));
        }
    }
    return stats;
}

// --- A-3: universes, empty and full -------------------------------------------------------------------------

const UNIVERSES = [1, 31, 33, 65535, 65536, 65537, 100003, U32];

function laneA3(RS, F) {
    let checks = 0;
    for (const U of UNIVERSES) {
        for (const full of [false, true]) {
            const shape = 'U=' + U + (full ? ' full' : ' empty');
            const id = 'A-3 ' + shape;
            try {
                const s = new RS(U);
                if (full) s.addRange(0, U);
                const size = full ? U : 0;
                F.expect(id + ' size', shape, 'size', 0, s.size, size);
                F.expect(id + ' rank(0)', shape, 'rank', 0, s.rank(0), 0);
                F.expect(id + ' rank(U-1)', shape, 'rank', U - 1, s.rank(U - 1), full ? U - 1 : 0);
                F.expect(id + ' rank(U)', shape, 'rank', U, s.rank(U), size);
                const rnd = prng(0x3C6EF372);
                const xs = [1, U >>> 1, 65535, 65536, 65537, 2097152, 1073741823, 1073741824, 2147483647, 2147483648];
                for (let i = 0; i < 200; i++) xs.push(rnd() % U);
                for (const x of xs) {
                    if (!(x >= 0 && x < U)) continue;
                    F.expect(id + ' rank', shape, 'rank', x, s.rank(x), full ? x : 0);
                    if (full) F.expect(id + ' select', shape, 'select', x, s.select(x), x);
                    checks++;
                }
                if (full) {
                    F.expect(id + ' select(U-1)', shape, 'select', U - 1, s.select(U - 1), U - 1);
                    F.expect(id + ' select(0)', shape, 'select', 0, s.select(0), 0);
                    F.expect(id + ' select(U)', shape, 'select', U, s.select(U), undefined);
                } else {
                    F.expect(id + ' select(0)', shape, 'select', 0, s.select(0), undefined);
                }
                checks += 4;
            } catch (e) {
                F.add(id + ' threw', 'shape=' + shape + ': ' + String(e && e.message));
            }
        }
    }
    return { checks };
}

// --- A-4: bad arguments (state hashed after each), -0 -------------------------------------------------------

function laneA4(RS, F) {
    let checks = 0;
    const bad = [
        ['undefined', undefined], ['null', null], ["'5'", '5'], ['true', true], ['5n', 5n], ['symbol', Symbol('k')],
        ['[]', []], ['throwing valueOf', { valueOf() { throw new Error('valueOf ran'); } }], ['NaN', NaN],
        ['+Infinity', Infinity], ['-Infinity', -Infinity], ['-1', -1], ['0.5', 0.5], ['2^53', 9007199254740992],
    ];
    const sets = [
        { name: 'U=1 {0}', U: 1, keys: [0] },
        { name: 'U=65536 empty', U: U16, keys: [] },
        { name: 'U=100003 3 keys', U: 100003, keys: [0, 7, 100002] },
        { name: 'U=2^32 3 keys', U: U32, keys: [0, 7, U32 - 1] },
    ];
    for (const d of sets) {
        const id = 'A-4 ' + d.name;
        try {
            const s = new RS(d.U);
            for (const x of d.keys) s.add(x);
            const size = d.keys.length;
            const meter = new Meter(s);
            const h0 = meter.hash();
            const list = [];
            for (const [label, v] of bad) list.push(['rank', label, v], ['select', label, v]);
            list.push(['rank', 'U+1', d.U + 1]);
            if (d.U < U32) list.push(['rank', '2^32', U32]);
            list.push(['select', 'size', size], ['select', 'size+1', size + 1]);
            for (const [op, label, v] of list) {
                checks++;
                try {
                    const got = s[op](v);
                    if (got !== undefined) F.add(id + ' ' + op + ' ' + label, 'shape=' + d.name + ' ' + op + '(' + label + ') got ' + str(got) + ' want undefined');
                } catch (e) {
                    F.add(id + ' ' + op + ' ' + label, 'shape=' + d.name + ' ' + op + '(' + label + ') threw ' + String(e && e.message) + ' want undefined');
                }
                if (meter.hash() !== h0) F.add(id + ' ' + op + ' ' + label + ' state', 'shape=' + d.name + ' ' + op + '(' + label + ') changed the set');
            }
            F.expect(id + ' rank(-0)', d.name, 'rank', -0, s.rank(-0), 0);
            F.expect(id + ' select(-0)', d.name, 'select', -0, s.select(-0), size > 0 ? 0 : undefined);
            checks += 2;
        } catch (e) {
            F.add(id + ' threw', 'shape=' + d.name + ': ' + String(e && e.message));
        }
    }
    return { checks };
}

// --- A-6 (exact reads) with A-5 (nothing written) -----------------------------------------------------------

/**
 * Counts the reads of rank / select at each argument under one Meter.run, checking every answer. A-5: the field
 * hash is equal before and after, 0 writes, 0 moves, no FAIL from the Meter (own-key shape, uncounted views).
 */
function countReads(s, F, shape, xs, ks, rankRef, selRef) {
    const meter = new Meter(s);
    const sum = (a) => { let t = 0; for (let i = 0; i < a.length; i++) t += a[i]; return t; };
    const before = meter.hash();
    const keys = Object.keys(s).join(',');
    const rank = new Map();
    const sel = new Map();
    const { err } = meter.run(() => {
        for (const x of xs) {
            const r0 = sum(meter.r);
            const got = s.rank(x);
            rank.set(x, sum(meter.r) - r0);
            F.expect('A-6 ' + shape + ' rank answer', shape, 'rank', x, got, rankRef(x));
        }
        for (const k of ks) {
            const r0 = sum(meter.r);
            const got = s.select(k);
            sel.set(k, sum(meter.r) - r0);
            F.expect('A-6 ' + shape + ' select answer', shape, 'select', k, got, selRef(k));
        }
    });
    const id = 'A-5 ' + shape;
    if (err !== null) F.add(id + ' threw', 'shape=' + shape + ': ' + String(err && err.message));
    const w = sum(meter.w);
    const m = sum(meter.m);
    if (w !== 0 || m !== 0) F.add(id + ' writes', 'shape=' + shape + ' got ' + w + ' writes, ' + m + ' moves, want 0');
    for (const b of meter.bad) F.add(id + ' meter', 'shape=' + shape + ' ' + b);
    if (meter.hash() !== before) F.add(id + ' hash', 'shape=' + shape + ' state changed by rank / select');
    if (Object.keys(s).join(',') !== keys) F.add(id + ' keys', 'shape=' + shape + ' got own keys ' + Object.keys(s).join(','));
    return { rank, sel };
}

function maxOf(map) {
    let w = -1;
    let at;
    for (const [a, v] of map) if (v > w) { w = v; at = a; }
    return { w, at };
}

/** Pins [argument, reads] at the argument and as the maximum over the list. */
function pin(F, shape, op, map, arg, reads) {
    const id = 'A-6 ' + shape + ' ' + op;
    if (map.get(arg) !== reads) F.add(id + ' reads', 'shape=' + shape + ' ' + op + '(' + arg + ') got ' + map.get(arg) + ' reads want ' + reads);
    const m = maxOf(map);
    if (m.w !== reads) F.add(id + ' max', 'shape=' + shape + ' ' + op + '(' + m.at + ') got max ' + m.w + ' reads want ' + reads);
}

// A-6 multi-chunk shapes: rank / sel = [argument, reads]; `alsoSel` pins a second argument below the maximum.
const MANY = [
    { name: '2^20 dense', U: U20, args: [], keys: () => [], ranges: () => seq(250000, (i) => [i * 4, i * 4 + 2]),
        rank: [1048575, 2066], sel: [491519, 2066], alsoSel: [491450, 2062] },
    { name: '2^32 clustered', U: U32, args: [], keys: () => [], ranges: () => seq(100, (i) => [i * 42000000 + 17, i * 42000000 + 10017]), opt: true,
        rank: [U32 - 1, 2164], sel: [999999, 2103] },
    { name: '65,536 SINGLE', U: U32, args: [], keys: () => seq(65536, (i) => i * 65536 + ((i * 40503) & 65535)), ranges: () => [],
        rank: [U32 - 1, 67585], sel: [65535, 67586] },
    { name: '65,024 SINGLE paged', U: U32, args: [64, 1, 254, 8], paged: true, keys: () => seq(65024, (i) => i * 65536 + ((i * 40503) & 65535)), ranges: () => [],
        rank: [U32 - 1, 132098], sel: [65023, 132082] },
];

const ceilLog2 = (n) => 32 - Math.clz32(n - 1);

// The three random-key shapes: own literal seeds.
const RANDOM = [
    { name: '2^20 1e3 random', U: U20, args: [], n: 1000, seed: 0x7F4A7C15 },
    { name: '2^32 1e3 random', U: U32, args: [], n: 1000, seed: 0x14057B7E },
    { name: '2^32 1e6 random', U: U32, args: [65535, 1024], n: 1000000, seed: 0x5851F42D },
];

/** Expected reads from dump(): _top words + live chunks (x2 paged) + the in-chunk part. */
function formula(s, sorted) {
    const chunks = s.dump().chunks;
    const ids = Float64Array.from(chunks, (e) => e.chunk);
    const cum = new Float64Array(chunks.length + 1);
    for (let i = 0; i < chunks.length; i++) cum[i + 1] = cum[i] + chunks[i].count;
    const mult = s.paged ? 2 : 1;
    return {
        kinds: new Set(chunks.map((e) => e.kind)),
        rank(x) {
            const c = Math.floor(x / U16);
            const i = lbRef(ids, c);
            const e = i < chunks.length && chunks[i].chunk === c ? chunks[i] : null;
            let inner = 1;                                                // absent chunk: _kind
            if (e !== null) {
                if (e.kind === 'single') inner = 2;                       // _kind _slot
                else if (e.kind === 'small') inner = 3 + ceilLog2(e.count) + 1; // _kind _slot _card + search
                else if (e.kind === 'array') {                            // _kind _slot _lLut x2 + bucket search
                    const bucket = (x % U16) >>> 11;
                    const w = lbRef(sorted, c * U16 + (bucket + 1) * 2048) - lbRef(sorted, c * U16 + bucket * 2048);
                    inner = 4 + (w === 0 ? 0 : ceilLog2(w) + 1);
                } else inner = NaN;
            }
            return (c >>> 5) + 1 + i * mult + (s.paged ? 1 : 0) + inner;
        },
        select(k) {
            let i = 0;
            while (cum[i + 1] <= k) i++;
            const e = chunks[i];
            const inner = e.kind === 'single' ? 2 : e.kind === 'small' || e.kind === 'array' ? 3 : NaN;
            return (e.chunk >>> 5) + 1 + (i + 1) * mult + inner;
        },
    };
}

function laneA6(RS, F) {
    const table = [];
    const note = (shape, r, s) => table.push(shape + ': rank ' + r.w + ' at ' + r.at + ', select ' + s.w + ' at ' + s.at);

    for (const sh of ONE) {
        try {
            const { s, sorted } = buildOne(RS, sh);
            if (kindsOf(s) !== sh.kind) F.add('A-6 ' + sh.name + ' kind', 'shape=' + sh.name + ' got ' + kindsOf(s) + ' want ' + sh.kind);
            const xs = new Set([0, 65535, sh.rank[0]]);
            for (let w = 0; w < U16; w += 32) xs.add(w).add(w + 1).add(w + 31);
            const ks = new Set([0, sorted.length - 1, sorted.length >>> 1, sh.sel[0]]);
            const step = Math.max(1, Math.floor(sorted.length / 2000));
            for (let k = 0; k < sorted.length; k += step) {
                ks.add(k);
                xs.add(sorted[k]);
                if (sorted[k] < U16 - 1) xs.add(sorted[k] + 1);
            }
            const c = countReads(s, F, sh.name, xs, ks, (x) => lbRef(sorted, x), (k) => sorted[k]);
            pin(F, sh.name, 'rank', c.rank, sh.rank[0], sh.rank[1]);
            pin(F, sh.name, 'select', c.sel, sh.sel[0], sh.sel[1]);
            note(sh.name, maxOf(c.rank), maxOf(c.sel));
        } catch (e) {
            F.add('A-6 ' + sh.name + ' threw', 'shape=' + sh.name + ': ' + String(e && e.message));
        }
    }

    for (const sh of MANY) {
        try {
            const { s, sorted } = build(RS, sh.U, sh.args, sh.keys(), sh.ranges(), sh.opt === true);
            if (s.paged !== (sh.paged === true)) F.add('A-6 ' + sh.name + ' paged', 'shape=' + sh.name + ' got ' + s.paged);
            const n = sorted.length;
            const xs = new Set([0, sh.U - 1, sh.rank[0], sorted[0], sorted[n - 1]]);
            const ks = new Set([0, n - 1, n >>> 1, (n >>> 1) - 1, sh.sel[0]]);
            if (sh.alsoSel) ks.add(sh.alsoSel[0]);
            const c = countReads(s, F, sh.name, xs, ks, (x) => lbRef(sorted, x), (k) => sorted[k]);
            pin(F, sh.name, 'rank', c.rank, sh.rank[0], sh.rank[1]);
            pin(F, sh.name, 'select', c.sel, sh.sel[0], sh.sel[1]);
            if (sh.alsoSel && c.sel.get(sh.alsoSel[0]) !== sh.alsoSel[1]) {
                F.add('A-6 ' + sh.name + ' select reads', 'shape=' + sh.name + ' select(' + sh.alsoSel[0] + ') got ' + c.sel.get(sh.alsoSel[0]) + ' reads want ' + sh.alsoSel[1]);
            }
            note(sh.name, maxOf(c.rank), maxOf(c.sel));
        } catch (e) {
            F.add('A-6 ' + sh.name + ' threw', 'shape=' + sh.name + ': ' + String(e && e.message));
        }
    }

    // FULL and all keys: the reference is the identity (no key array)
    try {
        const name = 'all keys';
        const s = new RS(U32);
        s.addRange(0, U32);
        const xs = new Set([0, U32 - 1]);
        const ks = new Set([0, 65535, 65536, 2147483648, U32 - 1]);
        const c = countReads(s, F, name, xs, ks, (x) => x, (k) => k);
        pin(F, name, 'rank', c.rank, U32 - 1, 67584);
        pin(F, name, 'select', c.sel, U32 - 1, 67585);
        note(name, maxOf(c.rank), maxOf(c.sel));
    } catch (e) {
        F.add('A-6 all keys threw', 'shape=all keys: ' + String(e && e.message));
    }

    for (const sh of RANDOM) {
        try {
            const rnd = prng(sh.seed);
            const keys = seq(sh.n, () => rnd() % sh.U);
            const { s, sorted } = build(RS, sh.U, sh.args, keys, [], false);
            const n = sorted.length;
            const want = formula(s, sorted);
            for (const k of want.kinds) if (k !== 'single' && k !== 'small' && k !== 'array') F.add('A-6 ' + sh.name + ' kind', 'shape=' + sh.name + ' got kind ' + k);
            const xs = new Set([0, sh.U - 1, sorted[0], sorted[n - 1]]);
            const ks = new Set([0, n - 1, n >>> 1]);
            const pick = sh.n > 1000 ? 3 : 24;
            for (let i = 0; i < pick; i++) {
                const k = rnd() % n;
                ks.add(k);
                xs.add(sorted[k]);
                xs.add(rnd() % sh.U);
            }
            const c = countReads(s, F, sh.name, xs, ks, (x) => lbRef(sorted, x), (k) => sorted[k]);
            for (const [x, got] of c.rank) if (got !== want.rank(x)) F.add('A-6 ' + sh.name + ' rank reads', 'shape=' + sh.name + ' rank(' + x + ') got ' + got + ' reads want ' + want.rank(x));
            for (const [k, got] of c.sel) if (got !== want.select(k)) F.add('A-6 ' + sh.name + ' select reads', 'shape=' + sh.name + ' select(' + k + ') got ' + got + ' reads want ' + want.select(k));
            note(sh.name, maxOf(c.rank), maxOf(c.sel));
        } catch (e) {
            F.add('A-6 ' + sh.name + ' threw', 'shape=' + sh.name + ': ' + String(e && e.message));
        }
    }
    return { shapes: table.length, table };
}

// --- A-11: rank / select after a throwing write, a page return and clear() ----------------------------------

const A11_LOS = [0, 7, 8, 65535];

/**
 * rank at x = c * 65536 + {0, 7, 8, 65535}, c 0..5 (x > U: undefined), select at every k and at size, against the
 * chunk model. FAIL rows '<id> rank', '<id> select', '<id> size'.
 */
function checkA11(s, model, U, F, id, shape) {
    const sorted = model.sorted();
    F.expect(id + ' size', shape, 'size', 0, s.size, sorted.length);
    let checks = 1;
    for (let c = 0; c <= 5; c++) {
        for (const lo of A11_LOS) {
            const x = c * U16 + lo;
            F.expect(id + ' rank', shape, 'rank', x, s.rank(x), x <= U ? lbRef(sorted, x) : undefined);
            checks++;
        }
    }
    for (let k = 0; k <= sorted.length; k++) {
        F.expect(id + ' select', shape, 'select', k, s.select(k), k < sorted.length ? sorted[k] : undefined);
        checks++;
    }
    return checks;
}

function laneA11(RS, F) {
    const st = { checks: 0, throws: 0, pageReturns: 0, clears: 0 };
    const C = U16;

    const setup = (U, args, keys) => {
        const s = new RS(U, ...args);
        const model = chunkModel();
        for (const x of keys) {
            s.add(x);
            model.add(x);
        }
        return { s, model };
    };
    /** fn must throw a RangeError and leave every byte, and every rank / select answer, as before. */
    const thrown = (s, model, U, shape, what, fn) => {
        const id = 'A-11 thrown add';
        const meter = new Meter(s);
        const h = meter.hash();
        let err = null;
        try { fn(); } catch (e) { err = e; }
        if (err instanceof RangeError) st.throws++;
        else F.add(id + ' throw', 'shape=' + shape + ' ' + what + ' got ' + (err === null ? 'no throw' : String(err)) + ' want RangeError');
        if (meter.hash() !== h) F.add(id + ' state', 'shape=' + shape + ' ' + what + ' changed the set');
        st.checks += checkA11(s, model, U, F, id, shape + ' ' + what);
    };
    const scenario = (name, fn) => {
        try { fn(); } catch (e) { F.add('A-11 threw', 'shape=' + name + ': ' + String(e && e.stack)); }
    };

    scenario('page pool 1', () => {
        const keys = [1, 2, C + 3, 3 * C + 65535];
        const { s, model } = setup(U32, [4, 1, 1, 2], keys);
        if (s.paged !== true) F.add('A-11 paged', 'shape=page pool 1 got ' + s.paged);
        st.checks += checkA11(s, model, U32, F, 'A-11 static', 'page pool 1');
        thrown(s, model, U32, 'page pool 1', 'add(4C)', () => s.add(4 * C));
        thrown(s, model, U32, 'page pool 1', 'addRange(3C, 8C+1)', () => s.addRange(3 * C, 8 * C + 1));
        const free = s._pTop;
        for (const x of keys) {
            F.expect('A-11 page return delete', 'page pool 1', 'delete', x, s.delete(x), true);
            model.del(x);
        }
        if (free === 0 && s._pTop === 1) st.pageReturns++;
        else F.add('A-11 page return pool', 'free pages ' + free + ' -> ' + s._pTop + ' want 0 -> 1');
        s.add(4 * C + 7);
        model.add(4 * C + 7);
        st.checks += checkA11(s, model, U32, F, 'A-11 page return', 'page pool 1 after add(4C+7)');
    });

    scenario('no small pool', () => {
        const { s, model } = setup(3 * C, [0, 1], [5, 7, C + 9]);
        thrown(s, model, 3 * C, 'no small pool', 'add(C+10)', () => s.add(C + 10));
    });

    scenario('one large slot', () => {
        const keys = seq(200, (i) => i * 3).concat(seq(64, (i) => C + i * 3));
        const { s, model } = setup(3 * C, [4, 1], keys);
        thrown(s, model, 3 * C, 'one large slot', 'add(C+1000)', () => s.add(C + 1000));
    });

    // chunks 0, 1, 4 (small, array, single), clear() twice, then chunks 2, 3, 5
    const first = [1, 9].concat(seq(100, (i) => C + i * 5), [4 * C + 7]);
    const second = [2 * C, 2 * C + 8].concat(seq(100, (i) => 3 * C + i * 7 + 1), [5 * C + 65535]);
    for (const [name, U, args, paged] of [['direct', 6 * C, [4, 2], false], ['paged', U32, [4, 2, 2, 2], true]]) {
        scenario('clear ' + name, () => {
            const { s, model } = setup(U, args, first);
            if (s.paged !== paged) F.add('A-11 paged', 'shape=clear ' + name + ' got ' + s.paged);
            st.checks += checkA11(s, model, U, F, 'A-11 static', 'clear ' + name);
            const empty = chunkModel();
            for (let i = 1; i <= 2; i++) {
                s.clear();
                st.clears++;
                st.checks += checkA11(s, empty, U, F, 'A-11 clear', name + ' after clear ' + i);
            }
            const again = chunkModel();
            for (const x of second) {
                s.add(x);
                again.add(x);
            }
            st.checks += checkA11(s, again, U, F, 'A-11 refill', name);
        });
    }
    return st;
}

// --- A-12 (BF-97): rank with `_lo` and / or `_u` deleted or NaN -----------------------------------------------

// top = the largest key the `_lo` half answers, min(U, 2^30) - 1: typed, not read from the set
const A12 = [
    { U: 100003, top: 100002, keys: [0, 7, 65536, 100002], xs: [0, 1, 7, 8, 65536, 65537, 100002, 100003, 100004] },
    { U: U32, top: 1073741823, keys: [0, 7, 1073741823, 1073741824, 2147483648, U32 - 1],
        xs: [0, 1, 7, 8, 1073741823, 1073741824, 1073741825, 2147483648, 2147483649, U32 - 1, U32, U32 + 1] },
];
const A12_BREAKS = [['deleted', (s, f) => { delete s[f]; }], ['NaN', (s, f) => { s[f] = NaN; }]];
function laneA12(RS, F) {
    let checks = 0;
    for (const d of A12) for (const fields of [['_lo'], ['_u'], ['_lo', '_u']]) for (const [how, brk] of A12_BREAKS) {
        const id = 'A-12 ' + (fields.length === 2 ? 'both' : fields[0]), shape = 'U=' + d.U + ' ' + how;
        try {
            const s = new RS(d.U);
            for (const x of d.keys) s.add(x);
            for (const f of fields) brk(s, f);
            const before = JSON.stringify(s.dump());
            for (const x of d.xs) {
                const answered = fields.length === 2 ? false : fields[0] === '_lo' ? x <= d.U : x <= d.top;
                F.expect(id + ' rank', shape, 'rank', x, s.rank(x), answered ? lbRef(d.keys, x) : undefined);
                checks++;
            }
            if (JSON.stringify(s.dump()) !== before) F.add(id + ' state', 'shape=' + shape + ' changed the set');
        } catch (e) { F.add(id + ' threw', 'shape=' + shape + ': ' + String(e && e.message)); }
    }
    return { checks };
}

const RUN = { 'A-1': laneA1, 'A-2': laneA2, 'A-3': laneA3, 'A-4': laneA4, 'A-6': laneA6, 'A-11': laneA11, 'A-12': laneA12 };

if (!isMainThread && workerData !== null && typeof workerData === 'object' && workerData.roaringRankJob === true) {
    const { src, lanes } = workerData;
    const mod = await import(src === null ? new URL('../LogLogN.js', import.meta.url).href : src);
    parentPort.postMessage({ phase: 'loaded', fails: [] });
    for (const lane of lanes) {
        const F = collector();
        let stats;
        try {
            stats = RUN[lane](mod.RoaringSet, F);
        } catch (e) {
            F.add(lane + ' threw', String(e && e.stack));
        }
        parentPort.postMessage({ phase: lane, fails: F.close(), stats });
    }
    parentPort.postMessage({ phase: 'done', fails: [] });
}
