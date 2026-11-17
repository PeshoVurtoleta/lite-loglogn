// bc-veb.mjs -- bytecode-budget driver for vEBTree (test/tools/bytecode-gate.mjs, member veb).
//
// The workload is test/VebBytecode.test.js's DRIVER in its 'veb' mode, copied statement for statement, so the
// same vEBTree functions compile (has add delete successor predecessor min max) over U = 2^16, 2^24 + 1, 2^28
// and 200 (leaf, depth-1 and depth-2 paths). It imports $LLN_LIB (set by the inl-stage.mjs wrapper to the staged
// LogLogN.js copy; empty = throw) and calls ONLY vEBTree: bytecode-budget counts EVERY function of a gated name,
// so one member per driver. No function here bears a gated name. Output only through fs.writeSync. Test tooling.
import { writeSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const LIB = process.env.LLN_LIB || '';
if (LIB === '') throw new Error('bc-veb: $LLN_LIB is not set (run through test/tools/bytecode-gate.mjs)');
const { vEBTree } = await import(pathToFileURL(LIB).href);

let acc = 0;
for (const U of [65536, 16777217, 268435456, 200]) {
    const t = new vEBTree(U);
    for (let i = 0; i < 3000; i++) t.add((i * 40503 + 7) % U);
    for (let i = 0; i < 3000; i++) {
        acc += t.has((i * 977) % U) ? 1 : 0;
        acc += t.successor((i * 6131) % U) ?? 0;
        acc += t.predecessor((i * 7919) % U) ?? 0;
        acc += t.min() ?? 0;
        acc += t.max() ?? 0;
    }
    for (let i = 0; i < 3000; i++) if ((i & 1) === 0) t.delete((i * 40503 + 7) % U);
}
writeSync(1, 'bc-veb done acc=' + (acc >>> 0) + '\n');
