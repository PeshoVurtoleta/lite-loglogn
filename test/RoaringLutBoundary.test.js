/**
 * @zakkster/lite-loglogn -- offset LUT (`_lLut`) boundary rows, Batch B qa (QA-B; PLAN-roaring-search C-7, C-10,
 * C-11, C-13, C-23). DETERMINISTIC tier: no timing assertion, fixed keys and seeds.
 *
 * Oracle (LEDGER Law 2): the expected LUT row of an array chunk is computed from the test's own JS Set model (a
 * bucket histogram of the model's keys, then a prefix sum), never from the engine's `_lutBuild`, `_lU16` or the
 * `checkLut` helper. Answers (has / successor / predecessor / delete's return / size) come from the same model,
 * sorted, with a JS binary search. T is fixed per build (5 for the module, 6 for its LUT_T = 6 text) and the row
 * length must equal 2^T + 1; a build without the `_lLut` column fails closed with `lut-row: _lLut absent`.
 *
 * Rows (each run at T = 5 on the module under test and at T = 6 on its `const LUT_T = 5;` -> 6 text, anchor count
 * exactly 1):
 *   R1 E1 at every bucket-edge pair (2^sh k - 1, 2^sh k), array n 2 -> 1 -> 0 -> re-entry on a reused, dirty slot.
 *   R2 W1 / W2 at every bucket edge 2^sh k and 2^sh k - 1, k = 0..2^T (ascending and descending), LUT after each op;
 *      duplicate add and absent delete leave the row unchanged.
 *   R3 array n = 4095 / 4096 (array max) / 4097 (bitmap) -> E3 delete demote at 2048 keys (_card = count - 1 < DEMOTE_BITMAP), twice through the _conv swap;
 *      W1 / W2 at the max over a stale slab tail.
 *   R4 E2 small -> array with every bucket's first and last key; W2 down to the demote edge (33 -> 32 -> small).
 *   R5 E4 run -> array straddling a bucket edge; E3 runOptimize bitmap -> array at exactly n = 4096; E5 from SINGLE,
 *      small and array (k0 = 2 -> k1 = 2), each range straddling a bucket edge.
 *   R6 integer matrix at U = 2^32 (direct and paged): keys 2^30, 2^31 - 1, 2^31, 2^32 - 1 inside array chunks;
 *      -1, 2^32, 2^32 + 1, 2^53 - 1, 2^53, NaN, Infinity, 1.5, null, undefined, '5' rejected with the LUT
 *      byte-identical; -0 is key 0; U = 200001 (partial last chunk).
 *   R7 clear() twice then reuse; delete-during-walk (successor cursor, a write behind the cursor each step).
 *   R8 adversarial (C-13 fail-closed): a corrupt LUT bucket (w < 0, and w = 0 over present keys) reads false for
 *      every lo of that bucket and never throws.
 *   R9 B-5 committed port (C-23 / B8): the LUT_T = 6 text replays all 321 checkpoints of test/vectors/roaring-g1.json
 *      (byteLength the only skipped field); control: the M2 text (E3 build skipped) must diverge.
 *
 * LOGLOGN_LUT_MODULE=<path> points every row at another build (scratch mutants; the frozen Batch A build, which has
 * no `_lLut` and must fail closed).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { allRows, runRow, firstDiff, ROW_MI } from './helpers/roaringStream.mjs';

const ENV = process.env.LOGLOGN_LUT_MODULE;
const SRC = readFileSync(ENV ? ENV : new URL('../LogLogN.js', import.meta.url), 'utf8');
const MOD_URL = ENV ? pathToFileURL(ENV).href : new URL('../LogLogN.js', import.meta.url).href;
const dataUrl = (src) => 'data:text/javascript;base64,' + Buffer.from(src, 'utf8').toString('base64');
const count = (s, a) => s.split(a).length - 1;

function mutate(src, from, to, id) {
    const n = count(src, from);
    assert.equal(n, 1, id + ': anchor count must be exactly 1 (got ' + n + ')');
    return src.replace(from, () => to);
}

const BUILDS = [
    ['T5', 5, async () => (await import(MOD_URL)).RoaringSet],
    ['T6', 6, async () => (await import(dataUrl(mutate(SRC, 'const LUT_T = 5;', 'const LUT_T = 6;', 'T6')))).RoaringSet],
];

// ---- context + independent oracle ----------------------------------------------------------------------------------
function ctx(RS, T, U, ...args) {
    const rs = new RS(U, ...args);
    const x = { rs, T, U, sh: 16 - T, N: 1 << T, model: new Set() };
    x.kind = (c) => rs._kind[rs._mi(c)];
    x.kindSpec = (c) => { const n = x.keys(c).length; return n >= 2 ? 2 : n === 1 ? 7 : 0; };   // maxSmall 0 only: array / SINGLE / empty
    x.A = (k) => { rs.add(k); x.model.add(k); };
    x.D = (k, tag) => {
        const want = x.model.has(k);
        assert.equal(rs.delete(k), want, (tag || 'delete') + ': delete(' + k + ') return');
        x.model.delete(k);
    };
    x.R = (a, b) => { rs.addRange(a, b); for (let y = a; y < b; y++) x.model.add(y); };
    x.keys = (c) => [...x.model].filter((k) => Math.floor(k / 65536) === c).sort((p, q) => p - q);
    /** Bucket edges of the chunk: lo = 2^sh k - 1, 2^sh k, 2^sh k + 1 for k = 0..2^T, inside [0, 65535] and U. */
    x.edges = (c) => {
        const o = [];
        for (let k = 0; k <= x.N; k++) {
            for (const d of [-1, 0, 1]) {
                const lo = (k << x.sh) + d;
                if (lo >= 0 && lo <= 65535 && c * 65536 + lo < U) o.push(c * 65536 + lo);
            }
        }
        return o;
    };
    return x;
}

/** SPEC row: entry u = number of model keys of chunk c whose bucket (lo >>> (16 - T)) is < u (histogram + prefix). */
function specRow(x, c) {
    const cnt = new Array(x.N).fill(0);
    for (const k of x.model) if (Math.floor(k / 65536) === c) cnt[(k % 65536) >>> x.sh]++;
    const e = [0];
    for (let u = 1; u <= x.N; u++) e.push(e[u - 1] + cnt[u - 1]);
    return e;
}

function engineRow(x, c, tag) {
    const rs = x.rs, lut = rs._lLut;
    if (!(lut instanceof Uint16Array)) assert.fail(tag + ': lut-row: _lLut absent or not a Uint16Array (fail closed)');
    const S = x.N + 1;
    assert.equal(lut.length, S * (rs._maxL + 1), tag + ': lut-row: _lLut length must be (maxL + 1) x (2^' + x.T + ' + 1)');
    const m = rs._mi(c);
    assert.equal(rs._kind[m], 2, tag + ': chunk ' + c + ' must be an array (kind 2)');
    const s = rs._slot[m];
    return Array.from(lut.subarray(s * S, s * S + S));
}

function sortedModel(x) { return [...x.model].sort((p, q) => p - q); }
function succ(all, q) { let l = 0, h = all.length; while (l < h) { const m = (l + h) >>> 1; if (all[m] <= q) l = m + 1; else h = m; } return all[l]; }
function pred(all, q) { let l = 0, h = all.length; while (l < h) { const m = (l + h) >>> 1; if (all[m] < q) l = m + 1; else h = m; } return l > 0 ? all[l - 1] : undefined; }

/** has / successor / predecessor at chunk c's bucket edges and at its keys +- 1 (strided above 600 keys), plus size. */
function answers(x, c, tag) {
    const all = sortedModel(x), rs = x.rs;
    const probes = x.edges(c);
    const ks = x.keys(c), st = ks.length > 600 ? 13 : 1;
    for (let i = 0; i < ks.length; i += st) probes.push(ks[i] - 1, ks[i], ks[i] + 1);
    for (const q of probes) {
        if (q < 0 || q >= x.U) continue;
        assert.equal(rs.has(q), x.model.has(q), tag + ': has(' + q + ')');
        assert.equal(rs.successor(q), succ(all, q), tag + ': successor(' + q + ')');
        assert.equal(rs.predecessor(q), pred(all, q), tag + ': predecessor(' + q + ')');
    }
    assert.equal(rs.size, x.model.size, tag + ': size');
}

/** Kind of chunk c must be `want`; an array also gets the SPEC row and the card. Then the answers. */
function check(x, c, tag, want = 2) {
    assert.equal(x.kind(c), want, tag + ': chunk ' + c + ' kind');
    if (want === 2) {
        assert.deepEqual(engineRow(x, c, tag), specRow(x, c), tag + ': LUT row of chunk ' + c + ' (T ' + x.T + ')');
        assert.equal(x.rs._card[x.rs._mi(c)] + 1, x.keys(c).length, tag + ': card');
    }
    answers(x, c, tag);
}

/** Leaves stale, differing LUT rows in freed large slots: two arrays in chunk c, each emptied. */
function dirty(x, c) {
    for (let i = 0; i < 300; i++) x.A(c * 65536 + 50000 + i * 17);
    for (const k of x.keys(c)) x.D(k, 'dirty1');
    for (let i = 0; i < 200; i++) x.A(c * 65536 + 3 + i * 7);
    for (const k of x.keys(c)) x.D(k, 'dirty2');
}

// ---- rows ------------------------------------------------------------------------------------------------------------
const ROWS = [
    ['R1 E1 at every bucket-edge pair; array n 2 -> 1 -> 0 -> re-entry on a reused dirty slot', (RS, T) => {
        const x = ctx(RS, T, 1 << 18, 0, 2);
        dirty(x, 1);
        for (let k = 1; k <= x.N; k++) {
            const e = k << x.sh, a = e - 1, b = e === 65536 ? 0 : e;   // k = 2^T pairs the top key with key 0
            x.A(a);
            check(x, 0, 'R1 k' + k + ' n1', 7);
            x.A(b);
            check(x, 0, 'R1 k' + k + ' E1 n2');
            x.D(a, 'R1');
            check(x, 0, 'R1 k' + k + ' n1 after delete', 7);
            x.D(b, 'R1');
            check(x, 0, 'R1 k' + k + ' n0', 0);
            x.D(b, 'R1 dup');                                        // duplicate delete on an empty chunk
        }
        x.A(65535); x.A(0);
        check(x, 0, 'R1 re-entry 0 / 65535');
    }],
    ['R2 W1 / W2 at every bucket edge 2^sh k and 2^sh k - 1, k = 0..2^T, both orders; dup add / absent delete', (RS, T) => {
        const x = ctx(RS, T, 1 << 18, 0, 3);
        dirty(x, 2);
        const C = 2, B = C * 65536;
        x.A(B + 1000); x.A(B + 1001);
        check(x, C, 'R2 seed E1');
        const E = [];
        for (let k = 0; k <= x.N; k++) for (const d of [-1, 0]) { const lo = (k << x.sh) + d; if (lo >= 0 && lo <= 65535 && lo !== 1000 && lo !== 1001) E.push(B + lo); }
        for (const [pass, order] of [['asc', E], ['desc', [...E].reverse()]]) {
            for (const k of order) {
                x.A(k);
                assert.deepEqual(engineRow(x, C, 'R2'), specRow(x, C), 'R2 ' + pass + ' W1 add(' + k + ') LUT row');
            }
            check(x, C, 'R2 ' + pass + ' after W1');
            const before = engineRow(x, C, 'R2');
            for (const k of order) x.A(k);                            // duplicate adds: no-op
            assert.deepEqual(engineRow(x, C, 'R2'), before, 'R2 ' + pass + ' duplicate add changed the row');
            const back = [...order].reverse();
            for (const k of back) {
                x.D(k, 'R2 ' + pass + ' W2');
                assert.deepEqual(engineRow(x, C, 'R2'), specRow(x, C), 'R2 ' + pass + ' W2 delete(' + k + ') LUT row');
                if ((k & 7) === 0) answers(x, C, 'R2 ' + pass + ' W2 delete(' + k + ')');
            }
            check(x, C, 'R2 ' + pass + ' after W2');
            const kept = engineRow(x, C, 'R2');
            for (const k of back) x.D(k, 'R2 absent');                // absent deletes (empty buckets, stale tail)
            assert.deepEqual(engineRow(x, C, 'R2'), kept, 'R2 ' + pass + ' absent delete changed the row');
        }
    }],
    ['R3 array n = 4095 / 4096 (max) / 4097 (bitmap) -> E3 delete demote, twice through the _conv swap', (RS, T) => {
        const x = ctx(RS, T, 1 << 18, 0, 3);
        dirty(x, 0);
        for (let i = 0; i < 300; i++) x.A(65536 + 7 + i * 211);       // chunk 1 holds another array slot
        check(x, 1, 'R3 chunk1');
        for (let rep = 0; rep < 2; rep++) {
            const off = rep * 5;                                       // keys 16 i + off: every bucket, 128 / 64 each
            for (let i = 0; i < 4095; i++) x.A(16 * i + off);
            check(x, 0, 'R3 rep' + rep + ' n4095');
            x.A(65535);
            check(x, 0, 'R3 rep' + rep + ' n4096 (array max, W1 at the top edge)');
            x.D(65535, 'R3');
            check(x, 0, 'R3 rep' + rep + ' n4095 again (W2 at the top edge)');
            x.D(off, 'R3');
            check(x, 0, 'R3 rep' + rep + ' n4094 (W2 at the bottom edge)');
            x.A(off); x.A(65535);
            check(x, 0, 'R3 rep' + rep + ' n4096 again');
            x.A(2048 + 1);                                             // 4097th key: promote
            check(x, 0, 'R3 rep' + rep + ' n4097 bitmap', 3);
            for (const k of x.keys(0)) { if (x.kind(0) !== 3) break; x.D(k, 'R3 demote'); }
            check(x, 0, 'R3 rep' + rep + ' E3 delete demote');
            assert.equal(x.keys(0).length, 2048, 'R3 demote when the bitmap reaches 2048 keys (_card = count - 1 < DEMOTE_BITMAP)');
            for (const k of x.keys(0).slice(0, 9)) x.D(k, 'R3 post');
            check(x, 0, 'R3 rep' + rep + ' W2 after E3');
            for (const k of x.keys(0)) x.D(k, 'R3 drain');
            check(x, 0, 'R3 rep' + rep + ' drained', 0);
        }
        check(x, 1, 'R3 chunk1 untouched');
    }],
    ['R4 E2 small -> array with every bucket first / last key; W2 to the demote edge 33 -> 32 -> small', (RS, T) => {
        const x = ctx(RS, T, 1 << 18, 2, 2);
        for (let rep = 0; rep < 2; rep++) {
            const C = 1 + rep, B = C * 65536;
            for (let k = 0; k < 32; k++) { x.A(B + (k << x.sh)); x.A(B + (k << x.sh) + (1 << x.sh) - 1); }
            check(x, C, 'R4 rep' + rep + ' small n64', 1);
            x.A(B + (16 << x.sh) + 1);
            check(x, C, 'R4 rep' + rep + ' E2 n65');
            const ks = x.keys(C);
            for (let i = 0; i < 32; i++) {
                x.D(ks[rep ? ks.length - 1 - i : i], 'R4 W2');
                check(x, C, 'R4 rep' + rep + ' W2 n' + (64 - i));
            }
            x.D(x.keys(C)[5], 'R4 demote');
            check(x, C, 'R4 rep' + rep + ' demoted to small n32', 1);
            for (const k of ks) x.A(k);
            check(x, C, 'R4 rep' + rep + ' E2 again on a reused slot');
        }
    }],
    ['R5 E4 run -> array, E3 runOptimize at n = 4096, E5 from SINGLE / small / array, each across a bucket edge', (RS, T) => {
        const x = ctx(RS, T, 1 << 18, 2, 3);
        dirty(x, 3);
        const e = 1 << x.sh;
        // E4: a run straddling edge 2^sh (and 2 x 2^sh at T 6), fragmented to isolated keys, runOptimize -> array
        x.R(65536 + e - 8, 65536 + e - 8 + 1000);
        x.rs.runOptimize();
        assert.ok(x.kind(1) === 4 || x.kind(1) === 5, 'R5 E4 setup: chunk 1 is a run container (kind ' + x.kind(1) + ')');
        for (let i = 1; i < 1000; i += 2) x.D(65536 + e - 8 + i, 'R5 frag');
        x.rs.runOptimize();
        check(x, 1, 'R5 E4 run -> array');
        // E3 by runOptimize at exactly the array max: 4097 isolated keys (bitmap), delete one, runOptimize -> 4096
        for (let i = 0; i < 4097; i++) x.A(2 * 65536 + 2 * i + 1);
        check(x, 2, 'R5 E3o bitmap n4097', 3);
        x.D(2 * 65536 + 1, 'R5 E3o');
        x.rs.runOptimize();
        check(x, 2, 'R5 E3 runOptimize -> array n4096');
        for (const k of x.keys(2)) x.D(k, 'R5 drain2');
        // E5 from small: 60 isolated keys + a 10-key range across edge 3 x 2^sh -> 70 keys, array cheaper than runs
        for (let i = 0; i < 60; i++) x.A(3 * 65536 + 100 + 7 * i);
        check(x, 3, 'R5 E5 pre small', 1);
        x.R(3 * 65536 + 3 * e - 5, 3 * 65536 + 3 * e + 5);
        check(x, 3, 'R5 E5 small + range -> array');
        // E5 from SINGLE and k0 = 2 -> k1 = 2 (maxSmall 0), each range across a bucket edge
        const y = ctx(RS, T, 1 << 18, 0, 3);
        dirty(y, 2);
        y.A(65536 + 5 * e - 1);
        check(y, 1, 'R5 E5 pre single', 7);
        y.R(65536 + 5 * e + 1, 65536 + 5 * e + 3);
        check(y, 1, 'R5 E5 SINGLE + range -> array');
        y.R(65536 + 9 * e - 1, 65536 + 9 * e + 1);
        check(y, 1, 'R5 E5 array + range -> array (k0 = 2 -> k1 = 2)');
    }],
    ['R6 integer matrix at U = 2^32 (direct, paged), rejected inputs leave the LUT byte-identical, -0, U = 200001', (RS, T) => {
        for (const args of [[0, 8], [0, 8, 6, 8]]) {
            const x = ctx(RS, T, 2 ** 32, ...args);
            const tag = 'R6 ' + (args.length > 2 ? 'paged' : 'direct');
            if (args.length > 2) assert.equal(x.rs.paged, true, tag + ': layout');
            const keys = [2 ** 30, 2 ** 31 - 1, 2 ** 31, 2 ** 32 - 1];
            for (const K of keys) {
                const lo = K % 65536;
                const nb = lo === 0 ? [K, K + 1, K + (1 << x.sh) - 1, K + (1 << x.sh)] : [K, K - 1, K - (1 << x.sh) + 1, K - (1 << x.sh)];
                for (const k of nb) x.A(k);
            }
            for (const K of keys) check(x, Math.floor(K / 65536), tag + ' chunk of ' + K);
            const snap = Array.from(x.rs._lLut), size = x.rs.size;
            for (const bad of [-1, 2 ** 32, 2 ** 32 + 1, 2 ** 53 - 1, 2 ** 53, NaN, Infinity, -Infinity, 1.5, null, undefined, '5']) {
                assert.equal(x.rs.has(bad), false, tag + ': has(' + String(bad) + ')');
                assert.equal(x.rs.delete(bad), false, tag + ': delete(' + String(bad) + ')');
                assert.throws(() => x.rs.add(bad), RangeError, tag + ': add(' + String(bad) + ')');
            }
            assert.deepEqual(Array.from(x.rs._lLut), snap, tag + ': rejected inputs changed _lLut');
            assert.equal(x.rs.size, size, tag + ': rejected inputs changed size');
            assert.equal(x.rs.has(-0), false, tag + ': has(-0) before key 0');
            x.A(1); x.rs.add(-0); x.model.add(0);
            check(x, 0, tag + ' -0 is key 0');
            assert.equal(x.rs.has(-0), true, tag + ': has(-0)');
            assert.equal(x.rs.delete(-0), true, tag + ' delete(-0)'); x.model.delete(0);
            check(x, 0, tag + ' after delete 0', 7);
        }
        const y = ctx(RS, T, 200001, 0, 2);
        const B = 3 * 65536;                                           // last chunk: lo 0..3392
        for (const k of y.edges(3)) y.A(k);
        y.A(200000);
        check(y, 3, 'R6 U = 200001 partial last chunk');
        assert.equal(y.rs.has(200001), false, 'R6 has(U)');
        assert.throws(() => y.rs.add(200001), RangeError, 'R6 add(U)');
        y.D(B + 2047, 'R6 partial'); y.D(200000, 'R6 partial');
        check(y, 3, 'R6 U = 200001 after W2');
    }],
    ['R7 clear() twice then reuse; delete during a successor walk with a write behind the cursor', (RS, T) => {
        const x = ctx(RS, T, 1 << 18, 0, 3);
        for (const k of x.edges(0)) x.A(k);
        for (let i = 0; i < 400; i++) x.A(65536 + i * 97);
        check(x, 0, 'R7 pre clear');
        x.rs.clear(); x.rs.clear(); x.model.clear();
        assert.equal(x.rs.size, 0, 'R7 size after clear x2');
        for (const k of x.edges(0)) assert.equal(x.rs.has(k), false, 'R7 has(' + k + ') after clear');
        for (const k of x.edges(0)) x.A(k);
        check(x, 0, 'R7 refill after clear');
        let q = x.rs.has(0) ? 0 : x.rs.successor(0), n = 0;
        while (q !== undefined && q < 65536) {
            const next = x.rs.successor(q);
            x.D(q, 'R7 walk');
            if (q > 0 && !x.model.has(q - 1) && (q & 1)) x.A(q - 1);   // a write behind the cursor
            if (++n % 16 === 0) check(x, 0, 'R7 walk step ' + n, x.kindSpec(0));
            q = next;
        }
        check(x, 0, 'R7 after walk', x.kindSpec(0));
        assert.ok(n >= x.edges(0).length - 2, 'R7 walked ' + n + ' keys');
    }],
    ['R8 adversarial C-13: a corrupt bucket (w < 0, and w = 0 over present keys) reads false, never throws', (RS, T) => {
        const x = ctx(RS, T, 1 << 18, 0, 2);
        for (let i = 0; i < 600; i++) x.A(i * 109);
        check(x, 0, 'R8 pre');
        const rs = x.rs, s = rs._slot[rs._mi(0)], S = x.N + 1, lut = rs._lLut, u = 7, q = s * S + u;
        const keep = lut[q + 1];
        assert.ok(keep - lut[q] >= 2, 'R8 setup: bucket 7 holds >= 2 keys');
        lut[q + 1] = lut[q] - 1;                                       // w = -1
        for (let lo = u << x.sh; lo < (u + 1) << x.sh; lo++) assert.equal(rs.has(lo), false, 'R8 w < 0: has(' + lo + ')');
        lut[q + 1] = lut[q];                                           // w = 0 over present keys
        for (let lo = u << x.sh; lo < (u + 1) << x.sh; lo++) assert.equal(rs.has(lo), false, 'R8 w = 0: has(' + lo + ')');
        lut[q + 1] = keep;
        check(x, 0, 'R8 restored');
    }],
];

for (const [bn, T, load] of BUILDS) {
    for (const [name, fn] of ROWS) {
        test(bn + ' ' + name, async () => { fn(await load(), T); });
    }
}

// ---- R9: B-5 committed port (T = 6 vector replay; M2 control) --------------------------------------------------------
const VEC = JSON.parse(readFileSync(new URL('./vectors/roaring-g1.json', import.meta.url), 'utf8'));

function replay(Cls, stopAtFirst = false) {
    let cps = 0, first = null;
    for (const d of allRows()) {
        const want = VEC.rows.find((r) => r.name === d.name);
        assert.ok(want !== undefined, d.name + ' missing in roaring-g1.json');
        const { row, fault } = runRow(d, Cls, ROW_MI);
        if (fault !== null) { if (first === null) first = d.name + ': fault ' + String(fault).slice(0, 120); if (stopAtFirst) break; continue; }
        row.byteLength = want.byteLength;                              // the ONLY skipped field (the LUT term)
        const df = firstDiff(row, want);
        if (df !== null && first === null) first = (df.cp || d.name) + ' field ' + df.field;
        if (stopAtFirst && first !== null) break;
        cps += Math.min(row.checkpoints.length, want.checkpoints.length);
    }
    return { cps, first };
}

test('R9 B-5 port: the LUT_T = 6 text replays all 321 checkpoints of roaring-g1.json (byteLength skipped)', async () => {
    const src = mutate(SRC, 'const LUT_T = 5;', 'const LUT_T = 6;', 'T6');
    const Cls = (await import(dataUrl(src))).RoaringSet;
    assert.equal(new Cls(1 << 18, 0, 3)._lLut.length, 4 * 65, 'T = 6 rows');
    const r = replay(Cls);
    assert.equal(r.first, null, 'T = 6 first divergence: ' + r.first);
    assert.equal(r.cps, 321, 'checkpoints replayed');
});

test('R9 control: the M2 text (E3 _demoteBitmapToArray build skipped) diverges from roaring-g1.json', async () => {
    const src = mutate(SRC, '        this._lutBuild(dst, out);\n        this._slot[m] = dst;', '        this._slot[m] = dst;', 'M2');
    const r = replay((await import(dataUrl(src))).RoaringSet, true);
    assert.notEqual(r.first, null, 'M2 replayed every checkpoint unchanged: the replay has no teeth');
});
