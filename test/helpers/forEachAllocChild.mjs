// RoaringSet forEach: the natives child of test/RoaringForEachAlloc.test.js (PLAN-rfe task 8). It reads and
// prints; the parent judges. Outside the npm-test glob on purpose. No timing.
//
// node --expose-gc --allow-natives-syntax --no-concurrent-recompilation --min-semi-space-size=64
//   --max-semi-space-size=64 test/helpers/forEachAllocChild.mjs <mode>
//   mode: keys-direct | keys-paged | calls-direct | calls-paged | restart-direct | control-calls | control-keys |
//         control-high | never:_eachIn | never:forEach | restart-count | retention
// --no-concurrent-recompilation: a compile ends before the next instruction, so the status read is not a race.
// The semi-space pin: see the parent's header. Every window must fit in new space without a scavenge.
//
// Lane modes, per ops (one op = one forEach call): the empty lane, then the lane, 9 windows each; per window four
// new_space reads a0, a, ops, z, z1, printed raw. The window loop is %NeverOptimizeFunction'd, so it cannot OSR and
// inline the step: what runs per op is the step closure's own optimized code.
//   keys-*: the rank child's set (75,597 keys, all 7 kinds), 2 and 8 walks per window.
//   calls-*: 15 keys (single, small array, small runs), 4,096 and 16,384 calls.
//   restart-direct: one small array of 8 keys; fn toggles a key below all of them, so every visit restarts.
//   control-calls, control-keys: fn boxes one HeapNumber per walk, or per 256 keys of the FULL chunk.
//   control-high: the keys set 32,768 chunks higher, the plain fn: every key >= 2^31 costs one HeapNumber, but only
//     while fn is NOT inlined into _eachIn. It gates that precondition of the lanes.
// restart-count measures nothing: it counts the _eachIn calls of one walk of the restart lane, in its OWN process. A
// temporary subclass in a lane process puts its map into the feedback of _mi; when the instance dies, V8 throws away
// _mi's optimized code at the next gc() and the lane reads "lazy" (h2-flush-probe.mjs; flushing flags do not help).
// retention: 1,024 sets, each walked once with a new closure, then 1,024 new closures over ONE set that stays alive
// (a set that kept its last fn would go away with it in the first part).
//
// TurboFan rule (no body is exempt): every body of the lane is warmed through the step, then forced to TurboFan on
// its own (%OptimizeFunctionOnNextCall + one direct call), then the step is forced; the status of each is read before
// and after the windows. fn is kept out of _eachIn by warming _eachIn with six distinct function literals, so its
// call site is megamorphic (control-high reads 0 B when it is inlined).
import { getHeapSpaceStatistics } from 'node:v8';
import { RoaringSet } from '../../LogLogN.js';

process.exitCode = 3;
const mode = process.argv[2];
const MODES = ['keys-direct', 'keys-paged', 'calls-direct', 'calls-paged', 'restart-direct', 'control-calls',
    'control-keys', 'control-high', 'never:_eachIn', 'never:forEach', 'restart-count', 'retention'];
if (process.argv.length !== 3 || !MODES.includes(mode)) throw new Error('bad mode ' + mode);

const WINDOWS = 9;

// ---------------------------------------------------------------- retention

async function retention() {
    const { createLeakTracker } = await import('@zakkster/lite-leak');
    const CYCLES = 1024;
    const noop = () => {};
    const errors = [];
    const make = (name) => createLeakTracker({
        name, onLeak: noop, onError: (e) => errors.push(String(e)), onWarning: noop,
    });
    const live = new RoaringSet(65536, 1, 1);
    for (let j = 0; j < 70; j++) live.add(j * 3);
    function churn(tracker, held) {
        let n = 0;
        let answers = 0;
        for (let i = 0; i < CYCLES; i++) {
            const s = new RoaringSet(65536, 1, 1);
            for (let j = 0; j < 70; j++) s.add(j * 3 + (i & 1));
            let seen = 0;
            let sum = 0;
            const fn = (k) => { seen++; sum += k; };
            s.forEach(fn);
            // keys j*3 + (i&1), j = 0..69: 70 visits, sum 3 * (69 * 70 / 2) + 70 * (i&1) = 7245 + 70 * (i&1)
            if (seen === 70 && sum === 7245 + 70 * (i & 1)) answers++;
            tracker.track(s, noop, 'roaringset', { audit: true });
            tracker.track(fn, noop, 'closure', { audit: true });
            n += 2;
            if (held !== null) held.push(s, fn);
        }
        // the other direction: a closure must not outlive its walk on a set that lives on
        for (let i = 0; i < CYCLES; i++) {
            let seen = 0;
            const fn = () => { seen++; };
            live.forEach(fn);
            if (seen === 70) answers++;
            tracker.track(fn, noop, 'closure on a live set', { audit: true });
            n++;
            if (held !== null) held.push(fn);
        }
        return { tracked: n, answers };
    }
    async function drain(tracker) {
        let left = tracker.size();
        for (let g = 0; g < 20 && left > 0; g++) {
            globalThis.gc();
            await new Promise((r) => setTimeout(r, 25));
            left = tracker.size();
        }
        return left;
    }
    const t = make('foreach-retention');
    const a = churn(t, null);
    const size = await drain(t);
    const findings = t.audit().length;
    const tc = make('foreach-retention-control');
    const held = [];
    const b = churn(tc, held);
    const heldSize = await drain(tc);
    console.log('RET ' + JSON.stringify({
        tracked: a.tracked, answers: a.answers, size, findings, errors: errors.length,
        heldTracked: b.tracked, heldSize, heldLength: held.length, liveSize: live.size,
    }));
    process.exitCode = 0;
}

// ---------------------------------------------------------------- the sets

const shape = mode.startsWith('calls-') || mode === 'control-calls' ? 'calls' :
    mode === 'restart-direct' || mode === 'restart-count' ? 'restart' : 'keys';
const paged = mode.endsWith('-paged');
const OPS = shape === 'keys' ? [2, 8] : [4096, 16384];
const at = (c, lo) => (mode === 'control-high' ? c + 32768 : c) * 65536 + lo;
const ONE = at(1, 5); // the single key of the calls set
const TOGGLE = 1;     // below every key of the restart set

function makeSet(Ctor) {
    return paged ? new Ctor(4294967296, 64, 8, 16, 8) : new Ctor(4294967296, 64, 8);
}

// Chunks below 16,384 so every key is below 2^30 (a Smi on any engine); control-high moves them above 2^31.
function fill(s) {
    if (shape === 'calls') {
        s.add(ONE);                                                    // single
        for (let i = 1; i <= 4; i++) s.add(at(300, i * 10));           // small
        // small runs: on an empty chunk a range of <= 64 keys makes a small ARRAY (addRange ends in runOptimize's
        // kind), so add 65 keys (-> small runs) and delete from the top; 100..109 stay, still small runs.
        s.addRange(at(600, 100), at(600, 165));
        for (let i = 164; i >= 110; i--) s.delete(at(600, i));
    } else if (shape === 'restart') {
        for (let i = 1; i <= 8; i++) s.add(i * 100);
    } else {
        for (let i = 0; i < 20; i++) s.add(at(0, i * 3001 + 7));           // small
        for (let i = 0; i < 1000; i++) s.add(at(1, i * 61 + 5));           // array
        s.add(at(2, 40000));                                               // single
        for (let i = 0; i < 6000; i++) s.add(at(3, i * 10 + 1));           // bitmap
        for (let i = 0; i < 100; i++) s.addRange(at(4, i * 600), at(4, i * 600 + 20)); // runs
        s.addRange(at(5, 1000), at(5, 2000));                              // small runs
        s.addRange(at(6, 0), at(7, 0));                                    // full
        for (let i = 0; i < 20; i++) { s.add(at(63, i * 100)); s.add(at(319, i * 100)); }
        s.runOptimize();
    }
    return s;
}

// ---------------------------------------------------------------- the lanes

async function lanes() {
    const s = fill(makeSet(RoaringSet));
    const chunks = s.dump().chunks;
    const SINK = new Int32Array(1);
    const HOLD = [{}, 0];

    // Six distinct literals: _eachIn's call of fn sees six targets and never inlines one.
    const cb0 = function cb0(k) { SINK[0] = (SINK[0] + k) | 0; };
    const cb1 = function cb1(k) { SINK[0] = (SINK[0] ^ k) | 0; };
    const cb2 = function cb2(k) { SINK[0] = (SINK[0] - k) | 0; };
    const cb3 = function cb3(k) { SINK[0] = (SINK[0] | k) | 0; };
    const cb4 = function cb4(k) { SINK[0] = (SINK[0] + (k & 15)) | 0; };
    const cb5 = function cb5(k) { SINK[0] = (SINK[0] + (k >>> 4)) | 0; };
    const toggle = function toggle(k, set) {
        SINK[0] = (SINK[0] + k) | 0;
        if (set.has(TOGGLE)) set.delete(TOGGLE);
        else set.add(TOGGLE);
    };
    const boxCall = function boxCall(k) {
        if (k === ONE) HOLD[1] = k + 0.5;
        SINK[0] = (SINK[0] + k) | 0;
    };
    const boxKey = function boxKey(k) {
        if ((k >>> 16) === 6 && (k & 255) === 0) HOLD[1] = k + 0.5;
        SINK[0] = (SINK[0] + k) | 0;
    };
    const fn = mode === 'control-calls' ? boxCall : mode === 'control-keys' ? boxKey :
        shape === 'restart' ? toggle : cb0;
    const six = [fn, cb1, cb2, cb3, cb4, cb5];

    // Restart proof, never in a measuring process: one forEach over 8 keys is 1 + 8 calls of _eachIn.
    if (mode === 'restart-count') {
        let calls = 0;
        class Counting extends RoaringSet {
            _eachIn(c, lo, f) { calls++; return super._eachIn(c, lo, f); }
        }
        const t = fill(makeSet(Counting));
        t.forEach(fn);
        console.log('COUNT ' + JSON.stringify({ calls, size: t.size }));
        process.exitCode = 0;
        return;
    }

    const emptyOp = function emptyOp(i) { SINK[0] = (SINK[0] + (i & 1)) | 0; };
    const step = function step() { s.forEach(fn); };

    // ---- the bodies of the lane
    const P = RoaringSet.prototype;
    const rowOf = (c) => s._mi(c);
    const bodies = {};
    bodies.fn = [fn, () => {
        const k = mode === 'control-calls' ? ONE : mode === 'control-keys' ? at(6, 256) : 100;
        fn(k, s);
        fn(k, s);
    }];
    bodies.forEach = [P.forEach, () => { s.forEach(fn); s.forEach(cb1); }];
    bodies._eachIn = [P._eachIn, () => { for (const e of chunks) s._eachIn(e.chunk, 0, cb1); }];
    bodies._nextChunk = [P._nextChunk, () => { for (const e of chunks) s._nextChunk(e.chunk); s._nextChunk(0); }];
    bodies._mi = [P._mi, () => { for (const e of chunks) s._mi(e.chunk); }];
    if (shape === 'restart') {
        const flip = () => { s.has(TOGGLE); s.add(TOGGLE); s.has(TOGGLE); s.delete(TOGGLE); };
        bodies._lb16 = [P._lb16, () => { s._lb16(s._sData, s._slot[rowOf(0)] << 6, 8, 500); }];
        bodies.has = [P.has, flip];
        bodies.add = [P.add, flip];
        bodies.delete = [P.delete, flip];
    } else {
        const small = chunks.find((e) => e.kind === 'smallRuns').chunk;
        const big = chunks.find((e) => e.kind === 'runs');
        bodies._lbRun = [P._lbRun, () => {
            s._lbRun(s._sData, s._slot[rowOf(small)] << 6, s._runs[rowOf(small)] + 1, 5);
            if (big !== undefined) s._lbRun(s._lU16, s._slot[rowOf(big.chunk)] << 12, s._runs[rowOf(big.chunk)] + 1, 5);
        }];
    }

    function drive(f, n) { for (let i = 0; i < n; i++) f(i); }
    function used() {
        const sp = getHeapSpaceStatistics();
        for (let j = 0; j < sp.length; j++) if (sp[j].space_name === 'new_space') return sp[j].space_used_size;
        throw new Error('no new_space');
    }
    function lane(f, ops, raw) {
        for (let i = 0; i < ops * 2; i++) f(i);
        for (let w = 0; w < WINDOWS; w++) {
            globalThis.gc();
            const a0 = used();
            const a = used();
            for (let i = 0; i < ops; i++) f(i);
            const z = used();
            const z1 = used();
            raw[w] = [a0, a, z, z1];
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
    const WARM = shape === 'keys' ? 8 : 4096;
    for (const cb of six) for (let i = 0; i < WARM; i++) s.forEach(cb);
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
        mode, paged: s.paged, size: s.size, v8: process.versions.v8, kinds: chunks.map((e) => e.kind).sort(),
        self, before, after, points,
    }));
    process.exitCode = 0;
}

if (mode === 'retention') await retention();
else await lanes();
