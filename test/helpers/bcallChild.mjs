// Box-free bound guard G2: the natives child. One child = one build x class x tier cell; it reads and prints, it judges
// nothing (the parent test does). Outside the npm-test glob on purpose. Ported from .handoff/research/boxfree/q3/q3-b.mjs
// (meter, lanes, dummies) and r1.mjs (capacity 16 for the two tries), per PLAN-boxfree-g2.md G2-A1 .. G2-A13
// and PLAN-gatefix.md (gatefix-1226).
// node --expose-gc --allow-natives-syntax [--no-sparkplug, interp only] test/helpers/bcallChild.mjs
//     <head|frozen|slip> <Class> <interp|spark|maglev> [ctl=mistier|deadbox|smipol|mapsplit|noend]
// slip = LogLogN.js with all 26 key guards `!(x < this._lo)` instead of `!(x <= this._lo)`: the must-fail build of the LO lines.
// The parent passes the flags; the child sets none.
// Polluters (same class, built FIRST, held to the end): U 4294967296 and U 2 ** Number('12') (a run-time HeapNumber).
// Targets: t = U 1048576, keys {5, 9, 1000, 70000}; tp = U 1048560, key {1048559} (add at _lo needs its key present, and in t
// that key would set bit 31 of a word). In both, _lo = U - 1.
// Meter: WIN calls per lane, windows W0..W3, gc() before each lane, bytes = new_space used delta, printed RAW per lane:
// e EMPTY | k KEY (the row's method; ROW: a key below _lo, LO: x === _lo) | c CTL (has(2^25), above _lo: loads `_u` on every build) | b BOX
// (one HeapNumber per call). st = %GetOptimizationStatus of the row's method right after pinning / after its windows;
// cal = the same number for this child's own calibration dummy of the tier. res = KEY + CTL calls right / wrong.
// Output: PRE, five ROW, five LO (same grammar, own windows, after all ROW windows), END. exitCode is 3 until END is printed; process.exit() is never called (LEDGER #67).
// Controls: mistier = the methods are only NeverOptimize'd, never sent to Maglev; deadbox = the BOX lane stores a Smi;
// smipol = both polluters U 4096 (a Smi); mapsplit = an extra property on both targets, so their map leaves the polluters';
// noend = no END line, exit 3.
import { readFileSync } from 'node:fs';
import { getHeapSpaceStatistics } from 'node:v8';
import { CLASSES, loadFixture } from './boxfreeTrace.mjs';

process.exitCode = 3;
const [build, cls, tier, ctlArg] = process.argv.slice(2);
if (process.argv.length < 5 || process.argv.length > 6) throw new Error('want <build> <Class> <tier> [ctl=..]');
if (build !== 'head' && build !== 'frozen' && build !== 'slip') throw new Error('bad build ' + build);
if (!CLASSES.includes(cls)) throw new Error('bad class ' + cls);
if (tier !== 'interp' && tier !== 'spark' && tier !== 'maglev') throw new Error('bad tier ' + tier);
if (ctlArg !== undefined && !['ctl=mistier', 'ctl=deadbox', 'ctl=smipol', 'ctl=mapsplit', 'ctl=noend'].includes(ctlArg)) throw new Error('bad control ' + ctlArg);
const MISTIER = ctlArg === 'ctl=mistier', DEADBOX = ctlArg === 'ctl=deadbox', SMIPOL = ctlArg === 'ctl=smipol', MAPSPLIT = ctlArg === 'ctl=mapsplit', NOEND = ctlArg === 'ctl=noend';
// mistier needs a tier it can miss; mapsplit must land before any method is pinned, and interp / spark pin first
if ((MISTIER || MAPSPLIT) && tier !== 'maglev') throw new Error(ctlArg + ' runs at maglev only');

// the slip build: every guard rewritten in memory; it throws unless the guard text is there exactly 26 times
async function loadSlip() {
    const parts = readFileSync(new URL('../../LogLogN.js', import.meta.url), 'utf8').split('(!(x <= this._lo) && !(x < this._u))');
    if (parts.length !== 27) throw new Error('slip: ' + (parts.length - 1) + ' guards, want 26');
    return import('data:text/javascript;base64,' + Buffer.from(parts.join('(!(x < this._lo) && !(x < this._u))')).toString('base64'));
}
// loadFixture throws on a sha mismatch
const M = build === 'frozen' ? await loadFixture() : build === 'slip' ? await loadSlip() : await import('../../LogLogN.js');
const C = M[cls];
const METHODS = ['has', 'add', 'delete', 'successor', 'predecessor'];
const MF = {};
for (const m of METHODS) MF[m] = C.prototype[m];
if (tier !== 'maglev') for (const m of METHODS) %NeverOptimizeFunction(MF[m]);
// interp / spark: pin the library helpers the methods call too, or V8 sends them to Maglev mid-run and a box in one hides
// (XFastTrie as well: YFastTrie holds one). Not pinned: the module-private fmix32, and every helper at maglev (known limits, PLAN-gatefix.md D9).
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
const tp = make(1048560);
tp.add(1048559);
if (MAPSPLIT) { t.split = 1; tp.split = 1; }

const smi = (v) => (v ? 'smi' : 'box');
console.log('PRE ' + build + ' ' + cls + ' ' + tier +
    ' mapP32 ' + %HaveSameMap(HOLDP[0], t) + ' mapPpow ' + %HaveSameMap(HOLDP[1], t) + ' mapTp ' + %HaveSameMap(HOLDP[0], tp) +
    ' p32u ' + smi(%IsSmi(HOLDP[0]._u)) + ' ppowu ' + smi(%IsSmi(HOLDP[1]._u)) + ' tu ' + smi(%IsSmi(t._u)) + ' tpu ' + smi(%IsSmi(tp._u)) +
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
// x === _lo, as literals: a frozen build has no _lo. Slip goes red on a smaller literal, head (or slip, SB / RS successor) on a larger one
function loHas(n) { for (let i = 0; i < n; i++) { if (t.has(1048575) === false) ok++; else bad++; } }
function loAdd(n) { for (let i = 0; i < n; i++) { if (tp.add(1048559) === tp) ok++; else bad++; } }
function loDel(n) { for (let i = 0; i < n; i++) { if (t.delete(1048575) === false) ok++; else bad++; } }
function loSuc(n) { for (let i = 0; i < n; i++) { if (t.successor(1048575) === undefined) ok++; else bad++; } }
function loPre(n) { for (let i = 0; i < n; i++) { if (t.predecessor(1048575) === 70000) ok++; else bad++; } }
function ctlHas(n) { for (let i = 0; i < n; i++) { if (t.has(33554432) === false) ok++; else bad++; } }
for (const f of [used, win, laneEmpty, laneBox, laneDead, keyHas, keyAdd, keyDel, keySuc, keyPre, loHas, loAdd, loDel, loSuc, loPre, ctlHas]) %NeverOptimizeFunction(f);
%NeverOptimizeFunction(getHeapSpaceStatistics); // node's own function: once V8 sends it to Maglev, used() costs 1040 B less
const KEY = { has: keyHas, add: keyAdd, delete: keyDel, successor: keySuc, predecessor: keyPre };
const LO = { has: loHas, add: loAdd, delete: loDel, successor: loSuc, predecessor: loPre };
const BOX = DEADBOX ? laneDead : laneBox;

// pin every method, then measure; maglev warms KEY, LO and CTL first, so no measured branch lacks feedback (it would deopt)
const s0 = {};
for (const m of METHODS) {
    const f = MF[m], K = KEY[m], L = LO[m];
    if (tier === 'interp') { K(2); L(2); ctlHas(2); }
    else if (tier === 'spark') { K(2); L(2); ctlHas(2); %CompileBaseline(f); K(2); L(2); ctlHas(2); }
    else if (MISTIER) { %NeverOptimizeFunction(f); K(2); L(2); ctlHas(2); }
    else {
        %PrepareFunctionForOptimization(f);
        K(WIN); L(WIN); ctlHas(WIN); K(WIN); L(WIN); ctlHas(WIN);
        %OptimizeMaglevOnNextCall(f);
        K(2); L(2); ctlHas(2);
    }
    s0[m] = %GetOptimizationStatus(f);
}

let rows = 0;
const out = [];
for (const [tag, LANE] of [['ROW', KEY], ['LO', LO]]) for (const m of METHODS) {
    ok = 0; bad = 0;
    const e = [], b = [], k = [], c = [];
    for (let w = 0; w < NW; w++) {
        e.push(win(laneEmpty)); b.push(win(BOX)); k.push(win(LANE[m])); c.push(win(ctlHas));
    }
    const s1 = %GetOptimizationStatus(MF[m]);
    out.push(tag + ' ' + build + ' ' + cls + ' ' + tier + ' ' + m + ' e ' + e.join(',') + ' k ' + k.join(',') +
        ' c ' + c.join(',') + ' b ' + b.join(',') + ' st ' + s0[m] + '/' + s1 + ' cal ' + cal + ' v8 ' + process.versions.v8 +
        ' smi ' + SMIW + ' boxb ' + BOXB + ' res ' + ok + '/' + bad);
    if (tag === 'ROW') rows++;
}
// ROW and LO are printed only after this check, so a lost polluter reads as five missing ROW, five missing LO, no END and exit 1; the polluters are read here, after the last window, so they are alive for the whole reading (LEDGER #73)
if (HOLDP[0].universe !== (SMIPOL ? 4096 : 4294967296) || HOLDP[1].universe !== 4096) throw new Error('polluter lost');
for (const l of out) console.log(l);
if (!NOEND) {
    console.log('END ' + build + ' ' + cls + ' ' + tier + ' rows ' + rows + ' maxrss ' + process.resourceUsage().maxRSS);
    process.exitCode = 0;
}
