/**
 * @zakkster/lite-loglogn -- RoaringSet#runOptimize() bitmap -> runs edge walk (KN1, PLAN-kn1 task 2, ASSERTIONS 1).
 * Written from the plan's text, not from the engine.
 *
 * Oracle: a linear scan of a 65,536-entry membership array that yields the maximal runs. Every fixed row also
 * carries a hand-derived literal run list; the oracle is checked against the literal, so the oracle is tested too.
 * Compared per chunk: _runs + 1 FIRST, then kind, the raw (start, length - 1) pairs, and size.
 *
 * Layout read (frozen 188941d / f3b4d595): kind 4 runs = 4096-Uint16 slot of _lU16,
 * kind 5 smallRuns = 64-Uint16 slot of _sData.
 *
 * The rows are a parity pin (the pre-edit loop gives the same output). The three mutant tests are red on the
 * pre-edit engine: their anchors do not occur there.
 *
 * Every row is a bitmap before the call (> 4,096 keys, or R14 by hysteresis) and C-28 sends it to runs:
 * card >= 2 x runs in every row (R14 is the tie 4,094 == 2 x 2,047), runs <= 2,047.
 *
 * Seed: printed; override with LOGLOGN_SEED (test/helpers/seed.mjs).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSeed } from './helpers/seed.mjs';
import { snap } from './helpers/roaringPagedFuzz.mjs';
import { RoaringSet } from '../LogLogN.js';

const BASE_SEED = parseSeed(process.env.LOGLOGN_SEED, 0);
const U = 1 << 20;
const CH = 3;
const BITMAP = 3, RUNS = 4, SMALL_RUNS = 5;
const dataUrl = (text) => 'data:text/javascript;base64,' + Buffer.from(text, 'utf8').toString('base64');

// mulberry32: 32-bit exact (Math.imul / >>> 0 only)
function rng(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// ---- oracle: maximal runs [start, end] (inclusive) of a 65,536-entry membership array ----
function oracleRuns(member) {
    const out = [];
    let i = 0;
    while (i < 65536) {
        if (member[i] === 0) { i++; continue; }
        let j = i;
        while (j + 1 < 65536 && member[j + 1] === 1) j++;
        out.push([i, j]);
        i = j + 1;
    }
    return out;
}
function memberOf(intervals) {
    const member = new Uint8Array(65536);
    for (const [a, b] of intervals) member.fill(1, a, b + 1);
    return member;
}

// add() only. extras are added after the members and deleted again (R14: the 4,097th key makes the bitmap)
function fill(s, chunk, member, extras) {
    const base = chunk * 65536;
    for (let v = 0; v < 65536; v++) if (member[v] === 1) s.add(base + v);
    for (const v of extras) s.add(base + v);
    for (const v of extras) s.delete(base + v);
}

// null when the chunk holds exactly `want` as `kind`; else the first divergence. _runs + 1 is read first, so a
// corrupted chunk is never walked past its expected run count.
function chunkDiff(s, chunk, kind, want) {
    const m = s._mi(chunk);
    const n = s._runs[m] + 1;
    if (n !== want.length) return { what: '_runs + 1', got: n, want: want.length };
    const k = s._kind[m];
    if (k !== kind) return { what: 'kind', got: k, want: kind };
    const arr = k === SMALL_RUNS ? s._sData : s._lU16;
    const base = k === SMALL_RUNS ? s._slot[m] << 6 : s._slot[m] << 12;
    for (let i = 0; i < n; i++) {
        const start = arr[base + 2 * i], len1 = arr[base + 2 * i + 1];
        if (start !== want[i][0] || len1 !== want[i][1] - want[i][0]) {
            return { what: 'pair ' + i, got: '(' + start + ', ' + len1 + ')', want: '(' + want[i][0] + ', ' + (want[i][1] - want[i][0]) + ')' };
        }
    }
    return null;
}
const cardOf = (runs) => runs.reduce((t, [a, b]) => t + b - a + 1, 0);
const stateOf = (s) => JSON.stringify(s.dump()) + '|' + s.byteLength + '|' + snap(s);

// one bitmap in chunk CH: build, one runOptimize(), compare; only a matching set gets the second call
function caseDiff(Cls, c) {
    const s = new Cls(U, c.maxSmall ?? 4, 2);
    const member = memberOf(c.input);
    fill(s, CH, member, c.extras ?? []);
    const k0 = s._kind[s._mi(CH)];
    if (k0 !== BITMAP) return { what: 'pre-state kind', got: k0, want: BITMAP };
    s.runOptimize();
    const d = chunkDiff(s, CH, c.kind, c.want);
    if (d !== null) return d;
    if (s.size !== cardOf(c.want)) return { what: 'size', got: s.size, want: cardOf(c.want) };
    const st = stateOf(s);
    s.runOptimize();
    if (stateOf(s) !== st) return { what: '2nd runOptimize changed state', got: s.dump().chunks[0], want: 'no change' };
    return null;
}

// ---- fixed rows R1..R16: input intervals, then the hand-derived expected kind and run list (literals) ----
const B = [32768, 40959];                                        // ballast: 8,192 keys, words 1024..1279 all ones
const seq = (n, f) => Array.from({ length: n }, (_, j) => f(j));
const S31 = seq(31, (j) => [100 * j, 100 * j + 1]);              // 31 two-key runs below 3,002
const S32 = seq(32, (j) => [100 * j, 100 * j + 1]);              // 32 two-key runs below 3,102
const P2047 = seq(2047, (j) => [32 * j + 31, 32 * j + 32]);      // 4,094 keys; each run crosses a word boundary

const row = (id, input, kind, want, more) => ({ id, input, kind, want, ...more });
const ROWS = [
    row('R1', [[20000, 30000]], SMALL_RUNS, [[20000, 30000]]),
    row('R2', [[63, 100], B], SMALL_RUNS, [[63, 100], [32768, 40959]]),
    row('R3', [[40, 94], B], SMALL_RUNS, [[40, 94], [32768, 40959]]),
    row('R4', [[67, 94], B], SMALL_RUNS, [[67, 94], [32768, 40959]]),
    row('R5', [[66, 70], [95, 95], B], SMALL_RUNS, [[66, 70], [95, 95], [32768, 40959]]),
    row('R6', [[31, 31], [64, 64], B], SMALL_RUNS, [[31, 31], [64, 64], [32768, 40959]]),
    row('R7', [[30, 33], B], SMALL_RUNS, [[30, 33], [32768, 40959]]),
    row('R8', [[0, 0], [65535, 65535], B], SMALL_RUNS, [[0, 0], [32768, 40959], [65535, 65535]]),
    row('R9', [[60000, 65535]], SMALL_RUNS, [[60000, 65535]]),
    row('R10', [B], SMALL_RUNS, [[32768, 40959]]),
    row('R11', [...S31, B], SMALL_RUNS, [...S31, [32768, 40959]]),                       // 32 runs
    row('R12', [...S32, B], RUNS, [...S32, [32768, 40959]]),                             // 33 runs
    row('R13', [...S31, B], RUNS, [...S31, [32768, 40959]], { maxSmall: 0 }),            // 32 runs, no small pool
    row('R14', P2047, RUNS, P2047, { extras: [65520, 65522, 65524] }),                   // 2,047 runs, 4,094 keys
    row('R15', [[0, 65534]], SMALL_RUNS, [[0, 65534]]),
    row('R16', [[1, 65535]], SMALL_RUNS, [[1, 65535]]),
];
const rowById = (id) => ROWS.find((r) => r.id === id);

for (const r of ROWS) {
    test('RoaringRunEdges ' + r.id + ': runOptimize() writes the maximal runs; a 2nd call changes nothing', () => {
        assert.deepEqual(oracleRuns(memberOf(r.input)), r.want, r.id + ': oracle vs hand-derived literal');
        const d = caseDiff(RoaringSet, r);
        assert.equal(d, null, r.id + ' ' + JSON.stringify(d));
    });
}

// ---- 144 seeded bitmaps: run count x aligned / not x 8 ----
// aligned: every run starts at bit 0 of a word; for even k and runs <= 1,000 it also ends at bit 31 (more runs
// than 1,024 cannot be whole words with a gap between them)
const RUN_COUNTS = [1, 2, 10, 32, 33, 100, 1000, 2000, 2047];

const randInt = (rand, lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
// n distinct integers in [lo, hi], ascending
function distinct(rand, n, lo, hi) {
    const set = new Set();
    while (set.size < n) set.add(randInt(rand, lo, hi));
    return [...set].sort((a, b) => a - b);
}
// `size` cells hold exactly r runs covering `ones` cells (needs r <= ones and r - 1 <= size - ones)
function layout(rand, r, ones, size) {
    const lenCuts = [0, ...distinct(rand, r - 1, 1, ones - 1), ones];
    // zeros + 2 split into r + 1 positive parts; the two outer gaps are one smaller (may be 0)
    const zeros = size - ones;
    const gapCuts = [0, ...distinct(rand, r, 1, zeros + 1), zeros + 2];
    const out = [];
    let pos = gapCuts[1] - gapCuts[0] - 1;
    for (let i = 0; i < r; i++) {
        const len = lenCuts[i + 1] - lenCuts[i];
        out.push([pos, pos + len - 1]);
        pos += len + (gapCuts[i + 2] - gapCuts[i + 1]);
    }
    return out;
}
function drawRuns(rand, r, aligned, wholeWords) {
    for (let tries = 0; tries < 1000; tries++) {
        let runs;
        if (!aligned) {
            runs = layout(rand, r, randInt(rand, Math.max(4097, 2 * r), Math.min(65535, 65537 - r)), 65536);
        } else if (wholeWords) {
            const words = randInt(rand, Math.max(129, r), Math.min(2047, 2049 - r));
            runs = layout(rand, r, words, 2048).map(([a, b]) => [32 * a, 32 * b + 31]);
        } else {
            const starts = distinct(rand, r, 0, 2047).map((w) => 32 * w);
            runs = starts.map((a, i) => {
                const max = i + 1 < r ? starts[i + 1] - a - 1 : 65536 - a;
                return [a, a + randInt(rand, 1, Math.min(max, 65535)) - 1];
            });
        }
        const card = cardOf(runs);
        if (card >= 4097 && card <= 65535 && card >= 2 * r) return runs;
    }
    throw new Error('generator: no draw in 1,000 tries for r=' + r + ' aligned=' + aligned);
}

test('RoaringRunEdges seeded: 144 bitmaps (9 run counts x aligned / not x 8), seed ' + BASE_SEED, () => {
    console.log('# RoaringRunEdges seed ' + BASE_SEED);
    let cases = 0, alignedCases = 0, crossing = 0;
    for (let ri = 0; ri < RUN_COUNTS.length; ri++) {
        const r = RUN_COUNTS[ri];
        for (let al = 0; al < 2; al++) {
            for (let k = 0; k < 8; k++) {
                const seed = (Math.imul((ri * 16 + al * 8 + k + 1 + BASE_SEED) | 0, 0x9E3779B1) + 0x1234567) >>> 0;
                const label = 'LOGLOGN_SEED=' + BASE_SEED + ' case seed ' + seed + ' r=' + r + ' aligned=' + (al === 1) + ' k=' + k;
                const drawn = drawRuns(rng(seed), r, al === 1, k % 2 === 0 && r <= 1000);
                const want = oracleRuns(memberOf(drawn));
                assert.deepEqual(want, drawn, label + ': oracle vs drawn runs');
                assert.equal(want.length, r, label + ': run count');
                if (al === 1) { assert.ok(want.every(([a]) => (a & 31) === 0), label + ': aligned starts'); alignedCases++; }
                if (want.some(([a, b]) => (a >>> 5) !== (b >>> 5))) crossing++;
                const d = caseDiff(RoaringSet, { input: drawn, kind: r <= 32 ? SMALL_RUNS : RUNS, want });
                assert.equal(d, null, label + ' ' + JSON.stringify(d));
                cases++;
            }
        }
    }
    assert.equal(cases, 144);
    assert.equal(alignedCases, 72);
    // floor = the 72 unaligned cases: > 4,096 keys in <= 2,047 runs, so dozens of crossing runs are expected in each
    assert.ok(crossing >= 72, 'cases with a run crossing a word boundary: ' + crossing);
});

// ---- 6 bitmap chunks in one set: the spare slab (_conv) rotates through every slab conversion ----
test('RoaringRunEdges: 6 bitmap chunks in one set, one runOptimize() (_conv rotates)', () => {
    // R9 ends in a run open at key 65,535; the chunk after it (R14) has no run at key 0, so a run state carried over
    // from R9 would show there (R12 starts at key 0 and could hide it)
    const ids = ['R2', 'R12', 'R14', 'R9', 'R14', 'R8'];
    const s = new RoaringSet(U, 8, 7);
    ids.forEach((id, c) => fill(s, c, memberOf(rowById(id).input), rowById(id).extras ?? []));
    for (let c = 0; c < ids.length; c++) assert.equal(s._kind[s._mi(c)], BITMAP, 'chunk ' + c + ' pre-state');
    const conv0 = s._conv;
    s.runOptimize();
    let size = 0;
    for (let c = 0; c < ids.length; c++) {
        const r = rowById(ids[c]);
        const d = chunkDiff(s, c, r.kind, r.want);
        assert.equal(d, null, 'chunk ' + c + ' (' + ids[c] + ') ' + JSON.stringify(d));
        size += cardOf(r.want);
    }
    assert.equal(s.size, size);
    // chunks 1, 2, 4 become slab runs: the spare is no longer the one of the start
    assert.notEqual(s._conv, conv0, '_conv rotated');
    const st = stateOf(s);
    s.runOptimize();
    assert.equal(stateOf(s), st, '2nd runOptimize changes nothing');
});

// ---- live-text mutants (data: URL, anchor count exactly 1) ----
// All three terminate. The word loop stays 0..2047. The inner loop clears bit b of e each pass, so it ends within
// 32 passes; mutant 1 can enter it with e = 0 (v = 0, open = -1), which takes exactly two passes (b = -1 sets bit
// 31, b = 31 clears it). Mutant 2 only leaves the loop earlier; mutant 3 does not touch a loop. A diverging case
// returns before the 2nd runOptimize(), so no corrupted run list is ever walked.
// NO_CROSS: 200 runs [32j + 1, 32j + 30] (6,000 keys): no run crosses a word, so the carry bit never matters.
const NO_CROSS_RUNS = seq(200, (j) => [32 * j + 1, 32 * j + 30]);
const NO_CROSS = row('no-crossing control', NO_CROSS_RUNS, RUNS, NO_CROSS_RUNS);

const MUTANTS = [
    ['the carry dropped from the edge word', '(v << 1) | (open & 1)', '(v << 1)', ['R7'], ['no-crossing control']],
    ['the loop stops at a lone top edge', '} while (e !== 0);', '} while (e !== 0 && e !== -2147483648);',
        ['R4', 'R5'], ['R1', 'R2', 'R3', 'R7']],
    ['`open !== 0` -> `open > 0` (tail run dropped)', 'if (open !== 0) {', 'if (open > 0) {', ['R9'], ['R1']],
];

for (const [label, anchor, repl, mustFail, mustPass] of MUTANTS) {
    test('RoaringRunEdges must-fail: ' + label + ' diverges at ' + mustFail.join(', ') + '; passes ' + mustPass.join(', '), async () => {
        const src = readFileSync(new URL('../LogLogN.js', import.meta.url), 'utf8');
        assert.equal(src.split(anchor).length - 1, 1, 'anchor ' + JSON.stringify(anchor) + ' occurs exactly once');
        const M = (await import(dataUrl(src.replace(anchor, () => repl)))).RoaringSet;
        const pick = (id) => (id === NO_CROSS.id ? NO_CROSS : rowById(id));
        for (const id of mustFail) {
            assert.deepEqual(oracleRuns(memberOf(pick(id).input)), pick(id).want, id + ': oracle vs literal');
            assert.equal(caseDiff(RoaringSet, pick(id)), null, id + ' on the unmutated build');
            const d = caseDiff(M, pick(id));
            assert.notEqual(d, null, 'mutant PASSED ' + id);
            assert.notEqual(d.what, 'pre-state kind', id + ': ' + JSON.stringify(d));
        }
        for (const id of mustPass) {
            const d = caseDiff(M, pick(id));
            assert.equal(d, null, 'mutant must pass ' + id + ' ' + JSON.stringify(d));
        }
    });
}
