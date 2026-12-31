# Changelog

All notable changes to `@zakkster/lite-loglogn` are documented here. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.8.0] - 2026-12-31

`RoaringSet` gets `rank(x)`, `select(k)`, `symmetricDifferenceSize(other)` and `forEach(fn)`. The range guards of all
five classes change form, with the same answers: they now also fail closed when `_u` is missing or NaN.
Three loops behind `RoaringSet.intersectionSize` and its callers are new: same answers, faster on most measured sizes, up
to 8% slower on some (12% in earlier runs).

### Added

- **`RoaringSet.rank(x)` / `select(k)`.** `rank(x)` is the number of keys < x (x an integer in
  [0, universe]; `rank(universe) === size`); `select(k)` is the k-th smallest key, 0-based, with
  `select(rank(x)) === x` for every key x. A bad argument returns `undefined`; neither throws nor
  writes. `rank(universe)` returns `undefined` when the stored size is not a number in [0, universe]; no public
  API makes such an instance. No new field, `byteLength` unchanged. Both are linear, no counts are cached: one read per
  live chunk below the key (two when paged), at most 2,048 pyramid words, then the key's chunk (at
  most 17 reads on an array chunk, up to about 2,075 on a bitmap or runs chunk). 0 B per op in
  optimized code for arguments and results < 2^30; unoptimized code may box. Past 2^31 on Node (>= 2^30
  pointer-compressed, not measured) the argument and the result may box, and the running count may box up to
  one HeapNumber per live chunk passed, not one per call. `select` of a key past 2^31 costs 32 B per call in
  TurboFan code (the argument box and the result box, `test/RoaringRankAlloc.test.js`), but about 524 KB per
  call in Maglev code under natural tier-up at k = 2^32 - 1 on all 2^32 keys (REPORTED, Node v26.8.2, 2026-12-31,
  `LEDGER.md` #89); `rank` there reads about 16 KB per call in Maglev (same source).
  Why no cache: `LEDGER.md` #85; see the 2026-12-30 addendum of `decisions/0010-roaringset.md`.
- **`RoaringSet.symmetricDifferenceSize(other)`.** Returns the number of keys in exactly one of the two
  sets, over one intersection pass. Same errors as `intersectionSize` (`TypeError` / `RangeError`);
  nothing is written. 0 B in optimized code for counts < 2^30, the counts being the intersection and the
  result; a count >= 2^31 on Node may box up to one HeapNumber per chunk both sets hold, not one per call.
- **`RoaringSet.forEach(fn)`.** Calls `fn(key, set)` for every key in ascending order; what `fn` returns
  is ignored. `fn` may change the set: the visits are those of the `min()` / `successor()` loop. An error
  thrown by `fn` passes through and the set stays usable. Not a function -> `TypeError` before the first
  call, also on an empty set. Cold, O(size + live chunks). In optimized code allocates nothing itself; a
  key >= 2^31 (>= 2^30 on a pointer-compressed engine) may box when `fn` is not inlined. No new field.
  Added bytecode (V8 14.6): `forEach` 95 B, `_eachIn` 1,042 B, `throwRFn` 31 B; this addition
  changes no existing function's bytecode.
  Why the scan checks its row after every call: `LEDGER.md` #87; see the `forEach` addendum (2026-12-30) of
  `decisions/0010-roaringset.md`.

### Changed

- **Three counting set-op loops (engine, internal).** Same answers, same errors, no new field. They serve
  `intersectionSize` and its callers `unionSize`, `differenceSize` and `symmetricDifferenceSize`; `intersects`
  keeps its early exit and its old paths. Array x bitmap adds the probed bit with no branch per key. Bitmap x
  bitmap counts a 32-word group whose words are all non-empty in both sets with a carry-save adder (`csAnd32`).
  Array x array, when the longer side is < 8 x the shorter, runs a merge whose per-key step has no branch on
  the key order and that skips 4 keys at a time (`_mergeArrayArray`), else the galloping merge as before. 0 B in optimized code
  (DETERMINISTIC, `test/RoaringSetOpsAlloc.test.js`). Bytecode, V8 14.6: `_intersectArrayBitmap` 85 -> 140 B,
  `_intersectBitmapBitmap` 179 -> 237 B, `_intersectArrayArray` 302 -> 349 B, new `csAnd32` 470 B and
  `_mergeArrayArray` 247 B. Time per chunk pair, new / old (REPORTED; 2026-12-31, one run of 13 rounds, Node
  v26.8.2, Apple M4 Pro, host QUIET, load1 1.94; RESEARCH.md section 30): two arrays of equal size, 30 to 3,500
  keys, 0.51 to 0.61; array x bitmap 0.19 to 0.86; two bitmaps of 8,500 to 33,000 keys 0.50 to 0.85. Known cost:
  an array of 3,500 keys against one of 150 to 400 keys, which still gallops, 1.02 to 1.08; two bitmaps of 4,400
  or 5,000 keys 1.02 to 1.04 (up to 1.12 in earlier runs), of 33,000 keys in blocks of 256 1.05. x64 and Node 24
  not tested.
- **Key guard (engine).** The 25 key guards read `!(x <= this._lo) && !(x < this._u)`. The StratifiedBitset
  and RoaringSet `successor` bound checks read `!(i < this._u)` / `!(x + 1 < this._u)` behind their `_lo` test.
  With `_u` missing or NaN they now fail closed. Before, a key above `_lo` passed the guard. No public API
  makes such an instance. Same answers. This edit alone changes no bytecode size (162 named functions at that commit; Node
  v26.8.2, V8 14.6; REPORTED, measured 2026-12-30). Gate (DETERMINISTIC, `npm test`):
  `test/BoxFreeParity.test.js`. See `LEDGER.md` #82.
- **Comments** in `LogLogN.js`: the 0 B claim of the XFastTrie cuckoo reseed names its condition ("in
  optimized code"), and `_lI32` adds no buffer bytes. The allocation
  note of `intersectionSize` / `differenceSize`, also in `LogLogN.d.ts`, says that a count >= 2^31 on Node (>= 2^30
  pointer-compressed) may box up to one HeapNumber per live chunk passed, not one per call.
- The byte pins of the StratifiedBitset, XFastTrie and YFastTrie regions are re-cut to
  this release (sha256 7f0ba238...; e324f78b... is the build that changed the key guards, same region bytes).

### Tests

- New `test/RoaringRank.test.js`, `test/RoaringRankMutants.test.js` and `test/RoaringRankAlloc.test.js`
  (with `test/_roaring-rank-worker.mjs` and `test/helpers/rankAllocChild.mjs`); the `_lb16` call-site
  census in `test/RoaringLb16.test.js` covers `_rankIn` and `_eachIn` (13 `_lb16` and 6 `_lbArr` call sites,
  still 10 tests).
- New `test/RoaringForEach.test.js` (8 tests), `test/RoaringForEachMutants.test.js` (32 tests, 25 engine
  mutants) and `test/RoaringForEachAlloc.test.js` (12 tests), with `test/_roaring-foreach-worker.mjs` and
  `test/helpers/forEachAllocChild.mjs`.
- `test/RoaringRankAlloc.test.js` and `test/RoaringForEachAlloc.test.js` pin the semi-space to 64 MB: an
  unpinned window can scavenge and read a real allocation as under the limit (`LEDGER.md` #88).
- `test/BoxFreeParity.test.js` grows from 20 to 23 tests. Its broken-field cells grow from 54 to 108: 54 with
  `_lo` and 54 with `_u` deleted or NaN. On the engine of commit bcf6eb2 exactly the 54 `_u` cells are red.
- `test/RoaringRank.test.js` (8 tests) has a lane for `rank` / `select` after a page return, a `clear()`
  and a thrown add, and a lane for the `_lo` half of the rank guard. `test/RoaringRankMutants.test.js`
  has 37 tests.
- `test/RoaringRankAlloc.test.js` also gates `select` past 2^31 in TurboFan code (all 2^32 keys, a must-fail
  control), with `test/helpers/rankBigAllocChild.mjs`.
- New `test/RoaringSetOpsKernels.test.js` (hand-valued rows, engine mutants and reach builds for the three
  loops) and `test/RoaringSetOpsAlloc.test.js` (their allocation lanes), with
  `test/helpers/setOpsAllocChild.mjs`.
- `test/RoaringSetOps.test.js` grows from 6 to 10 tests.
- Torture: the R lanes go from 93 to 96, and the per-job kill timer of the RoaringSet torture worker from
  410,000 to 550,000 ms.

## [0.7.2] - 2026-12-29

`RoaringSet.runOptimize()` walks run edges when it converts a bitmap, and the key guards of all five
classes fail closed when `_lo` is missing or NaN. No API or answer change. The tests and the
benchmark fix are repo-only.

### Changed

- **Key guard (engine).** The 25 key guards read `!(x <= this._lo) && x >= this._u`. The StratifiedBitset
  and RoaringSet `successor` bound checks read `!(x < this._lo) && ..`. Same answers.
  With `_lo` missing or NaN they now fail closed. In 0.7.1 (188941d / f3b4d595) with `_lo` deleted
  (probed 2026-12-27, Node v26.8.2), `add(U)` was accepted for U < 2^32 only (at 2^32 the uint32 check still rejects it), and
  `successor(U - 1)` answered 1048576 on a StratifiedBitset(2^20) holding {7} and 0 on a RoaringSet(2^32)
  holding {0} (holding {5}: 5); an empty set answered `undefined`.
  No public API makes such an instance. All 25 bytecode sizes are unchanged (V8 14.6; REPORTED, measured
  2026-12-27; exact pins in `npm test` hold 10 of the 25); vEBTree `add` stays 460 B. Gate
  (DETERMINISTIC, `npm test`): seven tests in `test/BoxFreeParity.test.js`, each old form a must-fail control.
- **`RoaringSet.runOptimize()`** converts a bitmap to runs by walking run edges. Same output: 1,020
  bitmaps against the 0.7.1 build (188941d / f3b4d595) in four lanes, 0 differences (REPORTED, no gate:
  2026-12-27, Node v26.8.2, host PRELIMINARY); 160 rows against a naive oracle in `test/RoaringRunEdges.test.js`, with 3
  must-fail mutants (DETERMINISTIC, `npm test`).
  A new own field, `_lI32`, is an `Int32Array` alias of the slab buffer. It adds no buffer bytes
  (`byteLength` is unchanged); the typed-array object itself costs about 110 to 130 B of JS heap per set
  (REPORTED: +112 and +127 B in two runs, 2026-12-27, Node v26.8.2).
  Allocation (REPORTED; Node v26.8.2, V8 14.6, arm64, interpreter only, 2026-12-27, host
  PRELIMINARY, 4 windows of 16 calls): the conversion loop per chunk read 13,808 / 27,728 / 30,576 B
  before and 0 B after, at 10 / 1,000 / 2,047 runs. The whole method still boxes (for example 54,720 B
  for 4 chunks at 10 runs, 109,952 B before): the run-count loop above it is unchanged.
  The new gate below pins the bytes of three other bitmaps, not these figures.
  Time of the whole method, new / old (REPORTED; 2026-12-27, Node v26.8.2, arm64, host QUIET, load1 1.74,
  one run of 16 child processes, 32 bitmap chunks per call): 0.345 at 1,000 runs per chunk (2.90x faster)
  and 0.929 at 10, faster in 16 of 16 children at each.
  The parity, allocation and time figures here were taken on build sha256 f3f99e7d... (a working-tree
  build, not on `main`), whose `runOptimize` code is identical to that of 1694a39 / c465eb08.
- **Comments** in `LogLogN.js`: the 0 B claims of the hot methods, the counting set operations and
  `addRange` name their condition ("in optimized code"), the `runOptimize` comment says that unoptimized
  code may box, and `_lb16` states its precondition `len >= 1`.
- The byte pins of the StratifiedBitset, XFastTrie and YFastTrie regions and of the whole file are re-cut to
  this release (sha256 c6af4dea...; c465eb08... is the same file before the VERSION edit).

### Added

- **`test/RoaringRunAlloc.test.js`** (repo-only; DETERMINISTIC, `npm test`): the exact bytes of one whole interpreted
  `runOptimize()` call on three one-chunk bitmaps, 0 / 3,200 / 4,800 B, derived by hand from the source. It turns red when the
  walk loses `_lI32` or its -2^31 branch (two must-fail builds). It reads the sum, not which loop a box is in. Not covered:
  other tiers, the bitmap -> array path, several chunks, the paged layout. Red on an engine without 32-bit Smis.

### Fixed

- **`allocCurve` in `benchmark/Dimensions.mjs`** (repo-only): the heap readout allocates, and its own cost could change by
  1,088 B between the baseline and the measured lane, above the 1,024 B limit, so an op that allocates nothing could read as
  allocating. Each window now takes off the readout's cost measured beside it. The limit is unchanged. Empty op under CPU load,
  before / after: over the limit in 3 / 0 of 100 processes (REPORTED; 2026-12-29, Node v26.8.2, arm64, host PRELIMINARY).
  Gate (DETERMINISTIC, `npm test`): the "A5 control" test in `test/Bench.test.mjs`. See `LEDGER.md` #84.

## [0.7.1] - 2026-12-26

The box-free key guard in all five classes, and 0 B claims that name their condition. No API or answer
change. The benchmark suite, the B/call gate and the parity tests are repo-only.

### Changed

- **Key guard (engine).** Before, while one instance whose universe V8 stores as a HeapNumber (for
  example U = 2^32) was alive, unoptimized code allocated on every instance of the same class: 16 B per
  call of `has` / `add` / `delete` / `successor` / `predecessor`, 32 B at the StratifiedBitset and
  RoaringSet `successor` (measured on Node v26.8.2, interpreter and Sparkplug).
  Now the key guard loads no non-Smi field for in-range keys below 2^30; unoptimized code may still
  allocate elsewhere. At x === U - 1 (U <= 2^30) those two `successor`s still read 16 B per call in
  that state; x === 2^30 - 1 on a larger U takes the same path and is not measured.
  See `decisions/0011-boxfree-key-guard.md`.
  The 25 key guards of the five classes read `x > this._lo && x >= this._u`.
  The StratifiedBitset and RoaringSet `successor` bound checks gain `x >= this._lo &&`.
  Each class has a new own field, `_lo`. No API or answer change.
  Each guarded method grows 10 bytes of bytecode, those two `successor`s 20.
  RoaringSet pins (V8 14.6): has 455, add 942, delete 1002, successor 597, predecessor 704.
  vEBTree pins: has 228, add 460, delete 1295, successor 860, predecessor 848.
  vEBTree `add` is 460 B, exactly at the inlining limit, held by a `<= 460` row and a padded control.
  Parity with the pre-guard build: 0 differences over 19,243 rows (2026-12-25).
  Parity of the StratifiedBitset rows at U >= 2^31 - 1: 948 rows, `npm run test:big`, green on 2026-12-21.
  Torture (2026-12-25, Node v26.8.2, 1 run): 0 B/op, gc major 0, leak size 0/0.
  Timing is REPORTED, on XFastTrie copies only (2026-12-09, Node v26.8.2, host QUIET, n 45 per cell):
  median `add` +1.5%, `has` +0.7%, both inside the old build's interquartile range; the `add` gap is
  above the A/A gap, so a small cost is plausible and not resolved at this n. No other class or method
  was timed.
- **Parity vectors re-cut (repo-only).** The pinned region of `parity.json` goes from 8,289 to 8,473 bytes.
  The three regions of `parity-prefix.json` go from 50,269 / 24,464 / 17,514 to 50,787 / 24,631 /
  17,681 bytes, and the file names its cut, sha256 f3b4d595... (this release).
  They hold the new bytes, not those of 0.2.0 / 0.4.1.
- **Package scripts (repo-only: they need `benchmark/`, which is not in the tarball).** `bench`
  (`node benchmark/Bench.mjs`) and `bench:report` (the same, then `node benchmark/Report.mjs`) are
  restored; this reverses the 0.3.0 removal, which was made while `benchmark/` did not exist. Neither is part of `npm test` or `npm run verify`.

### Fixed

- **Docs: `RoaringSet.runOptimize()` allocation wording.** README and `LogLogN.d.ts` no longer say
  that it allocates nothing: unoptimized code may box HeapNumbers on bitmap words (measured on
  copies of the loop, not the shipped method).
- **Docs: the 0 B claims name their condition.** README, `llms.txt` and `LogLogN.d.ts` now say that hot
  methods allocate 0 bytes in optimized code. Unoptimized code can box a HeapNumber when it reads a
  `Uint32Array` word >= 2^31: 16 B per box; 16 or 32 B per call measured on StratifiedBitset and
  vEBTree, 16 B on RoaringSet (REPORTED: 2026-12-26, Node v26.8.2, no gate; the 0.7.0 engine reads
  the same). The comments in `LogLogN.js` still lack
  the condition. `decisions/0011-boxfree-key-guard.md` no longer limits this to 31-bit-Smi engines.
  The cold RoaringSet `addRange` (README, `llms.txt`, `LogLogN.d.ts`) and counting set operations (README,
  `LogLogN.d.ts`), the `package.json` description and `GUIDE.md` now name the same condition.

### Added

Repo-only: nothing under this heading is in the tarball.

- **Benchmark suite (repo-only; `benchmark/` is not in the tarball).** The lite-o1 bench kit is
  adopted at cf38e24: `Harness.mjs` and `Template.mjs` are byte-identical, sha-pinned copies. Of
  the kit's later Bench v3 additions only the pure pieces are used: the op classes, cache bands,
  Pareto and sparse-tax helpers. Not adopted (recorded in `Matrix.NOT_ADOPTED`, each with its
  reason): the other two Bench v3 lanes, spike attribution and the `clear()` witness panel, for
  all five members. Around them: the applicability matrix and subjects
  (5 members x 8 dimensions = 40 cells; a non-applicable cell reads `'n/a'`, never 0), the
  memory kernel (footprint vs U and vs n, the co-headline, never speed without space), the witness
  kernel (the U-sweep double-log fit, both axes REPORTED, plus the O(log n) crossover foil), the
  eight dimensions D1..D8, a one-cell-per-process runner and an HTML report, and
  `benchmark/METHODOLOGY.md`. Foils: the `@zakkster/lite-logn` Scapegoat, a sorted array on read
  cells, and a native `Set` on StratifiedBitset only. The suite does not change `LogLogN.js`; `files[]` is
  unchanged and has no `benchmark/` entry.
- **Churn key distributions (repo-only).** `Subjects.makeChurn(name, opts, distribution)` takes a
  third POSITIONAL argument, `'uniform'` | `'clustered'` | `'stride'`; undefined is uniform, the
  same draw as before byte for byte; any other value throws; there is no opts key. Only the A6
  retention gate passes it, so D2 / D6 / D8 keep their 2-argument calls and draw uniform.
- **Bench reach gate (repo-only).** Two tests in `test/Bench.test.mjs` gate that `bench` and
  `bench:report` are reachable from neither `npm test` nor `npm run verify` (plan C-57). The checker
  follows `npm run`, `npm run-script`, `node --run` and `pre` / `post` hooks, and fails closed: an
  `npm` token it cannot resolve to a script key is an offender. Declared residual (not seen): a
  bench started with neither the path literal nor an `npm` token or `--run` flag, e.g.
  `(cd benchmark && node Bench.mjs)`, a shell script or another package runner.
- **Tests.** `test/Bench.test.mjs` (128 tests), `test/BenchMemory.test.js` (35) and
  `test/BenchWitness.test.js` (60) run inside `npm test` (DETERMINISTIC tier). `npm test` MEASURED
  on commit 2d0df59 (2026-12-09, Node v26.8.2): tests 1543, pass 1542, fail 0, cancelled 0,
  skipped 1. On 197bbe5, the last
  commit before the version edit of this release (2026-12-26, one full parallel run, exit 0, Node v26.8.2,
  host PRELIMINARY, load1 5.08 at the start vs baseline 1.34, 270.9 s): tests 1638, pass 1637, fail 0,
  cancelled 0, skipped 1 (the opt-in DEEP small-scope run); `npm run test:demo` 29 / 29 (its own run, load1 8.44
  at the start). `test/Bench.test.mjs`
  gates the verbatim pins, the matrix, determinism, space-with-speed (D1 bytes ===
  construct().byteLength === D3 peakBackingBytes), the D6 allocation verdict on five spawned
  one-cell `--expose-gc` children, retention churn over the three churn key distributions (plan
  C-56), the export set of benchmark/Subjects.mjs (plan C-56), the A8 static reach gate above,
  the report fixture rows, the CLI refusals and the main guards.
- **Tiers.** Every timing figure the suite prints is REPORTED: this package has no CI for it and
  nothing timed gates anything. The D6 allocation verdict is defined for a process that ran exactly
  one cell, which is what `npm run bench` spawns; see LEDGER #69 for why (the `_u` key guard of
  `XFastTrie.add` / `delete`). The engine follow-up, the box-free key guard, is under Changed above; it is not
  part of this program.
- **Box-free B/call gate (dev-only, DETERMINISTIC, in `npm test`).** `test/BoxFreeBcall.test.js` (65 tests) with
  `test/helpers/bcallChild.mjs` and `test/fakes/bcall-fake.mjs`. One spawned child per build x class x tier reads the
  new-space bytes per call of `has`, `add`, `delete`, `successor` and `predecessor` on a key below `_lo` and on
  x === `_lo` (U - 1; `add` on a second small instance that holds only that key), while two instances of the same class
  with a HeapNumber `_u` (U = 2^32 and a run-time 2^12) are alive. The tier (interpreter, Sparkplug, Maglev) is pinned
  and checked against a dummy function in the same child; a tier that does not match is a FAIL. The judge also requires
  exit code 0, exactly one well-formed END line and a Smi `_lo`. On Node v26.8.2 (V8 14.6, arm64, no pointer
  compression, 2026-12-26, host PRELIMINARY; counts, no timing) this build reads 0.00 B/call on all 75 rows below `_lo`
  (5 classes x 5 methods x 3 tiers). At x === `_lo` 71 of 75 rows read 0.00 and 4 read 16.00 (`successor` of
  StratifiedBitset and RoaringSet in the interpreter and Sparkplug, whose bound check loads `_u` there); the test
  requires exactly 16.00, and that 16 B appears only while a same-class instance with a HeapNumber universe is alive
  (with none it reads 0: a control on StratifiedBitset in the interpreter). The pre-guard build (sha256 8b8072bd...)
  reads 16.00 B/call on 46 of its 50 interpreter and Sparkplug rows below `_lo`, 32.00 on the other 4 (`successor` of
  StratifiedBitset and RoaringSet), 0.00 on its 25 Maglev rows, and the same figures at x === `_lo`. With that build in place of
  `LogLogN.js`, 21 of the 65 tests fail, with 244 named problems (15 `head` tests, 5 slip controls, 1 control on this
  build). A slip control, a copy of `LogLogN.js` with all 25 guards changed to `x >= this._lo`, must fail 5 named rows
  per class in the interpreter; in place of `LogLogN.js` it fails 15 of the 65 tests (before this fix the gate passed it
  51 / 51). Known limits: one path per key and method (real inserts, real removals, RoaringSet's container kinds and its
  paged layout are not measured); x === 2^30 - 1 on U > 2^30 is not measured, only the `_lo` value is checked; no
  measured call reads a `Uint32Array` word >= 2^31; a box inside the module-private `fmix32` can be missed; at Maglev
  the helpers are not pinned, so a helper that boxes only until V8 optimizes it can be missed there; a `>=` slip shows in
  the interpreter and Sparkplug only; an engine without 32-bit Smis and 16 B boxes is red, not judged; TurboFan is not
  measured, and for it "at any tier" rests on the short-circuit (`x > this._lo && x >= this._u`: for a key below `_lo`
  neither the key guard nor `successor`'s own bound check loads `_u`).
- **Box-free guard parity tests (dev-only).** `test/BoxFreeParity.test.js` (13 tests) and
  `test/big/BoxFreeParityBig.test.js` (8 tests, opt-in through `npm run test:big`).
  `test/big/run.mjs` runs both big files and kills a timed-out or interrupted child as a process
  group.

## [0.7.0] - 2026-12-07

### Added

- **Dev-only: `npm run alloc:report` (REPORTED, never a gate).** `test/tools/alloc-report.mjs` and six drivers `test/tools/alloc-{ctl,roar,veb,xft,yft,sb}.mjs` run `allocation-diff --zero` on a must-allocate control and the five members; `test/AllocReport.test.js` (39 tests) gates its verdict judge against a fake bin. Not shipped; `LogLogN.js` is unchanged.
- **Demo (repo-only; `demo/` is not in the tarball).** A visualizer page for all five members
  (`demo/visuals.html` + `renderers.mjs`, engine `Visualize.mjs`, `witness-data.mjs`, a loopback
  `serve.mjs`, `Demo.test.mjs` + `_demo-alloc-child.mjs`). Live ns/op is labelled live and
  approximate; beside it the page shows each member's witness lane copied from the witness gates,
  with a test that fails if the copy drifts. The O(log n) foil is the `@zakkster/lite-logn` Treap on
  the same op stream (devDependency). The vEBTree panel decodes the tree's private arrays read-only
  and checks invariants V2-V5 at every internal node and V1 (decoded count) for the whole tree,
  failing closed on a missing field or an inconsistent decode. `LogLogN.js` is unchanged.
- **npm scripts `test:demo`, `demo`, `demo:serve`.** `test:demo` runs
  `node --expose-gc --test demo/Demo.test.mjs`; it is not part of `npm test` or `npm run verify`.
  `demo` prints the Node-side smoke table; `demo:serve` serves the page on 127.0.0.1.
- **Gates at this tree (DETERMINISTIC).** `npm test`: 1323 tests, 1322 pass, 1 skipped
  (the opt-in DEEP small-scope run), 0 fail (2026-12-07, Node v26.8.2, LogLogN.js 8b8072bd; the
  0.7.0 release verify, 1 run, its six scripts in `verify`'s order, each under its own quiet-lock
  hold; the host was PRELIMINARY for `npm test` (load1 3.94 -> 8.59, baseline 1.34), test:types
  and torture, and QUIET for the three after them). Every step exited 0: test:types 0; torture
  GATE leak 0/0, gc 0/0, alloc 0 B/op, R lanes 93/93, R controls 19/19; test:perf 72/72
  (`quiet-lock run --strict`, load1 2.08); gates:bytecode roar / veb / xft / yft PASS;
  test:liteutils 26/26. `npm run test:demo`, the release step outside `verify`: 29/29 (host
  PRELIMINARY, load1 5.15).

### Changed

- RoaringSet's container search (`_lb16`) is a branchless lower bound; no API, answer, byteLength
  or threshold change. Reads got faster and a write pair got slower on small and mid-size arrays.
  Time ratio, new body / old body, on array containers (below 1 is faster):

  | Lane | Ratio, min..max across 2 runs |
  | --- | --- |
  | `has`, hit and miss, 16..4,095 keys, mixed sizes, mixed container kinds | 0.355..0.524 |
  | `predecessor`, hit and miss, 16..4,095 keys, mixed sizes | 0.402..0.534 |
  | `add` + `delete` of one absent key, 16..2,048 keys | 1.089..1.224 |
  | `add` + `delete` of one absent key, 4,095 keys | 1.035..1.050 (within the A/A band) |
  | `add` + `delete` of one absent key, mixed sizes | 0.976..0.981 (within the A/A band) |

  REPORTED, no gate: 2 planned runs under the strict quiet lock, 2026-11-09 01:55-01:58Z, 37 lanes,
  11 rounds x 3 compilations, Apple M4 Pro, Node v26.8.2 (V8 14.6), load1 1.09..1.27 (baseline
  2.21). Another `node` read 10.2% CPU at the start of the second run; the other 3 samples saw none
  at or above the sampler's 10% floor.
  A/A within 0.95..1.05 in every lane, 0 B/op. `successor` was not timed.
- RoaringSet array containers carry a small offset table (`_lLut`, Batch B): 33 `Uint16` entries
  (the key counts at the edges of 32 buckets of 2,048 keys), 66 B per large-pool slot. `has` reads two table entries and runs ONE
  branchless search inside the 2,048-key window instead of over the whole array; `add` / `delete`
  keep the table current in place, and it is rebuilt at each conversion into an array container.
  `add` / `delete` / `successor` / `predecessor` search with a new `_lbArr`. No API or answer
  change; `byteLength` grows by 66 B per large-pool slot (`maxLarge + 1` slots):
  `new RoaringSet(2**32).byteLength` 3,036,180 -> 3,053,142, the `(0, 1, all, 8)` row 746,270 ->
  746,402; every row of the README `byteLength` table moves by 66 x (`maxLarge` + 1) (+16,962 at the
  default 256, +132 at `maxLarge` 1). Speedup = old time / new time against the Batch A build, so
  above 1 is faster (the pair lanes were printed as new / old; each is inverted here, so every row
  reads the same way; "within the A/A band" = both runs' medians inside 0.95..1.05). Median of per-round ratios, min..max across 2 runs:

  | Lane (array containers; 64 chunks) | 32 keys | 128 | 512 | 2,048 | 4,095 | mixed sizes |
  | --- | --- | --- | --- | --- | --- | --- |
  | mixed 4:1 reads:writes (`predecessor`, or `add` + `delete` of one absent key) | 1.042..1.058 | 1.174..1.188 | 1.238..1.239 | 1.265..1.275 | 1.269..1.271 | 1.191..1.211 |
  | mixed 1:1 reads:writes | 0.975..0.985 (within the A/A band) | 1.082..1.096 | 1.192..1.210 | 1.174..1.238 | 1.147..1.172 | 1.084..1.088 |
  | `add` + `delete` of one absent key | 0.921..0.923 (slower) | 1.032..1.048 (within the A/A band) | 1.152..1.178 | 1.126..1.129 | 1.093..1.117 | 1.006..1.026 (within the A/A band) |

  Headline: mixed 4:1 over mixed sizes 1.191..1.211 (the two runs' medians; the 1.10 floor was
  ruled in advance). Not a win everywhere: `add` + `delete` at 32 keys is SLOWER (new / old
  1.083..1.086) and the 1:1 mix at 32 keys sits in the A/A band, so a write-heavy workload on
  small arrays gets no gain from the table. Batch A's pair slowdown was traced to the search result
  feeding the move (LEDGER #53); that was not re-measured for Batch B. T = 5 was kept over T = 6 by
  the same runs: T = 6 needed a ratio above 1.05 (T = 5 time / T = 6 time) at both mixes and read
  0.970..1.018.

  REPORTED, no gate: 2 planned runs under the strict quiet lock, 2026-11-26 09:25Z and 16:02Z, 20
  lanes, 11 rounds x 3 compilations, Apple M4 Pro, Node v26.8.2 (V8 14.6), load1 1.68..1.90
  (baseline 2.34). Another `node` read 10.8% CPU at the start of the first run (above the sampler's
  10% floor); the second run saw none. A/A within 0.95..1.05 in every lane, 0 B/op.

  Read counts are DETERMINISTIC (`test/RoaringCount.test.js`); searched worsts are LOWER bounds.
  On a 4,096-key array `has` / `successor` / `predecessor` read 14 / 15 / 16 in total at the
  gated evenly spaced rows (was 17 / 19 / 20), but the worst found by search is 18 / 19 / 20
  (was 17 / 19 / 20), so the `has` worst goes 17 -> 18 at 4,096 keys, when one table bucket holds
  more than 1,024 keys (the table costs 2 reads; the narrower window saves only 1). A 2,048-key
  array whose keys all sit in one bucket reads `has` 16 -> 18 (from the same search, not a gated
  row). Three new RoaringCount rows (`rs1-skew-4096-b13-hole` has / successor / predecessor,
  direct and paged) gate the 18 / 19 / 20 worst.
- `LogLogN.d.ts` comments follow the engine; no type changes. The RoaringSet `byteLength` formula
  term per large slot reads 8,522 (was 8,456) with its three examples and the `maxLarge` parameter
  note, the read-bounds paragraph carries the searched worsts above, `successor` / `predecessor`
  bytecode reads 577 / 694 B (was 610 / 727 B; still over the 460 B inlining limit; pinned in
  `test/RoaringBytecode.test.js`), and the example conversion, the 4,097th array add, reads 4,114
  (was 4,117; 2,118 writes and 2,114 moves unchanged; gated in `test/RoaringCount.test.js`).
- Dev-only: a new `@zakkster/lite-utils` ^1.4.2 devDependency (nine bins; 0.6.0 had no lite-utils
  entry and kept a copied script in `test/tools/`) replaces the copied
  `test/tools/inlining-budget-diff.sh` (copy-vs-bin parity, measured against the 1.0.0 bin: 12/12
  traces agreed before the copy was retired). `npm run inline-budget-diff` now runs the bin through
  `test/tools/lu-pair.mjs`, and two new npm scripts, `deopt-diff` and `ic-diff`, run the lite-utils
  bins of those names the same way (STATISTICAL, REPORTED, never a gate; a VERDICT line is
  required: exit 0 SAME / 1 DIFF / 2 NO-VERDICT). New `npm run gates:bytecode` (a second oracle for the
  bytecode pins) and `npm run test:liteutils` are in `verify`; the bin self-tests run in `verify`,
  not in `npm test` (eight bin self-tests pinned at the counts measured on 1.4.2; `alloc-per-op`
  prints no count line and is left out). New `test/ImportAudit.test.js` (in `npm test`, 20 tests):
  the lite-utils `import-audit` bin reads `LogLogN.js` `VERDICT CLEAN`, gating `sideEffects: false`,
  with static checks of `main` and `exports['.']` and must-fail controls (a leaked global reads
  DIRTY `G`, an unref'd timer DIRTY `H`, a missing path NO-VERDICT). Known limit: a module that only
  writes to stdout at import audits CLEAN. `npm run alloc:report`: at 1.4.2 the bin itself reads the
  control NONZERO (`ROW ctl NONZERO 1`; the 1.0.0 run read `NONZERO-FLIP 2`); the judge keeps the
  flip acceptance. Nothing shipped changes.
- Dev-only (pre-release audit 2026-12-07): `test/RoaringBytecode.test.js` now pins `_mi` 47 and
  `_lbRun` 79, the two terms of the 126 B that HAS_TREE's 640 = 766 - 126 assumed; a new row
  HAS_CHARGE sums `has` plus every body its text calls, per call site, against 766 on any V8, and
  the must-fail controls LBRUNPAD / MIPAD pad one of the two bodies and require HAS_CHARGE and the
  pin to fail while HAS_TREE stays green. `test/tools/bytecode-gate.mjs` carries the same two pins
  and `test/gates/BytecodeGate.test.mjs` gains a padded-`_lbRun` and a padded-`_mi` row. The
  engine-sha pin in `demo/Demo.test.mjs` is re-cut to the current `LogLogN.js`, and
  `npm run test:demo` is a named release step (it is not in `npm test` or `verify`). Nothing shipped
  changes.

## [0.6.0] - 2026-11-06

### Added

- **`RoaringSet` (0.6.0): a compressed ordered set over a fixed universe.**
  `new RoaringSet(universe, maxSmall = 1024, maxLarge = 256, maxPages = all,
  pageBits = 8)`, positional, universe REQUIRED in [1, 2^32]. The key space splits
  into 65,536-key chunks, each held in the container kind that fits its keys: SINGLE and
  FULL (0 B), small array (2..64 keys), array (up to 4,096), bitmap (with a 66-word
  summary), runs, small runs (<= 32 runs), with promote / demote hysteresis. Methods
  `has`, `add`, `addRange`, `delete`, `successor` / `predecessor` (STRICT), `min`,
  `max`, `runOptimize`, the counting set ops `intersects`, `intersectionSize`,
  `unionSize`, `differenceSize`, `clear`, `dump`; getters `size`, `universe`,
  `paged`, `byteLength`. No iterator, no rank / select. Appended after `vEBTree`;
  the StratifiedBitset / XFastTrie / YFastTrie region stays byte-identical
  (`test/ParityPrefix.test.js`).
- **Layouts and space.** The chunk table is DIRECT (11 B per chunk) or PAGED (a
  directory plus pooled 2^pageBits-row pages, page 0 a shared zero page), chosen once
  at construction by a strict bytes rule; the default constructor is direct at every
  U. Every pool is preallocated and never grows, so `byteLength` is a closed form in
  the constructor arguments (DETERMINISTIC, `test/DocSync.test.js`): U = 2^32, default
  pools, direct 3,036,180 B; `(0, 1, all, 8)` direct 746,270 B; `(0, 1, 1, 8)` paged
  31,524 B.
- **Failure modes.** A bad key touches nothing (`has` / `delete` false, `successor` /
  `predecessor` undefined, `add` RangeError). Pool exhaustion throws RangeError
  BEFORE any write, set unchanged: `[lite-loglogn] RoaringSet small/large container
  pool exhausted (capacity N); increase pool capacity at construction` (pool name
  `small/large` or `large`) and, paged only, `... metadata page pool exhausted
  (maxPages N); increase maxPages at construction`; so `add` AND `delete` can throw on
  a valid key.
- **Zero-GC (DETERMINISTIC).** Every hot method allocates 0 B for keys < 2^30. A
  returned key >= 2^31 on Node (>= 2^30 pointer-compressed) can box when the call is
  not inlined.
- **ADR 0010 (`decisions/0010-roaringset.md`).** The chunk kinds, the direct / paged
  crossover rule, the bitmap summary, the rejected alternatives and the gates.
- **RoaringSet counting set ops: `intersects(other)`, `intersectionSize(other)`,
  `unionSize(other)`, `differenceSize(other)`.** Cold, O(chunks both sets hold): a
  top-pyramid AND walk, then one kernel per container-kind pair (array x array
  galloping, array x bitmap probe, array x runs, runs x runs, runs x bitmap, bitmap x
  bitmap through the bitmap summary; SINGLE / FULL shortcuts). Either layout on either
  side (direct x paged, any pageBits). `other` not a RoaringSet -> TypeError; a
  different universe -> RangeError (`universe mismatch: expected N, got M`). Neither
  set changes. Allocates nothing for counts < 2^30; a count >= 2^31 on Node
  (>= 2^30 pointer-compressed) returns boxed (expected, not measured). Set ops COUNT;
  they never build a set.
- **`RoaringSet#addRange(lo, hi)`.** Adds every key in [lo, hi), 0 <= lo <= hi <= U
  (integers); lo === hi adds nothing. The set equals that of `add(x)` for each x in
  [lo, hi); each touched chunk ends in the container kind `runOptimize()` would choose
  for its final key set at the post-call pool state (fully covered chunks become FULL,
  0 B); one exception: the first partial chunk can end as a large-slot array (n < 2r) where small
  runs would fit, which `runOptimize()` keeps (see the end-state fix below). A read-only precount of the metadata pages and container slots runs first and
  throws RangeError before any write when the pools cannot hold the result (set
  unchanged): `[lite-loglogn] RoaringSet addRange metadata page pool exhausted (needs
  N new pages, F free of maxPages M); increase maxPages at construction` (`needs 1 new
  page` when N = 1), or the add() slot text `<pool> container pool exhausted
  (capacity C)`. Because the precount counts only each chunk's FINAL container, under
  pool pressure addRange can succeed where the equivalent add loop would throw
  part-way; and because it follows the write order, a range can throw where its final
  state would fit. A bad bound (not a number, not an integer, lo < 0, lo > hi,
  hi > U) throws RangeError with nothing touched. Allocates nothing for bounds < 2^30;
  a bound >= 2^31 boxes at a non-inlined call site (as has).
- **Hot-body shrink.** The dead miss exits of the bitmap search and of the successor /
  predecessor container searches are dropped: successor 647 -> 610 B and predecessor
  785 -> 727 B of bytecode (V8 14.6.202.34, Node v26.8.2); `_bmpNextGEQ` 411 -> 363 B,
  `_bmpPrevLEQ` 373 -> 332 B; has / add / delete / min / max unchanged (452 / 838 / 899
  / 56 / 56 B). Exact read, write and move counts are identical before and after on
  both layouts.
- **`addRange` end-state fix (before release).** A range whose first partial chunk was decided
  before the last partial chunk returned a small slot ended that chunk as runs where
  `runOptimize()` would pick small runs; every touched chunk now ends in
  `runOptimize()`'s kind at the post-call pool state (the cold `addRange` body only). One
  exception remains and is documented: when the small pool is empty as the first partial chunk is
  decided and the last partial chunk returns a small slot afterwards, that first chunk can end as a
  large-slot array (n < 2r) where small runs would fit; `runOptimize()` keeps that array.
- **`runOptimize` bitmap rule (before release).** A bitmap chunk now becomes an array when it holds
  <= 4,096 keys and fewer than 2 x runs keys, else runs (small runs when <= 32 runs and a small slot is
  free) when it has <= 2,047 runs, else it stays a bitmap; a second call changes no chunk
  (idempotent). Before, a bitmap of 2,400 keys in 2,000 runs (400 two-key runs plus 1,600 singletons)
  went to runs on the first call and to an array on the second; now it is an array after one call.
  Both kinds take one 8 KB large slot, so pool use is unchanged. The README container table now
  gives the bitmap range as 2,049 .. 65,535 keys (created at the 4,097th, demotes when a delete
  leaves 2,048).
- **`test/RoaringBytecode.test.js` (9 tests).** RoaringSet's hot bodies and its two
  bitmap scan helpers, one --print-bytecode child per name on a driver that runs a
  direct and a paged instance; each header must lie in the RoaringSet region. Exact
  pins on V8 14.6 (has 452, add 838, delete 899, successor 610, predecessor 727,
  min 56, max 56, _bmpNextGEQ 363, _bmpPrevLEQ 332 B); fails closed on an unpinned
  V8. On any V8, has / min / max <= 460 B and add / delete / successor / predecessor
  > 460 B. Must-fail controls: padded has, a vEBTree#has header outside the region,
  the removed _bmpNextGEQ -1 exit re-inserted (363 -> 378 B), and a cold class-body
  reference to RoaringSet (add 838 -> 840, delete 899 -> 903 B).
- **RoaringSet tests (DETERMINISTIC).** `test/RoaringSet.test.js`,
  `RoaringFuzz.test.js` and `RoaringPagedFuzz.test.js` (seeded differential fuzz
  against a Set model), `RoaringVectors.test.js` (pinned traces),
  `RoaringDirectParity.test.js`, `RoaringPagedSpace.test.js` (byteLength rows incl. the
  tie and 254 / 255 rows), `RoaringCount.test.js` (exact read / write / move ledger),
  `RoaringSetOps.test.js` (600 seeded pairs vs a JS Set model, 7 x 7 kind-pair floors,
  direct x paged, error contract), `RoaringRange.test.js` (400 seeded ranges vs the add
  loop + `runOptimize`, chunk edges, fail-closed pool / page precount, the end-state
  rows), and `RoaringMutants.test.js` / `RoaringPagedMutants.test.js` (55 mutant rows
  in RoaringMutants: 53 killed, 2 reasoned equivalents, 0 unexplained).
- **Torture: the RoaringSet R section.** `npm run torture` runs paged and direct
  jobs, the set-op and addRange lanes, a page-churn lane and two retention jobs; the
  GATE line carries `roaring lanes=93/93 churn=1/1 ctl=19/19 hiExcess=2097144/2097144/
  1048568/1048568 hiPaged=2097144/2097144/1048568/1048584 rangeExcess=-32/-16 leak=size 0/0 tf=UNCHECKED` (count gates, 1 run,
  Node v26.8.2, the 0.6.0 release verify run, LogLogN.js baa2818d). Its 19 must-fail controls (11 named + 4 high-key box controls per
  layout) all flip; the high-key controls must read > 0, their magnitude is REPORTED.
  Total torture must-fail controls: 29 older + 19.
- **`npm run witness:roar` (REPORTED).** `test/witness-roar.mjs`: RoaringSet vs
  StratifiedBitset, 147 cells, interleaved K = 15 rounds with an A/A control and a
  x2 control cell, each layout in its own child process, pools sized through the
  public API; smoke-gated in `npm test` by `test/RoarWitness.test.js`. The x2 control
  runs on its own StratifiedBitset instance. One QUIET run (2026-11-06, exit 0, 144 of
  147 cells conclusive, x2 control x1.695): the digest is in `llms.txt` and the README;
  gates nothing.
- **Type block and docs.** `LogLogN.d.ts` declares `RoaringSet`, `RoaringSetDump` and
  `RoaringSetChunkDump` (with `test/types/loglogn.test-d.ts` uses and
  `@ts-expect-error` negatives); README, `llms.txt` and `GUIDE.md` gain RoaringSet
  sections with the exact byteLength rows pinned by `test/DocSync.test.js`.
- **Gates at this tree (DETERMINISTIC).** `npm test`: 1168 tests, 1167 pass, 1 skipped
  (the opt-in DEEP small-scope run), 0 fail (2026-11-06, Node v26.8.2, LogLogN.js baa2818d; the 0.6.0
  release verify run, 1 run, on a PRELIMINARY host, load1 5.04 -> 10.11). The same `npm run verify` exited 0:
  test:types 0; torture GATE leak 0/0, gc 0/0, alloc 0 B/op, R lanes 93/93, R controls 19/19; test:perf 72/72.

### Changed

- **Torture verdict for JIT-dependent box controls (before release).** The vEBTree control CV7 and the
  eight RoaringSet hi.* controls (successor / predecessor / min / max, per layout) only flip when V8
  makes a particular inlining decision, which a run at `tf=UNCHECKED` does not verify. A non-flip there
  now prints INCONCLUSIVE and torture exits 2 (NO-VERDICT) instead of FAIL; with the TurboFan check
  (`tf=CHECKED`) a non-flip stays FAIL, and any FAIL exits 1 first. CR-box (both channels), CV9, CV2 and
  every explicit-allocation box control keep FAIL. The lanes themselves are unchanged.

## [0.5.0] - 2026-11-03

### Added

- **`vEBTree` (0.5.0): a flattened van Emde Boas tree.** Worst-case
  O(log log U) `has` / `add` / `delete` / `successor` / `predecessor` and O(1)
  `min` / `max` over a fixed universe U in [2, 2^32], in ONE preallocated
  `Uint32Array` (no hashing, no reseed, no amortized split). Constructor
  `new vEBTree(universe)` (no capacity, no seed); getters `size`, `universe`,
  `bits`, `byteLength`; `clear()`. Layout: leaf cutoff w <= 8, a per-width split
  (lo = 8, or 16 above w = 24), a `[min, max]` header with min not stored in its
  cluster, EMPTY = min > max stored `[0xFFFFFFFF, 0]`, the root's cluster count
  trimmed to ceil(U / 2^lo). Seven self-contained hot loops (no helper call,
  recursion or closure). Appended after `YFastTrie`; the three older members are
  byte-identical.
- **ADR 0009 (`decisions/0009-veb-flattening.md`).** The flattened layout, the
  split table, the trimmed root, and the expected loss row against
  StratifiedBitset published up front (WIN on `min` / `max` and on out-of-range
  queries, LOSE on `has` and on same-word neighbours); per-operation counts are
  gated, never written in prose.
- **Space numbers.** Exact `byteLength` (O(U), the whole universe allocated by
  the constructor): U = 2 -> 4 B, 257 -> 76 B, 2^16 -> 8,232 B, 2^20 -> 131,604 B,
  2^24 -> 2,105,392 B, 2^24 + 1 -> 2,115,708 B (trimmed root), 2^28 -> 33,718,804 B,
  2^32 -> 539,500,592 B. About 0.97 of StratifiedBitset's bytes for w = 13 .. 32.
- **`test/ParityPrefix.test.js` + `test/vectors/parity-prefix.json`.** Everything
  before the vEBTree marker (StratifiedBitset, XFastTrie, YFastTrie and their
  shared prelude) is byte-pinned (bytes + sha256) against the 0.4.1 engine bytes,
  with same-length mutation, grown-region and missing-marker controls;
  `parity.json` is untouched.
- **Test-only vEB reference and vectors.** `test/helpers/vebRef.mjs` (the textbook
  recursion kept out of the engine), `vebSketch.mjs` (the research sketch),
  `vebStream.mjs` (seeded op streams) and `test/vectors/veb-g1.json`, regenerated
  byte for byte and replayed on the reference and on the engine by
  `test/VebVectors.test.js` (engine mutants run in Workers with a kill
  timer; a timeout is a FAIL).
- **`test/VEBTree.test.js` + `test/_veb-big-worker.mjs`.** Units and boundaries
  at several universes, the exact `byteLength` table, `clear()` against a fresh
  layout, a U = 2^31 + 12345 run against the reference, and the U = 2^32
  empty-encoding assertion in its own Worker (one at a time, fail closed), with
  must-fail mutants run through `data:` URLs.
- **`test/VebCount.test.js` + `test/helpers/vebCost.mjs`.** Exact reads and
  writes per operation on the engine's three columns (`_t`, `_g`, `_p`) through
  Proxies, expected values from an independent model walking the reference, the
  loss row against StratifiedBitset (WIN / LOSE per operation), a seeded op
  stream over 12 universes with coverage floors, and must-fail mutants.
- **`test/VebFuzz.test.js`.** A seeded differential fuzz (`LOGLOGN_SEED`, parsed
  by `test/helpers/seed.mjs`, fail closed) of the engine against the reference, a
  `Set` oracle and the sketch, with the layout compared word for word at
  checkpoints and `clear()` mixed in.
- **Type block.** `LogLogN.d.ts` declares `vEBTree` (the exact constructor
  `RangeError` text, read-only getters, no `dump` / `capacity` / `seed`), with
  `test/types/loglogn.test-d.ts` positive uses and `@ts-expect-error` negatives.
- **`test/DocSync.test.js`.** README, llms.txt, GUIDE.md and `LogLogN.d.ts` must
  not call vEBTree planned, and the vEBTree sections of README and llms.txt must
  carry the exact comma-formatted `byteLength` table above, with must-fail
  fixtures.
- **Docs.** README: a fourth quick-start, a vEBTree deep dive (layout, depth,
  trimmed root, space table, the loss row), an API section, roster, design-decision
  and "what this is not" entries; llms.txt: a `### vEBTree` section.

- **Torture lanes V1 / V2a / V2b / V3 / V4 / V5 + controls CV1-CV9 (vEBTree is
  now ALLOCATION-gated).** V1 2,000,000 mixed ops at U = 2^16; V2a 1,000,000 ops
  at U = 2^28 (depth 2) and V2b a Worker run of 200,000 ops (abGrowth 0); V3
  (in a Worker) U = 2^25 + 3, delete-heavy, 3,493,888 ops with every delete refreshing a max
  (refreshes == deletes); V4 U = 2^31 + 1 with the key 2^31 stored and every
  argument / return < 2^30; V5 a 4096-cycle leak census. Values: alloc 0 B/op,
  transient 0.000 B/op, gc major 0 / minor 0, abGrowth 0, 4096/4096 collected
  (QUIET verify run 2026-11-03, load1 1.63 vs baseline 2.21, Node v26.8.2; V1 /
  V2 / V5 identical in 3 logged runs, V3 / V4 / CV5-CV7 in 2; count gates, not
  timing). The nine controls each flip (CV7: a successor returning a key >= 2^31
  boxes 16 B per call, 1,048,584 B over 65,536 calls; CV9: one box every 8th op
  on V3's step inside the V3 Worker). The `| veb ...` GATE segment
  is printed. Must-fail controls in all: 5 (T3) + 6 (X4) + 9 (Y4) + 9 (CV) = 29.
- **`test/VebSpace.test.js`.** The `byteLength` table and ratio table against a
  test-owned model, column identity and no-growth in a Worker, with must-fail
  controls (untrimmed root, per-leaf summary, a growing and an extra-column variant).
- **`test/VebBytecode.test.js`.** Per-method bytecode size pins for the vEBTree hot
  bodies, keyed to V8 14.6 and failing closed on an unpinned V8; delete /
  successor / predecessor must exceed the 460 B inlining limit on any V8.
- **`test/tools/inl-veb.mjs`.** The vEBTree driver for `npm run inline-budget-diff`
  (REPORTED, repo-only).
- **`node test/witness.mjs --veb`, rung 1 (G3-B1): vEBTree vs StratifiedBitset
  A/B.** 38 FULL scenarios in four families (C7, PAR, SH1, PRED; row names carry
  op / width / workload / family, never a read count), each with a correctness
  pre-pass (vEBTree == StratifiedBitset == a sorted-array oracle), ABBA K 15 /
  need 13, an A/A twin, a double-work control, drift / load, COVERAGE and
  abVerdict (2% effect floor). Four startup CONTROL lines; `--smoke` is the
  untimed wiring run. Each width's pair is released before the next allocates, and
  that is measured. Output is REPORTED (no CI); the exit code is never a release
  gate. The existing lanes' smoke output is byte-identical.
- **`--veb`, rung 2 (G3-B2): latency, fits, MAX tail, EVIDENCE.** Per-op latency
  (DDSketch p50 / p99 / exact max) for successor / add / delete on both structures,
  fits against log2(w) and w, and a MAX tail: fill then drain M 4096 at w 16 / 20 /
  24 / 28, with a replay in a GC window (gc.major 0, arrayBuffers growth 0 B), and
  vEBTree vs YFastTrie on the same keys timed per op. A RETENTION tracker over all
  three instances, fail-closed COVERAGE floors, and an EVIDENCE block of verdict
  lists per family. No fit, latency or MAX number carries a verdict, and no read
  or word counts are printed.
- **`test/perf/VEBTreePerf.test.mjs` (G3-B3): the vEBTree allocation gate.** 10
  zero-alloc scenarios (every key, query and return < 2^30), three must-fail
  teeth with attribution (a fresh-array loop, `GrowingVeb`, `SideBufferVeb`), a
  flag pin and a coverage floor; it gates allocation COUNTS only, never a timing
  threshold, and fails closed when vEBTree is not exported. `test/QaAudit.test.js`
  now pins all four perf files (PerfGate, XFastTriePerf, YFastTriePerf and
  VEBTreePerf); before, it pinned only PerfGate and XFastTriePerf.
- **`test/VebWitness.test.js` and `npm run witness:veb` (G3-B4).** The smoke gate
  for `--veb --smoke`: exit 0, the CONTROL lines, no FAIL, one `VEB SMOKE ok`,
  the COVERAGE and RETENTION lines pinned, every bad flag beside `--veb` exits 1
  with the flag named, and five mutants each exit 1 with exactly one named FAIL.
  Counts and strings only, never a timing. The script runs the FULL lane
  (REPORTED).

### Changed

- **`LogLogN.js` header and roster comment.** vEBTree is no longer "planned": the
  header comment states its bound and its `byteLength` formula next to the other
  members'. No change to StratifiedBitset, XFastTrie or YFastTrie.
- **`test/QaAudit.test.js`.** The frozen export surface adds `vEBTree`, and a
  vEBTree block covers bad keys (whole-`_t` compare), `-0`, the constructor
  table and leaf-word edges in a Worker, with must-fail controls.
- **`test/XFastTrieOracle.test.js`.** The `parseSeed` consumer pin goes from 5 to 6
  (the vEBTree fuzz reads `LOGLOGN_SEED`).
- **`test/ParityPrefix.test.js` and `test/YftBytecode.test.js`.** Both assumed
  YFastTrie was the last member; both now cut at the vEBTree marker, and every
  control still fails as designed.
- **Torture: V3 in a Worker, a warm baseline ceiling, CV9 (fillers 1-2).** V3 moves
  into its own Worker with a kill timer, so a hanging engine mutant becomes a
  TIMEOUT FAIL instead of a hung gate; its transient lane is the same text as
  `torture.mjs`'s `nsLane` family (a parity check). A fresh Worker's first
  empty-function lane is bimodal, so V3 discards one baseline and takes the
  second, and the parent requires the baseline to sit under a ceiling taken from
  the measured warm maximum. Control CV9 `v3WorkerBox` (one box every 8th op on V3's
  own step) flips it. Tests only; `LogLogN.js` is untouched.
- **`LogLogN.js` header (FILLER 13).** Comment only: the header defines w in the
  vEBTree `byteLength` formula (w = ceil(log2 U) = 32 - clz32(U - 1)). With
  comments stripped the code is token-identical.
- **`witness --veb` drift input (G3-B5).** The per-round Page-Hinkley detector read
  the lane's own scenario mix as host drift. abVerdict's drift input is now
  `hostDriftRuns` on per-ABBA-run probe medians (`DRIFT_RUN_THRESHOLD` 0.75,
  nominal), fail-closed; the per-round `host: drift` line stays, REPORTED. A fifth
  startup control line, `CONTROL drift runs`, checks both detectors on
  lane-shaped vectors. The other lanes keep the per-round detector; their smoke
  output is identical.
- **README, "Y0 floor" wording.** The Y0 split / merge coverage floor is at least
  1 split AND 1 merge in every `measureAllocs` batch; the earlier text read the
  observed per-batch minimum as if it were the floor.

### Documented

- **README, llms.txt, GUIDE.md, `LogLogN.d.ts`: vEBTree zero-allocation claims.**
  0 B/op on every hot method (keys < 2^30) for all four members, the vEB
  allocation table rows, the V1-V5 numbers above with provenance, and the boxing
  sentence: on V8 14.6 (Node v26.8.2) successor / predecessor are never inlined
  (traced in Maglev and TurboFan, bytecode 850 / 838 B over the 460 B limit), so a returned key >= 2^31
  boxes 16 B per call; scoped to that V8. No per-operation word counts are written
  in prose.
- **README, llms.txt, GUIDE.md, `package.json`: the vEBTree VEB-WITNESS block and
  shipped wording.** A REPORTED `npm run witness:veb` section with per-cell ratio
  ranges over four QUIET runs (WIN / LOSE only where all four verdicts agree, six
  cells mixed across runs) and the MAX tail with no verdict; the positioning
  sentence (StratifiedBitset reads fewer words outside min / max and
  header-decided successor / predecessor; vEBTree is the textbook O(log log U)
  member); the `test:perf` and torture control counts; the `package.json`
  description now states what vEBTree ships instead of "is planned"; `DocSync`
  gains a description check with a must-fail fixture.
- **README.md, GUIDE.md and llms.txt: planning ids removed** from headings and prose (C-n and witness-run
  labels); ADR numbers kept.

## [0.4.1] - 2026-11-01

### Added

- **Inlining tool (repo-only, not shipped).**
  `test/tools/inlining-budget-diff.sh` is a copy of
  LiteUtils/inlining-budget-diff.sh (source sha256 740da13b) cut to DRIVER mode:
  a TurboFan + Maglev inlining-DECISION diff (multiset compare, null control,
  NO-VERDICT guard; exit 0 SAME / 1 DIFF / 2 NO-VERDICT) plus a REPORTED budget
  report, with drivers `inl-yft` / `inl-xft` / `inl-sb` and `inl-stage.mjs`
  (freezes a LogLogN.js copy per side). Real comparisons are REPORTED and run
  under the host quiet lock, never in `npm test`; `test/InliningTool.test.js`
  (18 tests, the LiteSignal test/94 shape) gates only `--self-test` (canned
  trace text, its 41 `ok` checks pinned; an unmodified copy outside the repo
  must also pass) and two NO-VERDICT exits (a missing driver; no `--fn` or a
  removed mode), plus 13 must-fail mutants of the script (8 of LiteSignal's 12
  that apply to driver mode, 5 on this copy's own guard / null-control /
  driver-exit / removed-mode / worst-verdict paths), each of which must turn the
  self-test red on its named check. `npm run inline-budget-diff -- ...` runs
  it. No devDependency, not in `files[]`.
- **Torture lane Y1b: YFastTrie borrows are now ALLOCATION-gated.** U = 2^16 (w
  = 16, K = 32, h = 8), C = 43; a cycle is 43 adds + 43 deletes + clear(),
  census per cycle 1 split / 1 merge / 1 borrow. Line: `alloc=0 B/op over 5000
  cycles (splits+5000 merges+5000 borrows+5000) ... abGrowth=0 settled=true
  transient nsExcess=0 B / 256 cycles (limit 1024) ... badWindows=0 | ok`
  (torture, 2 runs, 2026-11-01, Node v26.8.2, load1 4.0-4.6 with other node
  processes busy: a PRELIMINARY host, but these are COUNT gates). Two new Y4
  must-fail controls: CY8 AllocBorrow (56 B/op, flips the Y1b allocation gate)
  and CY9 noRefill (borrows +0, flips the borrows floor); must-fail controls are
  now 5 (T3) + 6 (X4) + 9 (Y4) = 20 (was 18). The docs' "no Y lane fires a
  borrow" wording is replaced; inner reseeds are still fired by no Y lane
  (XFastTrie's X2 lane covers kicks and reseeds). Test / tooling only, no
  shipped code.
- **`test/YftSmallScope.test.js` (DB-2 exhaustive small-scope).** Idea from the
  sibling LiteYggdrasil ROADMAP section 4, no code import. YFastTrie at w = 4 (U
  = 12..16, K = 8, h = 2): every add / delete sequence to a fixed depth around
  fixed prefixes, deduplicated on ALL steering state (inner trie typed arrays,
  bucket layout), with a Set oracle and an invariant walker after every op;
  split / merge / borrow / full-capacity floors per U; a dedup hit also
  compares the oracle set stored with the state; three mutants must fail
  (MergeOffByOne, LostDelete, WrongDelete2), plus a clean control. 30 tests (1
  skipped: the opt-in `LOGLOGN_SMALLSCOPE_DEEP=1` run, which reached CLOSURE at
  U = 12, C = 12, seed 0: 644,632 states, depth 65, no violation -- REPORTED,
  one run, 2026-11-01, Node v26.8.2, made BEFORE the dedup-hit oracle compare
  was added and not re-run). Adds about 2.5 s to `npm test` (nominal).

### Changed

- **Witness `--yft` (test / tooling only).** An untimed warm-up of the timed
  tail instance (op #0 no longer carries the cold first touch); the COVERAGE
  fields n-sweep / U-sweep are relabelled `cfg` (config sizes); a short or bad
  probe series is now a printed FAIL (exit 1) at all four hostDrift sites
  instead of an uncaught RangeError (+1 YftWitness test).
- **Torture Y0 coverage floor.** The split / merge floor is now checked per
  measureAllocs batch (floor >= 1 / >= 1 per batch; measured minimum 12 / 12 at
  U = 2^20, 3 / 3 at U = 2^30).
- **Test and doc housekeeping.** QaAudit XFastTrie row fakes deduplicated into
  rowFakes(); the XFT_BAD source-slice asserts its '[' index. ADR 0008 prose
  rewrapped, with a dated 0.4.1 amendment (borrows allocation-gated by Y1b);
  YFastTrieBoundary / yftStream comment nits; the YFastTriePerf SideBufferYft
  JSDoc corrected (the retained ~33 KB is the scenario's fixed offset;
  arrayBuffers 36 KB vs the 0 KB budget, 3 runs, 2026-11-01, PRELIMINARY host
  load1 14-20).
- **Engine comments (no code change).** The YFastTrie cost legend now defines
  s_L (the left neighbour bucket's size); the planning ids (A3, C-4, C-7) are
  removed from shipped comments; the XFastTrie `byteLength` JSDoc names the
  constant 16 B of `_q`. Proven comment-only: the esbuild whitespace-minified
  re-print (`--minify-whitespace`, comments dropped) is byte-identical to the
  0.4.0 build's.

## [0.4.0] - 2026-10-25

### Added

- **`YFastTrie`, the third member (0.4.0).** O(log log U) `successor` /
  `predecessor` in O(n) SPACE over a FIXED universe [0, U), 2 <= U <= 2^32,
  holding at most a FIXED `capacity` of keys: `new YFastTrie(universe, capacity,
  seed?)`. An inner XFastTrie over O(n/w) separator representatives plus bounded
  sorted `Uint32Array` buckets in ONE preallocated pool; DETERMINISTIC, no RNG
  (ADR 0008). Policy: w = ceil(log2 U), K = 2w, h = ceil(w/2); the head rep 0 is
  permanent (0..K keys); every other bucket holds h..K; a new key into a K-key
  bucket splits it, a delete from a non-head bucket of s <= h keys merges into
  the left neighbour or borrows. The same method surface as XFastTrie (hot,
  0 B: `has`, `add`, `delete`, `successor`, `predecessor`, `min`, `max`; cold:
  `clear()`, allocating `dump()` returning `{ universe, capacity, size, bits,
  keys, reps, sizes }`; getters `size`, `universe`, `capacity`, `bits`,
  `byteLength`). Claim, worded exactly: queries are O(log log U); updates are
  O(log log U) probes plus at most 2w - 1 contiguous word moves (O(w)); a
  split / merge / borrow is AMORTIZED. Failure modes: `add` of a NEW key at
  `size === capacity` throws `RangeError` ('YFastTrie is full', nothing
  written); a split or borrow whose inner add stalls throws the inner
  `RangeError` with the set UNCHANGED (so `delete` can throw too); a failed
  inner rollback POISONS the instance until `clear()`.
- **YFastTrie cost model (DETERMINISTIC, gated in `npm test`).** Exact inner
  touches, `_bk` / `_bn` reads and contiguous word moves, counted through a
  Proxy over all ten columns and checked against an independent policy model
  (`test/YftCount.test.js`; the split row replaces the plain add row and the
  merge / borrow rows replace the plain delete row): an absent successor from a
  bucket of 2w - 1 keys costs touches + bucket reads = 4, 6, 8, 10, 12 at
  w = 2, 4, 8, 16, 32 (R^2 against log2(w) 1.0000, against w 0.8710); a plain
  update moves at most 2w - 1 words, a split / merge / borrow at most 2w, an
  inner reseed makes at most 32 tries.
- **YFastTrie SPACE (DETERMINISTIC formula, pinned from a test-owned model).**
  `byteLength = 4 (Cr+1) K + (Cr+1) + 16 + XFastTrie(U, Cr).byteLength`, Cr =
  min(2 + floor(C/h), U). REPORTED (`node test/space-table.mjs`, 2026-10-25,
  Node v26.8.2, untimed): YFastTrie is 0.099 to 0.529 of XFastTrie's bytes in
  every cell of the 16-cell table (n = C = 1,000,000: 27,524,503 B at U = 2^20,
  34,123,672 B at U = 2^24, 47,484,715 B at U = 2^32); a dense universe still
  favours StratifiedBitset.
- **Optional caller seed on BOTH tries.** `new XFastTrie(U, C, seed?)` and `new
  YFastTrie(U, C, seed?)`: a uint32 integer; omitted, `undefined` or 0 = the
  default level seeds bit for bit; anything else throws `RangeError`
  '[lite-loglogn] <Class> seed must be a uint32 integer in [0, 2^32-1]; got ...'
  (validated after universe and capacity). Never random by default. ADR 0007
  Amendment 1 and ADR 0008.
- **Witness `--yft` lane and `witness:yft` script.** `node test/witness.mjs
  --yft` (REPORTED, release-time, quiet host, 2% effect floor): YFastTrie vs
  XFastTrie `successor` A/B in an n-sweep and a U-sweep, with the foils, the
  add+delete lane, fits and latency REPORTED, and a TAIL run per width whose MAX
  single-op time is printed with attribution (reseed > split > merge incl.
  borrow > plain) and carries NO timing verdict (the stated bound is the
  count-gated work bound: a split / merge / borrow moves <= 2w words, an inner
  reseed <= 32 tries). One QUIET run, 2026-10-25 (HEAD 568cd25): successor
  ratio vs XFastTrie 0.5178 at n = 1,000,000 and 0.9154 at n = 1,000 (w = 28),
  a loss (1.0444, 0 / 15 / 0) at w = 16; byteLength YFT / XFT 0.1064 to
  0.1441; slower than a local binary search at every n. README, llms.txt.
- **`--yft --smoke` gate.** `test/YftWitness.test.js` runs the counts-only smoke
  in `npm test` (counts and strings only) with five must-fail fakes
  (`test/fakes/yftw-empty|exit1|garbage|kill|nan.mjs`) plus a good-child
  positive control.
- **Docs.** README, llms.txt, GUIDE.md gain the YFastTrie sections; ADR 0008
  (ACCEPTED) with the corrected cost table (plan addendum A3); ADR 0007
  Amendment 1 accepted; the z-fast question is decided (y-fast; z-fast stays
  future work).

### Changed

- **`XFastTrie` constructor takes an optional third argument** (`seed?`), so
  `XFastTrie.length` goes 2 -> 3. Behavior is identical with the seed omitted,
  `undefined` or 0 (replay-pinned against the 0.3.0 streams); the change is in
  cold code only, no hot body changed.
- **`clear()` restores the CONSTRUCTED state** on both tries, a caller seed
  included (with no seed this is the default seeds, as in 0.3.0).
- **Package description** now lists YFastTrie as shipped (vEBTree stays
  planned).
- **JSDoc (comments only, no code token changed).** The YFastTrie cost table in
  `LogLogN.js` now gives whole-op rows (a split replaces the plain add row, a
  merge / borrow replaces the plain delete row), matching `YftCount`; the
  XFastTrie `clear()` comment says it restores the constructed seeds.

### Tests

- **`npm test` = 535 tests** (0.3.0: 343), 0 fail. New files: `YftVectors`
  (policy replay against an independent model, size-band histograms),
  `YftCount` (the cost model; seven must-fail mutant controls plus a hang
  control), `YFastTrieOracle` / `YFastTrieBoundary` (invariants, failure modes,
  bad keys, key 4294967295, 'YFastTrie is full', poison and revive),
  `YFastTrieSpace` (byteLength from a test-owned model), `YftBytecode` (every
  hot body <= 460 B), `XftSeed` (seed validation, seed 0 == omitted, `clear()`
  restoring the constructed seeds, the `xft-seed.json` replay), `YftWitness`,
  `PeelOutcome`, `WorkerFakes`.
- **FILLERS (test-only).** `PeelOutcome` (+14: every StratifiedBitset
  successor / predecessor classified FOUND / PAST / FALL, a must-diverge
  mutant), `WorkerFakes` (+27: empty / exit1 / garbage / kill / nan fakes
  (+ skip on the launcher) fail the startFn, sibling, big and launcher
  runners); `LOGLOGN_SEED` is fail-closed in the oracle tests;
  `test/big/run.mjs` now needs >= 1 real passing test; torture T3w pins the
  gcLane -> gcVerdict wiring.
- **Torture lanes** (`npm run torture`): T0-T3, X0-X4 and the new Y0a / Y0b /
  Y1 (+ Y1c) / Y2 / Y3 / Y4 (splits and merges at 0 B/op, no lane fires a
  borrow; Y2 includes a straddle step with keys >= 2^31 on the transient
  lane); must-fail controls 5 (T3) + 6 (X4) + 7 (Y4) = 18, all flip.
- **`npm run test:perf` = 51** (PerfGate 15 + XFastTriePerf 17 + YFastTriePerf
  19; YFastTriePerf's three must-fail teeth: a fresh-array loop flips the
  scavenge lane only, GrowingYft flips grows and arrayBuffers, SideBufferYft
  flips arrayBuffers only). verify run 2026-10-25 (load1 6.58, a PRELIMINARY
  host; these are allocation-count gates), Node v26.8.2, 1 run.

## [0.3.0] - 2026-10-23

### Added

- **`XFastTrie`, the second member (0.3.0).** O(log log U) `successor` /
  `predecessor` over a FIXED universe [0, U), 2 <= U <= 2^32, holding at most a
  FIXED `capacity` (an integer in [1, min(U, 2^24)]) of keys:
  `new XFastTrie(universe, capacity)`. One pointer-free in-file bucketized
  cuckoo LevelTable per prefix length (2 tables x B buckets x 4 slots, occupancy
  byte, no tombstones, load <= 0.90, in-place reseed of up to 32 tries; design
  parity with lite-o1 CuckooMap, no import; ADR 0007) plus a sorted leaf thread.
  Hot (0 B): `has`, `add` (idempotent, chainable), `delete`, `successor`,
  `predecessor` (both STRICT), `min`, `max`; absent = `undefined`; a bad key
  touches nothing; -0 aliases key 0. Cold: `clear()` (restores the default
  seeds and revives a poisoned instance), allocating `dump()`, getters `size`,
  `universe`, `capacity`, `bits`, `byteLength`. `add` of a NEW key at
  `size === capacity` throws a `RangeError` and writes nothing; after 32 failed
  reseed tries the add is rolled back and throws; if the rollback cannot
  re-place a level the instance is POISONED until `clear()`.
- **XFastTrie cost model (DETERMINISTIC, gated in `npm test`).** Exact
  level-table touches (T = binary-search steps, log2(w) for w = 2^j; m = the
  shorter common prefix length with the thread neighbours; the update walk stops
  early at m): `has` 1; `successor` / `predecessor` 1 (present) or 1 + T
  (absent); `min` / `max` 0; `add` new key 1 + T + (w - m); `delete` present
  w - m. Absent successor at w = 2, 4, 8, 16, 32 -> 2, 3, 4, 5, 6 touches; add
  into an empty trie 4, 7, 12, 21, 38.
- **XFastTrie caveats, stated plainly.** FAST QUERY (1 + log2(w) touches when
  absent), but O(w) UPDATE (not O(log log U)) and O(n*w) SPACE preallocated at
  the declared capacity: `byteLength = 13 TS + 12 (C+1) + 16 (w+1) + 16`
  (DETERMINISTIC pins; worst case 4,563,403,308 B at U = 2^32, C = 2^24,
  formula only). The cuckoo seeds are fixed defaults, so adversarial keys can
  force kicks and reseeds: correctness holds, time suffers. Capacity never
  grows. Hot methods allocate 0 B/op including kicks and reseeds (torture
  X0-X4; QUIET verify run 2026-10-22, load1 1.32, 12 cores, Node
  v26.8.2, 1 run; `test:perf` 32/32 in the QUIET release verify run 2026-10-23).
- **Package scripts.** Added `witness:xft` (`node test/witness.mjs --xft`, the
  XFastTrie lane; REPORTED, release-time, 2% minimum-effect floor).
- **Docs.** README, llms.txt and GUIDE.md gain the XFastTrie sections; ADR 0007
  (LevelTable), ADR 0003 Amendment 1 (L-03 settled: "reconcile" means design
  parity) and an ADR 0006 amendment (the 2% effect floor lives in `abVerdict`).
  The 0.2.0 witness results are re-tiered REPORTED (no CI for this package).
  XFastTrie timing numbers are in README and llms.txt (REPORTED, one run).

### Changed

- **Package scripts.** Added `witness:tier` (`node test/witness.mjs --tier`).
  Removed `bench` and `bench:report`: they pointed at a `benchmark/` directory
  that does not exist yet (it lands with the Bench-ADOPT session).

### Tests

- **XFastTrie gates** (DETERMINISTIC unless noted; `npm test` = 343
  tests, 2026-10-23, Node v26.8.2): `XftVectors` (15 seeded streams replayed
  against `test/vectors/xft-b0.json`, StratifiedBitset cross-check, a `>=`
  successor mutant control); `XftCount` (exact touches through a counting Proxy
  over all eight columns; the absent-successor and add-on-empty rows above;
  six must-fail mutant controls plus a hang control); `XFastTrie` / `XFastTrieBoundary` /
  `XFastTrieOracle` (behavior, boundary keys, seeded oracle fuzz);
  `XFastTrieSpace` (byteLength pins, identity of every column, growth
  controls); `XftBytecode` (every hot body <= 460 B); `Parity` (the
  StratifiedBitset region of `LogLogN.js` is pinned against 0.2.0 by
  `test/vectors/parity.json`); `AbVerdict` (the pure A/B verdict with a 2%
  minimum-effect floor, `test/helpers/abVerdict.mjs`; `tierVerdict` unchanged);
  `QaAudit` gains the XFastTrie coercion / boundary block (A6) and the export
  surface now includes `XFastTrie`; `XftWitness` (smoke gate for
  `node test/witness.mjs --xft --smoke`: counts and strings, never a timing).
- `npm run torture` lanes X0-X4 (0 B/op over 2,000,000 ops at U = 2^20 and
  2^30, reseed and kick churn, leak census, six must-fail controls) and
  `test/perf/XFastTriePerf.test.mjs` (17 tests; `test:perf` 32/32 with PerfGate's 15).
- REPORTED: `node test/witness.mjs --xft` (U-sweep, n-sweep, update fit,
  latency, A/B via `abVerdict`) and `node test/space-table.mjs` (deterministic
  bytes, XFastTrie vs StratifiedBitset).
- Repo-only harness fixes (no StratifiedBitset behavior changes; its region of
  `LogLogN.js` is byte-identical to 0.2.0, gated by `Parity`). `witnessVerdict` / `tierVerdict` reject inherited
  and unknown keys (TypeError). New drift controls SPIKES3 / DIPS3 gate both
  clamp bounds. The `--tier` pre-pass control now covers each of its three
  checks. Latency lines report the clock granularity instead of a clock-floor
  p50; the w = 32 lane prints a key-boxing caveat. SiblingOracle gains a
  predecessor mutant control; torture prints its transient limit and refuses a
  semi-space flag; PerfGate requires `--max-semi-space-size=4` and proves its
  arrayBuffers lane with a side-buffer mutant; QaAudit pins the `test:perf` /
  `torture` script flags. `witness --xft` runs the probe tier-up inside a GC
  window (lite-gc-profiler + arrayBuffers, zero tolerance, CONTROL gc-window
  must-fail rows; a violation prints FAIL and exits 1); its tie column of the --xft lines
  prints rounds - wins - losses. Torture T3 / X4 gained gc-kick must-fail
  controls (gcKick / xGcKick: a forced major GC inside the window must flip
  the gc check).

## [0.2.0] - 2026-10-22

### Added

- **`StratifiedBitset`, the first member.** Array-embedded O(log_32 U)
  successor / predecessor over a hierarchical bit tree on a fixed universe
  [0, U), 1 <= U <= 2^32, in ONE flat `Uint32Array`. Hot: `has`, `add`
  (idempotent, chainable), `delete`, `successor`, `predecessor` (both STRICT,
  > x / < x), `min`, `max`; absent = `undefined`. Cold: `clear`, allocating
  `dump()`, getters `size`, `universe`, `levels` (max(1, ceil(log2(U)/5))),
  `byteLength`. A bad key touches no word (`has` / `delete` false,
  `successor` / `predecessor` undefined, `add` RangeError); -0 aliases key 0;
  iteration is a successor walk only (no `forEach`, no iterator).
- **Cost model (DETERMINISTIC, gated in `npm test`).** Exact `_bits` word
  reads R / writes Wr, Lc = levels: `has` R=1; `add` / `delete` R=Wr <= Lc when
  the key changes (else R=1 Wr=0); `successor` / `predecessor` R <= 2Lc-1;
  `min` / `max` R=Lc (1 if empty). Lc = 4 at U = 2^16 and 2^20, 5 at 2^24, 6 at
  2^28, 7 at 2^32. Space is O(U/w): U = 2^32 is about 554 MB (ADR 0004
  Amendment 1); at w = 28 level 0 alone is 32 MB.
- **Level-0 peel (B1c, ADR 0006 D10).** `successor` / `predecessor` first test
  the level-0 word that holds x+1 / x-1 and return from it without touching
  level 1. No new field, same layout, same or lower exact counts than the
  pre-peel body (DETERMINISTIC tier parity against `test/vectors/tier-b1a.json`).
  Bytecode on Node 26.8.2 / V8 14.6.202.34: `successor` 264 -> 355 B,
  `predecessor` 232 -> 310 B (then 313 B, and `max` 121 -> 127 B, after the B2a-E `| 0` reads); every hot body stays <= 460 B
  (`--max-inlined-bytecode-size`), gated.
  STATISTICAL A12 result (2026-10-22, Apple M4 Pro 12 cores, Node 26.8.2,
  load1 4.79, 1 run, ns/op medians, B = peel vs A = pre-peel + the same three
  `| 0` reads): dense-succ 3.63 vs 4.10 (15/0, 11.5% faster); sparse-succ 7.59
  vs 7.81 (12/3, none); dense-pred 3.19 vs 3.82 (14/1, 16.5% faster);
  sparse-pred 6.70 vs 6.68 (8/7, none); no scenario lost. The A12 gate itself
  returned EXIT 2 (inconclusive): the dense-succ A/A twin went 1/14 (3.64 vs
  3.60, about a 1% difference on identical code). The peel ships by maintainer
  waiver of the A/A rule for this run (effect size about 10x the A/A
  difference, no loss). Open: an effect-size floor for the A/A rule.
- **Gates.** `npm test` = 151 tests (Node 26.8.2, 2026-10-22): Count (exact
  R / Wr through a counting Proxy over the shipped `_bits`), Oracle (seeded fuzz
  vs an independent oracle), SiblingOracle (lite-o1 `BitSet.nextSet` U <= 2^25,
  lite-o1 `EliasFano.nextGEQ`, lite-logn `Scapegoat` + `SortedArray`; each with a
  must-fail control), FastBit32Cross, Space (byteLength pins + a growing-bitset
  control), TierParity (tier parity + bytecode caps), WitnessVerdict /
  TierVerdict, QaAudit. `npm run torture`: T0 2,000,000 ops at U = 2^20 ->
  retained 0 B/op, transient 0.000 B/op, gc major 0 / minor 0; T1-T3 ok.
  `npm run test:perf`: 7 zero-alloc scenarios + 2 must-fail teeth = 10/10.
  `npm run test:big`: opt-in big-universe suite.
- **STATISTICAL witness (release-time, NOT in `verify`).** `npm run witness`
  (A8), `npm run witness:w32` (opt-in w = 32, about 554 MB) and
  `node test/witness.mjs --tier` (A12): K = 15 interleaved ABBA rounds, a win
  needs 13 of 15, a must-fail control, an A/A twin, a lite-adaptive drift check,
  load1 > 0.5 x cores -> exit 2; exit 0 pass / 1 fail / 2 inconclusive. Headline
  (A8, FULL, 2026-10-22, Apple M4 Pro 12 cores, Node 26.8.2, load1 3.66 -> 3.71,
  shared host under quiet-lock, 1 run, EXIT 0): member `successor` at w = 28
  beat a local `Uint32Array` binary search at all 9 n from 1e3 to 1e7 (15/0 each;
  member 11.74-17.84 ns/op, binary search 32.22 -> 197.78), so the crossover is
  at or below n = 1e3 (the smallest n tested). U-sweep vs a flat bitset at
  n = 4096: w = 16 4.87 vs 4.33 (none), w = 20 5.52 vs 12.31, w = 24 7.61 vs
  69.00, w = 28 22.04 vs 884.42 (wins). Control 0/15 and A/A 7/8 as required.
  REPORTED fits: the w axis fits better (R^2 0.7293) than log2(w) (R^2 0.6589),
  as expected for an O(log_32 U) member; no `log2(w)` line is claimed.
  Timing is evidence on one host; the BOUND is proven by the counts.
- **Decision record.** [`decisions/0006-stratifiedbitset.md`](./decisions/0006-stratifiedbitset.md)
  (D10, A12 and the waiver, the counting method, the D8 protocol).
- **Docs.** `GUIDE.md` gains the "which bitset" table and a user-side
  composition recipe; `LogLogN.d.ts` and `test/types/loglogn.test-d.ts` cover the
  class.
- **devDependencies** (none ship): `@zakkster/lite-fastbit32`,
  `@zakkster/lite-o1`, `@zakkster/lite-logn`, `@zakkster/lite-sketch`,
  `@zakkster/lite-adaptive`, `@zakkster/lite-perf-gate`,
  `@zakkster/lite-gc-profiler`, `@zakkster/lite-leak`, `esbuild`, `typescript`.

### Fixed

- **No-box reads (B2a-E).** Three ` | 0` reads (`predecessor` descend, `max`
  top, `max` descend) keep a word with bit 31 set a Smi-range int32 instead of a
  HeapNumber.
- **Torture null reading.** A null `bytesPerCall` in `test/torture.mjs` is now a
  FAIL (it was treated as 0; null is not zero).

### Changed

- **The witness is no longer in `verify`.** `npm run verify` = test +
  test:types + torture + test:perf (ADR 0006 D8); the witness is a
  release-time STATISTICAL script.
- **Counts are the hard gate** (ADR 0004 Amendment 1). No R^2 floor or slope
  band is gated; "log2(w) must win" moves to the strict O(log log U) members
  (planned), proven there by counts. The harness stub described under 0.1.0 is
  replaced by the D8 protocol above.
- **Roster.** StratifiedBitset 0.2.0; XFastTrie 0.3.0, YFastTrie 0.4.0 and
  vEBTree 0.5.0 are PLANNED.

## [0.1.0] - 2026-09-18

### Added

- **Scaffold release.** Stands up the repo for the O(log log U) family, the
  sibling of `@zakkster/lite-o1` (the constant) and `@zakkster/lite-logn` (the
  logarithm). Ships the six `files[]` entries: `LogLogN.js` (header + the
  `VERSION` const, no member yet), `LogLogN.d.ts`, `llms.txt`, `README.md`,
  `CHANGELOG.md`, and `LICENSE`. Repo-only (not shipped): `GUIDE.md` and the gate
  harnesses (`test/torture.mjs`, `test/witness.mjs`,
  `test/perf/PerfGate.test.mjs`, `test/QaAudit.test.js`, `test/Bench.test.mjs`).
  With zero members the harnesses run green and empty.
- **The witness harness stub.** The log-linear fit machinery
  (`nsPerOp = intercept + slope*log2(w)` -- the universe BIT-WIDTH axis, NOT
  log2(n) -- least-squares `R^2` + slope), the both-axes shape, and an O(log n)
  foil are in place; the `R^2` floor + slope band are deliberately NOT gated yet
  -- they are calibrated in the StratifiedBitset session (decision D-04), which
  also settles which sweep is the HARD gate.
- **Design decisions on the record.** [`decisions/0001-identity.md`](./decisions/0001-identity.md)
  (L-01: the spanning framing, StratifiedBitset as headline),
  [`decisions/0002-name.md`](./decisions/0002-name.md) (L-02: confirm
  `@zakkster/lite-loglogn` / `LogLogN.js` / `[lite-loglogn]`),
  [`decisions/0003-substrate.md`](./decisions/0003-substrate.md) (L-03: reconcile
  the pointer-free LevelTable against the shared suite primitive, do not fork;
  direction only), [`decisions/0004-witness.md`](./decisions/0004-witness.md)
  (L-04: the log2(w) fit plan + the log2(w)-fit-wins assertion + crossover-as-hard
  -gate lean), and [`decisions/0005-policy.md`](./decisions/0005-policy.md)
  (L-05 / L-07: 32-bit default + SegmentedU as Tier 2; clz32 as a shared internal
  / cross-linked recipe, never a drifting reimplementation). Each carries the
  "Recommended resolution -- PENDING USER RATIFICATION at review" stamp.

[Unreleased]: https://github.com/PeshoVurtoleta/lite-loglogn/compare/v0.8.0...HEAD
[0.8.0]: https://github.com/PeshoVurtoleta/lite-loglogn/compare/v0.7.2...v0.8.0
[0.7.2]: https://github.com/PeshoVurtoleta/lite-loglogn/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/PeshoVurtoleta/lite-loglogn/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/PeshoVurtoleta/lite-loglogn/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/PeshoVurtoleta/lite-loglogn/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/PeshoVurtoleta/lite-loglogn/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/PeshoVurtoleta/lite-loglogn/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/PeshoVurtoleta/lite-loglogn/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/PeshoVurtoleta/lite-loglogn/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/PeshoVurtoleta/lite-loglogn/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/PeshoVurtoleta/lite-loglogn/releases/tag/v0.1.0
