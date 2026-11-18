// alloc-ctl.mjs -- allocation-diff --zero CONTROL driver: the same harness as alloc-<member>.mjs, but its window
// MUST allocate, so a ZERO here means the lane has no teeth (npm run alloc:report then runs no member).
//
//   node test/tools/alloc-ctl.mjs      (imports no LogLogN.js; the staged copy beside it is unused)
// Window: 2^20 x `keep[i & 1023] = [i, i + 1]`. Each array is stored in a live ring, so escape analysis cannot
// scalar-replace it (lite-utils allocation-diff.sh header: "keep the objects reachable"). Lower bound: a JSArray
// plus its 2-element backing store is >= 32 B, so the window allocates >= 32 MiB young = >= 32x the tool's pinned
// 1 MiB semi-space (--min/--max-semi-space-size=1, --no-allocation-site-pretenuring): NONZERO.
// Driver contract (lite-utils allocation-diff): each marker is written once, with fs.writeSync(1); no console output, no
// stdout stream write, no exit-event listener. Warm-up 64 x run(.., 8192) before the window, then ONE run(.., 2^20) call
// inside it. Smi indices only. Test tooling only: not shipped.
import { writeSync } from 'node:fs';

const WARM = 8192;      // ops per warm-up run() call
const WARM_CALLS = 64;
const WINDOW = 1 << 20; // ops in the one measured run() call
const RING = 1024;      // retained arrays, power of two

const keep = [];
for (let j = 0; j < RING; j++) keep.push([0, 0]);

// The measured loop: smi bounds, one retained allocation per op.
function run(i0, n) {
    const e = i0 + n;
    for (let i = i0; i < e; i++) keep[i & 1023] = [i, i + 1];
}

for (let j = 0; j < WARM_CALLS; j++) run(j * WARM, WARM);
writeSync(1, '@@LITE-MARK start\n');
run(WARM_CALLS * WARM, WINDOW);
writeSync(1, '@@LITE-MARK end\n');
