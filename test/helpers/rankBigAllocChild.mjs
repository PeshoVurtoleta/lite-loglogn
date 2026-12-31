// RoaringSet select over a set of all 2^32 keys: the natives child of test/RoaringRankAlloc.test.js (PLAN-isx G-21
// D-1). It reads and prints; the parent judges. Outside the npm-test glob on purpose. No timing.
//
// node --expose-gc --allow-natives-syntax --no-concurrent-recompilation --min-semi-space-size=64
//   --max-semi-space-size=64 test/helpers/rankBigAllocChild.mjs <mode>
//   mode: big-select (the shipped LogLogN.js) | control-big-select (its text with `let r = +k;` put back to
//         `let r = k;`, the must-fail control)
//
// Natural tier-up: nothing is prepared, forced or kept out of the optimizer except the window loop itself. The
// history is part of the lane (a small set first, then the big one), because the code V8 picks for `select`
// depends on what it has seen. %GetOptimizationStatus only reads. The lane: select(2^32 - 1), whose walk passes
// 32,768 full chunks while the count still to skip is >= 2^31. Per window four new_space reads a0, a, ops, z, z1.
import { readFileSync } from 'node:fs';
import { getHeapSpaceStatistics } from 'node:v8';

process.exitCode = 3;
const mode = process.argv[2];
if (process.argv.length !== 3 || (mode !== 'big-select' && mode !== 'control-big-select')) {
    throw new Error('bad mode ' + mode);
}

const OPS = [8, 32];
const WINDOWS = 9;
const TF_BIT = 32;
const TOP_KEY = 4294967295;

let url = new URL('../../LogLogN.js', import.meta.url).href;
if (mode === 'control-big-select') {
    const src = readFileSync(new URL('../../LogLogN.js', import.meta.url), 'utf8');
    const parts = src.split('let r = +k;');
    if (parts.length !== 2) throw new Error('control: `let r = +k;` occurs ' + (parts.length - 1) + ' times, want 1');
    url = 'data:text/javascript;base64,' + Buffer.from(parts.join('let r = k;'), 'utf8').toString('base64');
}
const { RoaringSet } = await import(url);
const select = RoaringSet.prototype.select;

const small = new RoaringSet(4294967296, 64, 8);
for (let i = 0; i < 300; i++) small.add(i * 7 + 1);
small.add(70000);
for (let i = 0; i < 40; i++) small.add(131072 + i * 1000);
const SMALL_N = small.size;
const big = new RoaringSet(4294967296);
big.addRange(0, 4294967296);

const SINK = new Int32Array(1);
const ARG = new Float64Array(1);
let S = small;
const step = function step() { SINK[0] = (SINK[0] + S.select(ARG[0])) | 0; };
const emptyOp = function emptyOp() { SINK[0] = (SINK[0] + 1) | 0; };
const BIG_KS = [5, 3000000000, 2147483648, TOP_KEY, 1073741829];

function smallCalls(n) {
    S = small;
    for (let i = 0; i < n; i++) { ARG[0] = i % SMALL_N; step(); }
}
function bigCalls(n) {
    S = big;
    for (let j = 0; j < BIG_KS.length; j++) {
        ARG[0] = BIG_KS[j];
        for (let i = 0; i < n; i++) step();
    }
}
function used() {
    const sp = getHeapSpaceStatistics();
    for (let j = 0; j < sp.length; j++) if (sp[j].space_name === 'new_space') return sp[j].space_used_size;
    throw new Error('no new_space');
}
function lane(fn, ops, raw) {
    for (let i = 0; i < ops * 2; i++) fn();
    for (let w = 0; w < WINDOWS; w++) {
        globalThis.gc();
        const a0 = used();
        const a = used();
        for (let i = 0; i < ops; i++) fn();
        const z = used();
        const z1 = used();
        raw[w] = [a0, a, z, z1];
    }
}
%NeverOptimizeFunction(lane);

smallCalls(20000);
bigCalls(400);
bigCalls(400);
// until select reads TurboFan; a V8 that never gets there ends with a status the parent turns into a FAIL
let rounds = 0;
while (rounds < 50 && (%GetOptimizationStatus(select) & TF_BIT) === 0) { bigCalls(100); rounds++; }

S = big;
ARG[0] = TOP_KEY;
const answer = big.select(TOP_KEY);
for (let i = 0; i < 2000; i++) emptyOp();
const before = { select: %GetOptimizationStatus(select), step: %GetOptimizationStatus(step) };
const points = [];
for (const ops of OPS) {
    const base = [];
    const run = [];
    lane(emptyOp, ops, base);
    lane(step, ops, run);
    points.push({ ops, base, run });
}
const after = { select: %GetOptimizationStatus(select), step: %GetOptimizationStatus(step) };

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
    mode, v8: process.versions.v8, size: big.size, answer, rounds, self, before, after, points,
}));
process.exitCode = 0;
