// Fixture driver for InliningTool.test.js: prints CANNED TurboFan inlining-trace lines (canned text, no JIT
// timing; shapes from LiteUtils/inlining-budget-diff.sh self-test). Staged beside a LIB by lu-pair.
import { writeSync, existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
// FLIP: LLN_FLIP=1 -> run 2 (a marker file beside this staged file exists) inlines flushEffects instead of
// markDownstream, so run 2 differs from run 1 (null control fails). LLN_FLIP=0 -> every run prints the same trace.
const MARK = join(dirname(fileURLToPath(import.meta.url)), 'ibd-run.marker');
const second = existsSync(MARK);
writeFileSync(MARK, 'x');
const flip = (process.env.LLN_FLIP === '1') && second;
const L0 = [
    "[compiling method 0x1d8653c8 <JSFunction read.set (sfi = 0x11ec74af73f1)> (target TURBOFAN_JS), mode: ConcurrencyMode::kSynchronous]",
    "Considering 0x1d866858 {0x11ec74af3511 <SharedFunctionInfo markDownstream>} for inlining with 0x1d8870a0 {0x11ec74af8929 <FeedbackVector[33]>}",
    "Budget used: 0/920 -- 2 candidate(s) for inlining:",
    "- candidate: JSCall node #268 with frequency 0.624484, has_heapnum_param:0, 1 target(s):",
    "  - target: 0x1d866858 {0x11ec74af3511 <SharedFunctionInfo markDownstream>}, bytecode size: 194",
    "Inlining 0x1d866858 {0x11ec74af3511 <SharedFunctionInfo markDownstream>} into 0x1d8653c8 {0x11ec74af73f1 <SharedFunctionInfo read.set>}",
    "Cannot consider 0x9 {0x8 <SharedFunctionInfo refreshComputed>} for inlining (reason: exceeds bytecode limit)",
    "[completed compiling 0x1d8653c8 <JSFunction read.set (sfi = 0x11ec74af73f1)> (target TURBOFAN_JS) - took 0.1, 2.0, 0.1 ms]",
];
const L = flip ? L0.map((l) => (l.indexOf('Inlining 0x') === 0 ? l.replace('markDownstream', 'flushEffects') : l)) : L0;
writeSync(1, L.join('\n') + '\n');
