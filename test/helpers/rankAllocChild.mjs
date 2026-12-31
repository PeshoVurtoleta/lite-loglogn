// RoaringSet rank / select: the natives child of test/RoaringRankAlloc.test.js (PLAN-roaring-rank-select A-8,
// A-10). It reads and prints; the parent judges. Outside the npm-test glob on purpose. No timing.
//
// node --expose-gc --allow-natives-syntax --no-concurrent-recompilation --min-semi-space-size=64
//   --max-semi-space-size=64 test/helpers/rankAllocChild.mjs <mode>
//   mode: rank-direct | rank-paged | select-direct | select-paged | control-rank | never:step | never:_rankIn |
//         never:popcnt32 | retention
// --no-concurrent-recompilation: a compile ends before the next instruction, so the status read is not a race.
//
// Lane modes, per ops in {4096, 16384}: the empty lane, then the lane, 9 windows each; per window four
// new_space reads a0, a, ops, z, z1, printed raw. The window loop is %NeverOptimizeFunction'd, so it cannot
// OSR and inline the step: what runs per op is the step closure's own optimized code.
//
// TurboFan rule (no body is exempt): every body of the lane is warmed through the step, then forced to
// TurboFan on its own (%OptimizeFunctionOnNextCall + one direct call), then the step is forced; the status of
// each is read before and after the windows. popcnt32 is module-private: its live function object is taken from
// the [[Scopes]] of _rankIn through the in-process inspector (the measured module is the shipped file).
import { getHeapSpaceStatistics } from 'node:v8';
import inspector from 'node:inspector';
import { RoaringSet } from '../../LogLogN.js';

process.exitCode = 3;
const mode = process.argv[2];
const MODES = ['rank-direct', 'rank-paged', 'select-direct', 'select-paged', 'control-rank', 'never:step',
    'never:_rankIn', 'never:popcnt32', 'retention'];
if (process.argv.length !== 3 || !MODES.includes(mode)) throw new Error('bad mode ' + mode);

const OPS = [4096, 16384];
const WINDOWS = 9;

// ---------------------------------------------------------------- retention (A-10)

async function retention() {
    const { createLeakTracker } = await import('@zakkster/lite-leak');
    const CYCLES = 1024;
    const noop = () => {};
    const errors = [];
    const make = (name) => createLeakTracker({
        name, onLeak: noop, onError: (e) => errors.push(String(e)), onWarning: noop,
    });
    function churn(tracker, held) {
        let n = 0;
        let answers = 0;
        for (let i = 0; i < CYCLES; i++) {
            const s = new RoaringSet(65536, 1, 1);
            for (let j = 0; j < 70; j++) s.add(j * 3 + (i & 1));
            // keys j*3 + (i&1) below 100: even i j = 0..33 (99 < 100) -> 34, odd i j = 0..32 -> 33; select(10) = 30 + (i&1)
            if (s.rank(100) === 34 - (i & 1) && s.select(10) === 30 + (i & 1)) answers++;
            tracker.track(s, noop, 'roaringset', { audit: true });
            n++;
            if (held !== null) held.push(s);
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
    const t = make('rank-retention');
    const a = churn(t, null);
    const size = await drain(t);
    const findings = t.audit().length;
    const tc = make('rank-retention-control');
    const held = [];
    const b = churn(tc, held);
    const heldSize = await drain(tc);
    console.log('RET ' + JSON.stringify({
        tracked: a.tracked, answers: a.answers, size, findings, errors: errors.length,
        heldTracked: b.tracked, heldSize, heldLength: held.length,
    }));
    process.exitCode = 0;
}

// ---------------------------------------------------------------- the set and the arguments

const isSelect = mode.startsWith('select-');
const paged = mode.endsWith('-paged');

// Chunks below 16,384 so every key and every result is below 2^30 (a Smi on any engine).
function buildSet() {
    const s = paged ? new RoaringSet(4294967296, 64, 8, 16, 8) : new RoaringSet(4294967296, 64, 8);
    const at = (c, lo) => c * 65536 + lo;
    for (let i = 0; i < 20; i++) s.add(at(0, i * 3001 + 7));           // small
    for (let i = 0; i < 1000; i++) s.add(at(1, i * 61 + 5));           // array
    s.add(at(2, 40000));                                               // single
    for (let i = 0; i < 6000; i++) s.add(at(3, i * 10 + 1));           // bitmap
    for (let i = 0; i < 100; i++) s.addRange(at(4, i * 600), at(4, i * 600 + 20)); // runs
    s.addRange(at(5, 1000), at(5, 2000));                              // small runs
    s.addRange(at(6, 0), at(7, 0));                                    // full
    // 63 and 319 are bit 31 of their _top words, so a word with bit 31 set is inside the gate
    for (let i = 0; i < 20; i++) { s.add(at(63, i * 100)); s.add(at(319, i * 100)); }
    s.runOptimize();
    return s;
}

function prng(seed) {
    let x = seed | 0;
    return () => {
        x ^= x << 13;
        x ^= x >>> 17;
        x ^= x << 5;
        return x >>> 0;
    };
}

async function lanes() {
    const s = buildSet();
    const kindAt = new Map(s.dump().chunks.map((e) => [e.chunk, e.kind]));
    const chunkList = [0, 1, 2, 3, 4, 5, 6, 7, 63, 319, 320];
    const ARGS = new Int32Array(4096);
    const hit = new Set();
    const rnd = prng(0x2545F491);
    if (isSelect) {
        const counts = s.dump().chunks;
        for (let i = 0; i < ARGS.length; i++) {
            // a chunk first, then a key inside it, so every kind is selected (full holds most keys)
            const j = rnd() % counts.length;
            let below = 0;
            for (let q = 0; q < j; q++) below += counts[q].count;
            ARGS[i] = below + (rnd() % counts[j].count);
            hit.add(counts[j].kind);
        }
    } else {
        for (let i = 0; i < ARGS.length; i++) {
            const c = chunkList[rnd() % chunkList.length];
            ARGS[i] = c * 65536 + (rnd() & 65535);
            if (kindAt.has(c)) hit.add(kindAt.get(c));
        }
    }

    const SINK = new Int32Array(1);
    const HOLD = [{}, 0];
    const emptyOp = function emptyOp(i) { SINK[0] = (SINK[0] + (i & 1)) | 0; };
    let step;
    if (mode === 'control-rank') step = function control(i) { HOLD[1] = s.rank(ARGS[i & 4095]) + 0.5; };
    else if (isSelect) step = function sel(i) { SINK[0] = (SINK[0] + s.select(ARGS[i & 4095])) | 0; };
    else step = function rnk(i) { SINK[0] = (SINK[0] + s.rank(ARGS[i & 4095])) | 0; };

    // ---- the bodies of the lane
    const P = RoaringSet.prototype;
    const rowOf = (c) => s._mi(c);
    const bodies = {};
    if (isSelect) {
        const cum = [];
        let below = 0;
        for (const e of s.dump().chunks) { cum.push({ e, below }); below += e.count; }
        bodies.select = [P.select, () => { for (const q of cum) s.select(q.below); }];
        bodies._selIn = [P._selIn, () => { for (const q of cum) s._selIn(rowOf(q.e.chunk), 0); }];
        bodies._selBmp = [P._selBmp, () => { s._selBmp(s._slot[rowOf(3)], 100); }];
        bodies._mi = [P._mi, () => { for (const q of cum) s._mi(q.e.chunk); }];
    } else {
        const popcnt32 = moduleFunction(P._rankIn, 'popcnt32');
        bodies.rank = [P.rank, () => { for (const c of chunkList) s.rank(c * 65536 + 5000); }];
        bodies._rankIn = [P._rankIn, () => { for (const c of chunkList) s._rankIn(rowOf(c), 5000); }];
        bodies._mi = [P._mi, () => { for (const c of chunkList) s._mi(c); }];
        bodies._lb16 = [P._lb16, () => { s._lb16(s._sData, s._slot[rowOf(0)] << 6, 20, 5000); }];
        bodies._lbArr = [P._lbArr, () => { s._lbArr(s._slot[rowOf(1)], 5000); }];
        bodies._lbRun = [P._lbRun, () => {
            s._lbRun(s._lU16, s._slot[rowOf(4)] << 12, s._runs[rowOf(4)] + 1, 5000);
            s._lbRun(s._sData, s._slot[rowOf(5)] << 6, s._runs[rowOf(5)] + 1, 5000);
        }];
        bodies.popcnt32 = [popcnt32, () => { popcnt32(-1); popcnt32(5); }];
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
            const a = used();
            for (let i = 0; i < ops; i++) fn(i);
            const z = used();
            const z1 = used();
            raw[w] = [a0, a, z, z1];
        }
    }
    %NeverOptimizeFunction(drive);
    %NeverOptimizeFunction(lane);

    const never = mode.startsWith('never:') ? mode.slice(6) : null;
    if (never !== null) {
        const f = never === 'step' ? step : bodies[never][0];
        %NeverOptimizeFunction(f);
    }
    const all = Object.entries(bodies);
    for (const [name, [f]] of all) if (name !== never) %PrepareFunctionForOptimization(f);
    %PrepareFunctionForOptimization(emptyOp);
    if (never !== 'step') %PrepareFunctionForOptimization(step);
    drive(step, 8192);
    drive(emptyOp, 8192);
    for (const [name, [f, call]] of all) {
        call();
        if (name === never) continue;
        %OptimizeFunctionOnNextCall(f);
        call();
    }
    %OptimizeFunctionOnNextCall(emptyOp);
    drive(emptyOp, 16);
    if (never !== 'step') %OptimizeFunctionOnNextCall(step);
    drive(step, 8192);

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
        mode, paged: s.paged, size: s.size, v8: process.versions.v8, kinds: [...hit].sort(), self, before, after, points,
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

if (mode === 'retention') await retention();
else await lanes();
