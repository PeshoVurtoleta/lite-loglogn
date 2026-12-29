/**
 * @zakkster/lite-loglogn -- benchmark anti-vacuity + determinism gate.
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
 * The first slice has no timing assertions, no child process, no file writes (the second slice spawns children).
 *
 * SECOND SLICE (A-B4, burst 5, appended below the A7 block): A2 rest (vacuityCheck, headerMeta, spaceCheck,
 * runDimension, the options door), A4 + AD-10 (quick D1 / D2 / D3 / D4 / D7 / D8 cells per member, D1 bytes ===
 * construct byteLength === D3 peakBackingBytes), A5 (spawned one-cell D6 children carry the allocation verdict;
 * allocCurve controls in an own --expose-gc child), A6 (retention churn), A9 (Report fixture rows cell by cell),
 * D5 (single < all), Bench CLI refusals, main guards, the stubbed orchestrator (timeout 600000 on every child,
 * payload keys, failed cells are fatal) and Report main(). Timing is REPORTED only: no timing literal is asserted.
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
import * as SUBJECTS_NS from '../benchmark/Subjects.mjs';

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

// ---------------------------------------------------------------- A8: the bench is REPORTED, never part of test / verify
// Plan A8 + maintainer ruling 2026-12-08 (AD-28, FAIL CLOSED): `npm run bench` / `bench:report` are reachable from neither the test nor the verify script.
// benchWalk: set walk from `entry`. A reached script is scanned for `npm test` / `npm t` / `npm run <n>` / `npm run-script <n>` / `npm <n>` and
// `--run <n>` flag (node --run, wherever it stands on the command) tokens; a token that resolves to a string-valued script key is followed, anything else (a flag before the name, a missing name,
// an unknown name, a name it cannot read to its end) is UNRESOLVED and returned, never skipped. Every reached script also pulls in its `pre<name>` / `post<name>` hooks (a missing
// hook is simply absent, not a token). DECLARED RESIDUAL: a bench started with neither the path literal nor an `npm` token or `--run` flag is not
// seen by this text checker -- e.g. `(cd benchmark && node Bench.mjs)`, a shell script, another package runner, `NPM run bench` (another letter case), `$npm_execpath run bench`.
function benchWalk(scripts, entry) {
    const seen = new Set();
    const unresolved = [];
    const todo = [entry];
    const take = (from, m, target) => {
        if (typeof target === 'string' && typeof scripts[target] === 'string') todo.push(target);
        else unresolved.push(from + ': ' + m[0]);
    };
    while (todo.length > 0) {
        const name = todo.pop();
        if (seen.has(name) || typeof scripts[name] !== 'string') continue;
        seen.add(name);
        todo.push('pre' + name, 'post' + name);
        for (const m of scripts[name].matchAll(/\bnpm\b(?:\s+(?:run-script|run)(?![A-Za-z0-9:_.-]))?(?:\s+([A-Za-z0-9:_.-]+)(?![^\s;&|()<>]))?/g)) take(name, m, m[1] === 't' ? 'test' : m[1]);
        for (const m of scripts[name].matchAll(/(?<![A-Za-z0-9_-])--run(?![A-Za-z0-9_-])(?:(?:=|\s+)([A-Za-z0-9:_.-]+)(?![^\s;&|()<>]))?/g)) take(name, m, m[1]);
    }
    return { reached: [...seen], unresolved };
}
// runsBench: does a command text start the benchmark (by path, or by a script name that is the bench)? A reached script that IS bench / bench:report, or whose text runs the bench, offends.
const runsBench = (cmd) => /benchmark\/Bench\.mjs|benchmark\/Report\.mjs/.test(cmd) || /\bnpm\s+(?:run-script\s+|run\s+)?bench(?::report)?(?![A-Za-z0-9:_.-])/.test(cmd);
// offenders: every script reachable from test / verify (pre / post hooks included by the walk) that IS bench / bench:report, or whose text runs the bench, PLUS every
// unresolved npm token or --run flag of a reached script (named with the script that holds it). [] = clean.
function benchOffenders(scripts) {
    const out = [];
    for (const entry of ['test', 'verify']) {
        const w = benchWalk(scripts, entry);
        for (const name of w.reached) {
            if (name === 'bench' || name === 'bench:report' || runsBench(scripts[name])) out.push(entry + ' -> ' + name);
        }
        for (const u of w.unresolved) out.push(entry + ' -> unresolved ' + u);
    }
    return out;
}

test('A8: npm run bench / bench:report are reachable from neither the test nor the verify script', () => {
    const sc = pkg.scripts;
    assert.equal(typeof sc.bench, 'string', 'bench script exists');
    assert.equal(typeof sc['bench:report'], 'string', 'bench:report script exists');
    assert.deepEqual(benchOffenders(sc), [], 'the benchmark is wired into test / verify (or a reached script holds an unresolved npm token)');
    const fromVerify = benchWalk(sc, 'verify').reached;
    for (const want of ['verify', 'test', 'test:types', 'torture', 'test:perf', 'gates:bytecode', 'test:liteutils']) assert.ok(fromVerify.includes(want), 'walk from verify visits ' + want);
    assert.equal(benchWalk(sc, 'bench').reached.includes('verify'), false, 'bench does not reach verify');
});

test('A8 control: each scripts object that wires the bench into test / verify is rejected', () => {
    const good = () => ({
        test: 'node --test a.test.js', 'test:types': 'node ty.mjs', torture: 'node t.mjs', 'test:perf': 'node p.mjs',
        'gates:bytecode': 'node g.mjs', 'test:liteutils': 'node l.mjs',
        bench: 'node benchmark/Bench.mjs', 'bench:report': 'node benchmark/Bench.mjs && node benchmark/Report.mjs',
        verify: 'npm test && npm run test:types && npm run torture && npm run test:perf && npm run gates:bytecode && npm run test:liteutils',
    });
    assert.deepEqual(benchOffenders(good()), [], 'the good shape passes');
    // the walk from verify reaches exactly the six real tokens + verify (sorted literal)
    assert.deepEqual(benchWalk(good(), 'verify').reached.sort(), ['gates:bytecode', 'test', 'test:liteutils', 'test:perf', 'test:types', 'torture', 'verify'], 'good shape walk');
    assert.deepEqual(benchWalk(good(), 'verify').unresolved, [], 'good shape has no unresolved token');
    // each row: [mutation, the ONE offender entry it must produce] (rule: entry + ' -> ' + a reached script that IS bench / bench:report, or whose text runs the bench)
    const rows = {
        'verify + npm run bench': [(s) => { s.verify += ' && npm run bench'; }, 'verify -> bench'],
        'verify + npm run bench:report': [(s) => { s.verify += ' && npm run bench:report'; }, 'verify -> bench:report'],
        'test + node benchmark/Bench.mjs': [(s) => { s.test += ' && node benchmark/Bench.mjs'; }, 'test -> test'],
        'verify -> x -> npm run bench (transitive)': [(s) => { s.verify += ' && npm run x'; s.x = 'npm run bench'; }, 'verify -> x'],
        'posttest: npm run bench': [(s) => { s.posttest = 'npm run bench'; }, 'test -> posttest'],
        'verify + node benchmark/Report.mjs': [(s) => { s.verify += ' && node benchmark/Report.mjs'; }, 'verify -> verify'],
        'pretorture: npm run bench (hook of a reached script)': [(s) => { s.pretorture = 'npm run bench'; }, 'verify -> pretorture'],
        'verify + npm run bench, bench text without the path literal': [(s) => { s.bench = 'node other.mjs'; s.verify += ' && npm run bench'; }, 'verify -> verify'],
        'verify -> npm run-script x -> npm run bench': [(s) => { s.verify += ' && npm run-script x'; s.x = 'npm run bench'; }, 'verify -> x'],
        'verify + node --run bench': [(s) => { s.verify += ' && node --run bench'; }, 'verify -> bench'],
        'verify + node --expose-gc --run bench': [(s) => { s.verify += ' && node --expose-gc --run bench'; }, 'verify -> bench'],
        'verify -> node --run x -> npm run bench': [(s) => { s.verify += ' && node --run x'; s.x = 'npm run bench'; }, 'verify -> x'],
        'verify + node --run bench, bench text without the path literal': [(s) => { s.bench = 'node other.mjs'; s.verify += ' && node --run bench'; }, 'verify -> bench'],
        'verify + node --run bench:report, bench:report text without the path literal': [(s) => { s['bench:report'] = 'node other.mjs'; s.verify += ' && node --run bench:report'; }, 'verify -> bench:report'],
    };
    for (const [row, [mutate, want]] of Object.entries(rows)) {
        const s = good();
        mutate(s);
        const off = benchOffenders(s);
        assert.ok(off.includes(want), 'row not rejected for its stated reason (' + want + '): ' + row + ' -> ' + JSON.stringify(off));
        assert.ok(!off.some((o) => o.includes('unresolved')), 'row rejected by an unresolved token, not by reach: ' + row + ' -> ' + JSON.stringify(off));
    }
    // fail closed (AD-28): an npm / node --run token that resolves to no script key is an offender that NAMES the token
    const unresolvedRows = {
        'verify + npm run -s bench': [' && npm run -s bench', 'npm run -s'],
        'verify + npm --silent run bench': [' && npm --silent run bench', 'npm --silent'],
        'verify + npm --prefix x run bench': [' && npm --prefix x run bench', 'npm --prefix'],
        'verify + npm run nosuch': [' && npm run nosuch', 'npm run nosuch'],
        'verify + node --run nosuch': [' && node --run nosuch', '--run nosuch'],
        'verify + npm run torture+x (a name the walker cannot read to its end)': [' && npm run torture+x', 'npm run'],
        'verify + node --run torture+x (a name the walker cannot read to its end)': [' && node --run torture+x', '--run'],
        'verify + npm run "bench" (no readable name)': [' && npm run "bench"', 'npm run'],
        'verify + npm "run" bench (no readable word after npm)': [' && npm "run" bench', 'npm'],
        'verify + node --run "bench" (no readable name)': [' && node --run "bench"', '--run'],
    };
    for (const [row, [append, token]] of Object.entries(unresolvedRows)) {
        const s = good();
        s.verify += append;
        const off = benchOffenders(s);
        assert.ok(off.some((o) => o.includes(token) && o.includes('verify: ')), 'row not rejected for its unresolved token (' + token + '): ' + row + ' -> ' + JSON.stringify(off));
    }
});

// ================================================================ A-B4 SLICE (burst 5)
// Written FROM THE SPEC (PLAN-bench-adopt.md A2 / A4 / A5 / A6 / A9 / D5, AD-10, AD-23, AD-24, AD-26) and the
// reviewers' mutant checklists. Expected values come from the inputs chosen here, from spec text, or from
// hand arithmetic noted in a comment. Rows that DO read a value back from the cell under test are SHAPE rows
// (type, finiteness, > 0, ordering, internal consistency such as min <= med <= max), never a wiring or
// arithmetic oracle; the wiring rows compare against values built here (own esbuild bundles, fixtures, argv). No measured timing value is asserted
// (timing is REPORTED): type, finiteness, > 0 and min <= med <= max only. The allocation verdict
// (zeroAlloc / maxMajor === 0) is asserted ONLY on spawned one-cell children (AD-26, LEDGER #69).

import { spawnSync } from 'node:child_process';
import {
    mkdtempSync, mkdirSync, copyFileSync, readdirSync, writeFileSync, readFileSync as readF, existsSync,
    rmSync, symlinkSync, statSync, realpathSync,
} from 'node:fs';
import os from 'node:os';
import { gzipSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as DIM from '../benchmark/Dimensions.mjs';
import * as BENCH from '../benchmark/Bench.mjs';
import * as REPORT from '../benchmark/Report.mjs';
import { memoryCell } from '../benchmark/Memory.mjs';
import { witnessCell } from '../benchmark/Witness.mjs';
import { WORKLOADS } from '../benchmark/Matrix.mjs';

const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url));
const DIM_URL = new URL('../benchmark/Dimensions.mjs', import.meta.url).href;
const BENCH_PATH = fileURLToPath(new URL('../benchmark/Bench.mjs', import.meta.url));
const REPORT_PATH = fileURLToPath(new URL('../benchmark/Report.mjs', import.meta.url));
const RESULTS_REAL = fileURLToPath(new URL('../benchmark/results.json', import.meta.url));
const REPORT_REAL = fileURLToPath(new URL('../benchmark/report.html', import.meta.url));
const msgOf = (fn) => { try { fn(); } catch (e) { return e; } return null; };
const rejOf = async (fn) => { try { await fn(); } catch (e) { return e; } return null; };
const node = (args, ms, extra) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: ms, maxBuffer: 64 << 20, ...extra });
const QSEED = 12345;

// ---------------------------------------------------------------- A2 rest: vacuityCheck
test('A2 vacuityCheck: throws [bench] vacuous on every bad cell and accepts the repaired one', () => {
    const good = () => ({ dim: 'D9', member: 'M', _check: [1, 2.5] });
    assert.equal(DIM.vacuityCheck(good()), true);
    const V = '[bench] vacuous: ';
    const rows = [
        [null, V + 'null/non-object result'], [5, V + 'null/non-object result'], ['x', V + 'null/non-object result'],
        [{ ...good(), _check: [0] }, V + 'D9/M impossible value 0'],
        [{ ...good(), _check: [] }, V + 'D9/M returned no _check values'],
        [{ dim: 'D9', member: 'M' }, V + 'D9/M returned no _check values'],
        [{ ...good(), _check: [1, NaN] }, V + 'D9/M impossible value NaN'],
        [{ ...good(), _check: [1, -3] }, V + 'D9/M impossible value -3'],
        [{ ...good(), _check: [1, '5'] }, V + 'D9/M impossible value 5'],
        [{ ...good(), _check: [1, Infinity] }, V + 'D9/M impossible value Infinity'],
        [{ ...good(), _check: [1, null] }, V + 'D9/M impossible value null'],
        [{ ...good(), _check: new Float64Array([1, 2]) }, V + 'D9/M returned no _check values'],
        [{ ...good(), _check: 'abc' }, V + 'D9/M returned no _check values'],
    ];
    for (const [cell, want] of rows) {
        const e = msgOf(() => DIM.vacuityCheck(cell));
        assert.ok(e instanceof Error, 'must throw for ' + JSON.stringify(cell));
        assert.equal(e.message, want);
    }
    for (const key of ['points', 'strideSweep', 'loadFactors', 'loadFactorCurve']) {
        const e = msgOf(() => DIM.vacuityCheck({ ...good(), [key]: [] }));
        assert.ok(e instanceof Error, key + ' empty must throw');
        assert.equal(e.message, V + 'D9/M empty array ' + key);
        assert.equal(DIM.vacuityCheck({ ...good(), [key]: [{ x: 1 }] }), true, key + ' repaired');
    }
    assert.equal(DIM.vacuityCheck({ ...good(), other: [] }), true, 'an empty array under another key is not vacuous');
});

// ---------------------------------------------------------------- A2 rest: headerMeta
test('A2 headerMeta: exactly the ten keys; seed / universe / runs equal the inputs; defaults read the spec values', () => {
    const KEYS = ['arch', 'cpuCount', 'cpuModel', 'date', 'load1', 'node', 'platform', 'runs', 'seed', 'universe'];
    const m = BENCH.headerMeta({ seed: 77, universe: 131072, runs: 5 });
    assert.deepEqual(Object.keys(m).sort(), KEYS);
    assert.equal(m.seed, 77);
    assert.equal(m.universe, 131072);
    assert.equal(m.runs, 5);
    assert.equal(m.node, process.version);
    assert.equal(m.arch, process.arch);
    assert.equal(m.platform, process.platform);
    assert.equal(m.cpuCount, os.cpus().length);
    assert.equal(m.cpuModel, os.cpus()[0].model);
    assert.match(m.date, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.ok(Math.abs(Date.parse(m.date) - Date.now()) < 60000, 'date is now');
    assert.ok(typeof m.load1 === 'number' && isFinite(m.load1) && m.load1 >= 0);
    for (const bag of [undefined, {}]) {
        const d = BENCH.headerMeta(bag);
        assert.equal(d.seed, 0x9e3779b1);
        assert.equal(d.universe, NA);
        assert.equal(d.runs, NA);
        assert.deepEqual(Object.keys(d).sort(), KEYS);
    }
    assert.equal(BENCH.headerMeta({ seed: 0 }).seed, 0, 'seed 0 is a seed, not a missing one');
    assert.equal(BENCH.headerMeta({ runs: 0 }).runs, 0, 'a given 0 is kept, not defaulted');
});

test('A2 headerMeta: unknown / inherited / Symbol keys and non-plain bags throw (burst-4 fix)', () => {
    const UNK = /^\[bench\] headerMeta: unknown option: /;
    assert.throws(() => BENCH.headerMeta({ sead: 1 }), (e) => e instanceof Error && e.message.startsWith('[bench] headerMeta: unknown option: sead;'));
    assert.throws(() => BENCH.headerMeta({ seed: 1, Seed: 2 }), (e) => UNK.test(e.message) && e.message.includes('Seed'));
    assert.throws(() => BENCH.headerMeta({ [Symbol('s')]: 1 }), (e) => UNK.test(e.message) && e.message.includes('Symbol(s)'));
    for (const bad of [Object.create({ seed: 7 }), 5, null, [], new Map(), 'seed', function f() {}]) {
        assert.throws(() => BENCH.headerMeta(bad), (e) => e instanceof TypeError && e.message.startsWith('[bench] headerMeta: opts must be a plain object'));
    }
    assert.equal(BENCH.headerMeta(Object.assign(Object.create(null), { seed: 4 })).seed, 4, 'a null-prototype bag is plain');
});

// ---------------------------------------------------------------- A2 rest: spaceCheck
test('A2 spaceCheck: D1 D2 D4 D7 D8 need integer universe >= 1 and bytes > 0; D3 D5 D6 pass; non-object throws', () => {
    const ok = (dim) => ({ dim, member: 'M', universe: 65536, bytes: 1024 });
    for (const dim of ['D1', 'D2', 'D4', 'D7', 'D8']) {
        assert.doesNotThrow(() => assert.equal(DIM.spaceCheck(ok(dim)), true, dim + ' repaired'), dim + ' ok(dim) row');
        for (const b of [undefined, 0, -1, NaN, '1024', Infinity, null]) {
            const e = msgOf(() => DIM.spaceCheck({ ...ok(dim), bytes: b }));
            assert.ok(e instanceof Error, dim + ' bytes ' + String(b));
            assert.equal(e.message, '[bench] space: ' + dim + '/M bytes must be a finite number > 0; got ' + String(b));
        }
        for (const u of [undefined, 0, -5, 1.5, NaN, '65536', Infinity]) {
            const e = msgOf(() => DIM.spaceCheck({ ...ok(dim), universe: u }));
            assert.ok(e instanceof Error, dim + ' universe ' + String(u));
            assert.equal(e.message, '[bench] space: ' + dim + '/M universe must be a positive integer; got ' + String(u));
        }
        assert.doesNotThrow(() => assert.equal(DIM.spaceCheck({ ...ok(dim), universe: 1 }), true, 'universe 1 is the smallest integer'), dim + ' universe 1 row');
        assert.doesNotThrow(() => assert.equal(DIM.spaceCheck({ ...ok(dim), bytes: 0.5 }), true, 'bytes 0.5 is finite and > 0'), dim + ' bytes 0.5 row');
    }
    for (const dim of ['D3', 'D5', 'D6', 'D9']) {
        assert.doesNotThrow(() => assert.equal(DIM.spaceCheck({ dim, member: 'M' }), true, dim + ' without bytes'), dim + ' without bytes row');
    }
    for (const bad of [null, undefined, 5, 'x']) {
        const e = msgOf(() => DIM.spaceCheck(bad));
        assert.ok(e instanceof Error);
        assert.equal(e.message, '[bench] space: null/non-object result');
    }
});

// ---------------------------------------------------------------- A2 rest: runDimension + the options door
test('A2 runDimension: unhandled member, unknown dimension, unknown key (every door, did-you-mean)', async () => {
    const e1 = await rejOf(() => DIM.runDimension('Nope', 'D1', { quick: true }));
    assert.equal(e1.message, '[bench] unhandled member: Nope');
    const e2 = await rejOf(() => DIM.runDimension('Nope', 'D9'));
    assert.equal(e2.message, '[bench] unhandled member: Nope', 'the member check runs before the dimension switch');
    const e3 = await rejOf(() => DIM.runDimension('vEBTree', 'D9', { quick: true }));
    assert.equal(e3.message, '[bench] unknown dimension D9');
    const WANT = '[bench] unknown option: sead; did you mean "seed"?';
    for (const d of ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8']) {
        const e = await rejOf(() => DIM.runDimension('vEBTree', d, { sead: 1 }));
        assert.ok(e instanceof Error, d);
        assert.equal(e.message, WANT, d);
        const direct = await rejOf(() => DIM[d]('vEBTree', { sead: 1 }));
        assert.equal(direct.message, WANT, 'direct ' + d);
    }
    assert.equal(msgOf(() => DIM.allocCurve(() => {}, { sead: 1 })).message, WANT);
    assert.equal(msgOf(() => DIM.allocCurve('nope')).message, '[bench] allocCurve: op must be a function');
    assert.equal(msgOf(() => DIM.D1('vEBTree', { zzzz: 1 })).message, '[bench] unknown option: zzzz; valid keys: seed, universe, n, quick, deep');
    // control: the same call with a valid key passes the door (it fails later, on the value, with another message)
    const ok = msgOf(() => DIM.D1('vEBTree', { seed: 1, universe: NaN }));
    assert.ok(ok.message.includes('TIMED_U_MAX'), 'a valid key reaches pointOf');
});

test('A2 options door: non-plain bags throw TypeError; Symbol key is an unknown option; TIMED_U_MAX message on NaN / too big', async () => {
    class K { constructor() { this.quick = true; } }
    const TYPE = '[bench] opts must be a plain object {seed, universe, n, quick, deep}';
    for (const bad of [Object.create({ quick: true }), [], null, 5, 'quick', new K()]) {
        for (const f of [DIM.D1, DIM.D3, DIM.D7]) {
            const e = msgOf(() => f('vEBTree', bad));
            assert.ok(e instanceof TypeError, String(bad));
            assert.equal(e.message, TYPE);
        }
    }
    // allocCurve: readOpts runs first; a Symbol key that slips through would reach the (cheap) gc check instead
    const e = msgOf(() => DIM.allocCurve(() => {}, { [Symbol('q')]: 1 }));
    assert.ok(e instanceof Error && e.message.startsWith('[bench] unknown option: Symbol(q);'));
    const eD2 = msgOf(() => DIM.D2('vEBTree', { [Symbol('q')]: 1 }));
    assert.ok(eD2 instanceof Error && eD2.message.startsWith('[bench] unknown option: Symbol(q);'), 'kit dimension D2 Symbol key');
    const cap = 'universe must be a number <= Matrix.TIMED_U_MAX (' + TIMED_U_MAX + '), the bound of a timed lane; got ';
    for (const [f, d] of [[DIM.D1, 'D1'], [DIM.D2, 'D2'], [DIM.D4, 'D4'], [DIM.D7, 'D7'], [DIM.D8, 'D8']]) {
        for (const u of [NaN, TIMED_U_MAX + 1, Infinity]) {
            assert.equal(msgOf(() => f('vEBTree', { universe: u, quick: true })).message, '[bench] ' + d + ': ' + cap + String(u));
        }
    }
    assert.equal((await rejOf(() => DIM.D6('vEBTree', { universe: NaN }))).message, '[bench] D6: ' + cap + 'NaN');
});

// ---------------------------------------------------------------- A4 + AD-10: the quick cells, per member
const D_ANCHOR_U = 2 ** 20, D_ANCHOR_N = 2 ** 14; // the memory anchor (AD-18 (4)); literals, not the module's constants
const DIST_KEYS = ['max', 'p50', 'p90', 'p99', 'p999', 'p9999'];
const isDist = (d) => d !== null && typeof d === 'object' && Object.keys(d).sort().join() === DIST_KEYS.join() &&
    typeof d.p50 === 'number' && isFinite(d.p50) && d.p50 > 0 && d.p50 <= d.p90 && d.p90 <= d.p99 && d.p99 <= d.p999 && d.p999 <= d.max;

for (const m of MEMBERS5) {
    test('A4 ' + m + ': quick D1 / D2 / D3 at the anchor: universe + bytes, D1 bytes === construct byteLength === D3 peakBackingBytes (AD-10)', () => {
        const want = construct(m, D_ANCHOR_U, D_ANCHOR_N, QSEED).byteLength;
        assert.ok(isPosInt(want));
        const d3 = DIM.D3(m, { quick: true, universe: D_ANCHOR_U, n: D_ANCHOR_N, seed: QSEED });
        assert.equal(d3.peakBackingBytes, want, 'D3 peakBackingBytes at (2^20, 2^14, seed)');
        assert.equal('bytes' in d3, false, 'D3 states peakBackingBytes, not bytes');
        const d1 = DIM.D1(m, { quick: true, seed: QSEED });
        assert.equal(d1.universe, D_ANCHOR_U, 'default point is the anchor universe');
        assert.equal(d1.n, D_ANCHOR_N);
        assert.equal(d1.bytes, want, 'D1 bytes');
        assert.equal(d1.quick, true);
        const d2 = DIM.D2(m, { quick: true, seed: QSEED });
        assert.equal(d2.universe, D_ANCHOR_U);
        assert.equal(d2.bytes, want, 'D2 bytes');
        assert.equal(d2.bytesAfter, want, 'a delete-then-add trace retains nothing (A6 in the cell)');
        // D1 shape + the n/a sites (mutants 4, 6)
        assert.deepEqual([d1.dim, d1.member, d1.unit, d1.baseline, d1.op], ['D1', m, 'ns/op', 'Scapegoat', 'successor']);
        for (const k of ['subject', 'subjectGc', 'baselineDist']) assert.ok(isDist(d1[k]) || (k === 'subjectGc' && d1[k].p50 > 0), k + ' is a distribution');
        assert.equal(d1.strongBaseline, 'SortedArray');
        assert.ok(isDist(d1.strongBaselineDist), 'strong foil dist is an object, not n/a');
        assert.equal(d1.perOpTail, NA);
        assert.equal(d1.attribution, NA);
        assert.equal(d1.subject.p9999, NA, '32 samples: too few for p99.99');
        assert.ok(isPosInt(d1.baselineBytes) && isPosInt(d1.strongBaselineBytes));
        assert.equal(d1.baselineBytes, 40 * D_ANCHOR_N + 40, 'Scapegoat layout (X11)');
        assert.equal(d1.strongBaselineBytes, 16 * D_ANCHOR_N, 'SortedArray layout (X11)');
        assert.equal(d1._check.length, 10 + d1.witness._check.length, 'D1 _check = 10 own values + the witness values');
        assert.ok(d1.witness._check.length > 0);
        assert.equal(d1.witness.member, m);
        if (m === 'StratifiedBitset') {
            assert.deepEqual([d1.counterFoil.name, d1.counterFoil.op], ['Set', 'has']);
            assert.ok(isDist(d1.counterFoil.subject) && isDist(d1.counterFoil.foil));
            assert.equal(d1.counterFoil.bytes, NA);
        } else assert.equal(d1.counterFoil, NA, 'counter-foil reads the string n/a');
        // D2 shape (mutant: checkpoints 1024, doubling, then the total 2^14)
        assert.deepEqual(d2.points.map((p) => p.ops), [1024, 2048, 4096, 8192, 16384]);
        assert.deepEqual(d2.baselinePoints.map((p) => p.ops), [1024, 2048, 4096, 8192, 16384]);
        assert.equal(d2.strongBaseline, NA);
        assert.equal(d2.boundary, NA);
        assert.equal(d2.op, 'delete+add');
        assert.equal(d2._check.length, 5 + 1 + 5);
        assert.equal(d2._check[5], 16384, 'the middle _check value is the trace total');
        assert.ok(d2.drift > 0 && d2.baselineDrift > 0 && isPosInt(d2.baselineBytes));
        DIM.vacuityCheck(d1); DIM.spaceCheck(d1); DIM.vacuityCheck(d2); DIM.spaceCheck(d2);
    });
}

test('A4 control: a RoaringSet built with the DEFAULT pools differs from the rule-R one (so the byteLength pin has teeth)', () => {
    assert.notEqual(new RoaringSet(D_ANCHOR_U).byteLength, construct('RoaringSet', D_ANCHOR_U, D_ANCHOR_N, QSEED).byteLength);
});

for (const m of MEMBERS5) {
    test('A4 ' + m + ': quick D3 carries every kernel field (D3 === the memory kernel + dim / baseline / unit), no bytes key', () => {
        const o = { quick: true, universe: 2 ** 16, n: 1024, seed: QSEED };
        const k = memoryCell(m, o);
        const c = DIM.D3(m, o);
        assert.deepEqual(Object.keys(c).sort(), Object.keys({ ...k, dim: 0, member: 0, baseline: 0, unit: 0 }).sort());
        for (const key of ['peakBackingBytes', 'bytesPerLive', 'bytesPerSlot', 'universe', 'n', 'quick']) assert.deepEqual(c[key], k[key], key);
        assert.deepEqual([c.dim, c.member, c.unit, c.baseline], ['D3', m, 'bytes', baselineFor(m, 'D3')]);
        assert.equal('bytes' in c, false);
        assert.deepEqual(c._check, k._check);
    });
}

for (const m of MEMBERS5) {
    test('A4 ' + m + ': quick D4 / D7 / D8 carry universe + bytes; grid, tiers, sweep, load factors, workloads', () => {
        const o = { quick: true, seed: QSEED, universe: 2 ** 20, n: 2 ** 12 };
        const want = construct(m, 2 ** 20, 2 ** 12, QSEED).byteLength;
        // D4: quick grid 2^8 2^10 2^12; deep given on a quick cell reads false (mutant 8)
        const d4 = DIM.D4(m, { ...o, deep: true });
        assert.equal(d4.deep, false);
        assert.equal(d4.universe, 2 ** 20);
        assert.equal(d4.bytes, want);
        assert.deepEqual(d4.strideSweep.map((p) => p.workingSet), [256, 1024, 4096]);
        assert.equal(d4.dropped.length, 0);
        assert.equal(d4.proxy, true);
        assert.deepEqual(Object.keys(d4.tiers).sort(), ['DRAM', 'L1', 'L2', 'L3']);
        const reached = new Set(d4.strideSweep.map((p) => p.band));
        for (const tier of ['L1', 'L2', 'L3', 'DRAM']) {
            if (reached.has(tier)) assert.ok(d4.tiers[tier] !== NA && typeof d4.tiers[tier] === 'object', tier + ' reached');
            else assert.equal(d4.tiers[tier], NA, tier + ' not reached by the quick grid reads the string n/a');
        }
        assert.equal(d4.tiers.DRAM, NA, 'a quick grid (<= 4096 keys) never reaches DRAM');
        assert.equal(d4._check.length, 3 + 3, 'one nsPerElem per sweep point + own nsPerElem, dense, random');
        assert.ok(d4.gap > 0 && d4.denseNsPerOp > 0 && d4.randomNsPerOp > 0);
        // D7
        const d7 = DIM.D7(m, o);
        assert.equal(d7.bytes, want);
        assert.equal(d7.universe, 2 ** 20);
        assert.equal(d7.keyTypes.string, NA);
        assert.equal(d7.keyTypes.object, NA);
        assert.ok(d7.keyTypes.int > 0);
        assert.equal(d7.keyTypeReason, 'every member is a set of integers in [0, U): string and object keys do not apply');
        const sweepU = UNIVERSE_SWEEP.filter((u) => u <= 2 ** 24);
        assert.deepEqual(d7.universeSweep.map((p) => p.universe), sweepU.concat([UNIVERSE_CAP[m], UNIVERSE_CAP[m] + 1]), 'quick stops at 2^24, then cap and cap + 1');
        assert.equal(d7.universeSweep.length, sweepU.length + 2);
        const [capRow, over] = d7.universeSweep.slice(-2);
        for (const r of [capRow, over]) assert.deepEqual([r.nsPerOp, r.bytes], [NA, NA]);
        assert.ok(capRow.reason.includes('Matrix.TIMED_U_MAX (' + TIMED_U_MAX + ')'), capRow.reason);
        assert.ok(over.reason.includes('Matrix.UNIVERSE_CAP (' + UNIVERSE_CAP[m] + ')'), over.reason);
        for (const r of d7.universeSweep.slice(0, -2)) assert.ok(r.nsPerOp > 0 && isPosInt(r.bytes) && r.n === 2 ** 12);
        // live === round(n * loadFactor): 4096 * 0.3 = 1228.8 -> 1229, 0.5 -> 2048, 0.7 = 2867.2 -> 2867, 0.9 = 3686.4 -> 3686
        assert.deepEqual(d7.loadFactors.map((l) => [l.loadFactor, l.live]), [[0.3, 1229], [0.5, 2048], [0.7, 2867], [0.9, 3686]]);
        assert.ok(d7.nearFullNs > 0);
        assert.equal(d7.justResizedNs, NA);
        assert.equal(d7.resizes, false);
        assert.ok(d7.baselineIntNs > 0);
        // D8: one key per imported WORKLOADS name; membership only on StratifiedBitset
        const d8 = DIM.D8(m, o);
        assert.equal(d8.bytes, want);
        assert.equal(d8.universe, 2 ** 20);
        for (const name of WORKLOADS) assert.ok(name in d8, name);
        for (const name of WORKLOADS) {
            if (name === 'membership') continue;
            assert.ok(d8[name].nsPerOp > 0, m + ' ' + name);
            assert.deepEqual(Object.keys(d8[name]), ['nsPerOp']);
        }
        if (m === 'StratifiedBitset') {
            assert.deepEqual(Object.keys(d8.membership).sort(), ['foil', 'foilNsPerOp', 'nsPerOp']);
            assert.equal(d8.membership.foil, 'Set');
            assert.ok(d8.membership.nsPerOp > 0 && d8.membership.foilNsPerOp > 0);
            assert.equal(d8._check.length, 5 + 1 + 1);
        } else {
            assert.equal(d8.membership, NA);
            assert.equal(d8._check.length, 5);
        }
        for (const c of [d4, d7, d8]) { DIM.vacuityCheck(c); DIM.spaceCheck(c); }
    });
}

test('A2 / vacuity reachable: an input that empties D4 strideSweep makes runDimension throw [bench] vacuous (mutants 9, 18)', async () => {
    // U = 128 holds no quick-grid n (256, 1024, 4096 > U): every grid point drops, the sweep is empty
    const e = await rejOf(() => DIM.runDimension('vEBTree', 'D4', { quick: true, universe: 128, n: 64 }));
    assert.ok(e instanceof Error);
    assert.ok(e.message.startsWith('[bench] vacuous: D4/vEBTree'), e.message);
});

// ---------------------------------------------------------------- D5: single < all, from bundle bytes compared here
const lessBoth = (a, b) => a.min < b.min && a.gzip < b.gzip;
test('D5: single bundles equal the bundles built HERE per member (esbuild, D5 options); single < all; baseline and universe are n/a', async () => {
    const esbuild = await import('esbuild');
    const own = {};
    try {
        const build = async (contents) => {
            const res = await esbuild.build({
                stdin: { contents, resolveDir: ROOT_DIR.replace(/\/$/, ''), loader: 'js' },
                bundle: true, minify: true, format: 'esm', write: false, treeShaking: true, legalComments: 'none',
            });
            const code = res.outputFiles[0].text;
            return { min: Buffer.byteLength(code), gzip: gzipSync(Buffer.from(code)).length };
        };
        for (const m of MEMBERS5) own[m] = await build('export { ' + m + " } from './LogLogN.js';\n");
        own.all = await build("export * from './LogLogN.js';\n");
    } finally {
        if (typeof esbuild.stop === 'function') await esbuild.stop();
    }
    for (const m of [...MEMBERS5, 'all']) assert.ok(isPosInt(own[m].min) && isPosInt(own[m].gzip), m);
    assert.equal(new Set(MEMBERS5.map((m) => own[m].min)).size, 5, 'control: the five single bundles differ in size, so a wrong member shows');
    for (const m of MEMBERS5) {
        const c = await DIM.D5(m, {});
        assert.deepEqual([c.dim, c.member, c.unit], ['D5', m, 'bytes']);
        assert.equal(c.baseline, NA);
        assert.equal(c.universe, NA);
        assert.deepEqual(c.single, own[m], m + ' single bundle (min + gzip) equals the one built here');
        assert.deepEqual(c.all, own.all, 'whole-module bundle');
        assert.equal(lessBoth(own[m], own.all), true, m + ' single < all (own bytes)');
        assert.equal(c.singleLessThanAll, true, m);
        assert.equal(c.ratio, own[m].gzip / own.all.gzip);
        assert.deepEqual(c._check, [own[m].min, own[m].gzip, own.all.min, own.all.gzip]);
    }
    // control: the SAME comparator is a conjunction: min smaller but gzip equal is not "less"
    assert.equal(lessBoth({ min: 1, gzip: 5 }, { min: 2, gzip: 5 }), false);
    assert.equal(lessBoth({ min: 1, gzip: 4 }, { min: 2, gzip: 5 }), true);
});

// ---------------------------------------------------------------- A5: allocCurve + D6 (spawned children)
const gcChild = (script, flags = ['--expose-gc']) => node([...flags, '--input-type=module', '-e', script], 120000);
const lastJson = (r) => JSON.parse((r.stdout || '').trim().split('\n').pop());

test('A5: D6 and allocCurve THROW needs --expose-gc in a process without gc (children without the flag)', () => {
    const script = `import * as D from ${JSON.stringify(DIM_URL)};
const out = {};
out.hasGc = typeof globalThis.gc;
try { D.allocCurve(() => {}, { quick: true }); out.a = 'no throw'; } catch (e) { out.a = e.message; }
try { await D.D6('vEBTree', { quick: true }); out.b = 'no throw'; } catch (e) { out.b = e.message; }
try { await D.runDimension('vEBTree', 'D6', { quick: true }); out.c = 'no throw'; } catch (e) { out.c = e.message; }
process.stdout.write(JSON.stringify(out) + '\\n'); process.exitCode = 0;`;
    const r = gcChild(script, []);
    assert.equal(r.status, 0, r.stderr);
    const o = lastJson(r);
    assert.equal(o.hasGc, 'undefined', 'the child has no gc');
    assert.equal(o.a, '[bench] allocCurve: needs --expose-gc');
    assert.equal(o.b, '[bench] D6: needs --expose-gc');
    assert.equal(o.c, '[bench] D6: needs --expose-gc');
});

test('A5 control: allocCurve reads zeroAlloc true on a non-allocating op and false on boxing ops (own --expose-gc child)', () => {
    // windowGrowth by hand: a flat readout; a step inside the window on either side (these rows read high); 160 B of ops; three scavenges
    assert.deepEqual([[0, 30, 60, 90], [0, 30, 60, 70], [0, 10, 40, 70], [0, 30, 220, 250], [5, 0, 60, 90], [0, 30, 20, 90], [0, 30, 60, 50]].map((w) => DIM.windowGrowth(...w)), [0, 20, 20, 160, NaN, NaN, NaN]);
    // one boxed 16 B double per K ops: 65536 / K boxes per largest window. Limit 1024 B (= 64 boxes) at that window.
    // K = 512 -> 128 boxes = 2048 B (2x the limit) -> false; K = 2048 -> 32 boxes = 512 B -> true; K = 1024 sits AT the limit (not used).
    const script = `import * as D from ${JSON.stringify(DIM_URL)};
const sink = new Int32Array(1);
const arr = [{}, 1];
let keep = null;
const ops = {
  empty: (i) => { sink[0] = (sink[0] + (i & 1)) | 0; },
  box512: (i) => { if ((i & 511) === 0) arr[1] = i + 0.5; },
  box2048: (i) => { if ((i & 2047) === 0) arr[1] = i + 0.5; },
  literal: (i) => { keep = [i, i + 1]; },
};
const out = {};
for (const k of Object.keys(ops)) { const c = D.allocCurve(ops[k], { quick: true }); out[k] = { z: c.zeroAlloc, n: c.points.length, ops: c.points.map((p) => p.ops), unit: c.unit, windows: c.windows, w0: c.points[0].limitBytes, w2: c.points[2].limitBytes, raw: c.points.map((p) => [p.laneBytes, p.baseBytes]) }; }
process.stdout.write(JSON.stringify(out) + '\\n'); process.exitCode = 0;`;
    const r = gcChild(script);
    assert.equal(r.status, 0, r.stderr);
    const o = lastJson(r);
    for (const [l, b] of o.empty.raw) assert.ok(Number.isInteger(l) && Number.isInteger(b) && Math.abs(l) < 256 && Math.abs(b) < 256, 'the readout takes off its own cost (LEDGER #84): [lane, baseline] B ' + JSON.stringify(o.empty.raw)); assert.equal(o.empty.z, true, 'the empty op reads zero: ' + JSON.stringify(o.empty.raw));
    assert.equal(o.box2048.z, true, '512 B per 65536 ops is under the limit');
    assert.equal(o.box512.z, false, '2048 B per 65536 ops is over the limit');
    assert.equal(o.literal.z, false, 'a per-call array literal allocates');
    assert.deepEqual(o.empty.ops, [4096, 16384, 65536]);
    assert.equal(o.empty.unit, 'B/op');
    assert.equal(o.empty.windows, 9, 'quick = 9 windows');
    assert.equal(o.empty.w0, 1024, 'limit floor 1024 B at 4096 ops');
    assert.equal(o.empty.w2, 1024, 'limit at 65536 ops = max(1024, 16 * 65536 / 1024) = 1024');
});

test('A5: in-process-style D6 cells (own --expose-gc child, shape only): quick grid, explicit n, dropped n, vacuous point', () => {
    const script = `import * as D from ${JSON.stringify(DIM_URL)};
const out = {};
out.grid = await D.D6('vEBTree', { quick: true, seed: 3 });
out.one = await D.runDimension('vEBTree', 'D6', { quick: true, n: 512, seed: 3 });
try { await D.runDimension('vEBTree', 'D6', { quick: true, universe: 65536, n: 100000, seed: 3 }); out.vac = 'no throw'; } catch (e) { out.vac = e.message; }
process.stdout.write(JSON.stringify(out) + '\\n'); process.exitCode = 0;`;
    const r = gcChild(script);
    assert.equal(r.status, 0, r.stderr);
    const o = lastJson(r);
    for (const c of [o.grid, o.one]) {
        assert.deepEqual([c.dim, c.member, c.unit, c.op, c.gcExposed, c.quick], ['D6', 'vEBTree', 'B/op', 'delete+add', true, true]);
        assert.equal(typeof c.zeroAlloc, 'boolean');
        assert.ok(Number.isInteger(c.maxMajor) && c.maxMajor >= 0);
        assert.ok(typeof c.maxPauseMsPerMillion === 'number' && c.maxPauseMsPerMillion >= 0);
        assert.equal(c.universe, 2 ** 20);
        for (const p of c.points) {
            assert.equal(p.ops, 65536, 'quick ops per point');
            assert.ok(p.opsPerMs > 0 && isFinite(p.opsPerMs));
            assert.equal(typeof p.zeroAlloc, 'boolean');
            assert.equal(p.alloc.length, 3);
            assert.deepEqual(p.alloc.map((a) => a.ops), [4096, 16384, 65536]);
            assert.ok(Number.isInteger(p.gcMajor) && Number.isInteger(p.gcMinor));
            assert.ok(isPosInt(p.bytes));
        }
        assert.equal(c._check.length, 2 * c.points.length);
    }
    assert.deepEqual(o.grid.points.map((p) => p.n), [256, 2048, 16384], 'quick n grid');
    assert.equal(o.one.points.length, 1);
    assert.equal(o.one.points[0].n, 512, 'an explicit n replaces the sweep');
    assert.deepEqual(o.one._check, [o.one.points[0].opsPerMs, 65536]);
    assert.equal(o.vac, '[bench] vacuous: D6/vEBTree returned no _check values');
});

for (const m of MEMBERS5) {
    test('A5 ' + m + ': spawned `--expose-gc Bench.mjs --cell --dim D6` child: exit 0, ONE JSON line, maxMajor === 0, zeroAlloc === true (AD-26)', () => {
        const r = node(['--expose-gc', BENCH_PATH, '--cell', '--dim', 'D6', '--member', m, '--seed', '7'], 300000);
        assert.equal(r.status, 0, 'child exit; stderr: ' + (r.stderr || '').slice(0, 300));
        const lines = (r.stdout || '').trim().split('\n');
        assert.equal(lines.length, 1, 'exactly one JSON line');
        const c = JSON.parse(lines[0]), got = '; points: ' + JSON.stringify(c.points); // a red names its reading: excessBytes / limitBytes per n and window size
        assert.deepEqual([c.dim, c.member, c.gcExposed, c.quick], ['D6', m, true, false]);
        assert.equal(c.maxMajor, 0, 'max major GC' + got);
        assert.equal(c.zeroAlloc, true, 'the allocation verdict of a one-cell process' + got);
        assert.deepEqual(c.points.map((p) => p.n).concat(c.dropped.map((d) => d.n)).sort((x, y) => x - y), [1024, 4096, 16384, 65536], 'the full n grid');
        for (const p of c.points) { assert.equal(p.zeroAlloc, true, 'n ' + p.n); assert.equal(p.ops, 1048576); assert.ok(p.opsPerMs > 0); }
        assert.ok(c.points.length >= 1);
        DIM.vacuityCheck(c);
    });
}

// ---------------------------------------------------------------- A6: retention churn
// per member and per universe of the sweep x 3 key distributions (uniform / clustered / stride, one literal seed): fill + 4096 delete-then-add
// cycles leave size === n and byteLength === the byteLength right after the fill; a drain leaves size 0.
// Burst 8 U1..U5 (plan C-56, AD-27 (1), AD-30; spec u2-planner-delta.md ASSERTIONS): every expected value below is a
// literal or a formula stated here, none is read back from the generator (LEDGER Law 2).
const CHURN_N = 1024;
const CHURN_SEED = 0x1badb002;
const CHURN_DISTS = ['uniform', 'clustered', 'stride'];
const CHURN_SWEEP = [2 ** 16, 2 ** 20, 2 ** 24, 2 ** 28, 2 ** 30];
// U2: literal stride chunk counts per universe (hand-written, not floor(U / 65536))
const STRIDE_CHUNKS = { 65536: 1, 1048576: 16, 16777216: 256, 268435456: 1024, 1073741824: 1024 };
function retentionCheck(obj, op, n, cycles) {
    const before = obj.byteLength;
    for (let i = 0; i < cycles; i++) op();
    return { sizeOk: obj.size === n, bytesOk: obj.byteLength === before, before, after: obj.byteLength };
}
const churnOpts = (u, seed) => ({ seed: seed === undefined ? CHURN_SEED : seed, universe: u, n: CHURN_N });
// U2 predicates, computed from the returned arrays only
function isClusteredShape(keys, spare, u) {
    for (let i = 0; i < keys.length; i++) if (keys[i] !== keys[0] + i) return false;
    for (let j = 0; j < spare.length; j++) if (spare[j] !== keys[0] + keys.length + j) return false;
    return keys[0] + 2 * keys.length <= u;
}
function isStrideShape(keys, spare, chunks) {
    const seq = (i) => (i % chunks) * 65536 + Math.floor(i / chunks);
    for (let i = 0; i < keys.length; i++) if (keys[i] !== seq(i)) return false;
    for (let j = 0; j < spare.length; j++) if (spare[j] !== seq(j + keys.length)) return false;
    return true;
}
const churnHash = (ch) => createHash('sha256')
    .update(new Uint8Array(ch.keys.buffer, ch.keys.byteOffset, ch.keys.byteLength))
    .update(new Uint8Array(ch.spare.buffer, ch.spare.byteOffset, ch.spare.byteLength)).digest('hex');
const sameU32 = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

for (const m of MEMBERS5) {
    test('A6 U1 ' + m + ': 4096 delete-then-add cycles keep size === n and byteLength over 5 universes x 3 distributions; drain leaves 0', () => {
        let runs = 0;
        for (const u of CHURN_SWEEP) {
            let first = null;
            for (const d of CHURN_DISTS) {
                const tag = m + ' U=' + u + ' ' + d;
                const ch = makeChurn(m, churnOpts(u), d);
                assert.equal(ch.obj.size, CHURN_N, tag + ' size after the fill');
                const r = retentionCheck(ch.obj, ch.op, CHURN_N, 4096);
                assert.equal(r.sizeOk, true, tag + ' size');
                assert.equal(r.bytesOk, true, tag + ' bytes ' + r.before + ' -> ' + r.after);
                assert.equal(ch.sink(), 4096, tag + ' every delete found its key');
                let drained = 0;
                for (let k = ch.obj.min(); k !== undefined; k = ch.obj.min()) { ch.obj.delete(k); drained++; }
                assert.equal(drained, CHURN_N, tag + ' drain count');
                assert.equal(ch.obj.size, 0, tag + ' size after the drain');
                if (first === null) first = ch;
                else {
                    assert.equal(ch.bytes, first.bytes, tag + ' bytes equal across the distributions');
                    assert.deepEqual(ch.ctor.args, first.ctor.args, tag + ' ctor.args equal across the distributions');
                }
                runs++;
            }
        }
        // a literal, not a function of the sweep length: an unsupported point must FAIL above, never shrink this count (BA-33)
        assert.equal(runs, 15);
    });
}
test('A6 U1 control: a wrapper whose backing array grows fails the same check; RoaringSet pools (0, 1) throw RangeError on three sparse fills', () => {
    assert.deepEqual([...UNIVERSE_SWEEP], CHURN_SWEEP, 'the literal sweep equals UNIVERSE_SWEEP');
    let grow = 0;
    const fake = { size: 5, get byteLength() { return 1000 + grow; } };
    const r = retentionCheck(fake, () => { grow += 8; }, 5, 4096);
    assert.equal(r.bytesOk, false);
    assert.equal(r.sizeOk, true);
    const fill = (keys) => () => { const small = new RoaringSet(2 ** 20, 0, 1); for (const k of keys) small.add(k); };
    assert.throws(fill(seedKeys(2 ** 20, 2048, SEED)), RangeError, 'seedKeys fill');
    const run = new Uint32Array(1024);
    for (let i = 0; i < 1024; i++) run[i] = 65024 + i; // 65024..66047 straddles the chunk border at 65536
    assert.throws(fill(run), RangeError, 'consecutive run over a chunk border');
    const stride = new Uint32Array(1024);
    for (let i = 0; i < 1024; i++) stride[i] = (i % 16) * 65536 + (i >>> 4); // 16 chunks x 64 keys
    assert.throws(fill(stride), RangeError, 'stride layout');
});

test('A6 U2 clustered: keys[i] === keys[0] + i, spare[j] === keys[0] + 1024 + j, keys[0] + 2048 <= U; seeded base; tight-U range', () => {
    for (const u of CHURN_SWEEP) {
        const ch = makeChurn('StratifiedBitset', churnOpts(u), 'clustered');
        const tag = 'clustered U=' + u;
        assert.equal(ch.keys.length, 1024, tag);
        assert.equal(ch.spare.length, 1024, tag);
        for (let i = 0; i < 1024; i++) assert.equal(ch.keys[i], ch.keys[0] + i, tag + ' keys[' + i + ']');
        for (let j = 0; j < 1024; j++) assert.equal(ch.spare[j], ch.keys[0] + 1024 + j, tag + ' spare[' + j + ']');
        assert.ok(ch.keys[0] + 2048 <= u, tag + ' block fits the universe');
    }
    // AD-30 CORRECTION: W = n + spare.length, base in [0, U - W]: at U === W the base is 0, at U === W + 1 it is 0 or 1
    for (let s = 1; s <= 64; s++) {
        const t0 = makeChurn('StratifiedBitset', { seed: s, universe: 2048, n: 1024 }, 'clustered');
        assert.equal(t0.spare.length, 1024, 'tight U=2048 seed ' + s + ' spare.length');
        assert.equal(t0.keys[0], 0, 'tight U=2048 seed ' + s + ': W === U -> base 0');
        const t1 = makeChurn('StratifiedBitset', { seed: s, universe: 2049, n: 1024 }, 'clustered');
        assert.ok(t1.keys[0] + 2048 <= 2049, 'tight U=2049 seed ' + s + ': base ' + t1.keys[0]);
    }
    const a = makeChurn('StratifiedBitset', churnOpts(2 ** 30, 0x1badb002), 'clustered');
    const b = makeChurn('StratifiedBitset', churnOpts(2 ** 30, 0xdeadbeef), 'clustered');
    assert.notEqual(a.keys[0], b.keys[0], 'the clustered base is seeded (U 2^30)');
});
test('A6 U2 stride: keys[i] === (i % chunks) * 65536 + floor(i / chunks) with literal chunk counts; spare the same at i + 1024; seed ignored', () => {
    for (const u of CHURN_SWEEP) {
        const chunks = STRIDE_CHUNKS[u];
        assert.ok(chunks >= 1, 'literal table covers U=' + u);
        const a = makeChurn('StratifiedBitset', churnOpts(u, 0x1badb002), 'stride');
        const b = makeChurn('StratifiedBitset', churnOpts(u, 0xdeadbeef), 'stride');
        const tag = 'stride U=' + u + ' chunks=' + chunks;
        assert.equal(a.keys.length, 1024, tag);
        assert.equal(a.spare.length, 1024, tag);
        for (let i = 0; i < 1024; i++) {
            assert.equal(a.keys[i], (i % chunks) * 65536 + Math.floor(i / chunks), tag + ' keys[' + i + ']');
            const s = i + 1024;
            assert.equal(a.spare[i], (s % chunks) * 65536 + Math.floor(s / chunks), tag + ' spare[' + i + ']');
        }
        assert.equal(sameU32(a.keys, b.keys), true, tag + ' keys equal for two seeds');
        assert.equal(sameU32(a.spare, b.spare), true, tag + ' spare equal for two seeds');
    }
});
test('A6 U2 ops: after 4096 ops keys / spare equal their snapshots and min() / max() the snapshot min / max; after 1024 ops keys equal the spare snapshot', () => {
    for (const d of CHURN_DISTS) {
        for (const u of CHURN_SWEEP) {
            const tag = d + ' U=' + u;
            const ch = makeChurn('StratifiedBitset', churnOpts(u), d);
            const k0 = ch.keys.slice(), s0 = ch.spare.slice();
            let lo = k0[0], hi = k0[0];
            for (const v of k0) { if (v < lo) lo = v; if (v > hi) hi = v; }
            for (let i = 0; i < 1024; i++) ch.op();
            assert.equal(sameU32(ch.keys, s0), true, tag + ' after 1024 ops keys === the spare snapshot');
            for (let i = 0; i < 3072; i++) ch.op();
            assert.equal(sameU32(ch.keys, k0), true, tag + ' keys after 4096 ops');
            assert.equal(sameU32(ch.spare, s0), true, tag + ' spare after 4096 ops');
            assert.equal(ch.obj.min(), lo, tag + ' min()');
            assert.equal(ch.obj.max(), hi, tag + ' max()');
        }
    }
});
test('A6 U2 control: the predicates are true / false on hand-built arrays; uniform is neither shape; clustered is not stride; stride is not clustered above 2^16', () => {
    const ck = new Uint32Array(1024), cs = new Uint32Array(1024);
    for (let i = 0; i < 1024; i++) { ck[i] = 5000 + i; cs[i] = 5000 + 1024 + i; }
    assert.equal(isClusteredShape(ck, cs, 65536), true);
    const ck2 = ck.slice(); ck2[7] += 1;
    assert.equal(isClusteredShape(ck2, cs, 65536), false);
    assert.equal(sameU32(ck, ck2), false, 'sameU32 sees one differing key');
    assert.equal(sameU32(ck, ck.subarray(0, 1023)), false, 'sameU32 sees a length difference');
    assert.equal(sameU32(ck, ck.slice()), true, 'sameU32 on equal arrays');
    assert.equal(isClusteredShape(ck, cs, 5000 + 2047), false, 'a block that does not fit U');
    const sk = new Uint32Array(1024), ss = new Uint32Array(1024);
    for (let i = 0; i < 1024; i++) { sk[i] = (i % 4) * 65536 + Math.floor(i / 4); ss[i] = ((i + 1024) % 4) * 65536 + Math.floor((i + 1024) / 4); }
    assert.equal(isStrideShape(sk, ss, 4), true);
    assert.equal(isStrideShape(sk, ss, 8), false);
    const ss2 = ss.slice(); ss2[0] += 1;
    assert.equal(isStrideShape(sk, ss2, 4), false);
    for (const u of CHURN_SWEEP) {
        const chunks = STRIDE_CHUNKS[u];
        const un = makeChurn('StratifiedBitset', churnOpts(u), 'uniform');
        assert.equal(isClusteredShape(un.keys, un.spare, u), false, 'uniform is not clustered, U=' + u);
        assert.equal(isStrideShape(un.keys, un.spare, chunks), false, 'uniform is not stride, U=' + u);
        const cl = makeChurn('StratifiedBitset', churnOpts(u), 'clustered');
        assert.equal(isStrideShape(cl.keys, cl.spare, chunks), false, 'clustered is not stride, U=' + u);
        const st = makeChurn('StratifiedBitset', churnOpts(u), 'stride');
        // at U 2^16 the stride layout is one chunk, which also IS a consecutive run
        assert.equal(isClusteredShape(st.keys, st.spare, u), u === 65536, 'stride vs the clustered predicate, U=' + u);
    }
});

const GOLD_UNIFORM = {
    65536: 'a36c38ff55f79fe8996fc50b3c5e73b7d098099ff5c38daa8874420d0762f3bf',
    16777216: '79ad485e4960b50db01891288f0d06184f6cb3919d9904e11bd3749235d339ef',
    1073741824: 'd7ec683e770eb316d57d9eb422383794aea7c4f458d37ba004715998762441eb',
};
const GOLD_NAMES = [...MEMBERS5, 'Scapegoat'];
// frozen literals: sha256(keys bytes + spare bytes) of the 2-argument draw of the pre-axis build 90e27ef (Subjects 828904daa9ea0319)
test('A6 U3 default draw: makeChurn(name, o), (name, o, undefined) and (name, o, "uniform") hash to the frozen literal at 3 points x 6 names', () => {
    for (const ustr of Object.keys(GOLD_UNIFORM)) {
        const u = Number(ustr);
        for (const name of GOLD_NAMES) {
            const o = churnOpts(u);
            const tag = name + ' U=' + u;
            assert.equal(churnHash(makeChurn(name, o)), GOLD_UNIFORM[ustr], tag + ' 2 arguments');
            assert.equal(churnHash(makeChurn(name, o, undefined)), GOLD_UNIFORM[ustr], tag + ' undefined');
            assert.equal(churnHash(makeChurn(name, o, 'uniform')), GOLD_UNIFORM[ustr], tag + ' uniform');
        }
    }
});
test('A6 U3 control: the clustered and the stride draw each differ from the frozen literal', () => {
    for (const ustr of Object.keys(GOLD_UNIFORM)) {
        const u = Number(ustr);
        for (const name of GOLD_NAMES) {
            for (const d of ['clustered', 'stride']) {
                assert.notEqual(churnHash(makeChurn(name, churnOpts(u), d)), GOLD_UNIFORM[ustr], name + ' U=' + u + ' ' + d);
            }
        }
    }
});

test('A6 U4 door: an unknown distribution throws the exact message, also with opts null; an opts key distribution is "unknown option" on four makers; the stride cap throws', () => {
    for (const v of ['zipf', 'Uniform', '', null, 0]) {
        const want = '[bench] makeChurn: unknown distribution: ' + String(v) + '; valid values: uniform, clustered, stride';
        const isWant = (e) => e instanceof Error && e.message === want;
        assert.throws(() => makeChurn('StratifiedBitset', churnOpts(65536), v), isWant, 'value ' + String(v));
        assert.throws(() => makeChurn('StratifiedBitset', null, v), isWant, 'value ' + String(v) + ' with opts null');
    }
    const o = { ...churnOpts(65536), distribution: 'stride' };
    assert.throws(() => makeSubject('StratifiedBitset', o), /unknown option: distribution/, 'makeSubject');
    assert.throws(() => makeBaseline('Scapegoat', o), /unknown option: distribution/, 'makeBaseline');
    assert.throws(() => makeCounterFoil('StratifiedBitset', o), /unknown option: distribution/, 'makeCounterFoil');
    assert.throws(() => makeChurn('StratifiedBitset', o), /unknown option: distribution/, 'makeChurn');
    assert.throws(() => makeChurn('StratifiedBitset', { seed: CHURN_SEED, universe: 200000, n: 199000 }, 'stride'),
        (e) => e instanceof Error && e.message.startsWith('[bench] makeChurn: stride holds at most'), 'stride cap');
});
test('A6 U4 control: the three valid values and undefined do not throw', () => {
    for (const v of [undefined, 'uniform', 'clustered', 'stride']) {
        assert.doesNotThrow(() => makeChurn('StratifiedBitset', churnOpts(65536), v), 'value ' + String(v));
    }
});

// U5: Dimensions.mjs holds exactly three makeChurn( call sites and no quoted distribution name.
// Comment lines: a line whose trimmed text starts with "//", "/*" or "*" is blanked; a trailing comment on a code line
// is NOT stripped (fail closed). Scanner rule: from each `makeChurn(` find the matching `)` counting only "(" and ")"
// (no string awareness); the argument text is whitespace-collapsed. Offenders: an unbalanced call, a call whose
// argument text is not in the allowed list, a repeat of an allowed call, an allowed call that is missing.
// Any other mention of the identifier on a code line (an alias, makeChurn.call(, makeChurn?.() counts; more than one
// (the import list) is an offender. A call on a line that starts with /* or * is not seen.
const CHURN_CALLS = ['name, point', 'member, { ...point, n }', 'member, point'];
function churnCallOffenders(text) {
    const code = text.split('\n').map((l) => { const t = l.trim(); return t.startsWith('//') || t.startsWith('/*') || t.startsWith('*') ? '' : l; }).join('\n');
    const re = /\bmakeChurn\s*\(/g;
    const out = [], seen = new Set();
    let mt;
    while ((mt = re.exec(code)) !== null) {
        let depth = 1, p = re.lastIndex;
        for (; p < code.length && depth > 0; p++) { if (code[p] === '(') depth++; else if (code[p] === ')') depth--; }
        if (depth > 0) { out.push('unbalanced call at ' + mt.index); continue; }
        const args = code.slice(re.lastIndex, p - 1).replace(/\s+/g, ' ').trim();
        if (!CHURN_CALLS.includes(args)) out.push('call not allowed: ' + args);
        else if (seen.has(args)) out.push('repeated call: ' + args);
        else seen.add(args);
    }
    for (const c of CHURN_CALLS) if (!seen.has(c)) out.push('missing call: ' + c);
    const bare = (code.match(/\bmakeChurn\b(?!\s*\()/g) || []).length;
    if (bare > 1) out.push('makeChurn named outside a direct call ' + bare + ' times (at most 1: the import list)');
    return out;
}
function churnQuotedOffenders(text) {
    const out = [];
    for (const w of ['clustered', 'stride']) for (const q of ["'", '"', '`']) if (text.includes(q + w + q)) out.push('quoted ' + q + w + q);
    return out;
}
const GOOD_CALLS = 'const a = makeChurn(name, point);\nconst b = makeChurn(member, { ...point, n });\nconst c = makeChurn(\n    member, point);\n';
test('A6 U5 static: Dimensions.mjs holds exactly the three allowed makeChurn( calls and no quoted clustered / stride', () => {
    const text = readFileSync(new URL('../benchmark/Dimensions.mjs', import.meta.url), 'utf8');
    assert.deepEqual(churnCallOffenders(text), [], 'makeChurn( call sites');
    assert.deepEqual(churnQuotedOffenders(text), [], 'quoted distribution names');
});
test('A6 U5 control: the checker names exactly one offender for each bad hand-built text and none for the good one', () => {
    assert.deepEqual(churnCallOffenders(GOOD_CALLS), [], 'three good calls');
    assert.deepEqual(churnQuotedOffenders(GOOD_CALLS), [], 'three good calls, quoted');
    assert.deepEqual(churnCallOffenders(GOOD_CALLS + "makeChurn(member, point, 'stride');\n"), ["call not allowed: member, point, 'stride'"], '3-argument call');
    assert.deepEqual(churnCallOffenders(GOOD_CALLS + 'makeChurn(member, point);\n'), ['repeated call: member, point'], '4th two-argument call');
    assert.equal(churnCallOffenders(GOOD_CALLS + 'makeChurn(member, point\n').length, 1, 'unbalanced parens');
    assert.ok(churnCallOffenders(GOOD_CALLS + 'makeChurn(member, point\n')[0].startsWith('unbalanced call at '), 'unbalanced kind');
    assert.equal(churnCallOffenders(GOOD_CALLS + '// makeChurn(a, b, c)\n * makeChurn(a, b, c)\n').length, 0, 'comment lines are skipped');
    assert.deepEqual(churnQuotedOffenders('const d = "clustered";\n'), ['quoted "clustered"'], 'double-quoted form');
    assert.equal(churnQuotedOffenders("x = 'stride';").length, 1, 'single-quoted form');
    assert.equal(churnQuotedOffenders('x = `stride`;').length, 1, 'backtick form');
    assert.deepEqual(churnCallOffenders('const a = makeChurn(name, point);\n'),
        ['missing call: member, { ...point, n }', 'missing call: member, point'], 'two allowed calls missing');
    assert.equal(churnCallOffenders('import { makeChurn } from "./Subjects.mjs";\n' + GOOD_CALLS).length, 0, 'the import list is the one allowed mention');
    assert.deepEqual(churnCallOffenders('import { makeChurn } from "./Subjects.mjs";\n' + GOOD_CALLS + 'const f = makeChurn;\n'),
        ['makeChurn named outside a direct call 2 times (at most 1: the import list)'], 'an alias is an offender');
    assert.deepEqual(churnCallOffenders('import { makeChurn } from "./Subjects.mjs";\n' + GOOD_CALLS + 'makeChurn.call(null, member, point, d);\n'),
        ['makeChurn named outside a direct call 2 times (at most 1: the import list)'], 'makeChurn.call( is an offender');
    assert.deepEqual(churnCallOffenders('import { makeChurn } from "./Subjects.mjs";\n' + GOOD_CALLS + 'makeChurn?.(m, p, d);\n'),
        ['makeChurn named outside a direct call 2 times (at most 1: the import list)'], 'makeChurn?.( is an offender');
});

// BA-49: pin the export set of benchmark/Subjects.mjs (plan C-56 / AD-30 (1): no opts key, no new export).
// The literal is the 16 names of .handoff/evidence/bench-adopt-9/ba49-export-oracle.md (plan C-8 ten functions + the six
// constants of the frozen pre-axis build 90e27ef). Never derived from the live module (LEDGER Law 2).
const SUBJECTS_EXPORTS = [
    'CHURN_SPARE_MAX', 'RING_FULL', 'RING_QUICK', 'SEED_KEYS_MAX', 'TRACE_POOL', 'TRACE_UNIVERSE',
    'answerHash', 'backingBytes', 'construct', 'ctorArgs', 'makeBaseline', 'makeChurn', 'makeCounterFoil',
    'makeSubject', 'seedKeys', 'traceHash',
];
// Order: every "added export: <name>" in the order of actual, then every "missing export: <name>" in the order of
// expected. Whole-name exact compare (Array includes on strings), no prefix or regex match.
function exportOffenders(actual, expected) {
    const out = [];
    for (const n of actual) if (!expected.includes(n)) out.push('added export: ' + n);
    for (const n of expected) if (!actual.includes(n)) out.push('missing export: ' + n);
    return out;
}
test('A6 U6 export pin: Subjects.mjs exports exactly the 16 names of the frozen pre-axis build (no new export)', () => {
    assert.equal(SUBJECTS_EXPORTS.length, 16, 'literal has 16 names');
    assert.equal(new Set(SUBJECTS_EXPORTS).size, 16, 'literal has no duplicates');
    // Object.keys of a namespace lists every export, a later "export default" included.
    assert.deepEqual(exportOffenders(Object.keys(SUBJECTS_NS), SUBJECTS_EXPORTS), [], 'export set');
});
test('A6 U6 control: exportOffenders names exactly one offender list for each hand-built export set', () => {
    const E = SUBJECTS_EXPORTS;
    assert.deepEqual(exportOffenders(E.concat('churnDraw'), E), ['added export: churnDraw'], 'added churnDraw');
    assert.deepEqual(exportOffenders(E.filter((n) => n !== 'makeChurn'), E), ['missing export: makeChurn'], 'missing makeChurn');
    assert.deepEqual(exportOffenders(E.map((n) => n === 'makeChurn' ? 'makeChurnX' : n), E),
        ['added export: makeChurnX', 'missing export: makeChurn'], 'prefix is not the name');
    assert.deepEqual(exportOffenders(E.concat('default'), E), ['added export: default'], 'added default');
    assert.deepEqual(exportOffenders(E.slice().reverse(), E), [], 'same set reordered');
});

// ---------------------------------------------------------------- source pins (mutants 19, 30)
test('Source pins: runDimension calls vacuityCheck then spaceCheck; no process.exit( in Bench.mjs; spawnCell passes timeout', () => {
    const dsrc = readFileSync(new URL('../benchmark/Dimensions.mjs', import.meta.url), 'utf8');
    const body = dsrc.slice(dsrc.indexOf('export async function runDimension'));
    const iv = body.indexOf('vacuityCheck(cell);'), is = body.indexOf('spaceCheck(cell);');
    assert.ok(iv > 0 && is > iv, 'vacuityCheck(cell) then spaceCheck(cell) in runDimension');
    assert.ok(body.indexOf("default: throw new Error('[bench] unknown dimension '") > 0);
    const bsrc = readFileSync(new URL('../benchmark/Bench.mjs', import.meta.url), 'utf8');
    const code = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.equal(/\bprocess\.exit\s*\(/.test(code(bsrc)), false, 'no process.exit( call (LEDGER #67)');
    const rsrc = readFileSync(new URL('../benchmark/Report.mjs', import.meta.url), 'utf8');
    assert.equal(/\bprocess\.exit\s*\(/.test(code(rsrc)), false);
    assert.match(bsrc, /spawnSync\(process\.execPath, args, \{[^}]*\btimeout:/);
});

test('Bench drift pins: driftFraction (0, 5) -> 0, (5, NaN) -> 0, (5, 6) -> 0.2, driftExceeds boundary at 10%', () => {
    assert.equal(BENCH.driftFraction(0, 5), 0);
    assert.equal(BENCH.driftFraction(-1, 5), 0);
    assert.equal(BENCH.driftFraction(5, NaN), 0);
    assert.equal(BENCH.driftFraction(5, Infinity), 0);
    assert.equal(BENCH.driftFraction(5, 6), 0.2);
    assert.equal(BENCH.driftFraction(4, 3), 0.25);
    assert.equal(BENCH.DRIFT_LIMIT, 0.10);
    assert.equal(BENCH.driftExceeds(5, 5.5), false, 'exactly 10% is not above the limit');
    assert.equal(BENCH.driftExceeds(5, 5.6), true);
    assert.equal(BENCH.driftExceeds(5, 4.4), true);
    assert.equal(BENCH.driftExceeds(0, 5), false);
});
test('Bench parseCellResult: bad JSON is a named failure', () => {
    assert.deepEqual(BENCH.parseCellResult('M', 'D1', ' {"a":1}\n'), { a: 1 });
    for (const bad of ['', 'x', '{"a":1}\n{"a":2}']) {
        assert.throws(() => BENCH.parseCellResult('M', 'D1', bad), (e) => e.message.startsWith('[bench] cell M/D1 bad JSON: '));
    }
});

// ---------------------------------------------------------------- fixture payload (AD-23 shapes), distinct value per column
const SUBJ = MEMBERS5;
let REAL = null;
function realKernels() {
    if (REAL === null) REAL = { w: witnessCell('XFastTrie', { quick: true, seed: QSEED }), m: memoryCell('XFastTrie', { quick: true, seed: QSEED }) };
    return REAL;
}
const clone = (x) => JSON.parse(JSON.stringify(x));
function fixtureResults() {
    const R = realKernels();
    const out = {};
    SUBJ.forEach((m, i) => {
        const o = 10 * i;
        const base = { member: m, baseline: 'Scapegoat' };
        out[m + '/D1'] = { ...base, dim: 'D1', unit: 'ns/op', universe: 1048576, n: 16384, quick: true, bytes: 100000 + i, op: 'successor',
            subject: { p50: 1.5 + o, p90: 2.5 + o, p99: 3.5 + o, p999: 4.5 + o, p9999: NA, max: 5.5 + o },
            subjectGc: { p50: 1.1, p90: 1.2, p99: 6.5 + o, p999: 6.6, p9999: NA, max: 7.5 + o },
            ci: { lo: 8.5 + o, hi: 9.5 + o, rciw: 0.25 }, vsPrimary: { significant: true, p: 0.0004 }, vsStrong: { significant: false, p: 0.5 },
            witness: { ...clone(R.w), member: m }, _check: [1] };
        out[m + '/D2'] = { ...base, dim: 'D2', unit: 'ns/op', universe: 1048576, n: 16384, quick: true, bytes: 200000 + i,
            drift: 1.25 + i, baselineDrift: 9.75 + i, points: [{ ops: 1024, nsPerOp: 10 + i }, { ops: 2048, nsPerOp: 12 + i }], _check: [1] };
        out[m + '/D3'] = { ...clone(R.m), member: m, dim: 'D3', unit: 'bytes', baseline: 'Scapegoat' };
        out[m + '/D4'] = { ...base, dim: 'D4', unit: 'ns', universe: 1048576, n: 4096, quick: true, bytes: 300000 + i,
            strideSweep: [{ workingSet: 256, nsPerElem: 3.5 + i, band: 'L1', bytes: 1 }, { workingSet: 1024, nsPerElem: 4.5 + i, band: 'L2', bytes: 2 }],
            tiers: { L1: { ratio: 1.25 + i }, L2: { ratio: 2.25 + i }, L3: NA, DRAM: { ratio: 4.25 + i } },
            denseNsPerOp: 5.5 + o, randomNsPerOp: 6.5 + o, gap: 7.5 + o, _check: [1] };
        out[m + '/D5'] = { ...base, dim: 'D5', unit: 'bytes', universe: NA, baseline: NA, single: { min: 1000 + i, gzip: 400 + i },
            all: { min: 5000 + i, gzip: 2000 + i }, ratio: 0.2, singleLessThanAll: i !== 3, _check: [1] };
        out[m + '/D6'] = { ...base, dim: 'D6', unit: 'B/op', universe: 1048576, quick: false, gcExposed: true,
            points: [{ n: 256, ops: 1048576, bytesPerOp: 0.0123, opsPerMs: 12.5 + i }, { n: 2048, ops: 1048576, bytesPerOp: NA, opsPerMs: 13.5 + i }],
            dropped: [], maxMajor: i === 2 ? 3 : 0, maxPauseMsPerMillion: 0.25 + i, zeroAlloc: i !== 2, _check: [1] };
        out[m + '/D7'] = { ...base, dim: 'D7', unit: 'ns/op', universe: 1048576, n: 16384, quick: true, bytes: 400000 + i,
            keyTypes: { int: 21.5 + o, string: NA, object: NA }, keyTypeReason: 'k' + i + ' reason',
            loadFactors: [0.3, 0.5, 0.7, 0.9].map((lf, k) => ({ loadFactor: lf, live: 100 + k, nsPerOp: 31.5 + k + o })),
            nearFullNs: 41.5 + o, justResizedNs: NA,
            universeSweep: [{ universe: 65536, n: 16384, bytes: 70000 + i, nsPerOp: 11.5 + i },
                { universe: 4294967296, n: 16384, bytes: NA, nsPerOp: NA, reason: 'above-' + i }], _check: [1] };
        const w = (v) => ({ nsPerOp: v });
        const d8 = { successor: w(1.5 + i), ordered: w(2.5 + i), minDrain: w(3.5 + i), gap: w(4.5 + i), churn: w(5.5 + i),
            membership: m === 'StratifiedBitset' ? { nsPerOp: 6.5, foil: 'Set', foilNsPerOp: 7.5 } : NA };
        out[m + '/D8'] = { ...base, dim: 'D8', unit: 'ns/op', universe: 1048576, n: 16384, quick: true, bytes: 500000 + i, ...d8, _check: [1] };
    });
    return out;
}
function fixturePayload() {
    const results = fixtureResults();
    const witnessRuns = {};
    for (const m of SUBJ) witnessRuns[m] = [results[m + '/D1'].witness];
    return {
        meta: { seed: 0x9e3779b1, node: 'v0.0.0', arch: 'x64', platform: 'linux', cpuModel: 'FixtureCPU', cpuCount: 3, universe: NA,
            date: '2026-01-02T03:04:05.000Z', load1: 0.5, runs: 2,
            sentinel: { cell: 'StratifiedBitset/D1', firstP50: 4, secondP50: 6, drift: 0.5, limit: 0.1 } },
        subjects: SUBJ, results, witnessRuns,
    };
}
const dirt = (html) => ['undefined', 'NaN', '[object Object]', '>null<', 'Infinity'].filter((w) => html.includes(w));
const td = (...c) => '<tr>' + c.map((x) => '<td>' + x + '</td>').join('') + '</tr>';
function sectionOf(html, dim) {
    const a = html.indexOf('<section><h2>' + dim + ' -- ');
    assert.ok(a >= 0, 'section ' + dim);
    return html.slice(a, html.indexOf('</section>', a));
}
const dataRows = (sec) => (sec.match(/<tr>.*?<\/tr>/g) || []).filter((r) => r.includes('<td>'));
const f2 = (x) => x.toFixed(2); // spec: 1 <= x < 1000 prints two decimals

test('A9 renderHtml: a hand-built AD-23 fixture holds no undefined / NaN / [object Object] / null', () => {
    const html = REPORT.renderHtml(fixturePayload());
    assert.deepEqual(dirt(html), []);
    assert.ok(html.startsWith('<!doctype html>') && html.endsWith('</body></html>'));
    const p = fixturePayload();
    for (const m of SUBJ) { delete p.results[m + '/D3'].theoreticalMinPerLive; delete p.results[m + '/D3'].heapAfterClearKB; }
    assert.deepEqual(dirt(REPORT.renderHtml(p)), [], 'no theoreticalMinPerLive / heapAfterClearKB');
});

test('A9 renderHtml: a D3 cell without bytesPerLive throws [report] D3 cell of <member>: bytesPerLive is required; n/a is accepted', () => {
    const p = fixturePayload();
    delete p.results['vEBTree/D3'].bytesPerLive;
    const e = msgOf(() => REPORT.renderHtml(p));
    assert.ok(e instanceof Error);
    assert.ok(e.message.startsWith('[report] D3 cell of vEBTree: bytesPerLive is required'), e.message);
    p.results['vEBTree/D3'].bytesPerLive = NA; // control: the string n/a repairs it
    assert.equal(typeof REPORT.renderHtml(p), 'string');
    assert.throws(() => REPORT.renderHtml(null), TypeError);
    assert.throws(() => REPORT.renderHtml({}, 5), TypeError);
    assert.throws(() => REPORT.renderSvg({ type: 'pie' }), /^Error: \[report\] unknown chart type pie$/);
});

test('A9 renderHtml: D1 / D2 / D4 / D5 / D6 / D7 / D8 rows, cell by cell (distinct value per column)', () => {
    const html = REPORT.renderHtml(fixturePayload());
    const d1 = SUBJ.map((m, i) => td(m, '1048576', String(100000 + i), f2(1.5 + 10 * i), f2(2.5 + 10 * i), f2(3.5 + 10 * i), f2(4.5 + 10 * i), NA,
        f2(5.5 + 10 * i), f2(6.5 + 10 * i), f2(7.5 + 10 * i), f2(8.5 + 10 * i) + '..' + f2(9.5 + 10 * i), '0.2500', 'sig p=&lt;.001', 'ns p=0.500'));
    assert.deepEqual(dataRows(sectionOf(html, 'D1')), d1);
    const d2 = SUBJ.map((m, i) => td(m, '1048576', String(200000 + i), f2(1.25 + i), f2(9.75 + i)));
    assert.deepEqual(dataRows(sectionOf(html, 'D2')), d2);
    const d4 = SUBJ.map((m, i) => td(m, '1048576', String(300000 + i), 'L1/L2', f2(1.25 + i), f2(2.25 + i), NA, f2(4.25 + i), f2(5.5 + 10 * i), f2(6.5 + 10 * i), f2(7.5 + 10 * i)));
    assert.deepEqual(dataRows(sectionOf(html, 'D4')), d4);
    const d5 = SUBJ.map((m, i) => td(m, String(1000 + i), String(400 + i), String(5000 + i), String(2000 + i), '0.200', i === 3 ? 'no' : 'yes'));
    assert.deepEqual(dataRows(sectionOf(html, 'D5')), d5, 'D5: single min / gz / all min / gz / ratio / verdict, one false row');
    const d6 = SUBJ.map((m, i) => td(m, i === 2 ? 'false' : 'true', 'n 256: 0.0123 / n 2048: n/a', i === 2 ? '3' : '0', f2(0.25 + i).replace(/^(\d)\.(\d\d)$/, (s) => s)));
    // maxPauseMsPerMillion: 0.25 -> "0.2500" (x < 1: four decimals); 1.25.. -> two decimals
    d6[0] = td(SUBJ[0], 'true', 'n 256: 0.0123 / n 2048: n/a', '0', '0.2500');
    assert.deepEqual(dataRows(sectionOf(html, 'D6')), d6);
    assert.equal((sectionOf(html, 'D6').match(/<td>false<\/td>/g) || []).length, 1, 'exactly one false cell');
    assert.equal(dataRows(sectionOf(html, 'D6')).length, 5);
    const d8 = SUBJ.map((m, i) => td(m, '1048576', String(500000 + i), f2(1.5 + i), f2(2.5 + i), f2(3.5 + i), f2(4.5 + i), f2(5.5 + i),
        m === 'StratifiedBitset' ? '6.50 (Set 7.50)' : NA));
    // WORKLOADS order: successor, ordered, minDrain, gap, churn, membership (the imported list is the order of the columns)
    assert.deepEqual(WORKLOADS, ['successor', 'ordered', 'minDrain', 'gap', 'churn', 'membership']);
    assert.deepEqual(dataRows(sectionOf(html, 'D8')), d8);
    const d7sec = sectionOf(html, 'D7');
    const [t1, t2] = d7sec.split('<h3>');
    const d7 = SUBJ.map((m, i) => td(m, '1048576', String(400000 + i), f2(21.5 + 10 * i), NA, NA, f2(31.5 + 10 * i), f2(32.5 + 10 * i), f2(33.5 + 10 * i), f2(34.5 + 10 * i), f2(41.5 + 10 * i), NA));
    assert.deepEqual(dataRows(t1), d7);
    const sw = [];
    SUBJ.forEach((m, i) => { sw.push(td(m, '65536', '16384', String(70000 + i), f2(11.5 + i), 'measured'), td(m, '4294967296', '16384', NA, NA, 'above-' + i)); });
    assert.deepEqual(dataRows(t2), sw);
    assert.ok(t1.includes('<p class="note">string / object keys: k0 reason</p>'));
});

test('A9 renderHtml: D4 tier ratios keep their tier; the D6 note carries the one-cell-per-process condition (AD-25); header and sentinel verdict', () => {
    const html = REPORT.renderHtml(fixturePayload());
    assert.ok(html.includes('The verdict is taken in a process that has run exactly one cell: a process that has run other cells can read a non-zero rate'));
    assert.ok(html.includes('seed 0x9e3779b1 | node v0.0.0 | x64/linux | cpu FixtureCPU x3'));
    assert.ok(html.includes('universe per kernel (no --universe) | runs 2 | load1 0.50 | date 2026-01-02T03:04:05.000Z'));
    assert.ok(html.includes('drift sentinel: StratifiedBitset/D1 p50 4.00 -&gt; 6.00 ns/op, drift 50.0% (disclosure limit 10%) -- ABOVE the disclosure limit: the host drifted during the run'));
    const p = fixturePayload();
    p.meta.sentinel = { cell: 'StratifiedBitset/D1', firstP50: 4, secondP50: 4.2, drift: 0.05, limit: 0.1 };
    const h2 = REPORT.renderHtml(p);
    assert.ok(h2.includes('drift 5.0% (disclosure limit 10%) -- within the disclosure limit'));
    assert.equal(h2.includes('ABOVE the disclosure limit'), false);
    p.meta.sentinel = { cell: 'StratifiedBitset/D1', firstP50: 4, secondP50: 4.4, drift: 0.1, limit: 0.1 };
    assert.ok(REPORT.renderHtml(p).includes('drift 10.0% (disclosure limit 10%) -- within the disclosure limit'), 'drift === limit is not above the limit');
    p.meta.sentinel = NA;
    assert.ok(REPORT.renderHtml(p).includes('drift sentinel: n/a<'));
});

test('A9 renderHtml: markup in the payload is escaped (X7b); a null numeric leaf prints n/a, never the word null (X18); n/a is text in its own cell', () => {
    const p = fixturePayload();
    for (const m of SUBJ) p.results[m + '/D7'].keyTypeReason = 'a <i>bold</i> & c';
    const html = REPORT.renderHtml(p);
    assert.ok(html.includes('string / object keys: a &lt;i&gt;bold&lt;/i&gt; &amp; c'));
    assert.equal(html.includes('<i>'), false);
    const q = fixturePayload();
    q.results['XFastTrie/D2'].drift = null;
    q.results['XFastTrie/D2'].baselineDrift = null;
    q.results['XFastTrie/D2'].bytes = null;
    const h = REPORT.renderHtml(q);
    assert.deepEqual(dirt(h), []);
    assert.equal(dataRows(sectionOf(h, 'D2'))[1], td('XFastTrie', '1048576', NA, NA, NA));
    // a missing cell renders a whole n/a row
    delete q.results['vEBTree/D5'];
    assert.equal(dataRows(sectionOf(REPORT.renderHtml(q), 'D5'))[3], td('vEBTree', NA, NA, NA, NA, NA, NA));
});

test('Bench summarize: kit tables cell by cell; D6 false prints false; a missing cell reads n/a; the --deep reason line only when deep', () => {
    const p = fixturePayload();
    let lines = BENCH.summarize(p);
    const sect = (title) => {
        const a = lines.findIndex((l) => l.startsWith('-- ' + title));
        assert.ok(a >= 0, title);
        let b = a; while (lines[b] !== '') b++;
        return lines.slice(a + 2, b).map((l) => l.trim().split(/\s+/));
    };
    assert.deepEqual(sect('D1 latency'), SUBJ.map((m, i) => [m, f2(1.5 + 10 * i), f2(2.5 + 10 * i), f2(3.5 + 10 * i), f2(4.5 + 10 * i), NA, f2(5.5 + 10 * i), '1048576', String(100000 + i)]));
    assert.deepEqual(sect('D1 fairness'), SUBJ.map((m, i) => [m, f2(8.5 + 10 * i) + '..' + f2(9.5 + 10 * i), '0.2500', 'sig', 'p=<.001', 'ns', 'p=0.500']));
    assert.deepEqual(sect('D2 amortized'), SUBJ.map((m, i) => [m, f2(1.25 + i), f2(9.75 + i), String(200000 + i)]));
    assert.deepEqual(sect('D5 bundle'), SUBJ.map((m, i) => [m, String(400 + i), String(2000 + i), '0.2000', i === 3 ? 'NO' : 'yes']));
    assert.deepEqual(sect('D6 GC'), SUBJ.map((m, i) => [m, i === 2 ? 'false' : 'true', i === 2 ? '3' : '0', i === 0 ? '0.2500' : f2(0.25 + i)]));
    assert.equal(lines.some((l) => l.includes('by construction')), false, 'not deep: no reason line');
    delete p.results['vEBTree/D6'];
    lines = BENCH.summarize(p);
    assert.deepEqual(sect('D6 GC')[3], ['vEBTree', NA]);
    const d = fixturePayload();
    d.results['XFastTrie/D1'].witness.deep = true;
    d.results['XFastTrie/D1'].witness.nSweep = { ...(d.results['XFastTrie/D1'].witness.nSweep || {}), crossover: { Scapegoat: { n: NA } } };
    const dl = BENCH.summarize(d);
    const hit = dl.filter((l) => l.includes('by construction'));
    assert.equal(hit.length, 1);
    assert.ok(hit[0].includes('crossover vs Scapegoat reads n/a for XFastTrie by construction'));
    assert.throws(() => BENCH.summarize(null), TypeError);
    assert.throws(() => BENCH.summarize({ results: null }), TypeError);
});

// ---------------------------------------------------------------- Bench CLI refusals + main guards (spawned, no cell may start)
const fileState = (p) => (existsSync(p) ? 'present:' + statSync(p).mtimeMs : 'absent');
test('Bench CLI refusals: bad --universe / --runs / flags / --member without --cell exit 2, name the reason, start no cell, write no file', () => {
    const before = [fileState(RESULTS_REAL), fileState(REPORT_REAL)];
    const RANGE = '[bench] --universe must be an integer in [65536, ' + TIMED_U_MAX + ']';
    const rows = [
        [['--universe', '65535'], RANGE], [['--universe', String(TIMED_U_MAX + 1)], RANGE], [['--universe', 'abc'], RANGE],
        [['--universe', '65536.5'], RANGE], [['--universe', '1e6'], RANGE], [['--universe', ''], RANGE], [['--universe'], '[bench] --universe needs a value'],
        [['--runs', '0'], '[bench] --runs must be an integer in [1, 16]; got 0'], [['--runs', '17'], '[bench] --runs must be an integer in [1, 16]; got 17'],
        [['--runs', 'x'], '[bench] --runs must be an integer in [1, 16]; got x'],
        [['--w32'], '[bench] unknown flag: --w32; valid flags: '], [['--quick'], '[bench] unknown flag: --quick; valid flags: '],
        [['--deep=1'], '[bench] unknown flag: --deep=1; valid flags: '], [['positional'], '[bench] unknown flag: positional; valid flags: '],
        [['--seed', '4294967296'], '[bench] --seed must be an integer in [0, 2^32-1]; got 4294967296'],
        [['--member', 'vEBTree'], '[bench] --member and --dim need --cell: the parent always runs the whole matrix'],
        [['--dim', 'D1'], '[bench] --member and --dim need --cell: the parent always runs the whole matrix'],
        [['--cell'], '[bench] bad cell: member=undefined dim=undefined'],
        [['--cell', '--member', 'vEBTree', '--dim', 'D9'], '[bench] bad cell: member=vEBTree dim=D9'],
        [['--cell', '--member', 'Nope', '--dim', 'D1'], '[bench] bad cell: member=Nope dim=D1'],
    ];
    for (const [flags, want] of rows) {
        const r = node([BENCH_PATH, ...flags], 30000);
        assert.equal(r.status, 2, flags.join(' ') + ' exit');
        assert.equal((r.stderr || '').trim().startsWith(want), true, flags.join(' ') + ' stderr: ' + (r.stderr || '').slice(0, 200));
        assert.equal(r.stderr.includes('running '), false, 'no cell started');
        assert.equal(r.stdout, '', 'nothing on stdout');
    }
    assert.deepEqual([fileState(RESULTS_REAL), fileState(REPORT_REAL)], before, 'no results.json / report.html written or touched');
    // control: a legal flag set is NOT refused at parse time (a one-cell child on a cheap cell answers with exit 0)
    const ok = node([BENCH_PATH, '--cell', '--member', 'vEBTree', '--dim', 'D5', '--seed', '0x10'], 60000);
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(JSON.parse(ok.stdout.trim()).dim, 'D5');
});

test('Main guards: importing Bench.mjs and Report.mjs runs nothing (no output, no child, no file)', () => {
    const before = [fileState(RESULTS_REAL), fileState(REPORT_REAL)];
    const script = `await import(${JSON.stringify(pathToFileURL(BENCH_PATH).href)}); await import(${JSON.stringify(pathToFileURL(REPORT_PATH).href)}); process.exitCode = 0;`;
    const r = node(['--input-type=module', '-e', script], 60000);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '');
    assert.equal(r.stderr, '');
    assert.deepEqual([fileState(RESULTS_REAL), fileState(REPORT_REAL)], before);
});

// ---------------------------------------------------------------- the stubbed parent (no real cell runs) + Report main()
let TREE = null;
function tree() {
    if (TREE !== null) return TREE;
    const root = mkdtempSync(os.tmpdir() + '/bench-ab4-');
    mkdirSync(root + '/benchmark');
    for (const f of readdirSync(ROOT_DIR + 'benchmark')) if (f.endsWith('.mjs')) copyFileSync(ROOT_DIR + 'benchmark/' + f, root + '/benchmark/' + f);
    // only what the copied benchmark/*.mjs import from ../test/: Witness.mjs -> ../test/witness.mjs -> ./helpers/tierStream.mjs (no imports);
    // witness.mjs's other imports are packages or ../LogLogN.js
    mkdirSync(root + '/test/helpers', { recursive: true });
    copyFileSync(ROOT_DIR + 'test/witness.mjs', root + '/test/witness.mjs');
    copyFileSync(ROOT_DIR + 'test/helpers/tierStream.mjs', root + '/test/helpers/tierStream.mjs');
    copyFileSync(ROOT_DIR + 'LogLogN.js', root + '/LogLogN.js');
    copyFileSync(ROOT_DIR + 'package.json', root + '/package.json');
    symlinkSync(ROOT_DIR + 'node_modules', root + '/node_modules');
    writeFileSync(root + '/stub.mjs', `import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { readFileSync, appendFileSync } from 'node:fs';
const cfg = JSON.parse(readFileSync(process.env.STUB_CFG, 'utf8'));
const seen = {};
cp.spawnSync = function (cmd, args, o) {
  const member = args[args.indexOf('--member') + 1], dim = args[args.indexOf('--dim') + 1];
  const key = member + '/' + dim;
  seen[key] = (seen[key] || 0) + 1;
  appendFileSync(cfg.log, JSON.stringify({ exec: cmd === process.execPath, args, keys: Object.keys(o).sort(), timeout: o.timeout, encoding: o.encoding, maxBuffer: o.maxBuffer }) + '\\n');
  const f = cfg.fault;
  const hit = f && f.key === key && f.occ === seen[key];
  const cell = JSON.parse(JSON.stringify(cfg.cells[key]));
  if (dim === 'D1') cell.witness = { ...cell.witness, tag: seen[key] };
  if (key === cfg.driftKey && seen[key] === cfg.driftOcc) cell.subject.p50 = cfg.driftP50;
  let stdout = JSON.stringify(cell) + '\\n', status = 0, error, stderr = '';
  if (hit) {
    if (f.kind === 'status1') { status = 1; stderr = 'boom'; }
    else if (f.kind === 'twolines') stdout = stdout + stdout;
    else if (f.kind === 'empty') stdout = '';
    else if (f.kind === 'other') { cell.member = 'vEBTree'; stdout = JSON.stringify(cell) + '\\n'; }
    else if (f.kind === 'nan') { cell._check = [null]; stdout = JSON.stringify(cell) + '\\n'; }
    else if (f.kind === 'jsonnull') stdout = 'null\\n';
    else if (f.kind === 'nobytes') { delete cell.bytes; stdout = JSON.stringify(cell) + '\\n'; }
    else if (f.kind === 'timeout') { error = Object.assign(new Error('spawnSync ETIMEDOUT'), { code: 'ETIMEDOUT' }); status = null; stdout = ''; }
  }
  return { status, signal: null, stdout, stderr, error, pid: 0, output: [null, stdout, stderr] };
};
syncBuiltinESMExports();
process.argv = [process.argv[0], process.env.STUB_BENCH, ...JSON.parse(process.env.STUB_FLAGS)];
await import('file://' + process.env.STUB_BENCH);
`);
    TREE = root;
    return root;
}
test.after(() => { if (TREE !== null) rmSync(TREE, { recursive: true, force: true }); });

function stubbed(flags, extraCfg) {
    const root = tree();
    const cfgPath = root + '/cfg.json', log = root + '/calls.log';
    rmSync(root + '/benchmark/results.json', { force: true });
    rmSync(log, { force: true });
    writeFileSync(log, '');
    writeFileSync(cfgPath, JSON.stringify({ log, cells: fixtureResults(), ...extraCfg }));
    const r = node([root + '/stub.mjs'], 120000, { cwd: root, env: { PATH: process.env.PATH, STUB_CFG: cfgPath, STUB_BENCH: root + '/benchmark/Bench.mjs', STUB_FLAGS: JSON.stringify(flags) } });
    const calls = readF(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const rj = root + '/benchmark/results.json';
    return { r, calls, results: existsSync(rj) ? JSON.parse(readF(rj, 'utf8')) : null };
}

test('Bench orchestrator (stub children): every child gets timeout 600000, the exact args; payload keys, meta, witnessRuns === --runs, sentinel', () => {
    const { r, calls, results } = stubbed(['--runs', '3', '--seed', '7', '--universe', '65536'], { driftKey: 'StratifiedBitset/D1', driftOcc: 4, driftP50: 6 });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(calls.length, 40 + 5 * 2 + 1, '40 cells + 2 re-runs x 5 members + the sentinel');
    for (const c of calls) {
        assert.equal(c.timeout, 600000, 'spawnSync timeout on every child');
        assert.equal(c.exec, true);
        assert.deepEqual(c.keys, ['encoding', 'maxBuffer', 'timeout']);
        assert.equal(c.encoding, 'utf8');
        assert.equal(c.maxBuffer, 64 * 1024 * 1024);
        assert.equal(c.args[0], '--expose-gc');
        assert.equal(c.args[1].endsWith('/benchmark/Bench.mjs'), true);
    }
    const BP = realpathSync(TREE) + '/benchmark/Bench.mjs';
    const argsOf = (m, d, tail) => ['--expose-gc', BP, '--cell', '--member', m, '--dim', d, '--seed', '7', ...tail];
    const want = cells().map((c) => argsOf(c.member, c.dim, ['--universe', '65536']));
    for (const m of MEMBERS5) for (let k = 1; k < 3; k++) want.push(argsOf(m, 'D1', ['--universe', '65536']));
    want.push(argsOf('StratifiedBitset', 'D1', ['--universe', '65536']));
    assert.deepEqual(calls.map((c) => c.args), want, 'the exact argv of all 51 children, in order (cells, D1 re-runs, sentinel)');
    assert.ok(results !== null, 'results.json written');
    assert.deepEqual(Object.keys(results).sort(), ['dimensions', 'meta', 'notAdopted', 'opClass', 'ops', 'results', 'subjects', 'titles', 'witnessRuns']);
    assert.deepEqual(Object.keys(results.meta).sort(), ['arch', 'cpuCount', 'cpuModel', 'date', 'load1', 'node', 'platform', 'runs', 'seed', 'sentinel', 'universe']);
    assert.equal(results.meta.seed, 7);
    assert.equal(results.meta.universe, 65536);
    assert.equal(results.meta.runs, 3);
    assert.deepEqual(results.subjects, MEMBERS5);
    assert.deepEqual(results.dimensions, ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8']);
    assert.equal(Object.keys(results.results).length, 40);
    for (const m of MEMBERS5) assert.deepEqual(results.witnessRuns[m].map((w) => w.tag), [1, 2, 3], m + ' witnessRuns are the 3 runs in order (tag = D1 occurrence)');
    assert.deepEqual(results.meta.sentinel, { cell: 'StratifiedBitset/D1', firstP50: 1.5, secondP50: 6, drift: 3, limit: 0.1 });
    assert.ok(r.stdout.includes('[bench] WARNING: drift 300% on the sentinel cell (StratifiedBitset/D1 p50 1.50 -> 6.00 ns/op) -- results may be noisy'));
    assert.ok(r.stdout.includes('results written to benchmark/results.json (40 cells, D1 x3)'));
    assert.equal((r.stderr.match(/ running /g) || []).length, 51);
    assert.ok(r.stdout.includes('universe: 65536 | runs 3'));
    // control: with no drift the warning is absent and --deep / no --universe reach the child args
    const q = stubbed(['--runs', '1', '--deep'], {});
    assert.equal(q.r.status, 0, q.r.stderr);
    assert.equal(q.r.stdout.includes('WARNING'), false);
    assert.equal(q.calls.length, 40 + 1);
    for (const c of q.calls) { assert.equal(c.args.at(-1), '--deep'); assert.equal(c.args.includes('--universe'), false); assert.equal(c.timeout, 600000); }
    assert.equal(q.results.meta.universe, NA);
    assert.ok(q.r.stdout.includes('universe: per kernel (no --universe) | runs 1 | --deep'));
});

const FAULTS = [
    ['status1', 'XFastTrie/D3', 1, 'FAILED (exit 1)'], ['twolines', 'XFastTrie/D3', 1, 'bad JSON'], ['empty', 'XFastTrie/D3', 1, 'bad JSON'],
    ['other', 'XFastTrie/D3', 1, 'printed another cell, or no cell'], ['jsonnull', 'XFastTrie/D3', 1, 'printed another cell, or no cell'],
    ['nan', 'XFastTrie/D3', 1, '[bench] vacuous: D3/XFastTrie'], ['nobytes', 'XFastTrie/D1', 1, '[bench] space: D1/XFastTrie bytes must be'],
    ['timeout', 'XFastTrie/D3', 1, 'did not finish (ETIMEDOUT)'],
    ['status1', 'XFastTrie/D1', 2, 'FAILED (exit 1)'], ['timeout', 'StratifiedBitset/D1', 3, 'did not finish (ETIMEDOUT)'],
];
for (const [kind, key, occ, want] of FAULTS) {
    test('Bench failed cell is fatal: ' + kind + ' at ' + key + ' #' + occ + ' -> exit 1, "1 cell run(s) failed", no results.json', () => {
        const { r, results } = stubbed(['--runs', '2'], { fault: { kind, key, occ } });
        assert.equal(r.status, 1, r.stderr);
        assert.equal(results, null, 'no results.json');
        assert.ok(r.stderr.includes(want), r.stderr.slice(0, 400));
        assert.equal((r.stderr.match(/cell run\(s\) failed/g) || []).length, 1);
        assert.ok(r.stderr.includes('[bench] 1 cell run(s) failed; no results.json written'));
        assert.equal(r.stdout.includes('results written'), false);
        assert.equal(r.stdout.includes('-- D1 latency'), false, 'no summary of a failed run');
    });
}
test('Bench failed cell control: the same stub with no fault exits 0 and writes results.json', () => {
    const { r, results } = stubbed(['--runs', '2'], {});
    assert.equal(r.status, 0, r.stderr);
    assert.ok(results !== null);
});

test('Bench --member / --dim without --cell and bad flags start 0 stubbed spawns', () => {
    for (const flags of [['--deep', '--dim', 'D1'], ['--universe', '65536', '--member', 'XFastTrie'], ['--member', 'vEBTree'], ['--runs', '0'], ['--w32']]) {
        const { r, calls } = stubbed(flags, {});
        assert.equal(r.status, 2, flags.join(' '));
        assert.equal(calls.length, 0, 'no spawn');
    }
});

// ---------------------------------------------------------------- Report main()
function reportMain(content, script) {
    const root = tree();
    rmSync(root + '/benchmark/report.html', { force: true });
    rmSync(root + '/benchmark/results.json', { force: true });
    writeFileSync(root + '/benchmark/results.json', content);
    const r = node([script || root + '/benchmark/Report.mjs'], 60000, { cwd: root });
    return { r, html: existsSync(root + '/benchmark/report.html') ? readF(root + '/benchmark/report.html', 'utf8') : null };
}
test('Report main(): {} / {"results":{}} / {"results":null} / [] / junk exit 1 with a stderr line and NO report.html; a valid fixture exits 0', () => {
    const NOCELL = '[report] benchmark/results.json holds no cell (no results map, or an empty one) -- run `npm run bench` again';
    for (const bad of ['null', '7', '"x"', '{}', '{"results":{}}', '{"results":null}', '[]', 'true', '"s"', '{"results":7}', '{"meta":{"seed":1},"results":{}}']) {
        const { r, html } = reportMain(bad);
        assert.equal(r.status, 1, bad);
        assert.equal(r.stderr.trim(), NOCELL, bad);
        assert.equal(r.stdout, '');
        assert.equal(html, null, bad + ' writes no report.html');
    }
    const junk = reportMain('{not json');
    assert.equal(junk.r.status, 1);
    assert.ok(junk.r.stderr.startsWith('[report] cannot read benchmark/results.json -- run `npm run bench` first ('));
    assert.equal(junk.html, null);
    const ok = reportMain(JSON.stringify(fixturePayload()));
    assert.equal(ok.r.status, 0, ok.r.stderr);
    assert.ok(ok.html !== null && ok.html.startsWith('<!doctype html>'));
    assert.equal(ok.r.stdout, 'report written to benchmark/report.html (' + Buffer.byteLength(ok.html) + ' bytes)\n');
});
test('Report main(): the entry works through a symlinked path (realpath on both sides)', () => {
    const root = tree();
    const link = root + '/linked-Report.mjs';
    rmSync(link, { force: true });
    symlinkSync(root + '/benchmark/Report.mjs', link);
    const { r, html } = reportMain(JSON.stringify(fixturePayload()), link);
    rmSync(link, { force: true });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(html !== null && html.length > 5000);
    assert.ok(html.startsWith('<!doctype html>'));
});

// ---------------------------------------------------------------- burst 5 slice 2: default --runs and the witnessRuns argument
test('Bench orchestrator (stub children): no --runs means K = 2 (spec: D1 run K times per member); 46 children, meta.runs === 2', () => {
    // arithmetic: 40 cells (each runs once, D1 included) + 5 members x (K - 1) D1 re-runs + 1 sentinel = 40 + 5 + 1 = 46 for K = 2
    // (K = 1 would be 41; the first slice's row counts 51 for K = 3).
    const { r, calls, results } = stubbed(['--seed', '7'], {});
    assert.equal(r.status, 0, r.stderr);
    assert.equal(calls.length, 46);
    assert.equal(calls.filter((c) => c.args.includes('D1')).length, 5 * 2 + 1 + 0, '5 members x 2 D1 runs + the sentinel');
    assert.ok(results !== null);
    assert.equal(results.meta.runs, 2);
    for (const m of MEMBERS5) assert.equal(results.witnessRuns[m].length, 2, m);
    assert.ok(r.stdout.includes('(40 cells, D1 x2)'));
});

test('Bench summarize: witnessRuns reach witnessSummary (runs 3 / runs 2 lines); without them every line is PRELIMINARY (1 run)', () => {
    const p = fixturePayload();
    const w = (m) => p.results[m + '/D1'].witness;
    p.witnessRuns.XFastTrie = [w('XFastTrie'), w('XFastTrie'), w('XFastTrie')];
    p.witnessRuns.vEBTree = [w('vEBTree'), w('vEBTree')];
    const line = (lines, m) => lines.find((l) => l.startsWith('D1 witness ' + m + ':'));
    const withRuns = BENCH.summarize(p);
    assert.ok(line(withRuns, 'XFastTrie').includes(' | runs 3'));
    assert.ok(line(withRuns, 'vEBTree').includes(' | runs 2'));
    assert.equal(line(withRuns, 'XFastTrie').includes('PRELIMINARY'), false);
    for (const m of ['StratifiedBitset', 'YFastTrie', 'RoaringSet']) assert.ok(line(withRuns, m).includes(' | PRELIMINARY (1 run: reps are within-run spread)'), m);
    delete p.witnessRuns;
    const without = BENCH.summarize(p);
    for (const m of MEMBERS5) {
        assert.ok(line(without, m).includes(' | PRELIMINARY (1 run: reps are within-run spread)'), m);
        assert.equal(line(without, m).includes(' | runs '), false, m);
    }
});

// ---------------------------------------------------------------- fix round: accept side of both CLI bounds, child-mode exit code
test('Bench orchestrator (stub children): --runs 16 and --universe 2^30 are ACCEPTED (bound inclusive); 116 children, argv carries the universe', () => {
    // K = 16: 40 + 5 x (16 - 1) + 1 = 116
    const { r, calls, results } = stubbed(['--runs', '16', '--universe', '1073741824'], {});
    assert.equal(r.status, 0, r.stderr);
    assert.equal(calls.length, 116);
    for (const c of calls) assert.deepEqual(c.args.slice(-2), ['--universe', '1073741824']);
    assert.equal(results.meta.runs, 16);
    assert.equal(results.meta.universe, 1073741824);
    for (const m of MEMBERS5) assert.deepEqual(results.witnessRuns[m].map((w) => w.tag), Array.from({ length: 16 }, (_, i) => i + 1), m);
});

test('Bench child mode: a thrown cell (D6 without --expose-gc) exits 1 with the reason on stderr and nothing on stdout', () => {
    const r = node([BENCH_PATH, '--cell', '--dim', 'D6', '--member', 'StratifiedBitset', '--seed', '3'], 60000);
    assert.equal(r.status, 1);
    assert.ok(r.stderr.includes('[bench] D6: needs --expose-gc'), r.stderr.slice(0, 300));
    assert.ok(r.stderr.startsWith('[bench] cell StratifiedBitset/D6 threw: '));
    assert.equal(r.stdout, '');
});
