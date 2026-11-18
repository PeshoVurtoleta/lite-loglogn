// alloc-veb.mjs -- allocation-diff --zero driver: vEBTree under torture.mjs's mixed step (makeStepX), U = 2^16.
//
//   node test/tools/alloc-veb.mjs [LogLogN.js]      (else $LLN_LIB, else ../../LogLogN.js)
//   npm run alloc:report   (stages this file with inl-stage.mjs, runs allocation-diff --zero on it)
// Geometry: torture.mjs V1 (VU1 = 2^16, :2017), with the V1 planted miss floor (:2193-2200).
// keyRing, populateX, makeStepX (+ the XN_* slots) and zeroSlot are torture.mjs :175-184, :672-676, :624-670
// and :678-682, copied verbatim (de-indented; populateX keeps its torture comment).
// Driver contract (lite-utils allocation-diff): each marker is written once, with fs.writeSync(1); no console output, no
// stdout stream write, no exit-event listener. Warm-up 64 x run(.., 8192) before the window (a cold window over-reports),
// then cnt.fill(0) and ONE run(.., 2^20) call inside it. Smi indices only; every result lands in an Int32Array.
// After the window: the coverage floor (every op kind and every hit / miss class ran in the window), else the
// empty slot on fd 2 and exit 1 (allocation-diff then reads NO-VERDICT). Test tooling only: not shipped.
import { writeSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const LIB = process.argv[2] || process.env.LLN_LIB || '';
const url = LIB !== '' ? pathToFileURL(LIB).href : new URL('../../LogLogN.js', import.meta.url).href;
const { vEBTree } = await import(url);

const KEYS = 65536;     // query ring, power of two
const KMASK = KEYS - 1;
const HALF = KEYS >>> 1;
const SINK = new Int32Array(1);
const U = 1 << 16;
const WARM = 8192;      // ops per warm-up run() call
const WARM_CALLS = 64;
const WINDOW = 1 << 20; // ops in the one measured run() call

// Seeded xorshift32 key ring, masked into [0, u). Cold.
function keyRing(u, seed) {
    const k = new Uint32Array(KEYS);
    let s = seed | 0;
    for (let i = 0; i < KEYS; i++) {
        s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
        k[i] = (s >>> 0) & (u - 1);
    }
    return k;
}

// Op-kind / hit-miss tally slots of makeStepX (one Int32Array per closure).
const XN_SH = 8;            // successor hit
const XN_SM = 9;            // successor miss
const XN_PH = 10;           // predecessor hit
const XN_PM = 11;           // predecessor miss
const XN_HH = 12;           // has hit
const XN_HM = 13;           // has miss
const XN_DH = 14;           // delete hit
const XN_DM = 15;           // delete miss

// The X0 / X1 mixed step: makeStep's op mix on an XFastTrie (has also
// probes a present key every other group), plus a tally
// in a caller-owned Int32Array (the coverage floor). Built cold; const
// bindings only, integer sink in a typed-array slot.
function makeStepX(set, k, cnt) {
    return function stepX(i) {
        const x = k[i & KMASK];
        const op = i & 7;
        let r = 0;
        switch (op) {
            case 0: set.add(x); break;
            case 1:
                r = set.delete(k[(i - 1 + HALF) & KMASK]) ? 1 : 0;
                cnt[r === 1 ? XN_DH : XN_DM]++;
                break;
            case 2:
                // every other group probes the key op 0 of this group added
                // (a hit), else a ring key (mostly a miss): both are floored
                r = set.has(k[(i - ((i & 8) >>> 2)) & KMASK]) ? 1 : 0;
                cnt[r === 1 ? XN_HH : XN_HM]++;
                break;
            case 3:
            case 4:
                r = set.successor(x);
                cnt[r === undefined ? XN_SM : XN_SH]++;
                break;
            case 5:
                r = set.predecessor(x);
                cnt[r === undefined ? XN_PM : XN_PH]++;
                break;
            case 6: r = set.min(); break;
            default: r = set.max();
        }
        cnt[op]++;
        SINK[0] = (SINK[0] + (r === undefined ? 7 : r)) | 0;
    };
}

// populate()'s keys, through an XFastTrie-only call site. Cold.
function populateX(set, k) {
    for (let j = 0; j < HALF; j += 8) set.add(k[j]);
    return set;
}

// Coverage floor: the first slot of cnt[0..15] that is 0, or -1. Cold.
function zeroSlot(cnt) {
    for (let j = 0; j < 16; j++) if (!(cnt[j] > 0)) return j;
    return -1;
}

const k = keyRing(U, 0x5bd1e995);
// Miss floor, planted (X1's idiom): ring slots = 3 mod 8 feed only
// successor and slots = 5 mod 8 only predecessor, so 64 of each become
// U - 1 (successor misses) and 0 (predecessor misses); add / delete /
// has never read them.
for (let j = 0; j < 64; j++) {
    k[j * 1024 + 3] = U - 1;
    k[j * 1024 + 5] = 0;
}
const cnt = new Int32Array(16);
const set = populateX(new vEBTree(U), k);
const step = makeStepX(set, k, cnt);

// The measured loop: smi bounds, one call site.
function run(i0, n) {
    const e = i0 + n;
    for (let i = i0; i < e; i++) step(i);
}

for (let j = 0; j < WARM_CALLS; j++) run(j * WARM, WARM);
cnt.fill(0);
writeSync(1, '@@LITE-MARK start\n');
run(WARM_CALLS * WARM, WINDOW);
writeSync(1, '@@LITE-MARK end\n');

const z = zeroSlot(cnt);
if (z !== -1) {
    writeSync(2, 'alloc-veb: coverage floor: cnt[' + z + '] is 0 in the window\n');
    process.exit(1);
}
