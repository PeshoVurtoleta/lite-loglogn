/**
 * @zakkster/lite-loglogn -- benchmark anti-vacuity + determinism gate (FIRST SLICE).
 *
 * Repo-only. Written FROM THE SPEC (P/.handoff/PLAN-bench-adopt.md, GROUP A
 * ASSERTIONS A1 / A2 / A3 / A7 plus addenda AD-1..AD-12), as an oracle independent
 * of the coder: no expected value here is read back from the implementation.
 *
 * This slice covers:
 *   A1  verbatim sha256 pins of Harness.mjs / Template.mjs (+ must-fail control),
 *   A2  the Matrix part (cells, foils, 'n/a' sites, NOT_ADOPTED, roaringPools),
 *   A3  determinism + independent strict-successor oracle (Subjects part),
 *   A7  static shipping part (files[], no benchmark import in LogLogN.js, VERSION).
 *
 * DEMOTE_SMALL is NOT read from the module under test: X1 binds Matrix.DEMOTE_SMALL
 * to the engine source text (`const DEMOTE_SMALL = <n>;` in LogLogN.js) and pins literals.
 *
 * No timing assertions, no child process, no file writes.
 *
 * LATER (A-B4): the remaining assertions land in a later batch and are NOT
 * expressed here: A2 vacuityCheck controls (_check:[0], _check:[], points:[]),
 * A2 headerMeta fields, A2 spaceCheck, A4 (D1..D8 cells carry universe + bytes;
 * D1 bytes === construct(...).byteLength === D3 peakBackingBytes), A5 (spawned
 * --cell child, GC budget, allocCurve control), A6 (retention churn), A9
 * (renderHtml fixture has no undefined / NaN), D5 `single < all`.
 *
 * ASSUMED SEAM (from PLAN-bench-adopt.md) -- every name / shape the plan leaves open:
 *   - benchmark/Matrix.mjs exports: NA, SUBJECTS, DIMENSIONS, DIMENSION_TITLES
 *     (object keyed 'D1'..'D8'), BASELINE (object member -> foil name string),
 *     STRONG_BASELINE (string 'SortedArray', or an object of such strings),
 *     COUNTER_FOIL (object member -> foil name | NA), UNIVERSE_SWEEP (array),
 *     UNIVERSE_CAP and BYTE_BUDGET (a positive integer or an object of them),
 *     TIMED_U_MAX, NOT_ADOPTED (object with a key matching /spike/i and a key
 *     matching /clear/i, each an object member -> reason string), baselineFor(member, dim),
 *     supportsKeyType(member, type), cells() (array of {member, dim} or [member, dim]),
 *     roaringPools(universe, n) -> [maxSmall, maxLarge], DEMOTE_SMALL (optional).
 *   - supportsKeyType(member, 'int') is truthy; for 'string' / 'object' it is
 *     `false` or NA, never 0.
 *   - baselineFor(member, 'D5') === NA.
 *   - benchmark/Subjects.mjs exports: makeSubject, makeBaseline, construct,
 *     seedKeys, traceHash, answerHash. makeSubject / makeBaseline take
 *     {seed, universe, n, quick}; construct(member, U, n, seed);
 *     traceHash(member, seed, ops) -> number; answerHash(subject) -> number and
 *     folds subject.answers(out) into a Float64Array(subject.ring.length) (so a
 *     subject-shaped wrapper with a shorter ring models "one query dropped").
 *   - subject.ring is the Uint32Array of query keys, subject.keys the Uint32Array
 *     of stored keys, subject.answers(out) writes one strict successor per ring
 *     entry (undefined -> -1).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as ENGINE from '../LogLogN.js';
import { VERSION, RoaringSet } from '../LogLogN.js';
import {
    NA, SUBJECTS, DIMENSIONS, DIMENSION_TITLES, BASELINE, STRONG_BASELINE, COUNTER_FOIL,
    UNIVERSE_SWEEP, UNIVERSE_CAP, BYTE_BUDGET, TIMED_U_MAX, NOT_ADOPTED,
    baselineFor, supportsKeyType, cells, roaringPools,
} from '../benchmark/Matrix.mjs';
import * as MATRIX from '../benchmark/Matrix.mjs';
import {
    makeSubject, makeBaseline, makeCounterFoil, makeChurn, construct, seedKeys, traceHash, answerHash, backingBytes,
} from '../benchmark/Subjects.mjs';

const PKG_URL = new URL('../package.json', import.meta.url);
const pkg = JSON.parse(readFileSync(PKG_URL, 'utf8'));
const bytesOf = (rel) => readFileSync(new URL(rel, import.meta.url));
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

const SEED = 0x9e3779b1 >>> 0;
const OPS7 = ['has', 'add', 'delete', 'successor', 'predecessor', 'min', 'max'];
const MEMBERS5 = ['StratifiedBitset', 'XFastTrie', 'YFastTrie', 'vEBTree', 'RoaringSet'];
const values = (x) => (x !== null && typeof x === 'object' ? Object.values(x) : [x]);
const isPosInt = (v) => Number.isInteger(v) && v > 0;
const cellMember = (c) => (Array.isArray(c) ? c[0] : c.member);
const cellDim = (c) => (Array.isArray(c) ? c[1] : c.dim);

// ---------------------------------------------------------------- A1 verbatim pins
// AD-12: sha256 of lite-o1 cf38e24 benchmark/Harness.mjs and Template.mjs.
const PIN_HARNESS = '128781884ae929a1fc61d4a64089cbcc76078eee903b23fe068d15e3b054fae7';
const PIN_TEMPLATE = '534f8b701cf5963fb24136960c15b34818472b110c6235bea11e228105ee95b7';

test('A1: Harness.mjs and Template.mjs are byte-identical to the pinned lite-o1 copies', () => {
    assert.equal(sha256(bytesOf('../benchmark/Harness.mjs')), PIN_HARNESS);
    assert.equal(sha256(bytesOf('../benchmark/Template.mjs')), PIN_TEMPLATE);
});

test('A1 control: the same bytes plus one newline do NOT equal the pin', () => {
    const nl = Buffer.from('\n');
    assert.notEqual(sha256(Buffer.concat([bytesOf('../benchmark/Harness.mjs'), nl])), PIN_HARNESS);
    assert.notEqual(sha256(Buffer.concat([bytesOf('../benchmark/Template.mjs'), nl])), PIN_TEMPLATE);
});

test('A1: Harness imports nothing; Template imports only ./Harness.mjs', () => {
    const h = bytesOf('../benchmark/Harness.mjs').toString('utf8');
    assert.equal(/^\s*import\s/m.test(h), false, 'Harness has an import statement');
    assert.equal(/\bimport\s*\(/.test(h), false, 'Harness has a dynamic import');
    const t = bytesOf('../benchmark/Template.mjs').toString('utf8');
    const specs = [];
    for (const m of t.matchAll(/^\s*import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gm)) specs.push(m[1]);
    for (const m of t.matchAll(/\bexport\s+[^'";]*?\s+from\s+['"]([^'"]+)['"]/g)) specs.push(m[1]);
    assert.equal(/\bimport\s*\(/.test(t), false, 'Template has a dynamic import');
    assert.ok(specs.length >= 1, 'Template should import ./Harness.mjs');
    for (const s of specs) assert.equal(s, './Harness.mjs');
});

// ---------------------------------------------------------------- A2 Matrix part
test('A2: NA is exactly the string n/a', () => {
    assert.equal(NA, 'n/a');
    assert.equal(typeof NA, 'string');
});

test('A2: SUBJECTS is the five members in build order; DIMENSIONS D1..D8 with titles', () => {
    assert.deepEqual([...SUBJECTS], MEMBERS5);
    assert.deepEqual([...DIMENSIONS], ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8']);
    for (const d of DIMENSIONS) {
        assert.equal(typeof DIMENSION_TITLES[d], 'string', d + ' title is a string');
        assert.ok(DIMENSION_TITLES[d].length > 0, d + ' title non-empty');
    }
});

test('A2: cells() is 40 distinct (member, dim) pairs over SUBJECTS x DIMENSIONS', () => {
    const cs = cells();
    assert.equal(cs.length, 40);
    const seen = new Set();
    for (const c of cs) {
        assert.ok(SUBJECTS.includes(cellMember(c)), 'member ' + cellMember(c));
        assert.ok(DIMENSIONS.includes(cellDim(c)), 'dim ' + cellDim(c));
        seen.add(cellMember(c) + '/' + cellDim(c));
    }
    assert.equal(seen.size, 40, 'no duplicate cells');
});

test('A2: primary foil is Scapegoat for all five; strong foil is SortedArray', () => {
    for (const m of SUBJECTS) assert.equal(BASELINE[m], 'Scapegoat', m);
    for (const v of values(STRONG_BASELINE)) assert.equal(v, 'SortedArray');
});

test('A2: exactly one member (StratifiedBitset) has a counter-foil (native Set); four read n/a, never 0', () => {
    const withFoil = SUBJECTS.filter((m) => COUNTER_FOIL[m] !== NA);
    assert.deepEqual(withFoil, ['StratifiedBitset']);
    assert.ok(JSON.stringify(COUNTER_FOIL.StratifiedBitset).includes('Set'), 'native Set');
    for (const m of SUBJECTS) {
        if (m === 'StratifiedBitset') continue;
        assert.equal(COUNTER_FOIL[m], 'n/a', m);
        assert.notEqual(COUNTER_FOIL[m], 0, m);
    }
});

test('A2: D5 baseline and D7 string / object key types are n/a, never 0', () => {
    for (const m of SUBJECTS) {
        assert.equal(baselineFor(m, 'D5'), NA, m + ' D5 baseline');
        assert.notEqual(baselineFor(m, 'D5'), 0);
        assert.ok(supportsKeyType(m, 'int'), m + ' int keys');
        for (const k of ['string', 'object']) {
            const r = supportsKeyType(m, k);
            assert.ok(r === false || r === NA, m + ' ' + k + ' key type');
            assert.notEqual(r, 0);
        }
    }
});

test('A2: NOT_ADOPTED lists spike attribution and clearWitness for all five, each with a reason', () => {
    const keys = Object.keys(NOT_ADOPTED);
    for (const re of [/spike/i, /clear/i]) {
        const k = keys.find((x) => re.test(x));
        assert.ok(k, 'NOT_ADOPTED has a key matching ' + re);
        for (const m of MEMBERS5) {
            const r = NOT_ADOPTED[k][m];
            assert.equal(typeof r, 'string', k + '/' + m);
            assert.ok(r.length > 0, k + '/' + m + ' reason non-empty');
        }
    }
});

test('A2: an unknown member makes the lookup helpers throw [bench] unhandled member', () => {
    assert.throws(() => baselineFor('NoSuchMember', 'D1'), (e) => e instanceof Error && e.message.includes('[bench] unhandled member'));
    assert.throws(() => supportsKeyType('NoSuchMember', 'int'), (e) => e instanceof Error && e.message.includes('[bench] unhandled member'));
});

test('A2: roaringPools(U, n) bounds and monotonicity (AD-6)', () => {
    // Rule R text (AD-4 / AD-6): maxSmall = min(C, floor(n/2), 65535),
    // maxLarge = max(1, min(C, floor(n / (DEMOTE_SMALL + 1)), 65534)). C is not named
    // in the plan, so only the rule's INEQUALITIES are asserted, never an exact value.
    // The divisor (DEMOTE_SMALL + 1 = 33) is a literal here; X1 binds it to the engine source.
    for (const U of [2 ** 16, 2 ** 20, 2 ** 24, 2 ** 30]) {
        let prev = [0, 0];
        for (const n of [1, 2, 3, 64, 1000, 2 ** 14, 2 ** 16, 2 ** 20]) {
            const [s, l] = roaringPools(U, n);
            assert.ok(isPosInt(s) && isPosInt(l), 'integers >= 1 at U=' + U + ' n=' + n);
            assert.ok(s <= 65535, 'maxSmall <= 65535');
            assert.ok(l <= 65534, 'maxLarge <= 65534');
            assert.ok(s >= prev[0] && l >= prev[1], 'monotone non-decreasing in n at U=' + U);
            assert.ok(s <= Math.max(1, Math.floor(n / 2)), 'maxSmall <= max(1, floor(n/2))');
            assert.ok(l <= Math.max(1, Math.floor(n / 33)), 'maxLarge <= max(1, floor(n/33))');
            prev = [s, l];
        }
    }
});

test('A2: TIMED_U_MAX, BYTE_BUDGET, UNIVERSE_CAP, UNIVERSE_SWEEP', () => {
    assert.equal(TIMED_U_MAX, 2 ** 30);
    for (const v of values(BYTE_BUDGET)) assert.ok(isPosInt(v), 'BYTE_BUDGET entry ' + v);
    for (const v of values(UNIVERSE_CAP)) assert.ok(isPosInt(v), 'UNIVERSE_CAP entry ' + v);
    assert.ok(Array.isArray(UNIVERSE_SWEEP) && UNIVERSE_SWEEP.length >= 2);
    for (let i = 0; i < UNIVERSE_SWEEP.length; i++) {
        const u = UNIVERSE_SWEEP[i];
        assert.ok(isPosInt(u) && Number.isInteger(Math.log2(u)), 'power of two ' + u);
        if (i > 0) assert.ok(u > UNIVERSE_SWEEP[i - 1], 'strictly increasing');
    }
});

// A2 extras (reviewer round 1: gate teeth)
test('X1: rule R is exact (AD-6 / AD-15) and DEMOTE_SMALL mirrors the engine source text', () => {
    const src = readFileSync(new URL('../LogLogN.js', import.meta.url), 'utf8');
    const m = /^const DEMOTE_SMALL = (\d+);$/m.exec(src);
    assert.ok(m, 'LogLogN.js declares const DEMOTE_SMALL');
    assert.equal(Number(m[1]), 32);
    assert.equal(MATRIX.DEMOTE_SMALL, Number(m[1]));
    assert.deepEqual(roaringPools(2 ** 30, 1000), [500, 30]);    // floor(1000 / 33) = 30; a / 65 rule gives 15
    assert.deepEqual(roaringPools(2 ** 28, 4096), [2048, 124]);  // census ruleR.examples
    assert.deepEqual(roaringPools(2 ** 20, 2 ** 14), [16, 16]);  // C = 16 caps both
    assert.deepEqual(roaringPools(2 ** 16, 4096), [1, 1]);
    assert.deepEqual(roaringPools(2 ** 30, 1), [1, 1]);
    assert.deepEqual(roaringPools(2 ** 16 + 1, 4096), [2, 2]);   // C = ceil(U / 65536)
});

test('X2: every Matrix / Subjects door throws [bench] unhandled member on an unknown member', () => {
    const bad = (e) => e instanceof Error && e.message.includes('[bench] unhandled member');
    const doors = {
        strongBaselineFor: () => MATRIX.strongBaselineFor('NoSuchMember', 'D1'),
        supportsUniverse: () => MATRIX.supportsUniverse('NoSuchMember', U16, 16),
        supportsWorkload: () => MATRIX.supportsWorkload('NoSuchMember', 'successor'),
        nCapFor: () => MATRIX.nCapFor('NoSuchMember', U16),
        footprintBytes: () => MATRIX.footprintBytes('NoSuchMember', U16, 16),
        makeSubject: () => makeSubject('NoSuchMember', OPTS),
        makeCounterFoil: () => makeCounterFoil('NoSuchMember', OPTS),
        makeChurn: () => makeChurn('NoSuchMember', OPTS),
        construct: () => construct('NoSuchMember', U16, N2048, SEED),
        traceHash: () => traceHash('NoSuchMember', SEED, 10),
    };
    for (const k of Object.keys(doors)) assert.throws(doors[k], bad, k);
});

test('X3: supportsUniverse reads true or the string n/a, never 0 and never a throw, for a known member', () => {
    for (const m of SUBJECTS) {
        for (const [U, n] of [[2 ** 33, 16], [0, 1], [U16, 0], [U16, U16 + 1], [NaN, 16], [U16, NaN], ['65536', 16], [65536.5, 16]]) {
            assert.equal(MATRIX.supportsUniverse(m, U, n), NA, m + ' ' + String(U) + ' ' + String(n));
        }
        assert.equal(MATRIX.supportsUniverse(m, U16, 16), true, m);
    }
    assert.equal(MATRIX.supportsUniverse('XFastTrie', 2 ** 28, 2 ** 24 + 1), NA);  // capacity bound min(U, 2^24)
    assert.equal(MATRIX.supportsUniverse('XFastTrie', 2 ** 28, 1e7), NA);          // 1,646,727,148 B > BYTE_BUDGET (AD-15(5))
    assert.equal(MATRIX.supportsUniverse('StratifiedBitset', 2 ** 32, 4096), true); // 554,189,332 B
});

test('X4: footprintBytes === the plan C1 literals === the engine byteLength at (2^20, 2^14); census row above 2^24', () => {
    const LIT = { StratifiedBitset: 135300, XFastTrie: 3604844, YFastTrie: 603749, vEBTree: 131604, RoaringSet: 155622 };
    for (const m of SUBJECTS) {
        assert.equal(MATRIX.footprintBytes(m, 2 ** 20, 2 ** 14), LIT[m], m + ' model');
        assert.equal(construct(m, 2 ** 20, 2 ** 14, SEED).byteLength, LIT[m], m + ' engine');
    }
    // census.txt "(a) UNIVERSE BOUNDS" row 2^28, n 4096 (model === actual there)
    assert.deepEqual(SUBJECTS.map((m) => MATRIX.footprintBytes(m, 2 ** 28, 4096)),
        [34636836, 1966572, 216843, 33718804, 1385254]);
});

test('X4b: footprintBytes === engine byteLength off the power-of-two grid', () => {
    for (const m of SUBJECTS) {
        for (const [U, n] of [[3, 2], [1000, 37], [65537, 2048], [2 ** 24 + 1, 4096]]) {
            assert.equal(MATRIX.footprintBytes(m, U, n), construct(m, U, n, SEED).byteLength, m + ' ' + U + ' ' + n);
        }
    }
});

test('X5: cells() metadata: strong foil n/a on churn cells + D5, counter-foil lane on one member', () => {
    for (const c of cells()) {
        const want = c.dim === 'D5' || ['D2', 'D6', 'D8'].includes(c.dim) ? NA : 'SortedArray';
        assert.equal(MATRIX.strongBaselineFor(c.member, c.dim), want, c.member + '/' + c.dim);
        assert.equal(c.strongBaseline, want, c.member + '/' + c.dim);
        assert.equal(c.baseline, c.dim === 'D5' ? NA : 'Scapegoat');
        assert.equal(c.counterFoil, c.member === 'StratifiedBitset' ? 'Set' : NA);
    }
    for (const m of SUBJECTS) {
        assert.equal(MATRIX.supportsWorkload(m, 'membership'), m === 'StratifiedBitset' ? true : NA, m);
        assert.equal(MATRIX.supportsWorkload(m, 'successor'), true, m);
    }
});

test('X6: every non-n/a OP_CLASS string is cut from llms.txt; RoaringSet reads n/a x7 (Law 9)', () => {
    const llms = readFileSync(new URL('../llms.txt', import.meta.url), 'utf8').replace(/\s+/g, ' ');
    let cut = 0;
    for (const m of SUBJECTS) {
        for (const op of OPS7) {
            const s = MATRIX.OP_CLASS[m][op];
            assert.equal(typeof s, 'string', m + '.' + op);
            if (m === 'RoaringSet') { assert.equal(s, NA, m + '.' + op); continue; }
            assert.notEqual(s, NA, m + '.' + op);
            assert.ok(llms.includes(s), m + '.' + op + ' is not in llms.txt: ' + s);
            cut++;
        }
    }
    assert.equal(cut, 28);
});

test('X14: UNIVERSE_SWEEP stays at or below TIMED_U_MAX and every point is buildable', () => {
    for (const u of UNIVERSE_SWEEP) {
        assert.ok(u <= TIMED_U_MAX, 'sweep point ' + u);
        for (const m of SUBJECTS) assert.equal(MATRIX.supportsUniverse(m, u, 4096), true, m + ' ' + u);
    }
});

test('X15: SUBJECTS is the engine roster (every exported class, imported, not a copy)', () => {
    const classes = Object.keys(ENGINE).filter((k) => typeof ENGINE[k] === 'function').sort();
    assert.deepEqual(classes, [...SUBJECTS].sort());
});

// ---------------------------------------------------------------- A3 determinism
for (const m of MEMBERS5) {
    test('A3: traceHash(' + m + ') is equal across calls and differs at seed ^ 1', () => {
        const a = traceHash(m, SEED, 20000);
        assert.equal(traceHash(m, SEED, 20000), a);
        assert.notEqual(traceHash(m, (SEED ^ 1) >>> 0, 20000), a);
    });
}

test('A3: seedKeys returns n distinct keys < U, deterministic in the seed', () => {
    const U = 2 ** 16, n = 2048;
    const a = seedKeys(U, n, SEED);
    assert.ok(a instanceof Uint32Array);
    assert.equal(a.length, n);
    assert.equal(new Set(a).size, n, 'distinct');
    for (const k of a) assert.ok(k < U);
    assert.deepEqual(seedKeys(U, n, SEED), a);
    assert.notDeepEqual(seedKeys(U, n, (SEED ^ 1) >>> 0), a);
});

// Independent oracle (Law 2): plain binary search over a sorted copy of the keys.
function oracleAnswers(keys, ring, strict) {
    const sorted = Float64Array.from(keys).sort();
    const out = new Float64Array(ring.length);
    for (let i = 0; i < ring.length; i++) {
        const q = ring[i];
        let lo = 0, hi = sorted.length; // first index with sorted[idx] > q (strict) or >= q
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (strict ? sorted[mid] > q : sorted[mid] >= q) hi = mid; else lo = mid + 1;
        }
        out[i] = lo < sorted.length ? sorted[lo] : -1;
    }
    return out;
}

// The lane checksum of Subjects' file header: sum of (answer | 0), undefined as 0, masked to 30 bits.
function laneSum(answers) {
    let s = 0;
    for (const a of answers) s = (s + (a === -1 ? 0 : a | 0)) & 0x3fffffff;
    return s;
}
const U16 = 2 ** 16, N2048 = 2048;
const OPTS = { seed: SEED, universe: U16, n: N2048, quick: true };

test('A3: makeSubject shape per member; answers match the independent strict-successor oracle', () => {
    for (const m of MEMBERS5) {
        const s = makeSubject(m, OPTS);
        for (const f of ['obj', 'op', 'answers', 'bytes', 'keys', 'ring', 'ctor']) assert.ok(f in s, m + ' has ' + f);
        assert.equal(s.obj.size, N2048, m + ' size');
        assert.equal(s.bytes, s.obj.byteLength, m + ' bytes === obj.byteLength');
        assert.ok(isPosInt(s.bytes), m + ' bytes integer > 0');
        const out = new Float64Array(s.ring.length);
        s.answers(out);
        assert.deepEqual(Array.from(out), Array.from(oracleAnswers(s.keys, s.ring, true)), m + ' answers');
    }
});

test('A3: both foils answer identically to the oracle over the same keys + ring', () => {
    for (const name of ['Scapegoat', 'SortedArray']) {
        const b = makeBaseline(name, OPTS);
        const out = new Float64Array(b.ring.length);
        b.answers(out);
        assert.deepEqual(Array.from(out), Array.from(oracleAnswers(b.keys, b.ring, true)), name);
    }
});

test('A3: answerHash is equal across the five members and both foils on the same opts', () => {
    const h = answerHash(makeSubject(MEMBERS5[0], OPTS));
    for (const m of MEMBERS5) assert.equal(answerHash(makeSubject(m, OPTS)), h, m);
    for (const name of ['Scapegoat', 'SortedArray']) assert.equal(answerHash(makeBaseline(name, OPTS)), h, name);
});

test('A3 control: a non-strict (>= x) oracle differs, and the ring holds a present key (not vacuous)', () => {
    const s = makeSubject('StratifiedBitset', OPTS);
    const present = new Set(s.keys);
    let hits = 0;
    for (const q of s.ring) if (present.has(q)) hits++;
    assert.ok(hits >= 1, 'ring must contain at least one query equal to a stored key');
    assert.notDeepEqual(Array.from(oracleAnswers(s.keys, s.ring, false)), Array.from(oracleAnswers(s.keys, s.ring, true)));
});

test('A3 control: dropping one query from the fold changes answerHash', () => {
    const s = makeSubject('vEBTree', OPTS);
    const dropped = {
        ...s,
        ring: s.ring.subarray(1),
        answers(out) {
            const full = new Float64Array(s.ring.length);
            s.answers(full);
            out.set(full.subarray(1, 1 + out.length));
        },
    };
    assert.notEqual(answerHash(dropped), answerHash(s));
});

test('A3: construct(member, U, n, seed) is EMPTY and byteLength === makeSubject bytes (AD-10)', () => {
    for (const m of MEMBERS5) {
        const c = construct(m, U16, N2048, SEED);
        assert.equal(c.size, 0, m + ' empty');
        assert.equal(c.byteLength, makeSubject(m, OPTS).bytes, m + ' byteLength');
    }
});

test('A3 control: default-pool RoaringSet has a DIFFERENT byteLength than the rule-R instance at (2^20, 2^14)', () => {
    const ruled = construct('RoaringSet', 2 ** 20, 2 ** 14, SEED);
    const dflt = new RoaringSet(2 ** 20);
    assert.notEqual(dflt.byteLength, ruled.byteLength);
});

// A3 extras (reviewer round 1: gate teeth)
test('X7: seedKeys is distinct on all three branches (dense, bitmap, hash table) and fails closed', () => {
    for (const [U, n] of [[1, 1], [2, 2], [1000, 1000], [1000, 999], [1000, 501], [1000, 500], [2 ** 30, 2 ** 18], [2 ** 32, 2 ** 12]]) {
        const k = seedKeys(U, n, SEED);
        assert.equal(k.length, n, U + ' ' + n);
        assert.equal(new Set(k).size, n, 'distinct at ' + U + ' ' + n);
        for (const x of k) assert.ok(x < U);
    }
    assert.throws(() => seedKeys(16, 17, SEED));
    assert.throws(() => seedKeys(16, 0, SEED));
    assert.throws(() => seedKeys(2 ** 32 + 1, 1, SEED));
});

test('X8: op() IS one strict successor per ring entry: sink() === the oracle checksum, members and foils', () => {
    const lanes = [];
    for (const m of MEMBERS5) lanes.push([m, makeSubject(m, OPTS)]);
    for (const name of ['Scapegoat', 'SortedArray']) lanes.push([name, makeBaseline(name, OPTS)]);
    for (const [name, s] of lanes) {
        const want = laneSum(oracleAnswers(s.keys, s.ring, true));
        assert.notEqual(want, laneSum(oracleAnswers(s.keys, s.ring, false)), 'control: a non-strict lane sums differently');
        assert.equal(s.sink(), 0, name + ' sink starts at 0');
        for (let i = 0; i < s.ring.length; i++) s.op();
        assert.equal(s.sink(), want, name + ' sink');
    }
});

test('X9: ring coverage: present AND absent queries, and a query with no successor (keys / ring streams differ)', () => {
    const s = makeSubject('StratifiedBitset', OPTS);
    const present = new Set(s.keys);
    let hits = 0;
    for (const q of s.ring) if (present.has(q)) hits++;
    assert.ok(hits >= s.ring.length / 8, 'present queries: ' + hits);
    assert.ok(s.ring.length - hits >= s.ring.length / 2, 'absent queries: ' + (s.ring.length - hits));
    assert.ok(Array.from(oracleAnswers(s.keys, s.ring, true)).includes(-1), 'a query with no successor');
});

test('X10: the options door is strict: unknown key, did-you-mean, prototype keys', () => {
    assert.throws(() => makeSubject('vEBTree', { ...OPTS, sed: 1 }),
        (e) => /unknown option: sed/.test(e.message) && /did you mean "seed"/.test(e.message));
    assert.throws(() => makeBaseline('Scapegoat', { ...OPTS, onBuild() {} }), /unknown option: onBuild/);
    assert.throws(() => makeSubject('vEBTree', Object.create({ universe: U16, n: N2048 })), TypeError);
});

test('X11: foil bytes are the lite-logn typed-array layout; backingBytes fails closed', () => {
    assert.equal(makeBaseline('Scapegoat', OPTS).bytes, 40 * N2048 + 40);
    assert.equal(makeBaseline('SortedArray', OPTS).bytes, 16 * N2048);
    const buf = new ArrayBuffer(64);
    assert.equal(backingBytes({ a: new Uint32Array(buf), b: new Uint8Array(buf) }), 64);
    assert.equal(backingBytes({ a: { c: new Uint32Array(4) } }), 16);
    assert.equal(backingBytes({ a: new Uint32Array(4), list: [] }), NA);
    assert.equal(backingBytes({ a: new Uint32Array(4), m: new Map() }), NA);
    assert.equal(backingBytes({ a: new Uint32Array(4), s: new Set() }), NA);
    assert.equal(backingBytes({ a: { b: { c: new Uint32Array(4) } } }), NA);
});

test('X12: makeCounterFoil is n/a x4 and a native Set (bytes n/a) on StratifiedBitset', () => {
    for (const m of SUBJECTS) {
        const f = makeCounterFoil(m, OPTS);
        // never pass a subject object as `actual`: a red assert.equal(<subject>, ...) hangs the reporter
        if (m !== 'StratifiedBitset') { assert.ok(f === NA, m + ' counter-foil must read the string n/a'); continue; }
        assert.ok(f.obj instanceof Set);
        assert.equal(f.bytes, NA);
        const a = new Float64Array(f.ring.length), b = new Float64Array(f.ring.length);
        f.answers(a);
        f.member.answers(b);
        assert.deepEqual(Array.from(a), Array.from(b));
        assert.ok(a.includes(1) && a.includes(0));
    }
});

test('X13: traceHash is equal across the five members and changes with one op dropped', () => {
    const h = traceHash(MEMBERS5[0], SEED, 20000);
    for (const m of MEMBERS5) assert.equal(traceHash(m, SEED, 20000), h, m);
    assert.notEqual(traceHash(MEMBERS5[0], SEED, 19999), h);
});

test('X16 control: a wrong engine answer changes traceHash (every result kind is folded)', () => {
    const P = ENGINE.StratifiedBitset.prototype;
    const h = traceHash('StratifiedBitset', SEED, 20000);
    for (const name of ['successor', 'predecessor', 'has', 'min', 'max', 'delete']) {
        const orig = P[name];
        P[name] = function wrong(x) {
            const r = orig.call(this, x);
            if (typeof r === 'boolean') return !r;
            return r === undefined ? 0 : undefined;
        };
        try {
            assert.notEqual(traceHash('StratifiedBitset', SEED, 20000), h, name + ' result is not folded');
        } finally {
            P[name] = orig;
        }
    }
    assert.equal(traceHash('StratifiedBitset', SEED, 20000), h, 'prototype restored');
});

// ---------------------------------------------------------------- A7 static part
test('A7: package.json files is the six shipped names, none under benchmark', () => {
    assert.deepEqual(pkg.files, ['LogLogN.js', 'LogLogN.d.ts', 'llms.txt', 'README.md', 'CHANGELOG.md', 'LICENSE']);
    for (const f of pkg.files) assert.equal(f.startsWith('benchmark'), false, f);
});

test('A7: LogLogN.js has no benchmark import', () => {
    const src = readFileSync(new URL('../LogLogN.js', import.meta.url), 'utf8');
    for (const line of src.split('\n')) {
        if (/^\s*import\b/.test(line) || /\bfrom\s+['"]/.test(line) || /\bimport\s*\(/.test(line)) {
            assert.equal(/benchmark/i.test(line), false, line);
        }
    }
});

test('A7: VERSION const equals package.json version', () => {
    assert.equal(typeof VERSION, 'string');
    assert.equal(VERSION, pkg.version, 'LogLogN.js VERSION const !== package.json version');
});
