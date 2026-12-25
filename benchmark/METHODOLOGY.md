# How the lite-loglogn benchmark is built, and how to read it

Repo-only dev doc. `benchmark/` is NOT in package.json `files[]`: nothing in this
folder ships, and `LogLogN.js` never imports it. This is the methodology the
`@zakkster/lite-loglogn` benchmark follows. It is an adoption of the
`@zakkster/lite-o1` benchmark kit (commit cf38e24), shortened to what is true here.

ASCII-only (`->`, `<=`, `x`, "degrees"). Zero runtime deps.

This document states NO measured number. A timing figure belongs to a run and its
provenance, and is read from `benchmark/report.html`, not from prose.

## The one rule

A benchmark that flatters the library is worthless. Where a foil is timed it is the
thing a competent engineer would reach for: D1 latency and the D1 witness against
Scapegoat and SortedArray, the D2 trace against Scapegoat, the D3 bytes of both, D8
membership against a native Set (D7 times Scapegoat too, in results.json only). D4,
D6 and the other D8 workloads time the member alone. A spread is printed where one
is taken (the D1 confidence band, the witness min / max, the range across `--runs`),
and no figure is rounded up into a claim. Where a measurement does not apply, the cell is
the STRING `n/a`, NEVER `0`: a reader cannot confuse "not applicable" with
"measured zero". See "n/a is text" below.

## What is copied, what is adapted, what is local

"Byte-identical" names exactly TWO files. Both are sha256-pinned copies of the
lite-o1 blobs at cf38e24, and the pins are checked in `npm test`
(`test/Bench.test.mjs`):

- `benchmark/Harness.mjs`
  `128781884ae929a1fc61d4a64089cbcc76078eee903b23fe068d15e3b054fae7`
- `benchmark/Template.mjs`
  `534f8b701cf5963fb24136960c15b34818472b110c6235bea11e228105ee95b7`

Everything else is NOT byte-identical, and is not described as such:

- ADAPTED from the kit: `benchmark/Bench.mjs` (the orchestrator) and
  `benchmark/Report.mjs` (the renderer). In `Report.mjs` the chart builders (bar,
  line, scatter), `renderSvg` and the small text helpers are the kit text,
  unchanged; `renderHtml` is this package's own.
- PACKAGE-SPECIFIC, written here: `Matrix.mjs` (members, foils, applicability),
  `Subjects.mjs` (builders and timed lanes), `Dimensions.mjs` (the eight cell
  kernels), `Witness.mjs` (the D1 witness) and `Memory.mjs` (the D3 memory kernel).

From the kit's later "Bench v3" additions only the pure pieces are used: the per-op
table (`Matrix.OP_CLASS`), the nominal cache bands (`Template.CACHE_BANDS`), the
Pareto filter (`Template.paretoFrontier`) and the sparse tax (`Template.sparseTax`).
See "What is not adopted" for the rest.

## The 40 cells: 5 members x D1..D8

The matrix is exactly `Matrix.SUBJECTS` x `Matrix.DIMENSIONS`: StratifiedBitset,
XFastTrie, YFastTrie, vEBTree, RoaringSet, each under the eight kit dimension ids.
A strong foil or a counter-foil is an extra comparison INSIDE a cell; it never adds
a cell. Each cell runs in its own child process, so one cell's JIT and heap state
cannot leak into the next.

- D1 Latency distribution on strict `successor`, plus the O(log log U) WITNESS
  (see "The D1 witness"). The latency part is the kit cell: percentiles of the
  subject lane, the same lane under forced GC, a bootstrap confidence band of the
  median, and a Mann-Whitney verdict against each foil.
- D2 Amortized cost over a long delete-then-add trace at peak n: cumulative ns/op
  at the trace checkpoints, and drift = last / first. The churn lanes of D2, D6 and D8 draw
  uniform keys; `Subjects.makeChurn` also builds a `clustered` and a `stride` key layout, which
  only the retention gate (A6 in `test/Bench.test.mjs`) runs, so no reported figure depends on them.
- D3 Memory footprint and stability (see "The D3 memory kernel"). The co-headline
  of this package.
- D4 Cache behaviour, a PROXY: no hardware counter is read. Per working-set point:
  an ordered walk (ns per element), and `has()` over the stored keys in ascending
  against seeded order. Each point carries a NOMINAL band from fixed byte
  thresholds (`Template.CACHE_BANDS`), a legibility label and not a measured cache
  miss.
- D5 Bundle size and tree-shaking (esbuild minify + gzip). No baseline: `n/a` by
  design. The only relation stated is `singleLessThanAll`: the single-member
  bundle is below the whole-module bundle in BOTH the minified and the gzip size.
  No percentage threshold is applied.
- D6 GC pressure and the allocation-rate curve of a delete-then-add churn over a
  peak-n sweep. It needs `--expose-gc`: without it the cell, and
  `Dimensions.allocCurve`, throw instead of reporting an unmeasured zero. In a run
  the `zeroAlloc` verdict is taken inside that one-cell child process, and it holds
  for a process that has run exactly one cell: a process that has run other cells
  could read a non-zero rate on the engine before the box-free key guard (ADR 0011; YFastTrie churn, 16 B per
  bucket split or merge, until the inner XFastTrie.add / delete had optimized code; LEDGER #69). The
  rule stays whatever the engine does. A `false`
  verdict is printed in the summary table and in the report; it does not change the
  exit code. The gate for that rule is the spawned-child test in
  `test/Bench.test.mjs` (A5).
- D7 Scalability across key types, universe sizes and load factors. Every member
  is a set of integers in [0, U), so string and object keys read `n/a`. The
  universe sweep runs `Matrix.UNIVERSE_SWEEP` and then two bound rows, the engine
  cap 2^32 and 2^32 + 1, which always read `n/a` with a reason (a timed lane stops
  at `Matrix.TIMED_U_MAX`; 2^32 + 1 is above `Matrix.UNIVERSE_CAP`). Load factors
  are 0.3 / 0.5 / 0.7 / 0.9 of n on one instance, plus a 99% fill; no member
  resizes, so the just-resized figure reads `n/a`. The load-factor lane queries the
  n seeded keys in seeded order, so the stored share of its queries equals the load
  factor: a reading that falls as the fill rises shows the query mix, not the fill.
- D8 Workload micro-benchmarks, the list in `Matrix.WORKLOADS`: strict successor,
  ordered iteration by repeated successor, min-drain, gap-finding, delete-then-add
  churn, and membership: `has()` only, beside the native-Set counter-foil
  (StratifiedBitset alone; `n/a` for the other four).

Space with speed: every timed cell (D1, D2, D4, D7, D8) carries its own `universe`
and the `bytes` of the instance that was timed, so a latency is never read without
the memory it was bought with.

The timed and allocation lanes stop at U = 2^30 (`Matrix.TIMED_U_MAX`): keys stay
below 2^30, the range the shipped 0 B/op statements are scoped to. A witness lane at
a larger universe is REPORTED and labelled as such in the report.

## Dimension ids: RESEARCH.md ordinal -> kit id

`RESEARCH.md` (its benchmark section) lists the eight dimensions on its OWN ordinal
list. The cells keep the kit ids. The two numberings differ, so "dimension 4
(memory)" in RESEARCH.md, ROADMAP.md or a commit message is kit D3:

| RESEARCH dimension | RESEARCH.md name                               | kit id |
|--------------------|------------------------------------------------|--------|
| 1                  | Growth shape + fit quality (the witness)       | D1 (the witness panel) |
| 2                  | Latency distribution                           | D1 (the latency table) |
| 3                  | Amortized cost over long mixed traces          | D2     |
| 4                  | Memory footprint and stability (co-headline)   | D3     |
| 5                  | Cache and memory-subsystem behaviour           | D4     |
| 6                  | GC pressure and allocation rate                | D6     |
| 7                  | Scalability (universe sizes, densities, keys)  | D7     |
| 8                  | Workload micro-benches                         | D8     |
| n/a                | Bundle size + tree-shaking (no RESEARCH item)  | D5     |

The report prints the same table.

## Foils and the fairness rationale

`Matrix.RATIONALE` records, for every member, why each foil is a fair opponent. It
states no result.

- PRIMARY foil, all five members: lite-logn `Scapegoat`, a deterministic balanced
  tree in typed-array columns with an O(log n) strict successor. It is the general
  ordered set a developer reaches for when the keys are not bounded integers: a
  real structure, not a strawman.
- STRONG foil, READ cells only: lite-logn `SortedArray`, a binary search over one
  contiguous array, the tightest O(log n) read a careful engineer would write. On
  the churn cells (D2, D6, D8) it reads `n/a`: its writes shift the tail, O(n) per
  write, and timing that would turn the cell into a strawman.
- COUNTER-FOIL, StratifiedBitset ONLY: a native `Set`. It answers `has()` and
  cannot answer successor / predecessor / min / max, so the comparison shows the
  order tax once for the family. The other four members read `n/a`.

Both lite-logn foils come from the installed devDependency, over the SAME keys and
the SAME query ring as the member. Before any witness point is timed, the member's
answers are compared with the foils' over a pre-pass; a mismatch throws
`[bench] witness: foil disagrees` instead of timing two different problems.

## RoaringSet pools: rule R

A RoaringSet is built with two container pools, and their size is part of its byte
footprint. The benchmark sizes them to the key count n by ONE rule,
`Matrix.roaringPools(universe, n)`, which `Subjects.ctorArgs` alone calls:

    C        = ceil(U / 65536)
    maxSmall = max(1, min(C, floor(n / 2), 65535))
    maxLarge = max(1, min(C, floor(n / (DEMOTE_SMALL + 1)), 65534))

`DEMOTE_SMALL` (32) mirrors the engine constant: under churn a large-slot container
keeps its slot until a delete leaves <= DEMOTE_SMALL keys, so the divisor is
DEMOTE_SMALL + 1, not the promote threshold. Why a rule at all: the default pools
are fixed sizes that do not follow n. At a small n they would charge the member for
containers it never uses, and at a large n they are too small, so a fill throws a
RangeError. Either would misstate the member.
The report says "RoaringSet pools are sized to n (rule R, Matrix.roaringPools)" in
its header and again in the D3 panel, so the figure is never read without the rule.

## The D1 witness

`benchmark/Witness.mjs`. Both sweeps measure the WALL TIME of one strict
`successor` per op. Nothing in the benchmark counts steps or probes.

The hard gate is elsewhere: the DETERMINISTIC step and probe count gates run in
`npm test` (`test/Count.test.js`, `test/XftCount.test.js`, `test/YftCount.test.js`,
`test/VebCount.test.js`, `test/RoaringCount.test.js`). A count is not a time. The
wall-time witness below is REPORTED, and it cannot fail a build.

U-sweep (the double-log fit). n is fixed and the universe is 2^w over a width grid
(w = 16, 20, 24, 28; w = 32 joins only through the environment variable
`LOGLOGN_W32=1`, which the cell children inherit: `--w32` is not a benchmark
flag). The per-point medians are
fitted twice with the least-squares fit of `test/witness.mjs`: on x = log2(w)
(double-log in U) and on x = w (log in U). The verdict `axis` is the fit with the
larger r2, or `n/a`:

- `points`: fewer than 3 points; `non-finite`: a bad value; `flat`: every y equal.
  Both fits read `n/a` too.
- `tie`: the two r2 values are closer than `AXIS_MARGIN` = 0.005.
- `reps-disagree`: the median fit names an axis, but some rep's own fit picks the
  other axis or `n/a`.

Reason precedence: the median fit is judged FIRST and keeps its reason; only a
median fit that names an axis is then checked against the reps. `repAxes` always
lists every rep's axis.

Why the verdict often reads `n/a`. The two axes are nearly collinear over a short
width grid. On w = 16..32 (the grid with `LOGLOGN_W32=1`) a NOISELESS series that
is exactly linear in log2(w) still fits the w axis with an r2 just under 0.99
(computed from the grid, not measured; pinned by `test/BenchWitness.test.js`), so
the two fits sit about 0.01 apart at best and `AXIS_MARGIN` is about half of that
gap. The default grid w = 16..28 is shorter and its gap is smaller still (nominal
0.007, computed from the grid, not pinned). Ordinary timing noise closes it. An
`n/a` axis is the honest output of a short width grid, not a defect, and it is why
the complexity claim rests on the count gates and not on this fit.

n-sweep (the crossover). The universe is fixed and n runs over a grid (1e3 .. 1e6;
`--deep` adds 3e6 and 1e7). The member is timed against Scapegoat and SortedArray.
`crossover` is the smallest GRID n from which the member is faster than the foil at
EVERY later grid point; equal is not a win. It is an element of the grid or the
string `n/a`: never interpolated, never 0. `atFirst` marks a crossover at the first
grid n (the member won everywhere measured, so the true crossover is at or below the
grid); `nonMonotone` marks a win that sits before a later non-win.

The rule runs over the WHOLE grid of the run, and a grid n where the foil was not
measured is not a win. Scapegoat is built only up to n 1e6, so on a `--deep` run
the crossover against Scapegoat reads `n/a` by construction. The report prints that
reason beside it; read the Scapegoat crossover from a run without `--deep`.

Reps and order. A full run takes 5 reps per point, each rep 31 samples of 8192 ops
after the harness warm-up. Order is point-outer, rep-inner: every instance of a
point is built once, timed for all reps with the lane order rotated per rep, then
dropped before the next point is built. `ns.min` / `ns.max` are the spread WITHIN
one run. One run is PRELIMINARY. With `--runs K` (default 2) D1 is run K times for
every member, and the summary then prints the range across those runs and how many
of them read `n/a`.

## The D3 memory kernel

`benchmark/Memory.mjs`. Bytes are the `byteLength` the real instance reports, never
a model.

- Anchor (U = 2^20 unless `--universe` is given, n = 2^14): one FILLED instance
  per member. It gives the peak
  backing bytes, bytes per live key, bytes per universe slot, and a load-factor
  curve at 0.25 / 0.5 / 0.75 / 1.0 on that one instance. The sparse tax is bytes
  per live key at load 0.25 over the same at load 1.0.
- Bytes vs U and bytes vs density: CONSTRUCT-ONLY points (every member allocates
  its whole store in its constructor), one instance alive at a time, dropped before
  the next. The universe grid runs at the anchor n; the key-count grid runs at one
  fixed universe; density = n / U. A point outside a member's bounds or over the
  byte budget (`Matrix.BYTE_BUDGET`) reads `n/a`: nothing is allocated and no
  modelled row stands in for it.
- Stability, on the anchor instance: seeded strict-successor queries, then delete
  7/8 of the keys and refill, then repeated `clear()` + refill. The kernel reads
  the high-water bytes, the growth over the entry bytes, the bytes after the last
  `clear()`, the sizes after clear and after refill, and how many backing buffers
  were replaced.
- Foil bytes at the anchor: Scapegoat and SortedArray by the same fail-closed walk
  over their backing arrays; a native Set states no byte size and reads `n/a`.
- The winner table names, per point, the member with the fewest bytes among those
  measured. Which member that is depends on the density, so this document names
  none: read the table.

The two charts plot log2(bytes). The kit line builder plots x as log10(max(1, x)),
so the kernel hands it a RAW x >= 1: U in the first chart, and the inverse density
U / n in the second (density n / U falls to the right). The tables keep n / U.

Byte figures are deterministic (a pure function of member, U and n), and the quick
grid is gated in `npm test` (`test/BenchMemory.test.js`).

## What is not adopted, and why

Two lanes of the kit are not part of this adoption. `Matrix.NOT_ADOPTED` names each
with a reason for EVERY member, and the report prints those reasons once, with the
value `n/a`.

- Spike attribution (the kit's structural tag on the worst single op, and the
  boundary-crossing trace that uses the same lane). The tag must come from an
  untimed replay lane the member kernel supplies; a tag inferred from timing is
  noise. No tag lane is wired here, so no max is labelled.
- The clear() invariance witness. The kit elevates `clear()` to a named witness only
  where it is a pure O(1) reset, and excludes a member whose `clear()` fills its
  store. All five `clear()` bodies here are fills or walks, so the same rule
  excludes all five. Retention through `clear()` / refill is measured inside D3.

The kit's D3 section (bytes per live against a theoretical minimum, heap after
clear) is replaced by the memory panel. The Pareto plane reads only bytes per live
key, and only for members with a capacity knob (`Matrix.CAPACITY_KNOB`: XFastTrie,
YFastTrie, RoaringSet). StratifiedBitset and vEBTree are sized by their universe
alone and read `n/a` there.

## n/a is text

`n/a` is always the string `Matrix.NA`: never 0, never null, never NaN. It means
"not applicable" or "not measured". In the report it is a table cell and NEVER a
chart mark: a non-numeric point is left out of every chart, and a chart with no
numeric point is replaced by the text `n/a`. An UNKNOWN member is not `n/a`: every
lookup throws `[bench] unhandled member`. A throw inside a kernel is a failed cell,
never an `n/a`.

## The verification tier of every number

- DETERMINISTIC, gated on every `npm test` / `npm run verify`: the step and probe
  counts; 0 B/op and the zero-GC torture run (`npm run torture`, `npm run
  test:perf`); the two kit pins; the benchmark's pure functions and byte grid
  (`test/Bench.test.mjs`, `test/BenchWitness.test.js`, `test/BenchMemory.test.js`).
- STATISTICAL: none. This package has no CI workflow, so no timing ratio, slope or
  crossover is a gated claim.
- REPORTED: every ns/op, ops/ms, r2, slope, axis verdict, crossover n, drift and
  ratio that `npm run bench` prints, and also its D6 figures (the `zeroAlloc`
  verdict, B/op, GC counts, pause) and its D5 byte sizes. The gated 0 B/op
  statement is the torture run above, not D6. Each is a measurement on one host, with its
  provenance (date, host, load1, Node, run count) in the report header. It gates
  nothing. `npm run bench` is NOT part of `npm run verify`.

A range is quoted in a doc only from the run logs of at least 3 runs, with that
provenance. A single run is PRELIMINARY, and so is any run on a busy host.

## How to run

    npm run bench               # all 40 cells -> benchmark/results.json
    npm run bench:report        # the same run, then benchmark/report.html
    node benchmark/Report.mjs   # render an existing results.json only

Both output files are gitignored. Flags go to `npm run bench` (after `--`, for
example `npm run bench -- --deep`). With `npm run bench:report` a trailing flag
reaches the renderer, not the run: to use a flag, run `npm run bench -- <flags>`
and then `node benchmark/Report.mjs`.

- `--seed <s>`      an integer in [0, 2^32 - 1]: the seed of every key set and
                    query ring (default: the harness seed).
- `--universe <U>`  an integer in [65536, 2^30]: the universe of every cell that
                    takes one. Without it each kernel runs its own grid and the
                    report header reads "per kernel".
- `--runs <K>`      an integer in [1, 16], default 2: how many times D1 is run
                    for every member.
- `--deep`          the opt-in larger grids: the witness n-sweep adds 3e6 and 1e7,
                    and the D4 working-set sweep adds its deeper points.

An unknown flag or a bad value prints why and exits 2 before any cell runs.
`--member` / `--dim` without `--cell` are refused (exit 2). A cell that fails makes
the run exit 1, and no results.json is written. Each child is capped at 10 minutes
(nominal backstop, LEDGER #67); a child that does not finish is a failed cell
(exit 1, no results.json).

One cell alone, as the orchestrator spawns it (prints ONE JSON line):

    node --expose-gc benchmark/Bench.mjs --cell --member <m> --dim <d> [--seed <s>] [--universe <U>] [--deep]

After the matrix and the extra D1 runs the orchestrator runs one cheap cell again
(StratifiedBitset / D1) as a drift sentinel. A large gap between its two p50
readings means the host changed speed during the run; it is disclosed in the header,
and drift alone does not fail the run.

On the maintainer's host every command that starts node, the benchmark included,
goes through the host quiet lock:

    node ~/.claude/hooks/quiet-lock.mjs run "lite-loglogn bench" -- npm run bench

Importing any benchmark module runs nothing: `Bench.mjs` and `Report.mjs` act only
when they are the entry file.
