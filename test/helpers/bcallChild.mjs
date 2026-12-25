// Box-free bound guard G2: the natives child. One child = one build x class x tier cell; it reads and prints, it judges
// nothing (the parent test does). Outside the npm-test glob on purpose. Ported from .handoff/research/boxfree/q3/q3-b.mjs
// (meter, lanes, dummies) and r1.mjs (capacity 16 for the two tries), per PLAN-boxfree-g2.md G2-A1 .. G2-A12.
// node --expose-gc --allow-natives-syntax [--no-sparkplug, interp only] test/helpers/bcallChild.mjs
//     <head|frozen> <Class> <interp|spark|maglev> [ctl=mistier|deadbox|smipol|mapsplit]
// The parent passes the flags; the child sets none.
// Polluters (same class, built FIRST, held to the end): U 4294967296 and U 2 ** Number('12') (a run-time HeapNumber).
// Target: U 1048576, keys {5, 9, 1000, 70000}.
// Meter: WIN calls per lane, windows W0..W3, gc() before each lane, bytes = new_space used delta, printed RAW per lane:
// e EMPTY | k KEY (the row's method, a key below _lo) | c CTL (has(2^25), above _lo: loads `_u` on every build) | b BOX
// (one HeapNumber per call). st = %GetOptimizationStatus of the row's method right after pinning / after its windows;
// cal = the same number for this child's own calibration dummy of the tier. res = KEY + CTL calls right / wrong.
// Output: PRE, five ROW, END. exitCode is 3 until END is printed; process.exit() is never called (LEDGER #67).
// Controls: mistier = the methods are only NeverOptimize'd, never sent to Maglev; deadbox = the BOX lane stores a Smi;
// smipol = both polluters U 4096 (a Smi); mapsplit = an extra property on the target, so its map leaves the polluters'.
import { getHeapSpaceStatistics } from 'node:v8';
import { CLASSES, loadFixture } from './boxfreeTrace.mjs';

process.exitCode = 3;
const [build, cls, tier, ctlArg] = process.argv.slice(2);
if (process.argv.length < 5 || process.argv.length > 6) throw new Error('want <build> <Class> <tier> [ctl=..]');
if (build !== 'head' && build !== 'frozen') throw new Error('bad build ' + build);
if (!CLASSES.includes(cls)) throw new Error('bad class ' + cls);
if (tier !== 'interp' && tier !== 'spark' && tier !== 'maglev') throw new Error('bad tier ' + tier);
if (ctlArg !== undefined && !['ctl=mistier', 'ctl=deadbox', 'ctl=smipol', 'ctl=mapsplit'].includes(ctlArg)) throw new Error('bad control ' + ctlArg);
const MISTIER = ctlArg === 'ctl=mistier', DEADBOX = ctlArg === 'ctl=deadbox', SMIPOL = ctlArg === 'ctl=smipol', MAPSPLIT = ctlArg === 'ctl=mapsplit';
// mistier needs a tier it can miss; mapsplit must land before any method is pinned, and interp / spark pin first
if ((MISTIER || MAPSPLIT) && tier !== 'maglev') throw new Error(ctlArg + ' runs at maglev only');

const M = build === 'frozen' ? await loadFixture() : await import('../../LogLogN.js'); // loadFixture throws on a sha mismatch
const C = M[cls];
const METHODS = ['has', 'add', 'delete', 'successor', 'predecessor'];
const MF = {};
for (const m of METHODS) MF[m] = C.prototype[m];
if (tier !== 'maglev') for (const m of METHODS) %NeverOptimizeFunction(MF[m]);
// interp / spark: pin the library helpers the methods call too, or V8 sends them to Maglev mid-run and a box in one hides
// (XFastTrie as well: YFastTrie holds one). Not pinned: the module-private fmix32, and every helper at maglev (known limits, G2-A13).
if (tier !== 'maglev') for (const o of [C.prototype, M.XFastTrie.prototype]) for (const n of Object.getOwnPropertyNames(o)) { const d = Object.getOwnPropertyDescriptor(o, n); if (n !== 'constructor' && typeof d.value === 'function') %NeverOptimizeFunction(d.value); }

const pcomp = process.config.variables.v8_enable_pointer_compression == 1;
const BOXB = pcomp ? 12 : 16;
const SMIW = %IsSmi(1073741824) ? 32 : 31; // 2^30 is a Smi only on a 32-bit-Smi engine
const WIN = 64, NW = 4;
const SINK = new Int32Array(1);
const HOLD = [{}, 0];
function used() {
    const s = getHeapSpaceStatistics();
    for (let j = 0; j < s.length; j++) if (s[j].space_name === 'new_space') return s[j].space_used_size;
    throw new Error('no new_space');
}
function win(fn) { globalThis.gc(); const a = used(); fn(WIN); return used() - a; }

// this child's calibration dummy: the only one it runs, pinned exactly as the measured methods are
function calI(o) { return o.a + 1; }
function calB(o) { return o.a + 2; }
function calM(o) { return o.a + 3; }
const CO = { a: 1 };
let cal = -1;
if (tier === 'interp') {
    %NeverOptimizeFunction(calI);
    calI(CO); calI(CO);
    cal = %GetOptimizationStatus(calI);
} else if (tier === 'spark') {
    %NeverOptimizeFunction(calB);
    calB(CO); %CompileBaseline(calB); calB(CO);
    cal = %GetOptimizationStatus(calB);
} else {
    %PrepareFunctionForOptimization(calM);
    calM(CO); calM(CO); %OptimizeMaglevOnNextCall(calM); calM(CO);
    cal = %GetOptimizationStatus(calM);
}

const needsCap = cls === 'XFastTrie' || cls === 'YFastTrie';
function make(U) { return needsCap ? new C(U, 16) : new C(U); }
const HOLDP = [];
HOLDP.push(make(SMIPOL ? 4096 : 4294967296));
HOLDP.push(make(SMIPOL ? 4096 : 2 ** Number('12')));
const t = make(1048576);
t.add(5); t.add(9); t.add(1000); t.add(70000);
if (MAPSPLIT) t.split = 1;

const smi = (v) => (v ? 'smi' : 'box');
console.log('PRE ' + build + ' ' + cls + ' ' + tier +
    ' mapP32 ' + %HaveSameMap(HOLDP[0], t) + ' mapPpow ' + %HaveSameMap(HOLDP[1], t) +
    ' p32u ' + smi(%IsSmi(HOLDP[0]._u)) + ' ppowu ' + smi(%IsSmi(HOLDP[1]._u)) + ' tu ' + smi(%IsSmi(t._u)) +
    ' tlo ' + t._lo + ' p32lo ' + HOLDP[0]._lo + ' tloSmi ' + %IsSmi(t._lo) + ' p32loSmi ' + %IsSmi(HOLDP[0]._lo));

let ok = 0, bad = 0;
function laneEmpty(n) { for (let i = 0; i < n; i++) SINK[0] = (SINK[0] + (i & 1)) | 0; }
function laneBox(n) { for (let i = 0; i < n; i++) HOLD[1] = i + 0.5; }
function laneDead(n) { for (let i = 0; i < n; i++) HOLD[1] = i; }
function keyHas(n) { for (let i = 0; i < n; i++) { if (t.has(5) === true) ok++; else bad++; } }
function keyAdd(n) { for (let i = 0; i < n; i++) { if (t.add(5) === t) ok++; else bad++; } }
function keyDel(n) { for (let i = 0; i < n; i++) { if (t.delete(777) === false) ok++; else bad++; } }
function keySuc(n) { for (let i = 0; i < n; i++) { if (t.successor(5) === 9) ok++; else bad++; } }
function keyPre(n) { for (let i = 0; i < n; i++) { if (t.predecessor(9) === 5) ok++; else bad++; } }
function ctlHas(n) { for (let i = 0; i < n; i++) { if (t.has(33554432) === false) ok++; else bad++; } }
for (const f of [used, win, laneEmpty, laneBox, laneDead, keyHas, keyAdd, keyDel, keySuc, keyPre, ctlHas]) %NeverOptimizeFunction(f);
%NeverOptimizeFunction(getHeapSpaceStatistics); // node's own function: once V8 sends it to Maglev, used() costs 1040 B less
const KEY = { has: keyHas, add: keyAdd, delete: keyDel, successor: keySuc, predecessor: keyPre };
const BOX = DEADBOX ? laneDead : laneBox;

// pin every method, then measure; maglev warms KEY and CTL first, so the branch above _lo has feedback in has
const s0 = {};
for (const m of METHODS) {
    const f = MF[m], K = KEY[m];
    if (tier === 'interp') { K(2); ctlHas(2); }
    else if (tier === 'spark') { K(2); ctlHas(2); %CompileBaseline(f); K(2); ctlHas(2); }
    else if (MISTIER) { %NeverOptimizeFunction(f); K(2); ctlHas(2); }
    else {
        %PrepareFunctionForOptimization(f);
        K(WIN); ctlHas(WIN); K(WIN); ctlHas(WIN);
        %OptimizeMaglevOnNextCall(f);
        K(2); ctlHas(2);
    }
    s0[m] = %GetOptimizationStatus(f);
}

let rows = 0;
const out = [];
for (const m of METHODS) {
    ok = 0; bad = 0;
    const e = [], b = [], k = [], c = [];
    for (let w = 0; w < NW; w++) {
        e.push(win(laneEmpty)); b.push(win(BOX)); k.push(win(KEY[m])); c.push(win(ctlHas));
    }
    const s1 = %GetOptimizationStatus(MF[m]);
    out.push('ROW ' + build + ' ' + cls + ' ' + tier + ' ' + m + ' e ' + e.join(',') + ' k ' + k.join(',') +
        ' c ' + c.join(',') + ' b ' + b.join(',') + ' st ' + s0[m] + '/' + s1 + ' cal ' + cal + ' v8 ' + process.versions.v8 +
        ' smi ' + SMIW + ' boxb ' + BOXB + ' res ' + ok + '/' + bad);
    rows++;
}
// the ROWs are printed only after this check, so a lost polluter reads as five missing rows; the polluters are read here, after the last window, so they are alive for the whole reading (LEDGER #73)
if (HOLDP[0].universe !== (SMIPOL ? 4096 : 4294967296) || HOLDP[1].universe !== 4096) throw new Error('polluter lost');
for (const l of out) console.log(l);
console.log('END ' + build + ' ' + cls + ' ' + tier + ' rows ' + rows + ' maxrss ' + process.resourceUsage().maxRSS);
process.exitCode = 0;
