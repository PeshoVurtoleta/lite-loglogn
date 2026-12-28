// RoaringSet#runOptimize() bytes per call: the natives child of test/RoaringRunAlloc.test.js (PLAN-audit-fix unit 1).
// It reads and prints; the parent test judges. Outside the npm-test glob on purpose.
// node --expose-gc --allow-natives-syntax --no-sparkplug --no-maglev --no-opt test/helpers/runAllocChild.mjs
//     <head|noview|nobranch> [ctl=noend]
// noview = LogLogN.js whose edge walk loads the words through the Uint32Array; nobranch = without the e === -2^31 branch.
// Both are rewritten in memory from LogLogN.js; a missing or repeated anchor throws.
// Lanes, each after gc(), bytes = new_space used delta, printed raw for windows W0..W3:
// e EMPTY | b BOX (64 HeapNumbers) | k CONV (one runOptimize() call on a fresh set with one bitmap chunk).
// st = %GetOptimizationStatus of runOptimize / _nextChunk / _mi after the windows. cal0 = the same number for a dummy after
// 2 calls, cal1 = after the windows and 65,536 more calls (popcnt32 gets 30,720 in this child).
// res per window = kind before > kind after : runs : size : keys of chunk 3 whose has() is wrong.
// exitCode is 3 until END is printed; process.exit() is never called.
import { readFileSync } from 'node:fs';
import { getHeapSpaceStatistics } from 'node:v8';

process.exitCode = 3;
const [build, ctl] = process.argv.slice(2);
if (process.argv.length < 3 || process.argv.length > 4) throw new Error('want <build> [ctl=noend]');
if (ctl !== undefined && ctl !== 'ctl=noend') throw new Error('bad control ' + ctl);

// build -> [anchor, replacement] list
const EDITS = {
    head: [],
    noview: [
        ['const v = i32[wBase + w];', 'const v = u32[wBase + w] | 0;'],
        ['const i32 = this._lI32;', ''],
        ['this._lI32 = new Int32Array(slabBuf);', ''],
    ],
    nobranch: [
        ['const b = e === -2147483648 ? 31 : 31 - Math.clz32(e & -e);', 'const b = 31 - Math.clz32(e & -e);'],
    ],
};
if (!Object.hasOwn(EDITS, build)) throw new Error('bad build ' + build);

async function load() {
    const url = new URL('../../LogLogN.js', import.meta.url);
    if (build === 'head') return import(url.href);
    let text = readFileSync(url, 'utf8');
    for (const [from, to] of EDITS[build]) {
        const parts = text.split(from);
        if (parts.length !== 2) throw new Error(build + ': ' + (parts.length - 1) + ' x "' + from + '", want 1');
        text = parts.join(to);
    }
    return import('data:text/javascript;base64,' + Buffer.from(text).toString('base64'));
}
const { RoaringSet } = await load();

const CH = 3, NW = 4, WIN = 64;
// shape -> the 32-bit word w of the chunk
const SHAPES = {
    TOP30: (w) => (w < 140 ? 0x7FFFFFFF : 0),
    ONES: (w) => (w < 200 ? 0xFFFFFFFF : 0),
    CROSS: (w) => (w < 300 ? ((w & 1) === 0 ? 0x8000000F : 0x7FFFFFFF) : 0),
};
const bit = (word, lo) => ((word(lo >>> 5) >>> (lo & 31)) & 1) === 1;

function make(word) {
    const s = new RoaringSet(1 << 20, 4, 2);
    for (let lo = 0; lo < 65536; lo++) if (bit(word, lo)) s.add(CH * 65536 + lo);
    return s;
}
function wrongKeys(s, word) {
    let n = 0;
    for (let lo = 0; lo < 65536; lo++) if (s.has(CH * 65536 + lo) !== bit(word, lo)) n++;
    return n;
}

const SINK = new Int32Array(1);
const HOLD = [{}, 0];
let cur = null;
function used() {
    const s = getHeapSpaceStatistics();
    for (let j = 0; j < s.length; j++) if (s[j].space_name === 'new_space') return s[j].space_used_size;
    throw new Error('no new_space');
}
function win(fn) { globalThis.gc(); const a = used(); fn(WIN); return used() - a; }
function laneEmpty(n) { for (let i = 0; i < n; i++) SINK[0] = (SINK[0] + (i & 1)) | 0; }
function laneBox(n) { for (let i = 0; i < n; i++) HOLD[1] = i + 0.5; }
function laneConv() { cur.runOptimize(); }

function dummy(o) { return o.a + 1; }
const DO = { a: 1 };
dummy(DO); dummy(DO);
const cal0 = %GetOptimizationStatus(dummy);

// warm-up: every branch the windows take has run, and the feedback vectors exist
for (const word of Object.values(SHAPES)) {
    cur = make(word);
    for (let i = 0; i < 33; i++) cur.runOptimize();
}

const rows = [];
for (const [name, word] of Object.entries(SHAPES)) {
    const e = [], b = [], k = [], res = [];
    for (let w = 0; w < NW; w++) {
        cur = make(word);
        const before = cur._kind[CH];
        e.push(win(laneEmpty)); b.push(win(laneBox)); k.push(win(laneConv));
        res.push(before + '>' + cur._kind[CH] + ':' + (cur._runs[CH] + 1) + ':' + cur.size + ':' + wrongKeys(cur, word));
    }
    const P = RoaringSet.prototype;
    const f = P.runOptimize, g = P._nextChunk, h = P._mi;
    rows.push('ROW ' + build + ' ' + name + ' e ' + e + ' b ' + b + ' k ' + k + ' st ' + %GetOptimizationStatus(f) + '/' +
        %GetOptimizationStatus(g) + '/' + %GetOptimizationStatus(h) + ' res ' + res);
}
for (let i = 0; i < 65536; i++) dummy(DO);
const cal1 = %GetOptimizationStatus(dummy);

// 2^30 is a Smi only on a 32-bit-Smi engine
console.log('PRE ' + build + ' v8 ' + process.versions.v8 + ' smi ' + (%IsSmi(1073741824) ? 32 : 31) +
    ' cal0 ' + cal0 + ' cal1 ' + cal1);
for (const l of rows) console.log(l);
if (ctl === undefined) {
    console.log('END ' + build + ' rows ' + rows.length);
    process.exitCode = 0;
}
