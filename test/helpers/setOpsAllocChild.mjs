// RoaringSet intersection kernels (array x bitmap, bitmap x bitmap, array x array merge): the natives child of
// test/RoaringSetOpsAlloc.test.js (PLAN-isx task 6, assertion 5). It reads and prints; the parent judges. Outside
// the npm-test glob on purpose. No timing.
//
// node --expose-gc --allow-natives-syntax --no-concurrent-recompilation --min-semi-space-size=64
//   --max-semi-space-size=64 test/helpers/setOpsAllocChild.mjs <mode>
//   mode: ab-direct | ab-paged | bb-direct | bb-paged | control-box | never:_intersectArrayBitmap |
//         never:csAnd32 | retention-ab | retention-bb | aa-direct | aa-paged | never:_intersectArrayArray |
//         never:_mergeArrayArray | retention-aa
// --no-concurrent-recompilation: a compile ends before the next instruction, so the status read is not a race.
// The semi-space pin: see the parent's header. No throwaway instance or subclass lives in a measuring process
// (LEDGER #88): a lane process constructs its two sets and nothing else.
//
// Lane modes, per ops in {4096, 16384} (one op = one a.intersectionSize(b)): the empty lane, then the lane, 9
// windows each; per window four new_space reads a0, a, ops, z, z1, printed raw. The window loop is
// %NeverOptimizeFunction'd, so it cannot OSR and inline the step.
//
// TurboFan rule (no body is exempt): every body of the lane is warmed through the step, then forced to TurboFan on
// its own (%OptimizeFunctionOnNextCall + one direct call), then the step is forced; the status of each is read
// before and after the windows. Module functions are module-private: their live function objects are taken from
// the [[Scopes]] of the method that calls them, through the in-process inspector (the measured module is the
// shipped file).
//
// The A (ab), B (bb) and C (aa) parts are separate blocks; any can be deleted without the others. The control uses
// an array x array pair, so it needs none of the three.
import { getHeapSpaceStatistics } from 'node:v8';
import inspector from 'node:inspector';
import { RoaringSet } from '../../LogLogN.js';

process.exitCode = 3;
const mode = process.argv[2];
const OPS = [4096, 16384];
const WINDOWS = 9;
const P = RoaringSet.prototype;

/** An empty set over [0, 2^32): direct, or paged with the given pageBits. */
function empty(paged, pageBits) {
    return paged ? new RoaringSet(4294967296, 64, 16, 8, pageBits) : new RoaringSet(4294967296, 64, 16);
}
function addKeys(s, chunk, n, key) { for (let i = 0; i < n; i++) s.add(chunk * 65536 + key(i)); }

// The words-wide bit patterns of the bitmap sides: bits {0,7,31} or {0,1,31} or {2,3,31} of every word.
const bits = (set) => (i) => ((i / 3) | 0) * 32 + set[i % 3];

const CASES = {};

// ---------------------------------------------------------------- A: array x bitmap

CASES.ab = {
    build(paged) {
        const a = empty(paged, 8);
        const b = empty(paged, 4);
        // chunk 0: small array (n = 64) x bitmap, every key hits: 64
        addKeys(a, 0, 64, (i) => 1024 * i + 31);
        addKeys(b, 0, 6144, bits([0, 7, 31]));
        // chunk 1: slot array (n = 4,096) x bitmap, keys 16i + 15 hit when bit 31 (i odd): 2,048
        addKeys(a, 1, 4096, (i) => 16 * i + 15);
        addKeys(b, 1, 6144, bits([0, 7, 31]));
        // chunk 2: bitmap x slot array (n = 65), the array on the right: bit 31 (i odd) hits, bit 30 does not: 32
        addKeys(a, 2, 6144, bits([0, 7, 31]));
        addKeys(b, 2, 65, (i) => 992 * i + (i % 2 ? 31 : 30));
        return [a, b];
    },
    bodies(a, b) {
        return {
            _intersectArrayBitmap: [P._intersectArrayBitmap, () => {
                const m = a._mi(0);
                a._intersectArrayBitmap(a._slot[m] << 6, a._card[m] + 1, b._slot[b._mi(0)], false, a._sData, b._lU32);
            }],
        };
    },
};

// ---------------------------------------------------------------- B: bitmap x bitmap

CASES.bb = {
    build(paged) {
        const a = empty(paged, 8);
        const b = empty(paged, 4);
        // chunk 0: A bits {0,1,31} of all 2,048 words; B bits {2,3,31} of all words in groups 0..31 (shared bit 31),
        // and in groups 32..63 all words but word g mod 32: 32 full groups; 32 * 32 + 32 * 31 = 2,016
        addKeys(a, 0, 6144, bits([0, 1, 31]));
        const lacks = (w) => w >>> 5 >= 32 && (w & 31) === ((w >>> 5) & 31);
        for (let w = 0; w < 2048; w++) {
            if (!lacks(w)) for (const x of [2, 3, 31]) b.add(w * 32 + x);
        }
        // chunk 1: all keys but 0 x all keys but 65,535: 64 full groups; 65,534
        addKeys(a, 1, 65535, (i) => i + 1);
        addKeys(b, 1, 65535, (i) => i);
        return [a, b];
    },
    bodies(a, b) {
        const csAnd32 = moduleFunction(P._intersectBitmapBitmap, 'csAnd32');
        const popcnt32 = moduleFunction(P._intersectBitmapBitmap, 'popcnt32');
        return {
            _intersectBitmapBitmap: [P._intersectBitmapBitmap, () => {
                for (const c of [0, 1]) {
                    a._intersectBitmapBitmap(a._slot[a._mi(c)], b._slot[b._mi(c)], false, a._lU32, b._lU32,
                        a._bSum, b._bSum);
                }
            }],
            csAnd32: [csAnd32, () => { csAnd32(a._lU32, a._slot[a._mi(1)] << 11, b._lU32, b._slot[b._mi(1)] << 11); }],
            popcnt32: [popcnt32, () => { popcnt32(-1); popcnt32(5); }],
        };
    },
    /** Summary words that are full in both sets, over the chunks both hold as bitmaps. */
    fullGroups(a, b) {
        let n = 0;
        for (const c of [0, 1]) {
            const sA = a._slot[a._mi(c)] * 66;
            const sB = b._slot[b._mi(c)] * 66;
            for (let g = 0; g < 64; g++) if ((a._bSum[sA + g] & b._bSum[sB + g]) === -1) n++;
        }
        return n;
    },
};

// ---------------------------------------------------------------- C: array x array, both pairs on the merge path

CASES.aa = {
    build(paged) {
        const a = empty(paged, 8);
        const b = empty(paged, 4);
        // chunk 0: 300 x 300, keys 2i x 3i: the multiples of 6 up to 594: 100
        addKeys(a, 0, 300, (i) => 2 * i);
        addKeys(b, 0, 300, (i) => 3 * i);
        // chunk 1: 64 x 400 (400 < 8 x 64), keys 28i x 0..399: 28i <= 399 for i = 0..14: 15
        addKeys(a, 1, 64, (i) => 28 * i);
        addKeys(b, 1, 400, (i) => i);
        return [a, b];
    },
    bodies(a, b) {
        return {
            _intersectArrayArray: [P._intersectArrayArray, () => {
                a._intersectArrayArray(a._slot[a._mi(0)] << 12, 300, b._slot[b._mi(0)] << 12, 300, false,
                    a._lU16, b._lU16);
                a._intersectArrayArray(a._slot[a._mi(1)] << 6, 64, b._slot[b._mi(1)] << 12, 400, false,
                    a._sData, b._lU16);
            }],
            _mergeArrayArray: [P._mergeArrayArray, () => {
                a._mergeArrayArray(a._slot[a._mi(0)] << 12, 300, b._slot[b._mi(0)] << 12, 300, a._lU16, b._lU16);
                a._mergeArrayArray(a._slot[a._mi(1)] << 6, 64, b._slot[b._mi(1)] << 12, 400, a._sData, b._lU16);
            }],
        };
    },
};

// ---------------------------------------------------------------- the control pair: array x array

CASES.control = {
    build(paged) {
        const a = empty(paged, 8);
        const b = empty(paged, 4);
        // 1024i + 31 = 16 (64i + 1) + 15: all 64 keys are in B
        addKeys(a, 0, 64, (i) => 1024 * i + 31);
        addKeys(b, 0, 4096, (i) => 16 * i + 15);
        return [a, b];
    },
    bodies() { return { _intersectArrayArray: [P._intersectArrayArray, null] }; },
};

// ---------------------------------------------------------------- mode -> case

const MODES = {
    'ab-direct': ['ab', false], 'ab-paged': ['ab', true],
    'bb-direct': ['bb', false], 'bb-paged': ['bb', true],
    'control-box': ['control', false],
    'never:_intersectArrayBitmap': ['ab', false], 'never:csAnd32': ['bb', false],
    'retention-ab': ['ab', false], 'retention-bb': ['bb', false],
    'aa-direct': ['aa', false], 'aa-paged': ['aa', true],
    'never:_intersectArrayArray': ['aa', false], 'never:_mergeArrayArray': ['aa', false],
    'retention-aa': ['aa', false],
};
if (process.argv.length !== 3 || !Object.hasOwn(MODES, mode)) throw new Error('bad mode ' + mode);
const [caseName, paged] = MODES[mode];

// ---------------------------------------------------------------- retention

// Small pairs that still reach the kernel: for ab and bb the right set is one bitmap of 5,000 even keys (313 words).
const RETAIN = {
    // A: 70 keys 3j (slot array); shared = the multiples of 6 up to 204: 35
    ab: { left: (s) => addKeys(s, 0, 70, (j) => 3 * j), want: 35 },
    // B: the same 5,000 keys on both sides: 9 full groups; 5,000
    bb: { left: (s) => addKeys(s, 0, 5000, (j) => 2 * j), want: 5000 },
    // C: 70 keys 3j x 300 keys 2j (slot arrays, 300 < 8 x 70: the merge); the multiples of 6 up to 204: 35
    aa: { left: (s) => addKeys(s, 0, 70, (j) => 3 * j), right: (s) => addKeys(s, 0, 300, (j) => 2 * j), want: 35 },
};

async function retention() {
    const { createLeakTracker } = await import('@zakkster/lite-leak');
    const CYCLES = 1024;
    const noop = () => {};
    const errors = [];
    const make = (name) => createLeakTracker({
        name, onLeak: noop, onError: (e) => errors.push(String(e)), onWarning: noop,
    });
    const { left, want, right = (s) => addKeys(s, 0, 5000, (j) => 2 * j) } = RETAIN[caseName];
    const kinds = new Set();
    function churn(tracker, held) {
        let n = 0;
        let answers = 0;
        for (let i = 0; i < CYCLES; i++) {
            const a = new RoaringSet(65536, 1, 1);
            const b = new RoaringSet(65536, 1, 1);
            left(a);
            right(b);
            if (a.intersectionSize(b) === want) answers++;
            kinds.add(a.dump().chunks[0].kind + ' x ' + b.dump().chunks[0].kind);
            tracker.track(a, noop, 'left', { audit: true });
            tracker.track(b, noop, 'right', { audit: true });
            n += 2;
            if (held !== null) held.push(a, b);
        }
        return { tracked: n, answers };
    }
    async function drain(tracker) {
        let live = tracker.size();
        for (let g = 0; g < 20 && live > 0; g++) {
            globalThis.gc();
            await new Promise((r) => setTimeout(r, 25));
            live = tracker.size();
        }
        return live;
    }
    const t = make(mode);
    const a = churn(t, null);
    const size = await drain(t);
    const findings = t.audit().length;
    const tc = make(mode + '-control');
    const held = [];
    const b = churn(tc, held);
    const heldSize = await drain(tc);
    console.log('RET ' + JSON.stringify({
        tracked: a.tracked, answers: a.answers, size, findings, errors: errors.length, kinds: [...kinds],
        heldTracked: b.tracked, heldSize, heldLength: held.length,
    }));
    process.exitCode = 0;
}

// ---------------------------------------------------------------- the lanes

async function lanes() {
    const c = CASES[caseName];
    const [a, b] = c.build(paged);
    const da = a.dump().chunks;
    const db = b.dump().chunks;
    const count = a.intersectionSize(b);
    const reversed = b.intersectionSize(a);
    const full = c.fullGroups === undefined ? null : c.fullGroups(a, b);

    const SINK = new Int32Array(1);
    const BAD = new Int32Array(1);
    const HOLD = [{}, 0];
    const emptyOp = function emptyOp(i) { SINK[0] = (SINK[0] + (i & 1)) | 0; };
    // every op's answer is compared with the first one; the parent holds the hand value of the first one
    const step = mode === 'control-box'
        ? function control() { HOLD[1] = a.intersectionSize(b) + 0.5; }
        : function isx() { if (a.intersectionSize(b) !== count) BAD[0]++; };

    const bodies = {
        intersectionSize: [P.intersectionSize, () => { a.intersectionSize(b); }],
        isRoaringSet: [moduleFunction(P.intersectionSize, 'isRoaringSet'), null],
        _chunkIntersectionSize: [P._chunkIntersectionSize, () => {
            for (const e of da) a._chunkIntersectionSize(e.chunk, b, false);
        }],
        _mi: [P._mi, () => { for (const e of da) { a._mi(e.chunk); b._mi(e.chunk); } }],
        ...c.bodies(a, b),
    };
    bodies.isRoaringSet[1] = () => { bodies.isRoaringSet[0](b); bodies.isRoaringSet[0](null); };
    if (mode === 'control-box') {
        bodies._intersectArrayArray[1] = () => {
            a._intersectArrayArray(a._slot[a._mi(0)] << 6, 64, b._slot[b._mi(0)] << 12, 4096, false, a._sData, b._lU16);
        };
    }

    function drive(fn, n) { for (let i = 0; i < n; i++) fn(i); }
    function used() {
        const sp = getHeapSpaceStatistics();
        for (let j = 0; j < sp.length; j++) if (sp[j].space_name === 'new_space') return sp[j].space_used_size;
        throw new Error('no new_space');
    }
    function lane(fn, ops, raw) {
        for (let i = 0; i < ops * 2; i++) fn(i);
        for (let w = 0; w < WINDOWS; w++) {
            globalThis.gc();
            const a0 = used();
            const a1 = used();
            for (let i = 0; i < ops; i++) fn(i);
            const z = used();
            const z1 = used();
            raw[w] = [a0, a1, z, z1];
        }
    }
    %NeverOptimizeFunction(drive);
    %NeverOptimizeFunction(lane);

    const never = mode.startsWith('never:') ? mode.slice(6) : null;
    if (never !== null) %NeverOptimizeFunction(bodies[never][0]);
    const all = Object.entries(bodies);
    for (const [name, [f]] of all) if (name !== never) %PrepareFunctionForOptimization(f);
    %PrepareFunctionForOptimization(emptyOp);
    %PrepareFunctionForOptimization(step);
    const WARM = 1024;
    drive(step, WARM);
    drive(emptyOp, 8192);
    for (const [name, [f, call]] of all) {
        call();
        if (name === never) continue;
        %OptimizeFunctionOnNextCall(f);
        call();
    }
    %OptimizeFunctionOnNextCall(emptyOp);
    drive(emptyOp, 16);
    %OptimizeFunctionOnNextCall(step);
    drive(step, WARM);

    const status = () => {
        const o = { step: %GetOptimizationStatus(step) };
        for (const [name, [f]] of all) o[name] = %GetOptimizationStatus(f);
        return o;
    };
    const before = status();
    const points = [];
    for (const ops of OPS) {
        const base = [];
        const run = [];
        lane(emptyOp, ops, base);
        lane(step, ops, run);
        points.push({ ops, base, run });
    }
    const after = status();

    // TurboFan bit 32: the self-check of test/_roaring-torture-worker.mjs
    const forceTf = new Function('f', '%PrepareFunctionForOptimization(f); f(1); f(2); %OptimizeFunctionOnNextCall(f); f(3);');
    const forceMg = new Function('f', '%PrepareFunctionForOptimization(f); f(1); f(2); %OptimizeMaglevOnNextCall(f); f(3);');
    const pTf = new Function('x', 'return (x * 3 + 1) | 0;');
    const pMg = new Function('x', 'return (x * 5 + 1) | 0;');
    const pIn = new Function('x', 'return (x * 7 + 1) | 0;');
    forceTf(pTf);
    forceMg(pMg);
    pIn(1);
    const self = [%GetOptimizationStatus(pTf), %GetOptimizationStatus(pMg), %GetOptimizationStatus(pIn)];

    console.log('REPORT ' + JSON.stringify({
        mode, paged: [a.paged, b.paged], kindsA: da.map((e) => e.kind), kindsB: db.map((e) => e.kind),
        count, reversed, full, bad: BAD[0], v8: process.versions.v8, self, before, after, points,
    }));
    process.exitCode = 0;
}

/** The live module-level function `name` seen from fn's scope chain (in-process inspector, synchronous). */
function moduleFunction(fn, name) {
    const session = new inspector.Session();
    session.connect();
    const post = (method, params) => {
        let out;
        let failed = null;
        session.post(method, params, (e, r) => { failed = e; out = r; });
        if (failed) throw new Error(method + ': ' + failed.message);
        if (out === undefined) throw new Error(method + ': no synchronous answer');
        return out;
    };
    globalThis.__from = fn;
    const id = post('Runtime.evaluate', { expression: 'globalThis.__from' }).result.objectId;
    const scopes = post('Runtime.getProperties', { objectId: id }).internalProperties.find((p) => p.name === '[[Scopes]]');
    let found = null;
    for (const scope of post('Runtime.getProperties', { objectId: scopes.value.objectId }).result) {
        if (!scope.value || !scope.value.objectId) continue;
        const v = post('Runtime.getProperties', { objectId: scope.value.objectId }).result.find((p) => p.name === name);
        if (v !== undefined) { found = v.value.objectId; break; }
    }
    if (found === null) throw new Error('no ' + name + ' in the scopes');
    post('Runtime.callFunctionOn', { objectId: found, functionDeclaration: 'function () { globalThis.__found = this; }' });
    session.disconnect();
    const f = globalThis.__found;
    delete globalThis.__found;
    delete globalThis.__from;
    if (typeof f !== 'function' || f.name !== name) throw new Error('not the function ' + name);
    return f;
}

if (mode.startsWith('retention-')) await retention();
else await lanes();
