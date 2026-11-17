// bc-xft.mjs -- bytecode-budget driver for XFastTrie (test/tools/bytecode-gate.mjs, member xft).
//
// The workload is test/XftBytecode.test.js's DRIVER in its 'xft' mode, copied statement for statement, so the
// same XFastTrie functions compile (has add delete successor predecessor min max _slot _put _near fmix32). It
// imports $LLN_LIB (set by the inl-stage.mjs wrapper to the staged LogLogN.js copy; empty = throw) and calls ONLY
// XFastTrie: bytecode-budget counts EVERY function of a gated name, so one member per driver. No function here
// bears a gated name. Output only through fs.writeSync. Fails closed: a final size other than 64 throws.
import { writeSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const LIB = process.env.LLN_LIB || '';
if (LIB === '') throw new Error('bc-xft: $LLN_LIB is not set (run through test/tools/bytecode-gate.mjs)');
const { XFastTrie } = await import(pathToFileURL(LIB).href);

const t = new XFastTrie(1048576, 1024);
let acc = 0;
for (let i = 0; i < 64; i++) {
    t.add(i * 977);
    t.add(i * 977 + 1);
    acc += t.has(i * 31) ? 1 : 0;
    acc += t.successor(i * 13 + 5) ?? 0;
    acc += t.predecessor(i * 4093 + 7) ?? 0;
    acc += t.min() ?? 0;
    acc += t.max() ?? 0;
    if (!t.delete(i * 977 + 1)) throw new Error('bc-xft: delete of a present key returned false');
}
if (t.size !== 64) throw new Error('bc-xft: final size ' + t.size + ', want 64');
writeSync(1, 'bc-xft done size=' + t.size + ' acc=' + acc + '\n');
