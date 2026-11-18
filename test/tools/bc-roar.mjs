// bc-roar.mjs -- bytecode-budget driver for RoaringSet (test/tools/bytecode-gate.mjs, member roar).
//
// The workload is test/RoaringBytecode.test.js's DRIVER in its 'roar' mode, copied statement for statement, so
// the same RoaringSet functions compile (has add delete successor predecessor min max _bmpNextGEQ _bmpPrevLEQ
// _lb16 _lbArr) on a DIRECT instance (U = 2^24) and a PAGED one (U = 2^32, maxPages 16, pageBits 8), every chunk kind
// built and queried. It imports $LLN_LIB (set by the inl-stage.mjs wrapper to the staged LogLogN.js copy; empty
// = throw) and calls ONLY RoaringSet: bytecode-budget counts EVERY function of a gated name, so one member per
// driver. No function here bears a gated name. Output only through fs.writeSync (never process.stdout).
// Fails closed: a missing layout throws (driver exit != 0 = NO-VERDICT in the bin). Test tooling only.
import { writeSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const LIB = process.env.LLN_LIB || '';
if (LIB === '') throw new Error('bc-roar: $LLN_LIB is not set (run through test/tools/bytecode-gate.mjs)');
const { RoaringSet } = await import(pathToFileURL(LIB).href);

let acc = 0;
let layouts = '';
const sets = [new RoaringSet(16777216, 256, 16), new RoaringSet(4294967296, 256, 16, 16, 8)];
for (let si = 0; si < 2; si++) {
    const s = sets[si];
    layouts += s.paged ? 'P' : 'D';
    const cb = si === 0 ? 3 : 300;
    const B = (c) => (cb + c) * 65536;
    s.add(B(0) + 5);
    for (let i = 0; i < 40; i++) s.add(B(1) + i * 97);
    for (let i = 0; i < 3000; i++) s.add(B(2) + i * 20);
    for (let i = 0; i < 6000; i++) s.add(B(3) + 7 + i * 10);
    for (let r = 0; r < 100; r++) s.addRange(B(4) + r * 600, B(4) + r * 600 + 300);
    for (let r = 0; r < 10; r++) s.addRange(B(5) + r * 1000, B(5) + r * 1000 + 3);
    s.addRange(B(6), B(7));
    for (let i = 0; i < 3000; i++) {
        const x = B(i % 8) + ((i * 7919) & 0xFFFF);
        acc += s.has(x) ? 1 : 0;
        acc += s.successor(x) ?? 0;
        acc += s.predecessor(x) ?? 0;
        acc += s.min() + s.max();
    }
    for (let i = 0; i < 40; i++) {
        s.delete(B(3) + 7 + i * 10);
        s.delete(B(3) + 7 + (5999 - i) * 10);
        acc += s.successor(B(3)) + s.predecessor(B(4) - 1);
    }
    for (let i = 0; i < 1500; i++) s.delete(B(2) + i * 40);
    acc += s.size;
}
if (layouts !== 'DP') throw new Error('bc-roar: layouts ' + layouts + ', want DP');
writeSync(1, 'bc-roar done layouts=' + layouts + ' acc=' + (acc >>> 0) + '\n');
