// Fixture driver for InliningTool.test.js: prints CANNED TurboFan inlining-trace lines (canned text, no JIT
// timing; shapes from LiteUtils/inlining-budget-diff.sh self-test). Staged beside a LIB by lu-pair.
// EMPTY: prints no decision line at all (the tier has nothing). Differs from ibd-good only in that.
import { writeSync } from 'node:fs';
writeSync(1, 'driver done\n');
