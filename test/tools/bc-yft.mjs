// bc-yft.mjs -- bytecode-budget driver for YFastTrie (test/tools/bytecode-gate.mjs, member yft).
//
// The workload is test/YftBytecode.test.js's DRIVER in its 'yft' mode, copied statement for statement, so the
// same YFastTrie functions compile (has add delete successor predecessor min max _loc _lb), splits and merges
// included: the inner XFastTrie `_x` compiles its own add / delete (YftBytecode.test.js INNER), so those two names
// count 2. It imports $LLN_LIB (set by the inl-stage.mjs wrapper to the staged LogLogN.js copy; empty = throw)
// and calls ONLY YFastTrie: bytecode-budget counts EVERY function of a gated name, so one member per driver. No
// function here bears a gated name. Output only through fs.writeSync. Fails closed: no split, no merge or a
// final size other than 512 throws.
import { writeSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const LIB = process.env.LLN_LIB || '';
if (LIB === '') throw new Error('bc-yft: $LLN_LIB is not set (run through test/tools/bytecode-gate.mjs)');
const { YFastTrie } = await import(pathToFileURL(LIB).href);

const t = new YFastTrie(1048576, 4096);
let acc = 0;
for (let i = 0; i < 2048; i++) t.add(i * 97);
for (let i = 0; i < 256; i++) {
    acc += t.has(i * 31) ? 1 : 0;
    acc += t.successor(i * 613 + 5) ?? 0;
    acc += t.predecessor(i * 773 + 7) ?? 0;
    acc += t.min() ?? 0;
    acc += t.max() ?? 0;
}
for (let i = 0; i < 2048; i++) {
    if ((i & 3) !== 0 && !t.delete(i * 97)) throw new Error('bc-yft: delete of a present key returned false');
}
for (let i = 0; i < 64; i++) acc += t.has(i * 388) ? 1 : 0;
const splits = t._n[0];
const merges = t._n[1];
if (!(splits >= 1 && merges >= 1)) throw new Error('bc-yft: splits=' + splits + ' merges=' + merges + ', want >= 1 each');
if (t.size !== 512) throw new Error('bc-yft: final size ' + t.size + ', want 512');
writeSync(1, 'bc-yft done size=' + t.size + ' splits=' + splits + ' merges=' + merges + ' acc=' + acc + '\n');
