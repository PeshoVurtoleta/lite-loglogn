# lite-loglogn -- pre-build roadmap

Seven BRIEF sessions to a shippable Tier-1 core, plus a shared gate/torture/witness
spec and a queued Tier 2-4 backlog. This is the executable plan for @zakkster/lite-loglogn:
a zero-GC, sub-logarithmic bounded-integer data-structure family (folder LiteLogLogN,
main LogLogN.js) -- the O(log log U) sibling of lite-logn (O(log n)) and lite-o1 (O(1)).

**How this roadmap is shaped.** It follows the session-brief form of
`BLUEPRINT_ROADMAP.md`: a shared law, a severity-tagged pre-code table, one
torture/witness/gate spec built once and extended, an ASCII session-order graph,
and one self-contained BRIEF per session (frontmatter budget + PURPOSE / TASKS /
ASSERTIONS / HOT PATH / NON-GOALS / DONE WHEN). It differs from the blueprint in
one way that changes everything downstream: **the blueprint audited three SHIPPED,
published packages and its section 2 is thirty-three REPRODUCED findings. Nothing
here is built.** There is no code to reproduce a bug in, so this roadmap replaces
"Verified findings" with **"Design calls to settle before code"** (section 4) --
severity-tagged the same way, but each row is a decision to make, not a bug to fix.

This is a PLAN, not a go. No member is built until you greenlight that member's
session, and each member's load-bearing design is settled WITH you before any code
(the same cadence lite-o1 and lite-logn actually ran): ONE member per session,
discussion-driven, A+ bar. YOU commit / publish / tag; `/release <semver>` is a
gate skill only, it does not publish. RESEARCH.md is the ground truth for the
roster, the O(log log U) witness anchor, the three honesty hooks, and every design
call; this file sequences them, it does not repeat them.

> Sibling-coordination note: the suite law is "work on ONE package at a time."
> lite-loglogn, lite-logn and lite-o1 are separate repos and separate sessions --
> run them as parallel learning tracks, never edit two in one session, and keep the
> shared substrate decision (LevelTable / NodePool, section 4) reconciled, not forked.

---

## 0. Scope + name correction (do this before anything else)

The published scope is **`@zakkster`** (one `s`). Verified in the tree: a grep for
`@zakksters` across LiteLogLogN returns nothing, and every dev-dep line below uses
`@zakkster/`. The blueprint caught a `@zakksters/lite-gc-profiler` typo in a sibling
roadmap (that scope 404s on the registry); do not reintroduce it. Grep for
`@zakksters` before you trust any devDep line you copy from a sibling.

| Fact | State |
| --- | --- |
| npm scope | `@zakkster` (one `s`) -- CONFIRMED, not `@zakksters` |
| Package name | `@zakkster/lite-loglogn` -- RECOMMENDED, **confirm with user still open** (S1, section 4) |
| Folder | `LiteLogLogN/` -- already created |
| Main file | `LogLogN.js` -- single PascalCase, planned |
| Error tag | `[lite-loglogn]` -- planned |
| Registry state | **UNPUBLISHED** -- not on npm; `git init` needed (only RESEARCH.md + this file exist) |

Rejected name leans (confirm with the user, RESEARCH.md section 11): `lite-loglog`
(drops the `n`, reads as "log of a log" with no structure connotation) and
`lite-log-log-n` (npm hyphen-token discoverability problem -- the same reason
`lite-logn` beat `lite-log-n`). The name is settled in S0, before scaffolding.

---

## 1. Shared law (holds every session)

Inherited suite law, non-negotiable and identical to lite-o1 / lite-logn:

1. **Zero runtime deps. `node:test` only. ASCII-only source** -- U+00D7 and U+00B5
   the sole exceptions, and lite-loglogn needs neither: use `->`, `<=`, `x`,
   "log2", "log log U", "2^32", "clz32", "degrees" spelled out.
2. **Single PascalCase main file `LogLogN.js`.** `sideEffects: false`. Tree-shakeable
   named exports, no barrel. `llms.txt` + `CHANGELOG.md` per package. README ships
   in `files[]`; GUIDE / RESEARCH / ROADMAP do not.
3. **MIT (c) Zahary Shinikchiev <shinikchiev@yahoo.com>. Never "Karadjov".**
4. **Bounded integer universe, word-RAM model.** Keys are w-bit integers in [0, U),
   U = 2^w; the sub-logarithmic bound rests on O(1) arithmetic/bitwise ops on a
   w-bit word, so **w <= 32 in JS** (bitwise ops are 32-bit). Wider keys are a
   labeled `SegmentedU` variant, never a silent BigInt hot path.
5. **`null` is not zero. Fail closed on every unverified state, typeof-guard FIRST**
   before any coercion (the recurring Symbol/BigInt/`{valueOf}`/boxed-Number footgun
   -- it has bitten multiple packages; make it impossible here). An absent
   successor/predecessor returns `undefined`, never key 0; an out-of-universe key
   fails closed.
6. **Zero allocation on every steady-state hot path (0 B/op),** proven by
   `node --expose-gc test/torture.mjs` (@zakkster/lite-leak + @zakkster/lite-gc-profiler).
   This is the family's HARDEST version of the law: a textbook vEB is a recursion of
   cluster OBJECTS and an x-fast trie is `w` hash tables of node OBJECTS -- both
   allocate per level. Array-embedded members (StratifiedBitset, a flattened vEB) are
   node-free; the trie members use pointer-free open-addressing `Uint32Array`
   LevelTables + threaded index columns (`NIL = 0`, slot 0 unused). No gate output
   is a FAIL.

The family delta (what makes this package its own thing):

7. **The witness proves a near-flat STRAIGHT line vs `log2(w)`** -- one constant
   additive step per bit-width doubling (one extra level of the universe recursion),
   the double-logarithm made visible -- **AND** the n-sweep crossover over the
   O(log n) foil (the "when does this beat a BST" answer, as a number). lite-o1
   proves a FLAT ops/ms line; lite-logn a straight line vs `log2(n)`; lite-loglogn a
   straight, nearly-flat line vs `log2(w)`, the universe BIT-WIDTH. Same discipline,
   different axis.
8. **The SPACE price is a co-headline, stated on every member** with the same
   prominence as the time bound (vEB O(U), x-fast O(n*w), y-fast O(n),
   StratifiedBitset O(U/w)). Speed is half an honest claim here; footprint is the
   other half, and it is gated/reported on every member (RESEARCH.md section 5). This
   is the family's defining honesty hook -- its BlockedBloom-FPR-floor.
9. **Every gate must be provably able to FAIL.** Every torture tier, the witness fit,
   the perf gate, and the space assertion each ship with a deliberately-broken
   control that makes the gate exit non-zero. A gate that cannot fail is decorative.

---

## 2. The three honesty hooks (why this family carries one more than its siblings)

Stated here because they drive the gate spec and every brief (RESEARCH.md section 5):

- **(a) The bound is in U, not n.** O(log log U) is in the UNIVERSE bit-width, never
  the element count. For 32-bit keys `log log U <= 5`, so on a fixed universe these
  are small-constant-time structures whose win over O(log n) is real but BOUNDED and
  materializes only as `n` grows past the crossover. The README never implies
  "log log U beats log n" without "for n above K on a w-bit universe." Conflating
  log log U with log log n is the dishonesty this family refuses.
- **(b) The time flavor** is always labeled: worst-case (vEB; StratifiedBitset as
  O(log_w U)) vs expected/amortized (y-fast -- bucket splits/merges amortize, the
  representative structures are expected). The witness reports MAX single-op time so
  an amortized spike or a level-table rehash shows as a tall bar.
- **(c) The SPACE price** -- law 8 above. The benchmark's memory dimension is a
  co-headline, not an afterthought, precisely because of this.

---

## 3. Scaffolding + package.json (mirror LiteO1 / LiteLogN exactly)

`git init` first (LiteLogLogN is not yet a repo). Create the repo to the siblings'
shape so every tool, script and doc lands where muscle memory expects it:

```
LiteLogLogN/
  LogLogN.js           # the single main file; one tree-shakeable class per member
  LogLogN.d.ts         # ambient TS types, one block per member
  llms.txt             # API surface (exports, per-member signatures, design bounds incl. SPACE)
  README.md            # modeled on LiteSepforge/README.md (the blueprint spine)
  GUIDE.md             # "which structure to pick" -- same structure as LiteO1/GUIDE.md
  CHANGELOG.md         # Keep-a-Changelog; one version heading per member release
  LICENSE              # MIT (c) Zahary Shinikchiev
  RESEARCH.md          # already drafted (the ground truth)
  ROADMAP.md           # this file
  package.json         # see below
  decisions/           # ADRs, 0001.. -- one per load-bearing call (as LiteO1/decisions)
  test/
    <Member>.test.js         # per-member contract + boundary + fuzz-vs-oracle
    QaAudit.test.js          # cross-member adversarial block (coercion, re-entrancy)
    witness.mjs              # the O(log log U) witness harness (repo-only, NOT in files[])
    torture.mjs              # lite-leak + lite-gc-profiler 0-B/op gate (repo-only)
    Bench.test.mjs           # anti-vacuity + fixed-seed determinism gate for benchmark/
    perf/PerfGate.test.mjs   # @zakkster/lite-perf-gate zero-alloc scenarios
    types/loglogn.test-d.ts  # + types/tsconfig.json
  benchmark/           # ADOPTED lite-o1 Bench v2 (repo-only), memory kernel added; see section 5
    Harness.mjs Template.mjs METHODOLOGY.md Dimensions.mjs Matrix.mjs Bench.mjs Report.mjs
    Memory.mjs Subjects.mjs Witness.mjs   # as built: only Harness.mjs + Template.mjs are verbatim copies
  .gitignore           # ignore benchmark/results.json + benchmark/report.html
```

`files[]` ships ONLY the six:
`["LogLogN.js","LogLogN.d.ts","llms.txt","README.md","CHANGELOG.md","LICENSE"]`.
`test/`, `benchmark/`, `decisions/`, `demo/` NEVER ship -- assert it in the
`/release` pack check (`npm pack --dry-run` = exactly those six files). The witness
harness and the benchmark suite are repo-only dev infra: no version bump of their
own, `LogLogN.js` stays byte-identical when they change; their value is the published
RESULTS (tables + graphs in README/GUIDE), the lite-o1 / lite-logn pattern.

package.json (copy lite-logn's, rename):

```jsonc
{
  "name": "@zakkster/lite-loglogn",   // RECOMMENDED; confirm in S0 (section 4, S1)
  "version": "0.1.0",                 // one minor per shipped member (0.1.0, 0.2.0, ...)
  "type": "module",
  "main": "./LogLogN.js",
  "sideEffects": false,
  "exports": { ".": { "types": "./LogLogN.d.ts", "node": "./LogLogN.js",
                      "import": "./LogLogN.js", "default": "./LogLogN.js" } },
  "files": ["LogLogN.js","LogLogN.d.ts","llms.txt","README.md","CHANGELOG.md","LICENSE"],
  "scripts": {
    "test":        "node --test test/*.test.js test/Bench.test.mjs",
    "test:types":  "tsc -p test/types/tsconfig.json",
    "test:big":    "node test/big/run.mjs",
    "torture":     "node --expose-gc test/torture.mjs",
    "witness":     "node test/witness.mjs",
    "witness:w32": "node test/witness.mjs --w32",
    "witness:tier":"node test/witness.mjs --tier",
    "test:perf":   "node --expose-gc --max-semi-space-size=4 --test-concurrency=1 --test test/perf/*.test.mjs",
    "verify":      "npm test && npm run test:types && npm run torture && npm run test:perf"
  },
  "devDependencies": {
    "@zakkster/lite-gc-profiler": "^1.16.0",
    "@zakkster/lite-leak":        "^1.10.0",
    "@zakkster/lite-perf-gate":   "^1.4.2",
    "esbuild":                    "^0.28.2",   // D6 bundle-size dimension only
    "typescript":                 "^7.0.2"
  }
}
```

The three lite-* dev-deps are the standing gate stack: **lite-leak** (retention) +
**lite-gc-profiler** (alloc/GC) drive `torture.mjs`; **lite-perf-gate** drives
`test:perf`. `esbuild` is the bundle bencher, dev-only -- zero RUNTIME deps preserved.
`lite-fastbit32` may join as a dev-only cross-check for the `clz32` word primitives,
or stay a cross-linked recipe -- decided in S0 (section 4, S3).

---

## 4. Design calls to settle before code

The findings-analog. Because nothing is built, these are DECISIONS, not reproduced
bugs. Severity: **S1** = blocks everything / outlives many members; **S2** = shapes
one member; **S3** = hygiene / scaffolding. Each row: the call, the recommended
resolution, and which session settles it. Lead with the identity call -- it is the
most load-bearing decision in the document.

| ID | Sev | Design call | Recommended resolution | Settled in |
| --- | --- | --- | --- | --- |
| **L-01** | **S1** | **The IDENTITY WORDING.** Is the package "strictly O(log log U) (vEB/x-fast/y-fast), with StratifiedBitset as an O(log_w U) cousin" or "sub-logarithmic bounded-integer predecessor/successor, spanning O(log_w U) to O(log log U)"? This decides the HEADLINE member (StratifiedBitset vs vEB), the witness's PRIMARY axis, and every card, README first screen, and GUIDE table. | **Lean: the spanning framing, StratifiedBitset first** -- the honest, teachable entry point (array-embedded, zero-GC with no substrate to settle, correct in a page). But it is the user's call and it shapes everything, so it is settled explicitly, on the record, before any code. | **S0** |
| **L-02** | **S1** | **The package NAME.** `@zakkster/lite-loglogn` / `LogLogN.js` / `[lite-loglogn]` is RECOMMENDED but unconfirmed; the package is unpublished. | Confirm the recommendation (parallels `lite-logn` / `LogN.js`); reject `lite-loglog` and `lite-log-log-n`. Confirm before `git init` / scaffolding. | **S0** |
| **L-03** | **S1** | **LevelTable / NodePool ownership.** Re-export lite-o1's `SlotPool`, depend on lite-arena, share lite-logn's `NodePool`, or ship a separate open-addressing integer table? The single most consequential cross-package call (shared with lite-logn). Reconcile, do NOT fork. | **Decide the DIRECTION in S0**; it BLOCKS XFastTrie and YFastTrie. StratifiedBitset and (flattened) vEB do NOT need it, so the concrete substrate can be finalized by the XFastTrie session at the latest -- but the direction is set before member 1 so the trie members do not fork an allocator. | **S0** (direction) / **XFastTrie** (concrete). **SETTLED 2026-10-22 (concrete):** an in-file cuckoo LevelTable, fixed capacity, design parity with lite-o1 CuckooMap (no import, no fork). decisions/0007 + 0003 Amendment 1 record it with the 0.3.0 docs batch (plan E16). |
| **L-04** | **S1** | **The witness fit thresholds + which sweep is the HARD gate.** What `R^2` floor + slope band make a fair, non-flaky gate over a SHORT ~5-point bit-width sweep (w = 16..32)? Is the U-sweep double-log fit the hard gate, or the n-sweep crossover vs the O(log n) foil? The short axis is noisier than lite-logn's n-sweep -- the real risk. | Settle empirically in StratifiedBitset (the cleanest witness); expect the siblings' steady-window / median-of-9 / do-not-widen-the-floor discipline (lite-o1 ADR-0004 amendment). **SETTLED 2026-10-22 (decisions/0004 Amendment 1, 0006): exact word COUNTS are the hard gate (`npm test`); the n-sweep crossover is the release-time witness; both U-sweep fits are REPORTED, none gated.** Record in an ADR; it becomes the FAMILY gate. | **StratifiedBitset** (using S0 direction) |
| **L-05** | **S2** | **The 32-bit ceiling / wider-key policy.** JS bitwise ops are 32-bit, so the natural universe is <= 2^32. Is a 53-bit / 64-bit `SegmentedU` variant a Tier-1 split-word concern or a Tier-2 labeled variant? | **Lean: 32-bit default, `SegmentedU` as Tier 2** (a labeled high-word + low-word split, or a cold BigInt path -- never a silent BigInt hot path). | **S0** (policy) / **SegmentedU** (build) |
| **L-06** | **S2** | **vEB flattening strategy.** The textbook recursive-object vEB allocates per level. Which flattening -- a vEB-layout typed array, or an iterative high/low-word split -- keeps worst-case O(log log U) AND 0 B/op AND stays readable enough to teach? | **SETTLED 2026-11-02** (ADR 0009, PLAN-vebtree CURRENT; RESEARCH 14.6). Settle in the vEBTree session; prove the chosen flattening against the recursive reference for correctness and against the torture gate for 0 B/op. Design reference (added 2026-10-22): the Dementiev et al. ALENEX 2004 Stree, a non-recursive 3-level 32-bit tree with summary pyramids (RESEARCH.md 13.4 row 1). | **vEBTree** |
| **L-07** | **S3** | **The `clz32` word-primitive boundary vs lite-fastbit32.** The `clz32` / `ctz` / next-set-bit ops the stratified bitset (and every member) leans on are lite-fastbit32's territory. | A tiny shared internal here, a dev-only cross-check dependency on lite-fastbit32, or a cross-linked recipe -- never a drifting reimplementation. Decide the direction in S0; keep it a few lines if internal. | **S0** |
| **L-08** | **S3** | **Scaffolding hygiene.** `git init`; the six-file `files[]`; `npm pack --dry-run` excludes test/benchmark/decisions/demo; three-place VERSION sync from the first release; the standing gate stack wired. | Stand it all up in S0 / the StratifiedBitset session per section 3; assert the pack check in `/release`. | **S0** / **StratifiedBitset** |

The one invariant that guards the whole family across members (the blueprint-analog
of its free-list conservation law): **prior members stay BYTE-IDENTICAL when a new
member lands.** `git diff LogLogN.js` shows only the header comment, the VERSION const,
and a pure append. The reviewer checks it on every diff, exactly as on every sibling
member.

---

## 5. The gate + torture / witness / perf / bench / space spec

One spec, built once (StratifiedBitset brings up the harnesses) and extended by each
later member. A member is DONE only when ALL of these are green and reported with
REAL numbers. **Every gate ships a deliberately-broken control (law 9).**

### 5.1 The torture gate (`test/torture.mjs`, `npm run torture`)

`0 B/op` on every hot path for the new member AND every prior member still 0 B/op,
via lite-leak + lite-gc-profiler. Tiers, shared shape across members:

- **T0 -- steady-state alloc.** `add`/`delete`/`has`/`successor`/`predecessor`/`min`/`max`
  in a mixed loop: `gc major = 0`, `gc_maxPauseMs = 4`, `alloc_bytes_per_op = 0`.
- **T1 -- arrayBuffers no-growth.** The family's blind-spot gate: assert the typed-array
  backing stores do not grow per op (`maxArrayBuffersGrowth: 0`, `stabilize: 'deep'`).
  lite-gc-profiler documents a measured ~152x blind spot on ArrayBuffer backing stores
  outside the V8 heap -- where every one of this package's structures lives -- so a
  heap-growth gate alone is insufficient. This is where a naive recursive vEB's
  per-level `new`, or a level-table rehash, gets caught.
- **T2 -- leak / soak.** `leak_cycles: 4096` build-up / tear-down cycles; leak tracker
  reports `size 0/0`; sample the heap ACROSS cycles, not within one.
- **T3 -- controls.** Each of the above, deliberately broken (an allocating op loop; a
  member that grows a backing array per query; a retained reference across cycles),
  must exit non-zero.

Profiler discipline (inherited): one measurement at a time (`measureOps` etc. share
the heap and throw "already in flight" if nested -- tiers run sequentially); unknown
rule keys throw as of profiler v1.10.0; never resolve an unexpected `inconclusive`
with `allowInconclusive`.

### 5.2 The witness gate (`test/witness.mjs`, `npm run witness`)

The O(log log U) proof, RESEARCH.md section 2. Uses the `logLogWitness` harness
(reference in RESEARCH.md section 2 -- an OFFLINE proof tool, never a hot-path dep):

- **U-sweep double-log FIT, BOTH axes.** Hold n fixed, sweep U = 2^16 .. 2^32; fit
  `nsPerOp = intercept + slope*log2(w)` and ALSO fit vs `w` (the O(log U) impostor
  axis). Assert the **`log2(w)` fit WINS** (higher R^2) -- this catches a mislabeled
  bound (e.g. an x-fast UPDATE path that is really O(log U)). `R^2 >= floor` and
  `slope` in the member's band on the winning axis.
- **n-sweep CROSSOVER vs the O(log n) foil.** Hold U at 32 bits, sweep n = 1e3 .. 1e7;
  the member stays flat while a lite-logn O(log n) member (the foil) climbs and is
  overtaken. Report the crossover `n` as a fact ("wins for n above ~K on a 32-bit
  universe").
- **Step constancy.** The first-difference of ns/op per bit-width doubling stays
  ~constant; a rising trend betrays a hidden O(log U) / O(w) term.
- **MAX single-op printed** for amortized / expected members (y-fast) -- the honesty
  hook so a rehash / bucket-split spike shows as a tall bar.
- **Control:** a deliberately O(log n) member (or the foil itself) submitted as the
  candidate must FAIL the `log2(w)`-fit-wins assertion.

Which sweep is the HARD gate vs reported is L-04, settled in StratifiedBitset and
recorded in an ADR; it then becomes the family gate.

### 5.3 The perf gate (`test/perf/PerfGate.test.mjs`, `npm run test:perf`)

@zakkster/lite-perf-gate zero-alloc scenarios for each hot op, an isolated
iterate/`successor`-walk alloc-free scenario, and a must-fail teeth case.

### 5.4 The SPACE report (this family's extra gate)

Every member STATES and ASSERTS its footprint bound: bytes vs U and bytes vs n at
fixed points -- a canary that the backing arrays are the expected size for a given U
(and, for y-fast, grow only with n) and do NOT grow per query. **Speed is never
reported without space** (law 8). This is a gate, not a comment: the assertion has a
broken control (a member whose backing array silently grows) that must fail it.

### 5.5 The benchmark suite = ADOPT lite-o1 Bench v2 (NOT a rebuild)

**RESOLVED (user, 2026-09-16). The eight-dimension suite is COMPLETE and must NOT be
reinvented.** lite-o1 shipped it as **Bench v2** -- the full-rigor blueprint (strong
baselines + bootstrap CI + Mann-Whitney + overhead-subtraction + a load-factor curve)
with a **`Template.mjs` and a `METHODOLOGY.md` written expressly for the siblings to
copy.** lite-loglogn **ADOPTS** it: port the harness, the child-process-per-cell
orchestrator, the honesty header (seed/node/arch/universe/date), the vacuity gate (it
emits the string `"n/a"`, never numeric 0), the `traceHash` determinism check, and the
hand-rolled zero-dep inline-SVG HTML report renderer **verbatim** (as built: only
Harness.mjs and Template.mjs are verbatim; see the status line below). Then add ONLY the
three things that are genuinely O(log log U)-specific:

1. the **U-sweep double-log FIT** (both axes, section 5.2) into dimension 1, plus the
   **O(log n) lite-logn crossover FOIL**;
2. the **loglogn MEMORY kernel** -- footprint vs U AND vs n -- **promoted to
   co-headline** (dimension 4): the vEB O(U) vs y-fast O(n) vs stratified O(U/w) story
   is the whole reason a user picks one member over another;
3. the baselines from RESEARCH.md section 2: a lite-logn O(log n) member (or sorted-array
   binary search) for the payoff, and a native `Set` (O(1) but UNORDERED, O(n)-space)
   for the counter-trade.

**There is NO "design the benchmark suite" session and NO reuse-vs-fork open question.**
The Benchmark-ADOPT session (section 7) is a COPY-AND-WIRE-PLUS-ONE-KERNEL session, a
settled decision. Anywhere earlier planning said "dedicated session to design/build the
suite" or "reuse vs fork the framework," that is superseded by this adoption.

---

## 6. Session order

```
S0 (settle identity + name + substrate direction + witness-threshold plan + 32-bit ceiling)
      |
      v
Version slots amended 2026-10-22: 0.1.0 shipped as the scaffold, so every member is one minor later.
StratifiedBitset (v0.2.0)  <-- headline; brings up witness (both sweeps) + torture + perf + SPACE gates;
      |                         witness thresholds settled here BECOME the family gate (L-04)
      |
      +--> XFastTrie (v0.3.0)  <-- NEEDS the LevelTable direction from S0 (L-03)
      |          |
      |          v
      |     YFastTrie (v0.4.0) <-- the O(n)-space fix, over x-fast representatives
      |
      +--> vEBTree (v0.5.0)    <-- does NOT need LevelTable (flattened typed arrays)
                 |
                 v
        R0 RoaringSet research + measurement  <-- done 2026-11-04; shipped 0.6.0 2026-11-06 (G1..G7 + pre-release audit); Demo next (section 10)
                 |
                 v
              Demo  (once 3-4 members exist)  <-- done 2026-11-08 (652fc0a, repo-only; rides the search program's 0.6.1 / 0.7.0)
                 |
                 v
        Benchmark-ADOPT (port lite-o1 Bench v2 + double-log fit + crossover foil + memory kernel)
              <-- done 2026-12-09 (repo-only, no version bump; LogLogN.js byte-identical)
                 |
                 v
        Box-free bound guard (engine unit)  <-- done 2026-12-26 (ba77fd9; released in 0.7.1; E-c RULED; G1 engine, G2 gate and G3 docs in one commit, O-4)
                 |
                 v
        FusionTree spike S0-S2 (magic or wall, one research session; .handoff/research/fusion/)  <-- RAN early
                 (2026-11-08, parallel research session): WALL at S3; closed. Spin-off: RoaringSet search
                 PROPOSAL (layouts probes L1-L1c; research burst 2026-11-08; .handoff/research/layouts/)
                 -> RULED 2026-11-08 (Q1-Q5; RESEARCH.md section 17): RoaringSet search program, planner next.
                 Batch A: branchless _lb16 (0.6.1 alone); batch B: + T-bit offset LUT per array container, ships
                 only at >= 1.10x over A on a mixed-size 4:1 stream (then 0.7.0); set-op inline searches LEFT (R2)
                 |
                 v
        RoaringSet R2 spike S0-S2 (rank / select; one research session; .handoff/research/roaring-r2/)
                 (RAN 2026-12-30: live counts and Fenwick are a WALL, a cold build passes; RESEARCH.md section 27,
                 LEDGER #85; RULED the same day, .handoff/PROPOSAL-roaring-r2.md section 6: uncached
                 rank / select first, keys < x, undefined on bad arguments; buildRank() waits for a consumer;
                 0.8.0 = rank / select, symmetricDifferenceSize, forEach;
                 rank / select are BUILT, unreleased;
                 symmetricDifferenceSize is BUILT, unreleased;
                 forEach is BUILT, unreleased)
                 |
                 v
              Tier 2 (EliasFano, RoaringSet, FusionTree, IntUniverseMap, SegmentedU -- one per session)
```

Blockers, precisely:

- **The LevelTable direction (L-03, settled in S0) blocks XFastTrie and YFastTrie.**
  StratifiedBitset and (flattened) vEBTree do NOT need it, so they can proceed on the
  S0 direction alone while the concrete table is finalized in the XFastTrie session.
- **StratifiedBitset comes first regardless.** It is the headline, it has no substrate
  to settle, and it brings up the witness / torture / perf / SPACE gates. The witness
  thresholds calibrated there (L-04) become the standing family gate every later member
  leans on.
- **YFastTrie depends on XFastTrie** (it wraps an x-fast trie over O(n/w) representatives).
- **Demo and Benchmark-ADOPT wait until 3-4 members exist** so the witness comparison
  and the space dial have range.
- **Research handshake (maintainer, 2026-11-04).** The next unit is R0, RoaringSet research +
  measurement (section 10), and it comes BEFORE Demo. After Demo, the same step becomes a standing
  routine before every new member.
  - **Form:** one or more research + measurement sessions. They build the best-version draft in a
    research copy and compare it with the sibling members. They measure counts, space, allocation,
    bytecode and REPORTED timings, and end with a decision sheet.
  - **Handshake:** the maintainer agrees on that draft before the member's planner runs.
  - **Limits:** nothing enters LogLogN.js during research. The quiet-lock and provenance rules apply
    to every timing.
- **Spike first (maintainer, 2026-11-07; Learning/PracticeOfProgramming.md PART 7).** After Demo and
  Benchmark-ADOPT, research starts from the smallest measurable kernel, measures it against the best
  existing baseline, adds one capability, and measures again; it stops at the first wall and records it
  (a wall is a result, kept in RESEARCH.md / LEDGER.md). Each step names its kill criterion before it
  runs, so "magic or wall" is known in about one session, not after a full member program. First user:
  FusionTree, whose outside research (2026-11-07, fact-checked) found no published fusion node beating a
  B-tree node and both measured ones using PEXT; the open question is a packed small node with SWAR rank
  over lane-sized keys vs binary search at small k, which nobody measured. Ladder S0 baseline -> S1 SWAR
  rank -> S2 sketch without PEXT -> S3 full node (only if S2 passes):
  `.handoff/research/fusion/INTAKE-2026-11-07.md`.
  **Result (2026-11-08, PRELIMINARY; RESEARCH.md section 16):** the ladder ran early, in a research-only
  session beside the Demo bursts (maintainer ruling: a spike may run in parallel with a code burst on
  the same package, confined to its research folder). S1 7-bit SWAR rank won 1.5-1.6x at k = 8-16; S2
  sat on the 1.25x headroom line; S3, the full node, was 1.8-3.4x SLOWER than a linear scan of k <= 5
  keys: WALL, spike closed (maintainer, 2026-11-08). Its spin-off, the RoaringSet array-container search
  (branchless lower bound, optional offset LUT), went to a PROPOSAL.

---

## 7. The briefs

===============================================================================
# S0 -- settle-first -- identity, name, substrate direction, witness plan
===============================================================================

```markdown
---
package: "@zakkster/lite-loglogn"
version_target: n/a (no code; a decisions + scaffolding session)
status: done
gc_maxMajor: 0
gc_maxPauseMs: 4
alloc_bytes_per_op: 0
leak_cycles: 4096
peers: []
depends_on: []
blocks: [StratifiedBitset, XFastTrie, YFastTrie, vEBTree]
gate_note: no witness/SPACE gate yet -- this session STANDS UP the harnesses' home
           (scaffolding) and RECORDS the calls the gates will enforce
---

# lite-loglogn -- settle the load-bearing calls, then scaffold

PURPOSE
  Nothing is built and several decisions outlive many members. Settle them WITH the
  user, on the record (ADRs), before a line of member code -- the identity wording
  above all, because it decides the headline member, the witness's primary axis, and
  every card. Then scaffold the repo to the siblings' shape.

TASKS
  - **L-01 identity wording.** Decide: "strictly O(log log U) with StratifiedBitset an
    O(log_w U) cousin" vs "sub-logarithmic bounded-integer predecessor/successor
    spanning O(log_w U) to O(log log U)." Record in decisions/0001-identity.md with the
    consequence for the headline member and the witness axis. Lean: the spanning framing,
    StratifiedBitset first.
  - **L-02 name.** Confirm @zakkster/lite-loglogn / LogLogN.js / [lite-loglogn]; reject
    lite-loglog and lite-log-log-n. Record in the same ADR or 0002-name.md.
  - **L-03 substrate DIRECTION.** Decide the LevelTable / NodePool direction (re-export
    lite-o1 SlotPool / depend on lite-arena / share lite-logn NodePool / separate open-
    addressing table). Reconcile, do NOT fork. Record in decisions/0003-substrate.md.
    The concrete table is finalized in XFastTrie; only the DIRECTION is needed now.
  - **L-04 witness-threshold PLAN.** Not the numbers (those are empirical, in
    StratifiedBitset) -- the PLAN: both-axes fit, `log2(w)`-fit-must-win, which sweep is
    the candidate hard gate, the steady-window discipline. Record the intent in the ADR
    so member 1 fills in the floor/band.
  - **L-05 / L-07 policy.** 32-bit default + SegmentedU as Tier 2 (L-05); the clz32
    boundary vs lite-fastbit32 (L-07). Record.
  - **L-08 scaffold.** `git init`. Create the section-3 tree and package.json (name from
    L-02, version 0.1.0). Wire the standing gate stack (lite-leak + lite-gc-profiler +
    lite-perf-gate dev-deps). Confirm `@zakkster` one-`s` everywhere (grep `@zakksters`).
    Empty (registered) witness.mjs / torture.mjs / PerfGate scaffolds that later members
    fill. LICENSE = MIT (c) Zahary Shinikchiev <shinikchiev@yahoo.com>.

ASSERTIONS
  - decisions/0001..0003 (and name) exist, each stating the decision, the recommended
    resolution taken, and the members it shapes.
  - `git status` is a real repo; `npm pack --dry-run` lists exactly the six files[]
    (no LogLogN.js body yet is fine -- an empty stub with VERSION + header is acceptable).
  - grep `@zakksters` returns nothing; grep "Karadjov" returns nothing.
  - The gate stack dev-deps resolve; the empty torture/witness/perf scaffolds run and
    print "ok" (vacuously, no member registered yet).

HOT PATH
  None -- no member code. The only "hot path" concern recorded here is the substrate
  direction (L-03), which will BE a hot path for the trie members.

NON-GOALS
  No member. No witness numbers (empirical, member 1). No concrete LevelTable (XFastTrie).
  No benchmark (adopted later, section 5.5). Do not build ahead of a settled call.

DONE WHEN
  identity + name + substrate direction + witness plan + 32-bit/clz32 policy each recorded
  in an ADR; repo scaffolded to the six-file shape; gate stack wired; scope/name grep clean
```

===============================================================================
# StratifiedBitset -- v0.2.0 -- the headline + the family gates
===============================================================================

```markdown
---
package: "@zakkster/lite-loglogn"
version_target: 0.2.0
status: shipped (0.2.0)
gc_maxMajor: 0
gc_maxPauseMs: 4
alloc_bytes_per_op: 0
leak_cycles: 4096
peers: ["@zakkster/lite-gc-profiler", "@zakkster/lite-leak", "@zakkster/lite-perf-gate"]
depends_on: [S0]
blocks: [Demo, Benchmark-ADOPT]
gate_note: brings up logLogWitness (BOTH sweeps) + torture + perf + SPACE gates;
           SETTLES L-04 (the witness floor/band + which sweep is the hard gate) as the family gate
---

# lite-loglogn -- StratifiedBitset: recurse on the universe, in a page, zero-GC

PURPOSE
  The headline member and the reference member (the BinaryHeap-equivalent per lite-logn):
  a pyramid of Uint32Array summary levels, each higher level one bit per 32-bit WORD of
  the level below. add/delete/has are O(levels); successor/predecessor climb to the next
  nonzero summary then descend by lowest/highest set bit via clz32. Array-embedded, no
  nodes, no level tables -- provably zero-GC with NO substrate to settle first, correct in
  a page (RESEARCH.md section 7 has the reference impl). It brings up the witness and every
  standing gate before the harder recursive/level-table members. Bound O(log_w U) (~7
  levels for 32-bit keys), stated HONESTLY -- not "strictly O(log log U)."

TASKS
  - Implement StratifiedBitset in LogLogN.js per RESEARCH.md section 7: the summary pyramid,
    `add`/`delete`/`has`/`successor`/`predecessor`/`min`/`max`/`clear`, `ctz32` via clz32.
    typeof-guard FIRST on every key entry (law 5); a bad key is ABSENT for `has` / throws
    for `add` / returns `undefined` for `successor` -- null is not key 0.
  - Tighten the `successor` descend bookkeeping (the reference sketch shows the climb/descend
    structure; prove the index arithmetic against a brute-force oracle).
  - Bring up test/witness.mjs with `logLogWitness` (BOTH sweeps): U-sweep double-log fit
    (both axes REPORTED, neither gated -- L-04) + n-sweep crossover vs a lite-logn O(log n) foil.
    Foils: a single flat bitset scanned linearly for the successor (the family's poor cousin)
    and a lite-logn member on the n-sweep.
  - **L-04 SETTLED (decisions/0004 Amendment 1, 0006):** exact word COUNTS are the hard gate;
    the n-sweep crossover is the release-time witness, REPORTED (D-host: no CI); both U-sweep fits are
    REPORTED (no R^2 floor or slope band is gated). This is the FAMILY gate.
  - Bring up test/torture.mjs (T0-T3) and test/perf/PerfGate.test.mjs for every hot op.
  - Assert the SPACE bound: O(U/w) (~1.03 bits per universe slot); backing arrays are the
    expected size for a given U and do NOT grow per op.
  - Docs: llms.txt + README member section (bound + SPACE) + GUIDE section + CHANGELOG 0.2.0
    + decisions/0005-stratifiedbitset.md.

ASSERTIONS
  - >= 1e5..1e6-op fuzz vs a brute-force oracle (plain sorted array / naive full-bitset
    linear-scan predecessor): 0 divergences. successor past max = `undefined`; universe=1,
    empty, full, single-key, keys at 0 and U-1, non-power-of-two universe all correct.
  - QaAudit: Symbol / BigInt / {valueOf} / boxed Number / NaN / null / -1 / 1.5 / >= U
    rejected typeof-first with `[lite-loglogn]` and a byte-identical no-op; `-0` aliases
    key 0 (D1); clz32/ctz correct at bit 0, bit 31, all-zero word never dereferenced.
  - witness (as shipped, 0006): n-sweep crossover GATED at release; both U-sweep fits
    REPORTED (the `w` axis fit StratifiedBitset better, as O(log_32 U) predicts); the
    naive candidate must LOSE (control).
  - torture "ok", 0 B/op on every hot path, arrayBuffers no-growth, leak 0/0; T3 controls
    exit non-zero. test:perf green + teeth case fails.
  - SPACE canary passes; a control member that grows a backing array per query fails it.

HOT PATH
  add/delete/successor each touch ONE word per level, `ceil(log32(U))` levels: a small
  constant of clz32 word ops, no allocation, no closures. Diff proves the hot bodies
  allocate nothing.

NON-GOALS
  No level tables (XFastTrie). No recursion (vEBTree). No wider-than-32-bit keys (SegmentedU).
  No benchmark suite yet (adopted later). Do not claim strict O(log log U) for this member.

DONE WHEN
  StratifiedBitset shipped + fuzz-vs-oracle green; witness (both sweeps) + torture + perf +
  SPACE gates up and green with controls that fail; L-04 thresholds recorded as the family gate
```

===============================================================================
# XFastTrie -- v0.3.0 -- binary search over the bit-levels (the trick)
===============================================================================

```markdown
---
package: "@zakkster/lite-loglogn"
version_target: 0.3.0
status: shipped (0.3.0)
gc_maxMajor: 0
gc_maxPauseMs: 4
alloc_bytes_per_op: 0
leak_cycles: 4096
peers: ["@zakkster/lite-gc-profiler", "@zakkster/lite-leak", "@zakkster/lite-perf-gate"]
depends_on: [StratifiedBitset]
blocks: [YFastTrie]
gate_note: FINALIZES the concrete LevelTable substrate (L-03: in-file cuckoo, ADR 0007);
           exact probe / word COUNTS are the proof (ADR 0004 Am. 1); timing REPORTED
---

# lite-loglogn -- XFastTrie: successor is a binary search over the KEY'S BITS

PURPOSE
  The member whose Big-O is most delightfully non-obvious and most in need of the witness:
  `successor(x)` in O(log log U) by BINARY-SEARCHING the `w` prefix levels of a bit-prefix
  trie for the longest present prefix, then one hop on a threaded leaf list (RESEARCH.md
  section 8). Introduces the pointer-free LevelTable substrate (as built: in-file cuckoo, fixed capacity). The honest
  caveat is baked in: query O(log log U) worst-case, but UPDATE O(w) = O(log U) and space
  O(n*w) -- which is the whole motivation for YFastTrie next.

TASKS
  - Finalize the concrete LevelTable per the S0 direction (L-03): in-file cuckoo (as built; was "open-addressing")
    `Uint32Array` prefix->slot tables (one per trie level), `NIL = 0` sentinel, slot 0
    unused, pointer-free representative index. Reconcile with lite-o1 SparseSet /
    lite-logn NodePool DNA; do NOT fork. Record the final substrate in
    decisions/0007-leveltable.md (+ 0003 Amendment 1).
  - Implement XFastTrie: `w` prefix levels; each present prefix records min/max leaf on a
    threaded (succ/pred index columns) doubly-linked leaf list; `successor`/`predecessor`
    via the level binary search; `add`/`delete` touch all `w` levels + splice the thread.
  - [Superseded 2026-10-22 by ADR 0004 Am. 1: exact probe COUNTS gate both paths; witness --xft fits are REPORTED] Extend witness.mjs: `successor` vs `log2(w)` AND the
    `add`/`delete` UPDATE path fits `w` (O(log U)) -- the harness fitting BOTH axes must
    label the update path honestly, catching a mislabeled bound.
  - Extend torture (level-table rehash must not allocate per op or the design fails the
    arrayBuffers gate), perf, and SPACE (assert O(n*w), stated as the honest caveat).
  - Docs: member section with the fast-query / O(w)-update / O(n*w)-space caveat spelled out;
    CHANGELOG 0.3.0; ADR. Prior member (StratifiedBitset) BYTE-IDENTICAL.

ASSERTIONS
  - Fuzz vs oracle 0 divergences incl. the threaded-leaf order (successor/predecessor walk
    the sorted keys exactly). Boundary: absent x, x below min, x above max, single key.
  - LevelTable: cuckoo probe / kick / reseed correct at load-factor edges; NIL=0 never a valid key;
    a rehash (if growth is offered) is labeled and its tail reported, not silent.
  - counts: successor probes O(log w), the update path O(w), both exact and gated; the witness REPORTS the fits.
  - torture 0 B/op incl. the level-table hot paths; StratifiedBitset still 0 B/op; controls fail.
  - SPACE: O(n*w) asserted and stated as the caveat that motivates y-fast.

HOT PATH
  `successor` = O(log w) LevelTable probes, each an O(1) Uint32 lookup, zero allocation.
  `add`/`delete` walk `w` levels -- O(w), no per-level `new`, no closures. The rehash (if any)
  is amortized and off the steady-state path; label it.

NON-GOALS
  No y-fast wrapper (next session). No representative buckets. Do not hide the O(w) update
  or O(n*w) space -- they are the teaching beat.

DONE WHEN
  XFastTrie + concrete LevelTable shipped, fuzz-vs-oracle green; witness shows successor
  O(log log U) and update O(w) honestly; substrate ADR recorded; StratifiedBitset byte-identical
```

===============================================================================
# YFastTrie -- v0.4.0 -- the O(n)-space fix (the practical member)
===============================================================================

```markdown
---
package: "@zakkster/lite-loglogn"
version_target: 0.4.0
status: shipped (0.4.0, 2026-10-25; ADR 0008 + ADR 0007 Amendment 1 accepted); 0.4.1 patch 2026-11-01 (comments, Y1b borrow lane, DB-2 test, inlining tool)
gc_maxMajor: 0
gc_maxPauseMs: 4
alloc_bytes_per_op: 0
leak_cycles: 4096
peers: ["@zakkster/lite-gc-profiler", "@zakkster/lite-leak", "@zakkster/lite-perf-gate"]
depends_on: [XFastTrie]
gate_note: the amortized member -- deterministic, no RNG; witness PRINTS MAX single-op time
           with attribution (reseed / split / merge / plain), REPORTED only; the stated bound
           is the deterministic WORK bound gated by counts (hook b; RULED 2026-10-25, C-10)
---

# lite-loglogn -- YFastTrie: an x-fast trie over O(n/w) representatives

PURPOSE
  The PRACTICAL member: an x-fast trie over O(n/w) representatives, each carrying a bounded
  sorted bucket of O(w) keys -- dropping space to O(n); queries O(log log U), updates
  O(log log U) probes + at most 2w-1 contiguous word moves, split / merge / borrow amortized.
  The "you can actually use this on a 32-bit universe" answer and the space-fix teaching beat.
  It is the family's amortized-honesty member (no RNG, so never "expected"): bucket splits /
  merges / borrows amortize and the inner trie's reseed tail is REPORTED, not hidden.

TASKS
  - Implement YFastTrie wrapping XFastTrie's substrate: O(n/w) representatives in the x-fast
    trie; each representative owns a bucket (design call below) of ~w keys; split when a
    bucket exceeds 2w, merge when below w/2.
  - **Bucket structure (RULED 2026-10-25, D-a):** bounded sorted `Uint32Array` runs in one
    preallocated pool, binary search; K = 2w, h = ceil(w/2); reps are separators, head rep 0
    permanent; split at K, merge-left or borrow below h. ADR 0008 records the policy.
  - **y-fast, not z-fast (RULED 2026-10-25, D-b);** z-fast stays a Tier 4 candidate.
  - **No RNG anywhere (RULED 2026-10-25):** the bucket policy is deterministic, so the
    repo-LCG seeding line no longer applies to this member.
  - **Hash seeds (RULED, maintainer 2026-10-23):** 0.3.0 keeps XFastTrie's FIXED default LevelTable
    seeds + the documented hash-flood caveat (ADR 0007). 0.4.0 adds an OPTIONAL caller-supplied
    ctor seed, CuckooMap-style (lite-o1 O1.js:3176-3181: a uint32, validated fail-closed, RangeError
    `[lite-loglogn]`; omitted -> today's deterministic default, so every count / replay / reseed-
    census gate stays exact). Never random-by-default. **D-c RULED 2026-10-25:** BOTH ctors take
    it -- `new XFastTrie(U, C, seed?)`, `new YFastTrie(U, C, seed?)`; seed 0 == omitted (bit-for-
    bit today's defaults); clear() restores the constructed state incl. the seed. XFastTrie stays
    BEHAVIOR-identical with the seed omitted / undefined / 0 (its only diff = the seed hunks, cold).
  - Extend witness.mjs: n-sweep + the U-sweep fit AND **print MAX single-op time** with
    attribution so a split/merge or reseed spike shows as a tall bar (honesty hook b); REPORTED.
  - Extend torture (split/merge must not allocate per steady-state op; AS BUILT no Y torture lane
    fires a borrow or an inner reseed -- those are COUNT-gated in YftCount, not allocation-gated;
    0.4.1 adds torture lane Y1b, which fires borrows and ALLOCATION-gates them, must-fail 20; inner
    reseeds stay count-gated here and allocation-gated in XFastTrie's X2 lane),
    perf, SPACE (assert
    O(n), the space fix).
  - Docs: member section stating queries O(log log U), updates O(log log U) probes + O(w)
    word moves (split / merge / borrow amortized) + O(n) space + the tail; CHANGELOG 0.4.0;
    ADR 0008. StratifiedBitset BYTE-IDENTICAL; XFastTrie behavior-identical (seed omitted).

ASSERTIONS
  - Fuzz vs oracle 0 divergences across add/delete/successor/predecessor with splits and
    merges triggered. Pinned bucket size-band histograms in the vectors + a check that a
    caller seed actually changes the level seeds. (The chi-square row is DROPPED, RULED
    2026-10-25: no RNG, so it would be vacuous.)
  - Exact split / merge / borrow / probe COUNTS gate the work bound (<= 2w word moves per
    split / merge / borrow; an inner reseed <= 32 tries).
  - witness (`npm run witness:yft`): MAX single-op time PRINTED with attribution (reseed > split >
    merge incl. borrow > plain), REPORTED only (no timing verdict; the bound is the count-gated work
    bound, C-10); `--yft --smoke` is gated in npm test by YftWitness on counts / strings only; the
    amortized mean still fits the double-log; n-sweep crossover reported.
  - torture 0 B/op steady-state (splits/merges amortized, not per-op alloc): lanes Y0a / Y0b /
    Y1 (+ the Y1c storm, TRANSIENT) / Y2 / Y3 / Y4 with 7 must-fail controls (suite total
    5 + 6 + 7 = 18); all prior members still 0 B/op.
  - SPACE: O(n) asserted (grows with n, not U) -- the fix over x-fast's O(n*w). Gate A: flat in U
    (ratio <= 2.0); gate B: linear in C (ratio in [3.0, 5.0]). The xftSized control margin is gated
    at C in {2^12, 2^14, 2^16} (PLAN C-19); the 2.0 gate is not re-tuned.

HOT PATH
  Steady-state successor/add/delete: the x-fast representative probe + an in-bucket binary
  search (+ <= 2w-1 word moves on add/delete), zero allocation on keys < 2^30. Splits /
  merges / borrows are amortized and off the steady path; no RNG.

NON-GOALS
  No worst-case claim (that is vEBTree). No unbounded bucket growth. Do not hide the tail --
  the MAX bar is the whole honesty point of this member.

DONE WHEN
  YFastTrie shipped, O(n) space asserted, fuzz-vs-oracle green; witness prints the MAX single-op
  tail; determinism proven; StratifiedBitset byte-identical, XFastTrie behavior-identical
```

===============================================================================
# vEBTree -- v0.5.0 -- the worst-case showpiece, flattened for zero-GC
===============================================================================

```markdown
---
package: "@zakkster/lite-loglogn"
version_target: 0.5.0
status: shipped (0.5.0, 2026-11-03; release verify --strict QUIET exit 0: npm test 852, test:perf 72, torture CV 9/9; ADR 0009 ACCEPTED). History (shas as on main after the 2026-11-03 message rewrite): L-06 SETTLED; G1 -- ef16b2b engine rungs 1 + 2, 48323bd gates (units, U = 2^32 Worker, fuzz, exact count gate); G2 -- f6e18e7 torture V1-V5 + controls, VebSpace, VebBytecode pins (V8 14.6, fail closed on any other V8); G4a docs aea631e (no counts, C-4); header w defined ef1471a; G4b-i edcf851 (vEB 0 B/op from the G2 QUIET verify log; successor / predecessor never inlined on V8 14.6, traced in Maglev and TurboFan). Read-count sweep vs StratifiedBitset: RESEARCH.md 14.8 (vEB reads fewer words only at min / max and header-decided successor / predecessor; maintainer 2026-11-03: SHIP vEBTree AS BUILT with honest WIN / LOSE positioning, C-7 stays; the per-leaf summary word and S-H1 each become a SEPARATE variant member, section 10). G3: witness --veb rungs 1 + 2 (8477a4a, 3682538), VEBTreePerf (5b42f48), VebWitness + witness:veb (9f87693), fillers-1-2 V3 in a Worker + CV9, 29 controls (c455782), G3-B5 per-run drift detector (c227030); FULL witness --veb QUIET x2 exit 0 on the B5 build (drift: RESEARCH 14.9). G4b-ii docs 1bb187c: count-free WIN / LOSE positioning (A10, C-4), a REPORTED witness:veb block (38 cells as min-max ranges over 4 QUIET strict runs, 6 mixed across runs). Maintainer ruling 2026-11-02 F-B5-1 "Stop at header": an absent delete stops at an internal header that proves absence. Plan archived: .handoff/archive/0.5.0/PLAN-vebtree.md)
gc_maxMajor: 0
gc_maxPauseMs: 4
alloc_bytes_per_op: 0
leak_cycles: 4096
peers: ["@zakkster/lite-gc-profiler", "@zakkster/lite-leak", "@zakkster/lite-perf-gate"]
depends_on: [StratifiedBitset]
gate_note: worst-case O(log log U) EVERY op (no amortized tail); witness MAX bar must be
           flat; SPACE O(U) stated UP FRONT -- the honest ceiling, cross-link y-fast for large U
---

# lite-loglogn -- vEBTree: every op deterministically O(log log U)

PURPOSE
  THE named structure and the worst-case showpiece: every op deterministically O(log log U)
  via the recurse-on-sqrt(U) summary+clusters split. The textbook form is a recursion of
  cluster OBJECTS and allocates per level -- forbidden here -- so it is FLATTENED into typed
  arrays for zero-GC (the flattening strategy is L-06, settled this session). Space O(U) is
  the honest ceiling, stated UP FRONT: ship for modest universes, cross-link y-fast for large U.
  It does NOT need the LevelTable substrate, so it can run in parallel with the trie line.

TASKS
  - **L-06 SETTLED 2026-11-02** (`.handoff/PLAN-vebtree.md` CURRENT, decisions/0009-veb-flattening.md):
    one flat vEB-layout Uint32Array, leaf cutoff w <= 8, the per-width split table, NO per-leaf summary
    word (maintainer reversed it on the space table), EMPTY = min > max, U <= 2^32, root trimmed to
    ceil(U / 2^lo) clusters (C-13). History of the question: a vEB-layout typed array vs an
    iterative high/low-word split. Read RESEARCH.md section 14 first (2026-11-01 intake: a
    fuzz-verified one-Int32Array sketch, per-width bitmap-leaf cutoff, measured memory vs
    StratifiedBitset, the expected loss row) and 14.5 (settled 2026-11-01: leaf cutoff w <= 8 plus a
    per-width SPLIT table, depth ceil(log2(w/8)) <= 2, space <= StratifiedBitset at every w except
    9 / 10; literature cited by conclusion only; per-op word counts go to the count gate, not prose).
    Requirement: worst-case O(log log U) AND 0 B/op AND
    readable enough to teach. Record in decisions/NNNN-veb-flattening.md; prove the flattened
    form against a recursive reference for correctness.
  - Implement vEBTree flattened: summary + clusters in flat Uint32Array(s) with implicit index
    arithmetic; `add`/`delete`/`has`/`successor`/`predecessor`/`min`/`max`, every op worst-case
    O(log log U). typeof-guard first; `undefined` for absent, never key 0.
  - Extend witness (worst-case: the MAX single-op bar must be FLAT -- no amortized spike),
    torture, perf, SPACE (assert O(U); a canary that the arrays are sized to the universe and
    do not grow per op).
  - Docs: member section with O(U) space stated as prominently as the time bound + the explicit
    cross-link to y-fast for large universes; CHANGELOG 0.5.0; ADR. Prior members BYTE-IDENTICAL.

ASSERTIONS
  - Fuzz vs oracle 0 divergences; boundary incl. U=2 base case, single key, full universe,
    successor/predecessor past the ends = `undefined`.
  - The flattened form matches the recursive reference bit-for-bit across the fuzz corpus.
  - witness: worst-case flat MAX bar (contrast with y-fast's tall bar); `log2(w)` fit wins.
  - torture 0 B/op EVERY op incl. the deepest recursion depth flattened -- the arrayBuffers
    gate catches any per-level allocation the naive form would incur; controls fail.
  - SPACE: O(U) asserted and stated up front; the card/README point to y-fast for large U.

HOT PATH
  Every op is O(log log U) worst-case: a bounded descent through the flattened summary/cluster
  arrays, indexed reads only, no recursion frame that allocates, no closures, no per-level `new`.

NON-GOALS
  No O(U)-space apology beyond the honest statement -- it is the correct trade for modest
  universes. No recursion-of-objects (the forbidden textbook form). No large-U default (that
  is y-fast's job).

DONE WHEN
  vEBTree shipped flattened + proven against the recursive reference; every op worst-case
  O(log log U) with a flat witness MAX bar; 0 B/op; O(U) space stated up front; prior members
  byte-identical
```

===============================================================================
# Demo -- the five-file demo (witness line + SPACE dial + crossover foil)
===============================================================================

```markdown
---
package: "@zakkster/lite-loglogn"
version_target: repo-only (no version bump; LogLogN.js byte-identical)
status: done (2026-11-08, Demo burst 3: review r3 + ruling A11, qa PASS; rides the next release per D-3)
gc_maxMajor: 0
gc_maxPauseMs: 4
alloc_bytes_per_op: 0
leak_cycles: 4096
peers: ["@zakkster/lite-gc-profiler", "@zakkster/lite-leak"]
depends_on: [YFastTrie, vEBTree]
gate_note: repo-only dev artifact, NEVER in files[]; the engine step must be zero-alloc;
           headline = the witness line WITH the SPACE dial beside it (never speed without space)
---

# lite-loglogn -- the demo: speed and space, side by side, live

PURPOSE
  A repo-only dev artifact modeled beat-for-beat on the lite-lru / lite-o1 / lite-logn demos
  (RESEARCH.md section 9). One shared seeded integer op-stream feeds every member side by side;
  each panel is drawn STRICTLY from that member's live `dump()`/`inspect()` snapshot (no shadow
  state). It ships once 3-4 members exist so the witness comparison and the space dial have range.

TASKS
  - Five-file architecture: `Visualize.mjs` (headless engine, imports only the package main,
    Node-main prints a per-member ns/op + fit + bytes table), `renderers.mjs` (pure, one
    renderer per member, each declares its snapshot `fields` + a `model(snap)` the test
    deep-equals against `dump()`), `serve.mjs` (zero-dep http, computes the seeded op-stream +
    the foil timings, serves statics), `visuals.html` (dark terminal-green, one canvas panel
    per member; controls: structure / workload / seed / **U** / **n** / play / step / speed),
    `Demo.test.mjs` (model==dump, renderer teeth, determinism, zero-alloc engine step,
    leak-free build/run/reset, fail-closed serve + fetch matrix).
  - **The headline is TWO dials, never one:** a ns/op reading with the double-log fit AND a
    bytes/element (or bytes/universe-slot) reading BESIDE it. Cranking U up moves the latency
    dial barely (the double-log) while the MEMORY dial climbs for vEB and holds for y-fast --
    the trade made visible.
  - A second lane runs the O(log n) lite-logn foil whose latency climbs and CROSSES above as n
    grows: the "when the double-log wins" moment, live.
  - Each panel draws the STRUCTURE from its snapshot: StratifiedBitset's summary pyramid with
    the climb/descend path lighting up; vEB's summary+clusters recursion; x-fast/y-fast's level
    tables + the binary-search-over-levels probing + the threaded leaf list.
  - Render the caveats: the MAX-single-op bar for the amortized y-fast; the SPACE dial always
    beside the speed dial; a "universe" readout so the viewer never forgets the bound is in U.

ASSERTIONS
  - Demo.test: `model(snap)` deep-equals `dump()` for every member (no shadow state);
    renderer teeth (a mutated snapshot changes the drawing); determinism (fixed seed ->
    identical op-stream); the engine step is zero-alloc under the gate; build/run/reset leak-free;
    serve fail-closed on a bad fetch.
  - `npm pack --dry-run` still lists exactly the six files[] -- demo/ never ships.
  - LogLogN.js byte-identical (no member change this session).

HOT PATH
  The engine step (advance the shared op-stream, snapshot each member) is zero-alloc -- it is
  gated like a member hot path. Rendering is off the measured path.

NON-GOALS
  No shipped artifact (repo-only). No new member. No LogLogN.js change. No speed shown without
  its space dial.

DONE WHEN
  five-file demo runs; two-dial headline (speed + space) + the O(log n) crossover foil + the
  y-fast MAX bar all render from live dumps; Demo.test green; demo/ excluded from the pack
```

===============================================================================
# Benchmark-ADOPT -- port lite-o1 Bench v2 + double-log fit + memory kernel
===============================================================================

```markdown
---
package: "@zakkster/lite-loglogn"
version_target: repo-only (no version bump; LogLogN.js byte-identical)
status: done (2026-12-09; repo-only. Landed: framework + matrix, memory kernel, witness kernel,
        dimensions / runner / report in 74f9fd1, ff7c1eb, 8bc1eed, 36d7ea9; the test extension in
        5873f9a; docs in f65fbe0; A8, the fail-closed bench reach checker, in 17172a2; the makeChurn
        key-distribution axis in 8e2c512; the A6 rows over the three distributions and the closing
        docs in 522d690 and 2d0df59. `npm test` MEASURED on 2d0df59 (2026-12-09, Node v26.8.2):
        tests 1543, pass 1542, fail 0, cancelled 0, skipped 1; `npm pack --dry-run` 7 entries, 0
        under benchmark/. With the export pin (test/Bench.test.mjs 126 -> 128 tests) the total
        is 1545 tests, 1544 pass, 0 fail, 1 skipped (MEASURED on bd9864a, 2026-12-09, Node v26.8.2).
        qa's two formerly UNGATED rows, A6 (the distribution clause) and A8 (the static
        half), are gated and re-read as PASS on 2026-12-09; qa's third finding, the "no new export"
        rule of the makeChurn axis (qa F-3), is now pinned by the `A6 U6` rows (BA-49). The REPORTED
        bench run was taken (4 runs, 2026-12-08); no bench number is published in a doc. LogLogN.js
        byte-identical
        throughout (sha256/16 8b8072bd901d29e9), `files[]` unchanged. The plan text below is the
        ORIGINAL brief: as built, only Harness.mjs and Template.mjs are byte-identical copies
        (CHANGELOG [0.7.1] says the same). Engine follow-up: "Box-free bound
        guard", below; done 2026-12-26, ba77fd9)
gc_maxMajor: 0
gc_maxPauseMs: 4
alloc_bytes_per_op: 0
leak_cycles: 4096
peers: ["@zakkster/lite-gc-profiler", "@zakkster/lite-leak"]
depends_on: [YFastTrie, vEBTree]
gate_note: this is a COPY-AND-WIRE-PLUS-ONE-KERNEL session, a SETTLED decision --
           NOT a design-the-suite session and NOT a reuse-vs-fork question (section 5.5)
---

# lite-loglogn -- adopt the completed Bench v2, add the loglogn-specific bits

PURPOSE
  The eight-dimension benchmark suite is COMPLETE (user, 2026-09-16) and must NOT be
  reinvented. lite-o1 shipped it as Bench v2 with a `Template.mjs` + `METHODOLOGY.md` written
  expressly for the siblings to copy. This session ADOPTS it: port the framework (as built: only Harness.mjs and
  Template.mjs verbatim), then
  add ONLY the three O(log log U)-specific pieces. There is no "design the suite" work and no
  reuse-vs-fork call to make -- that is settled.

TASKS
  - Port from lite-o1 Bench v2 VERBATIM: the harness, the child-process-per-cell orchestrator,
    the honesty header (seed/node/arch/universe/date), the vacuity/applicability gate (emits the
    string `"n/a"`, never numeric 0), the `traceHash` determinism check, and the hand-rolled
    zero-dep inline-SVG HTML report renderer. Bring `Template.mjs` + `METHODOLOGY.md` across.
  - ADD (the only new work):
    1. **Dimension 1:** the U-sweep double-log FIT (both axes REPORTED, neither gated -- L-04) + the
       O(log n) lite-logn crossover FOIL.
    2. **Dimension 4 (memory), the MEMORY KERNEL promoted to CO-HEADLINE:** footprint vs U AND
       vs n -- the vEB O(U) / y-fast O(n) / stratified O(U/w) story, plotted so the reader picks
       a member by density.
    3. Baselines: a lite-logn O(log n) member (or sorted-array binary search) for the payoff,
       and a native `Set` (O(1) but UNORDERED, O(n)-space) for the counter-trade.
  - Wire every existing member into Matrix/Dimensions; update Bench.test.mjs counts (anti-vacuity
    + fixed-seed determinism gate).

ASSERTIONS
  - `node --test test/Bench.test.mjs` green: applicability matrix emits `"n/a"` not 0;
    `traceHash` identical across runs at a fixed seed; the memory kernel reports bytes vs U and
    vs n for every member.
  - Dimension 1 reports which axis each member fits and the crossover n vs the O(log n) foil.
  - `npm pack --dry-run` still lists exactly the six files[] -- benchmark/ never ships.
  - LogLogN.js byte-identical.

HOT PATH
  N/A -- benchmark is offline dev infra. The MEASURED members' hot paths are already gated
  by torture/perf; the suite reports, it does not add a hot path.

NON-GOALS
  NOT a design-from-scratch suite. NOT a fork of the framework. No new member. No LogLogN.js
  change. Do not rebuild what Bench v2 already provides -- port it and add the three pieces only.

DONE WHEN
  Bench v2 ported (+ Template.mjs + METHODOLOGY.md; as built only Harness.mjs and
  Template.mjs are verbatim); the double-log fit, the crossover
  foil, and the memory co-headline kernel added; every member wired; Bench.test green; nothing
  new shipped in the pack
```

===============================================================================
# Box-free bound guard -- the 25 `_u` key guards of all five classes, plus LogLogN.js :226 / :2785 at 8b8072bd (engine unit)
#   (Q-BF-3 (a): every `_u` KEY guard of all five classes in one unit; :226 / :2785 get their own pre-check)
===============================================================================

```markdown
---
package: "@zakkster/lite-loglogn"
version_target: "0.7.1 (patch, Q-BF-7 (a))"
status: "done 2026-12-26 (ba77fd9: G1 + G2 + G3 in one commit, O-4); released in 0.7.1"
gc_maxMajor: 0
gc_maxPauseMs: 4
alloc_bytes_per_op: 0
leak_cycles: 4096
peers: ["@zakkster/lite-gc-profiler", "@zakkster/lite-leak"]
depends_on: [Benchmark-ADOPT]
gate_note: research first; the maintainer rules the research pass's Q-ids BEFORE any planner pass;
           sources = LEDGER #69, PLAN-bench-adopt.md AD-26, .handoff/research/d6-yft/REPORT.md
---

# lite-loglogn -- a bound guard that boxes at no tier

HISTORY: PURPOSE and TASKS below are the ORIGINAL research-first brief. The research ran 2026-12-09 / 10 (RESEARCH.md section 23, LEDGER #73) and E-c was RULED 2026-12-10 (Q-BF-1..7 all (a)); RESEARCH 23 records the answers and what is "Not established" (why the D6 tail never re-tiered XFastTrie.add).

PURPOSE
  Fact (LEDGER #69, measured in `.handoff/research/d6-yft/REPORT.md`; no figure repeated here): the
  key guard of `XFastTrie.add` / `delete` (LogLogN.js:596 / :634 at 8b8072bd, reached from
  `YFastTrie._split` / `_shrink`) loads `this._u`. That load boxes one HeapNumber per call while
  the function has no optimized code AND the class's `_u` field holds a non-Smi number. The field
  turns non-Smi for every instance once any XFastTrie is built with a universe that arrives as a
  HeapNumber, or with U >= 2^31. So an allocation reading of XFastTrie / YFastTrie depends on what else the
  process built before it. The Benchmark-ADOPT bench works around it by running one cell per
  process; it does not mask anything.
  RULED INPUTS, not a decision (AD-26): E-a canonicalize `_u` at the store; E-b keep U - 1 as int32
  bits. Only E-b covers U >= 2^31. The research pass picks; the maintainer rules its Q-ids before any planner pass.

TASKS
  - A research burst FIRST (probes + a PROPOSAL, no source edit). Its questions (BA-29 open inputs):
    - why does XFastTrie.add stay without optimized code for more than 1 M ops after its Maglev
      code is dropped?
    - does the same guard shape in StratifiedBitset, vEBTree, RoaringSet and YFastTrie's own guards
      (LogLogN.js :1148, :1159, :1188, :1209, :1225 at 8b8072bd) show the same reading? (not
      measured)
    - at which exact statement does a universe first become a HeapNumber? (hypothesis only)
    - what does a pointer-compressed engine read? (not run)
    - does test/torture.mjs or test/perf ever build an XFastTrie / YFastTrie with a non-Smi
      universe? (their zero readings are claims about their own process)
    - is there a reproducer that needs no natives flag?
  - Only after the maintainer's ruling: planner -> coder -> review.

ASSERTIONS (owed by this unit; each "must")
  - A gate that fails on the old code: an in-process allocation read taken after a HeapNumber-
    universe instance exists (tier checked, or no verdict: LEDGER Law 14).
  - Parity against a FROZEN copy of bd9864a / 8b8072bd (never `git show HEAD:`: after the commit HEAD is the code under test, Law 2; PROPOSAL section 3 B6 (v)).
  - Commit rule (C-15, O-4 "No commit before G2"): MET, G1, G2 and G3 went in one commit, ba77fd9 (2026-12-26). Before it, G1 was a working-tree state only, not releasable until G2's natives B/call gate was APPROVED and green.
  - `npm run torture` unchanged.
  - Every bytecode / inlining pin re-counted (Law 3).
  - The bench's one-cell-per-process rule must stay, whatever the engine does.

HOT PATH
  Yes: the 25 key guards of all five classes (Q-BF-3 (a)) plus LogLogN.js :226 / :2785 (at 8b8072bd) -- XFastTrie.add / delete, YFastTrie's split / shrink paths and the other classes' guards. Bytes in the
  body count (package law); the research pass reported the byte cost of each option (RESEARCH.md section 23).

NON-GOALS
  No masking in benchmark/Subjects.mjs or Witness.mjs (AD-26 (2)). No API change. No new member.

DONE WHEN
  the research PROPOSAL is ruled (E-c RULED 2026-12-10: an always-Smi `_lo` = min(U - 1, 2^30 - 1) pre-check,
  `_u` loaded only above it; Q-BF-1..7 all (a)); then: the key guard loads no non-Smi field at any tier for
  in-range keys below 2^30 (Q-BF-2 (a) residual: keys in [2^30, 2^31) on a polluted class still load `_u` on
  node; a key >= 2^31 is itself a HeapNumber), the owed gate is red on the old code and green on the new,
  parity and torture hold

AS BUILT (2026-12-25): the gate measures interpreter, Sparkplug and Maglev. TurboFan is not measured;
  "at any tier" rests there on the short-circuit: for a key below `_lo` neither the key guard nor
  `successor`'s own bound check loads `_u`. At x === `_lo` the StratifiedBitset and RoaringSet
  `successor` check does.
  Gate fix (2026-12-26, LEDGER #77 / #80): the gate also measures x === `_lo`, pins that 16.00, fails a
  `x >= this._lo` slip and judges the child's exit code and END line (65 tests).
```

### Tier 2 -- queued, one per session (RESEARCH.md section 4, Tier 2)

Each is a full BRIEF at planning time, same frontmatter budget and gate set as above
(torture 0 B/op + witness both-sweeps + perf + SPACE co-headline), prior members
byte-identical. Order and space bound stated up front on each:

- ~~**EliasFano** (v0.5.0)~~ -- **SHIPPED ELSEWHERE (amended 2026-10-20):** lite-o1 shipped
  `EliasFano` in 1.9.0 (ADR 0025: a STATIC codec lives in lite-o1, not here). Since lite-o1
  1.11.2, its `access` is O(1) typical / worst-case O(log n) and `nextGEQ` is O(1) typical /
  O(log n) worst. Do NOT rebuild it here. Re-adopt it (design parity, or cite it as the
  succinct comparison point) and use the v0.6.0 slot for the next Tier 2 member.
- **RoaringSet** (v0.7.0) -- the PRACTICAL space-adaptive set: partition the 32-bit universe
  into 2^16 chunks, each stored as whichever container is smallest (sorted Uint16 / bitset /
  run-length). The real-world workhorse; the adaptivity is the teaching beat. `has` is
  bounded O(log), not O(1): array containers are binary-searched, at most 13 probes plus one
  confirm read (14 reads) over 4,096 entries (corrected 2026-11-04, RESEARCH.md 12.11). `successor` is O(log); with the summary pyramid of
  section 10 it is a bounded walk. Design notes: section 10 here and RESEARCH.md section 12.
- **Sibling dependency rule (maintainer, 2026-10-22).** lite-o1, lite-logn, lite-adaptive,
  lite-filter and lite-sketch are finished packages meant to improve every module. Use them at
  full potential as devDependencies (oracles, foils, latency / drift harness pieces) or as an
  OPTIONAL, caller-injected peerDependency; never a hard runtime dependency, never an import in
  LogLogN.js. StratifiedBitset 0.2.0 uses lite-o1 + lite-logn as fuzz oracles and REPORTED
  witness foils, lite-sketch DDSketch for latency quantiles, and lite-adaptive DriftDetector to
  flag a drifting host (plan ADDENDUM 28-33).
- **Statistical host (D-host, maintainer 2026-10-22): none: statistical claims are REPORTED only.** Following the sibling
  convention (lite-o1, lite-logn, lite-sketch, lite-adaptive, lite-filter have no .github/workflows),
  lite-loglogn ships its witness as a runnable script. Every timing claim (witness, witness:tier,
  witness --xft) is REPORTED with provenance (date, host, load, Node, run count) and labelled QUIET /
  PRELIMINARY by quiet-lock; exact COUNTS stay the deterministic hard gate.
  If D-host is ever revisited (not reopened here): lite-pick's `.github/workflows/soak-ab.yml` is a
  working hosted A/B template (previous release vs candidate interleaved on one runner, exact
  Mann-Whitney per lane, a 7-control teeth battery, lite-pick ADR 0017) to copy by design parity.
- **Consumer leads (from lite-pick, 2026-10-23; research only, nothing ruled).** (a) lite-pick NQ's
  idle step is a bounded-integer ordered-set query over [0, cap), cap <= ~2^16: rotate mode =
  successor(cursor) with wrap; `ties: 'random'` = rank, then select(random k). An idle bitset kept on
  the 0 <-> 1 inflight transitions (only lite-pick Pool.js could own it; parity-pinned; copied by
  design, never imported; eligibility needs a second bitset ANDed at pick time) is a small-U consumer
  of a FastBit1024 / StratifiedBitset tier -- and it needs `rank` / `select`, which StratifiedBitset
  does not ship (RoaringSet has them, uncached; unreleased, for 0.8.0). It is NOT a RoaringSet consumer (universes too small).
  If rank / select is ever settled for such a tier, in-word select is the one place a lookup table pays (a byte popcount
  + a 256 x 8 select table, ~2 KB; RESEARCH.md 14.7). vEBTree gains nothing from LUTs.
  (Measured 2026-12-30, RESEARCH.md section 27.2: the in-word select table wins as a
  kernel, but not in a whole bitmap select against a table-free kernel.)
  (b) lite-pick ConsistentHash uses a Maglev table (O(1)); a Karger ring would be a successor query
  over the 32-bit hash space -- a possible REPORTED recipe / foil ("Maglev vs ring successor:
  XFastTrie / sorted array"). Source: LitePick/.handoff/XPKG-loglogn.md.
- **Hybrid tiered bitset** (FOLDED, maintainer 2026-11-07; was PROPOSED 2026-10-22, no version slot; its likely
  shape is the Dementiev et al. 2004 Stree -- a 2^16 root array, hashed 8-bit levels, a summary
  pyramid on every level -- RESEARCH.md 13.4 row 1) -- one
  ordered integer set that picks the best tier for its universe and workload, Timsort-style:
  a one-word tier, a 32-word + summary tier, a fixed-depth tier (O(1) to 2^25), and the
  log_32 U pyramid above that, plus bulk and / or / xor / popcount written in place. Every tier
  is written in-file (design parity with lite-fastbit32 and lite-o1 BitSet, no imports). Needs
  its own planner pass after 0.2.0. That pass must first show what it adds over (a)
  StratifiedBitset with the 0.2.0 tiered fast paths (plan ADDENDUM 15+) and (b) RoaringSet,
  which already adapts by density; if it adds nothing, it folds into one of them. Gates: a
  parity fuzz against each tier's general form; tier-boundary mutants (U = 32/33, 1024/1025,
  2^25/2^25+1); speed claims REPORTED only (D-host: no CI).
  **Evidence for that pass (outside research, fact-checked 2026-11-07; `.handoff/research/hybrid/INTAKE-2026-11-07.md`):**
  the only post-2004 measurements of Stree (Nash and Gregg, JEA 2010; Dinklage et al., SEA 2021) put it behind
  burst tries, and in 2021 it was the slowest and most memory-hungry structure (~1,480 bits / key at n = 2^29,
  out of 256 GB at 2^30); the 2021 winner at 32 bits is Roaring-shaped (2^16 buckets, list <-> bit vector with
  hysteresis), which RoaringSet ships; the tier dispatch saves no words (0.2.0 planner FINDING 19); bulk ops are
  surface planned in RoaringSet R2. **Ruled FOLD (maintainer, 2026-11-07):** no member; the bulk and / or / xor /
  popcount surface goes to RoaringSet R2; a StratifiedBitset bulk-ops research burst only if a consumer appears.
- **FusionTree** (v0.8.0) -- RESEARCH-TRACK: word-level parallelism packs `w` keys into one
  word; O(log_w n) static predecessor. Notoriously subtle (sketch compression, msb-differing-bit)
  and w=32-capped in JS -- ship with the honest "why this is hard and when word-parallelism pays"
  note, not an early ship. **WALLED (spike 2026-11-08, RESEARCH.md section 16):** the full static node
  is 1.8-3.4x slower than a linear scan of k <= 5 keys (no PEXT); no member is planned, and the v0.8.0
  slot went to RoaringSet `rank` / `select` (ruled 2026-12-30). The honest note now lives in RESEARCH.md
  section 16.
- **IntUniverseMap** (v0.9.0) -- a composition: any Tier-1 index + a parallel value/handle
  column, turning membership into an ordered integer->payload map. Inherits the chosen index's
  bound and space.
- **SegmentedU** (v0.10.0) -- the 32-bit-ceiling answer (L-05): a labeled 53-bit / split-word
  variant (high word = a Tier-1 structure + low words, or a cold BigInt path). O(log log U) with
  a 2-level split. A variant, never the default; never a silent BigInt hot path.

### Tier 3 -- substrate (evaluate; fold in or cross-reference, not headline members)

- **LevelTable** -- the pointer-free open-addressing `Uint32Array` integer->slot table the
  x-fast/y-fast tries need; FINALIZED in the XFastTrie session (L-03). Shares DNA with lite-o1
  SparseSet / lite-logn NodePool -- reconcile, do NOT fork.
- ~~**RankSelectBits**~~ -- **SHIPPED ELSEWHERE (amended 2026-10-20):** lite-o1 shipped
  `RankSelect` in 1.8.0 (ADR 0024: lite-loglogn RE-ADOPTS it as substrate, never forks). As
  of lite-o1 1.11.2, rank / access are worst-case O(1) and select is worst-case
  O(log(nbits/2048)), bounded but NOT O(1). RoaringSet does not need it: its rank is a
  prefix sum of container cardinalities plus a rank inside one container.
- **clz/ctz helpers** -- the `Math.clz32`-based word primitives (L-07); a tiny shared internal
  here, or a cross-link to lite-fastbit32, never a drifting reimplementation.

### Tier 4 -- exotic reserve (build ONLY when a real use case names it)

Each owns a niche no Tier 1-2 member covers, each "old but gold," each ships ONLY with the
witness AND its honest caveat. Not a near-term queue -- a reserve:

- **ExponentialSearchTree** -- deterministic dynamic O(log log n) predecessor (no randomized
  hashing); the "double-log AND worst-case determinism" member.
- **InterpolationSearchTree** -- O(log log n) EXPECTED for smooth key distributions, degrading
  to O(log n)/O(n) on adversarial keys (the witness must show it); the "measure YOUR distribution"
  specialist.
- **WaveletMatrix** -- succinct rank/select/quantile/rangeCount over an integer alphabet; boundary
  with lite-logn's WaveletTree (lean: the bit-packed matrix form lives HERE on RankSelectBits,
  the pointer form is lite-logn's). Cross-linked, not duplicated.
- **DynamicFusionNode** -- O(1) predecessor over ~sqrt(w) keys packed in one word (Patrascu-Thorup);
  deeply exotic, w=32-capped; a research note on "how O(1)-within-a-word predecessor is possible."
  (2026-11-08: the static fusion node's S3 wall, RESEARCH.md section 16, is evidence against a JS
  word-packed node; this variant itself was not measured.)
- **ZFastTrie** *(candidate, 2026-10-22; RESEARCH.md 13.3-13.4)* -- O(log log U) predecessor with
  O(n) space and expected-time updates, the practical successor of x-/y-fast. Needs the LevelTable
  (L-03). "y-fast or z-fast": RULED y-fast for 0.4.0 (2026-10-25); z-fast stays here.
- **PGMIndex** *(candidate, 2026-10-22; RESEARCH.md 13.3-13.4)* -- a learned index with worst-case
  bounds; it TAKES the InterpolationSearchTree slot (the "measure your key distribution" member).
- **Notes, not members (RESEARCH.md 13.1-13.3):** decremental successor / interval union-find
  (O(m + n) total only with a known union tree), radix heap (O(log C), so a lite-logn / lite-o1
  note, not here), Tango trees (a competitive ratio, docs only). Dropped: Elias-Fano + a pyramid
  over its upper bits, Bentley-Saxe run merging (RESEARCH.md 13.4 rows 8-9). Cross-package, for
  lite-o1's own session: a summary pyramid over BucketQueue's buckets bounds one extractMin to
  O(log_32 ceiling) words (13.4 row 5). Ranking frame for every Tier 4
  candidate: words touched per op at w = 32, not big-O (RESEARCH.md 13.2).
- **VebLayoutSearch** -- not a new bound but a cache-OBLIVIOUS memory LAYOUT for a static search
  tree (van-Emde-Boas order); the bridge between the vEB NAME (recursion) and the vEB LAYOUT.

---

## 8. Cross-package boundaries (state them in the README, do not re-implement)

- **lite-logn** -- the O(log n) sibling and the primary PAIR. lite-logn holds the logarithm with
  GENERAL comparator keys; lite-loglogn beats it to the double-logarithm by REQUIRING bounded
  integer keys past a crossover n. **The O(log n) foil in every lite-loglogn witness IS a
  lite-logn member** (or an equivalent). The "when do I use which" table lives in BOTH GUIDEs.
  Keep the witnesses recognizably kin (flat / straight-log / straight-loglog lines, same fit
  machinery). General comparator keys, strings, floats-as-keys, or an unbounded universe -> a
  lite-logn member, not here.
- **lite-o1** -- the O(1) sibling. Bounded-integer O(1) membership/priority (SparseSet, Dial)
  belongs THERE; lite-loglogn is chosen only when ORDER (predecessor/successor) is required.
- **LevelTable / NodePool / lite-o1 SlotPool / lite-arena** -- ONE free-list / open-addressing
  integer substrate across the suite. Reconcile ownership (L-03) before the first level-table
  member (XFastTrie). Do NOT fork. The single most consequential cross-package call, shared
  with lite-logn.
- **lite-fastbit32** -- the branchless 32-bit flag manager owns the `clz32`/`ctz`/next-set-bit
  word primitives (L-07): dev-only cross-check dependency or a cross-linked recipe, never a
  drifting reimplementation.
- **lite-filter** -- owns APPROXIMATE membership and sketches (Bloom/quotient/cuckoo/HLL).
  lite-loglogn is EXACT. No overlap.

---

## 9. How to run it

In order. `status: planned -> shipped` after each `/release`. Per session, once you
greenlight it: **planner** drafts the spec + atomic tasks + falsifiable assertions and
SURFACES the load-bearing design calls with a recommendation each -> **the design calls
come back to YOU to settle before any code** (for this family, one call is ALWAYS the
space/universe trade) -> **coder -> reviewer -> qa** + the torture / witness / perf /
bench / space gates. Reviewer REJECTED goes back to the coder, NOT forward. Turn limits:
coder 40, reviewer 15, qa 30 (resume via SendMessage, never a fresh Agent). YOU commit /
publish / tag; `/release <semver>` is a gate skill only. After you publish, sync the
catalog card (`~/LiteCatalog/catalog/lite-loglogn.md` + `_index.md`, created on the first
release). The frontmatter budget is IDENTICAL everywhere: `gc_maxMajor: 0`,
`gc_maxPauseMs: 4`, `alloc_bytes_per_op: 0`, `leak_cycles: 4096` -- and none of those
numbers ever moves.

### If you only do a subset

1. **Settle the IDENTITY wording (L-01) first, regardless.** It decides the headline
   member, the witness's primary axis, and every card and README first screen. It is the
   one call that shapes everything else in the document; make it before any code exists to
   contradict it.
2. **StratifiedBitset first.** It is the headline, it has NO substrate to settle, it is
   correct in a page, and it brings up the witness / torture / perf / SPACE gates and
   settles the witness thresholds (L-04) that become the family gate. Everything downstream
   leans on those gates.
3. **The LevelTable direction (L-03) before XFastTrie.** The trie members fork an allocator
   if the substrate direction is not set first. StratifiedBitset and vEBTree do not need it,
   so the concrete table can wait until the XFastTrie session -- but the DIRECTION is an S0
   decision.
4. **Adopt the benchmark, do not build it.** If you reach for the suite, it is a
   copy-and-wire-plus-one-kernel session (section 5.5), never a design session.

### The habit this roadmap is built around

Measure the double-log AND state the space -- never one without the other; the SPACE
co-headline is the honesty hook that defines this niche (law 8). Prove the witness can
FAIL: submit the O(log n) foil as the candidate and watch it fail the `log2(w)`-fit-wins
assertion; that control is why the gate means something. The harness fits BOTH axes
(`log2(w)` and `w`) precisely to catch a mislabeled bound -- an x-fast UPDATE path that is
secretly O(log U) does not get to wear the O(log log U) banner. And when the reviewer
subagent reads a test, the question is not "does this test the feature" -- it is
**"would this test fail if the member were broken."** A test that names a hazard and then
does not touch the code path where the hazard lives is a green light over a hole.

---

## 10. Research intake (2026-10-20) -- RoaringSet with a summary pyramid  [SHIPPED (0.6.0, 2026-11-06; release verify exit 0 on a PRELIMINARY host: npm test 1168, torture R 93/93, test:perf 72/72; ADR 0010 ACCEPTED); Demo next]

**Sources:** `RESEARCH.md` section 12 (the design), and `../Research/BITWISE_RESEARCH.md`
section 10 (the generalization rule, the five tests, the bitset size ladder). Nothing here is
measured. The suite-wide order is `../Research/SUMMARY.md` (items #22 and #23). Nothing starts
before the members ahead of RoaringSet in section 6 have shipped.

**What changes from the Tier 2 line:** standard Roaring plus a summary pyramid at BOTH levels.
That turns `successor` into a bounded walk over the full 32-bit universe, independent of n,
which fits this family's bounded-in-U theme (section 2).

| id | milestone | content | size |
| --- | --- | --- | --- |
| **R1** | core set | top-level chunk index + array / bitmap / run containers from a slab pool; `add` / `delete` / `has` / `successor` / `predecessor` / `size` / iterate; conversions at the 4,096 crossover | large |
| **R2** | set algebra | `union` / `intersect` / `difference` / `xor` container by container (galloping intersection for array x array; as built 2026-12-31 the counting ops use a 4-key-skip merge for arrays of close sizes, RESEARCH 30); `rank` / `select` (built uncached, unreleased, for 0.8.0; no prefix column) | medium |
| **R3** | interop | read / write the portable RoaringFormatSpec; deserialize into pooled containers; fail closed on a malformed stream | medium |
| R4 *(candidate, 2026-10-21)* | zero-copy view | a read-only `RoaringView` over an `ArrayBuffer` in the portable format: `has` / `successor` jump to one container through the offset header, with no per-container allocation. Reads go through `DataView` (cookie-12347 streams can put containers at odd offsets) | medium |

**Amendments (2026-10-21, from RESEARCH.md 12.6-12.8):**
- **Prior art checked.** `bitrun` (pure TS, 0.1.3) exists but allocates a fresh result per set
  operation. The other JS options are native (`roaring`) or WASM. No pure-JS, zero-GC Roaring was
  found, so R1-R3 fill a real gap, but test 1 (a consumer) is still open. lite-search is the only
  lead.
- **R2 API.** Set algebra writes into a caller-supplied target or works in place, never returning
  a fresh set on a hot path. Add `intersectionSize` / `intersects` / `unionSize`, which
  materialize nothing.
- **R3 reader.** Read through `DataView` (alignment), check byte order once, and run the five
  fail-closed validations in RESEARCH.md 12.7, each with a must-fail stream.
- **Hold:** a bit-sliced index (BSI) for numeric ranges and threshold counts (RESEARCH.md 12.8
  row K). It becomes the R2 follow-up only if lite-search becomes a consumer.
- **Sequencing (maintainer, 2026-10-18):** the lite-signal 1.6.0 release comes first, suite-wide.
- **Tiers at their best (maintainer, 2026-10-22).** The Timsort analogy: Timsort runs insertion
  sort on short runs and merge sort above them; RoaringSet picks a representation per chunk the
  same way. The models for each tier are lite-fastbit32 FastBit32 (one word), FastBit1024 (32
  words + a 1-word summary), lite-o1 BitSet (a fixed 3-level summary, O(1) to 2^25) and
  StratifiedBitset (log_32 U levels to 2^32). D-R1 (b) is a StratifiedBitset over the 2^16
  chunk keys; D-R2 is a FastBit1024-style summary inside each bitmap. Copied by design parity
  in the main file (never a runtime import); the siblings serve as devDep oracles and foils.
  RESEARCH.md 12.10.

**Settle before R1 (maintainer):**
- **D-R1 top-level index.** (a) A sorted key array with binary search, at most 16 probes (the
  standard). (b) A 2^16-bit presence bitmap (8 KB) with summary levels, giving a bounded
  next-non-empty-chunk lookup, plus a key -> container map. That map is either a direct table
  (128-256 KB, O(1)) or a rank over the presence bits (bounded, small). (b) is the
  differentiator; (a) is smaller for tiny sets.
- **D-R2 summary inside bitmap containers.** A FastBit1024-style two-level summary (2,048 words
  -> 64 -> 2), about 3% per container, versus no summary (the standard: scan up to 2,048 words).
- **D-R3 pool sizing.** Capacity classes for array and run containers, and how the pool grows.
  Growth is a cold, disclosed allocation, never on a hot op. Peer: lite-arena, by design parity.
- **D-R4 scope.** `run` containers in R1, or a later `runOptimize()` milestone.
- **D-R5 a bitmap-only first cut (added 2026-11-01, RESEARCH.md section 15).** PagedBitset: a
  StratifiedBitset directory over 2^22 pages of 1,024 bits, each page a pooled FastBit1024-style
  33-word block (`_active` + 32 words), a direct page table, a LIFO free list, a fixed `maxPages`
  that fails closed when full. No arrays, no shifts, no hashing: worst-case O(log_32 U) on every op.
  A fuzz-verified sketch exists (`.handoff/research/paged-sketch.mjs`). Measured space: 17.3 MB floor
  at 2^32 (the 16 MiB page table), 26.2 MB with 65,536 scattered pages -- it wins on CLUSTERED keys,
  not sparse ones. Decide: (a) ship it as R1's core and add array / run containers in R1b, (b) keep it
  as R1's devDep-free oracle and baseline only, or (c) drop it. Page-table floor options: a
  `Uint16Array` table when maxPages < 2^16, or a two-level table with a second capacity knob.
  **Recommended (2026-11-02, RESEARCH.md 15.5):** the two-level 11 / 11 page table. It costs one read,
  with no space cost in the scattered worst case (24.26 vs 24.25 MiB at 65,536 pages, computed). It cuts
  the floor from 16 MiB to 0.09 MiB at 10 pages and to 8.5 MiB clustered. The fully hierarchical form
  (fanout 32, 6 reads per op) and offset + word lists were checked and are not candidates.
- **StratifiedBitset counting forms (candidate, 2026-11-01).** `intersects(other)` /
  `intersectionSize(other)` by a top-down summary-pruned walk, materializing nothing (the R2 API
  rule). Honest bound: worst case O(U / 32) (evens vs odds read every word); fast only when the
  summaries are disjoint high up. Unscheduled; pairs with R2.
- **Symmetric-difference count + cross-package name Q-XSZ (note added 2026-11-12 from the lite-fastbit32
  orchestrator; a LEAD for R2, not a plan).**
  - At the time of this note RoaringSet had `intersects` / `intersectionSize` / `unionSize` / `differenceSize`
    but not the fourth count, |A xor B| (Java RoaringBitmap `xorCardinality`, CRoaring `roaring_bitmap_xor_cardinality`).
    R2 already plans `xor` (row R2 above). The count fits the same cold, materialize-nothing rule. Law for its
    oracle: it equals `unionSize - intersectionSize`; one pass instead of two is its only gain.
  - The StratifiedBitset counting forms (the bullet above) would take the same fourth member.
  - Q-XSZ: `symmetricDifferenceSize` (matches the long names above) vs `xorSize` (matches `xor()`). Rule it ONCE
    for lite-loglogn, lite-fastbit32 (1.8.0 intake, `../LiteFastBit32/ROADMAP.md` "1.8.0 candidate: word ops")
    and lite-o1 BitSet (`../LiteO1/ROADMAP.md`, same note). FastBit1024 copied this package's names (FastBit
    RESEARCH 16), so the three should not diverge.
  - **RULED 2026-11-22 (maintainer, in the lite-fastbit32 1.8.0 research handshake,
    `../LiteFastBit32/.handoff/PROPOSAL-word-ops-1.8.md` section 7): "symmetricDifferenceSize (Recommended)".**
    The count is `symmetricDifferenceSize` here (RoaringSet R2, plus the StratifiedBitset counting forms), on
    FastBit32 / FastBit64 / FastBit1024, and on lite-o1 BitSet Q3. (Rejected: "xorSize"; "Split by class
    family".) Binding; do not re-ask. The operation keeps the name `xor`.
    BUILT in RoaringSet, unreleased; the StratifiedBitset counting forms stay open.
- **S-H1 StratifiedBitset [min, max] headers (candidate, 2026-11-02, RESEARCH.md 15.4).** min / max in 1
  read (from 4 - 7), out-of-range successor / predecessor in 1 read; two compares per add, a bounded
  re-search when the min or max is deleted. The B5 count gate and the RESEARCH.md 14.8 sweep have measured
  the wins it would copy (vEB min / max 1 vs 2 - 7; header-decided successor 1 vs up to 13). Honest cost
  (estimated): every add / delete reads both headers (add ~1 -> 3 reads), and deleting the min / max
  re-searches (up to ~13 reads at w = 32). **Maintainer 2026-11-03: a SEPARATE variant member, not a change to
  StratifiedBitset** (which stays byte-pinned, as vEBTree does), so StratifiedBitset, the variant and vEBTree
  are compared side by side; started only after G3 has timed the shapes it targets. Never inside 0.5.0. Gates:
  the count test shows the read drop; a must-fail control leaves the header stale after deleting the min.
- **vEB leaf-summary variant (candidate, maintainer 2026-11-03; name open).** vEBTree ships as built (C-7: no per-leaf
  summary word). The summary-word design becomes a SEPARATE member, so vEBTree, the variant and StratifiedBitset
  stay side by side and every difference is measured, not argued. Expected (not modelled): a leaf visit capped near
  2 - 3 reads instead of up to 8, at 1.094 - 1.105x StratifiedBitset space at w >= 12 (RESEARCH.md 14.5 / 14.8).
  Its own class in LogLogN.js, copied from vEBTree by design parity (the vEBTree region stays byte-pinned); its own
  cost model, count gate, torture lanes and the 14.8 sweep re-run on three columns. After 0.5.0; not scheduled.
  Related, feature-on-request only: `clearRange` / `addRange` (no allocation, no path stack needed).

**Amendments (2026-11-04, the first full draft; RESEARCH.md 12.11 / 12.12):**
- **A full draft exists and is reviewed** (maintainer-written). The research copy is in `.handoff/research/roaring/`: the original, the fixed copy and a differential fuzz.
  - Two bugs are fixed there: the bitmap -> array demotion count, and the bitmap x bitmap summary.
  - Five improvements are applied there too.
  - Nothing is in LogLogN.js.
- **The draft settles four decisions by construction.** They remain the maintainer's calls, and R0 measures each against its alternative:
  - D-R1 (b): a direct chunk table, 458,752 B of metadata at 2^32 with the set empty (2,774,060 B total `byteLength` with the default pools);
  - D-R2: yes;
  - D-R3: fixed pools with no growth;
  - D-R4: runs in R1, plus `runOptimize`.
- **Bounds measured (R0, 2026-11-04; RESEARCH.md 12.13).**
  - full array 14 reads (13 probes + 1 confirm), predecessor 15; small array 8, predecessor 9;
  - runs 25 halfword reads (each probe reads 2), predecessor 27 -- not 13;
  - bitmap successor / predecessor <= 6 words, has 1, after hoisting a double summary read (the draft read 7);
    top next-chunk <= 7 words; min / max 4 top reads (+1 header read with per-chunk min / max).
- **Candidate changes for R0** to prototype and measure (12.12 ranking):
  - (1) run containers of <= 32 runs in the 128 B small pool, plus a full-chunk form;
  - (2) a singleton kind (the low 16 bits in `_slot`, 0 B of pool) and smaller small-array size classes;
  - (3) the two-level 11 / 11 paged chunk table;
  - (4) per-chunk [min, max] headers (the S-H1 trade);
  - (5) promote / demote hysteresis (demote near 32 keys);
  - (6) the bitmap summary built while the keys are set.
- **Inputs for R2:**
  - a rank count per 1,024 bits;
  - in-word select by lookup table (RESEARCH.md 14.7);
  - the cross-chunk prefix as a Fenwick tree (a tax on every add) or a cold `buildRank()` (freezes the set): maintainer call;
  - writing set ops with lazy cardinality (a dirty bitset beside `_card`).
  - Outside research, fact-checked 2026-11-07 (`.handoff/research/roaring-r2/INTAKE-2026-11-07.md`): no
    32-bit core caches a cross-container prefix (Java FastRankRoaringBitmap caches one, invalidated by a flag
    on every write; Roaring64NavigableMap keeps a dirty watermark); run cardinality is cached nowhere upstream
    (ours caches it in `_card`); in-word select upstream is popcount halving + <= 7 lowest-bit clears, no PDEP.
    Two further options for the cross-chunk prefix: the dirty watermark, and a count pyramid shaped like
    `_top` (+2 increments per write, bounded reads). lite-pick needs only the in-chunk part (cap <= 2^16 is one
    chunk). The sheet was handshaken 2026-12-30: uncached `rank` / `select` are built (unreleased, for 0.8.0) and `buildRank()` waits for a named consumer (LEDGER #85).
- **Input for R3 / R4:** a private snapshot is a copy of the six typed arrays. The portable format stays R3.
- **Open:**
  - the version slot and the ADR number: ruled at R0 (0.6.0; decisions/0010).

**R0 -- research + measurement, before Demo (maintainer, 2026-11-04).** One or more sessions. Work only in research copies under `.handoff/research/roaring/`: no LogLogN.js edit, no planner. Every measured number goes to RESEARCH.md section 12 with provenance (date, host, load, Node, run count). Timings go through `quiet-lock` and are REPORTED.
1. **Count gate prototype** (the VebCount Proxy technique) on the fixed draft: exact worst reads per op and container kind. It replaces every EXPECTED bound above.
2. **Space tables** (`byteLength`):
   - layouts: direct vs paged chunk table, each with and without the singleton / small-run kinds;
   - sizes: n = 0 / 1e3 / 1e6, sparse / clustered / dense keys, at U = 2^20 and 2^32;
   - beside StratifiedBitset, the PagedBitset sketch, lite-o1 BitSet (U <= 2^25) and YFastTrie.
3. **Allocation:** 0 B/op on a warm pool for every op and for the conversion lane, using the torture method (lite-gc-profiler + lite-leak). Include the must-fail controls listed under Gates below.
4. **Bytecode sizes** of the hot bodies, with the LiteUtils inlining / bytecode budget scripts (copied, never imported). *(Superseded 2026-11-16/17: `@zakkster/lite-utils` is a devDependency since unit L0; the copy was retired.)*
5. **REPORTED timings** on the RESEARCH.md 14.8 shapes: the RoaringSet variants vs StratifiedBitset, vEBTree, YFastTrie and lite-o1 BitSet, interleaved A/B.
6. **Each candidate change** above as its own variant copy, fuzzed with `roaring-fuzz.mjs` (targeted cases kept) and measured on 1-5.

Output: the best-version draft, plus a decision sheet for the maintainer handshake. The sheet covers D-R1..D-R5, the candidate list, the R2 rank strategy, and the version slot and ADR. Only then the planner.

**R0 outcome (maintainer handshake, 2026-11-04; RESEARCH.md 12.13; rows in `.handoff/research/roaring/DECISIONS.md`).**
- D-R1: a paged chunk table (pageBits 8) at large U, the direct table at small U, chosen at construction
  (default amended by PROPOSAL Q-1: direct unless maxPages is sized below the page count).
- D-R2: keep the bitmap summary. D-R3: fixed pools in R1; size classes (8 / 16 / 64) in R2.
- D-R4: runs, `runOptimize`, small runs (<= 32 runs in a 128 B slot) and a FULL kind in R1. D-R5: PagedBitset stays
  an oracle / baseline only.
- Adopted: a SINGLE kind, per-chunk [min, max] headers (no has early reject), promote / demote hysteresis
  (32 / 2048), the bitmap summary built while setting.
- Keys >= 2^31 box on return: documented in R1 (as vEBTree CV7); a signed / `successorInto` API in R2.
- Delete from a FULL chunk falls back to a large slot, as add does. Ingestion: `addRange` building runs directly + a
  documented `runOptimize` cadence. R2 rank: a cold `buildRank()` (AMENDED 2026-12-30: uncached rank / select ship first,
  `buildRank()` waits for a named consumer; LEDGER #85). The planner shrinks successor / predecessor
  (both over the 460 B single-inline limit).
- Version slot 0.6.0; ADR `decisions/0010-roaringset.md`.
- PROPOSAL pass RULED (2026-11-04; `.handoff/archive/0.6.0/PROPOSAL-roaringset.md`): Q-1 the layout is paged iff its metadata is
  smaller than the direct table at the given maxPages / pageBits; maxPages defaults to all pages, so the default
  set is direct at every U (amends D-R1: paged at 2^32 when maxPages <= 254, pb8). Q-2 one class `RoaringSet` with
  a readonly `paged`. Q-3 `addRange(lo, hi)` half-open, fail-closed (precount, RangeError before any write).
  Q-4 positional (universe, maxSmall = 1024, maxLarge = 256, maxPages = all, pageBits = 8), universe required in
  [1, 2^32], no KNOBS. Q-5 R1 has no iterator / rank / select; `dump()` ships; R2: buildRank + rank / select,
  successorInto, vb2 size classes, deleteRange, forEach. (AMENDED 2026-12-30: forEach BUILT, unreleased, for 0.8.0)
- Planners done (2026-11-04): 7 group plans and one SPEC (`.handoff/archive/0.6.0/SPEC-roaringset.md`, CURRENT C-1..C-20).
  `_q` is dropped, so every byteLength is 24 B lower than the drafts' (2^32 default 3,036,180 B). runOptimize lands
  with the engine core; the paged hooks land with it too, so paging leaves the hot bodies byte-identical. Timing is
  REPORTED by a new `npm run witness:roar` (outside verify). Rulings: TurboFan / non-inlined lanes REPORTED only;
  no addRange count rows in R1; README timing only from this cycle's run; paged timing at w 32 only; addRange
  "allocates nothing for bounds < 2^30".
- G1 engine core done (2026-11-04): `RoaringSet` (direct layout) appended to LogLogN.js with runOptimize and the
  paging hooks; d.ts surface + ADR 0010 landed first. Gated by RoaringSet.test.js (pool-exhaustion snapshots,
  constructor texts, byteLength), RoaringFuzz (per-scenario budget, every kind >= 120 hits) and RoaringVectors
  (transcripts cut from the R0 draft). has 452 B bytecode (limit 460).
- G1 mutant suite done (2026-11-04): RoaringMutants, 47 fuzz rows + 6 contract rows, 49 / 53 killed, 4 reasoned
  equivalents, every anchor count 1, a non-parsing mutant fails as ABORT. G2 paging is written and reviewed clean
  in its code; it resumes after one doc-truth ruling (SPEC C-23).
- G2 paging done (2026-11-04): the paged chunk table (a directory plus pooled 2^pageBits-row pages, chosen once by
  the strict C-5 rule; default direct at every U) landed with the hot bodies byte-identical to G1; gated by
  RoaringPagedSpace, RoaringDirectParity, RoaringPagedFuzz (page floors at the default budget, kind floors under
  LOGLOGN_ROARING_FUZZ=full) and RoaringPagedMutants (26 / 26 killed). The RoaringSet torture worker (38 lanes)
  landed beside it.
- G3 set ops landed (2026-11-05): intersects / intersectionSize / unionSize / differenceSize, each set reading its
  own row (direct x paged and differing pageBits), cold, insertions only (hot bytecode unchanged); torture now runs
  the 38 R lanes with 11 must-fail controls + retention on both layouts.
- G3 addRange landed (2026-11-05): `addRange(lo, hi)` -- bad bounds throw before any read, a read-only precount
  proves every pool and metadata-page need, then the write pass writes each touched chunk's final container
  (whole chunks -> FULL); all-or-nothing on exhaustion; cold, hot bytecode unchanged. Set-op and addRange tests
  count built layouts (maintainer ruling D-2).
- G3 closed and G5-B3 / G6-B6c landed (2026-11-05): the 4 set-op mutants are back (RoaringMutants 57 rows, 53
  killed, 4 reasoned equivalents); torture runs every RoaringSet lane on both layouts (76 lanes, 13 jobs) plus a
  paged page-churn lane whose GC gate is major-0 only (pause REPORTED); README / llms RoaringSet sections are
  gated by DocSync from the engine (D-1).
- Audit fix and G5-B4 (2026-11-05): addRange now ends every touched chunk in the kind runOptimize() would choose at
  the post-call pool state (audit F1, engine post-pass; RoaringRange fixpoint gate). Torture gains the set-op,
  mixed-pair and addRange lanes (93 lanes, 18 jobs, 19 controls; timed verdict pending a quiet window). G4-B1 count
  ledger and G7-B1 witness:roar are parked with their fixes ruled. Next: those two, then the G4 shrink, then Demo.
- Burst 5 (2026-11-05): the torture kill timer gets headroom (120 s -> 410 s); the G4-B1 count ledger (46 rows x 2
  layouts, exact against the R0 drafts, a fail-closed Meter) and the G7 witness:roar harness with its gate test
  (A16 sizing floor + parked-chunk census) landed after their literal fix rounds. Next: the G4 shrink (planned,
  ready), then the G4 bytecode pins, the G7 REPORTED run and the G6 docs.
- Burst 6 (2026-11-05): the G4 shrink landed (successor / predecessor and the bitmap search helpers lose their dead
  miss exits: successor 647 -> 610 B, predecessor 785 -> 727 B of bytecode, count ledger unmoved), with a bytecode
  gate pinning all 9 RoaringSet hot names and white-box header / summary checks on the addRange streams; the
  program SPEC was re-consolidated. G4 is complete. Next: the G7 REPORTED timing run in a quiet window, then the G6
  docs, then the 0.6.0 release.
- Burst 7 (2026-11-06): the G7 REPORTED witness:roar run landed in a QUIET window (1 run, exit 0, 144 of 147 cells
  conclusive; vs StratifiedBitset, direct RoaringSet has x6.06, add x8.35, delete x8.17, successor x1.95, predecessor
  x1.46, min x0.64, max x0.62) after a harness fix that gives the x2 control its own StratifiedBitset; the G6 docs
  landed (README deep dive + roster + zero-GC rows, llms.txt, GUIDE, CHANGELOG, d.ts, ADR 0010). All RoaringSet groups
  are done. Next: the pre-release audit, then the 0.6.0 release.
- Audit fix burst (2026-11-06): the pre-release audit's 6 findings are fixed. runOptimize() turns a bitmap of
  <= 4,096 keys with fewer keys than twice its runs into an array, else runs at <= 2,047 runs, and a second call
  changes no chunk (addRange mirrors it); torture's JIT box controls (vEBTree CV7, the 8 RoaringSet hi.*) report
  INCONCLUSIVE, exit 2, at an unchecked tier instead of FAIL (CR-box and CV9 keep FAIL); README / llms / d.ts /
  CHANGELOG / ADR 0010 corrected (bitmap range, addRange first-chunk exception, runOptimize rules). Next: 0.6.0.
- Release burst (2026-11-06): 0.6.0 prepared. Release verify exit 0 (npm test 1168, 1167 pass, 1 skipped; torture R
  93/93, controls 19/19; test:perf 72/72; host PRELIMINARY, 1 run); revert-checked against the 0.5.0 engine and the
  pre-audit builds. Next: the Demo.

**Gates (in addition to section 5):**
- torture 0 B/op on `add` / `delete` / `has` / `successor` in a warmed pool. A conversion lane
  (array <-> bitmap <-> run, back and forth across 4,096) must also run at 0 B/op once warm.
- must-fail controls: a summary left stale after a bulk op; a `has()` that ignores the type
  code; an allocating conversion.
- a differential fuzz against `Set<number>` + a sorted array over the full 32-bit range,
  including 0, 2^16 - 1, 2^16, 2^32 - 1 and every crossover cardinality.
- witness: successor probe COUNTS (deterministic) on gappy inputs, never timing alone. This is
  the lite-o1 1.11.2 lesson: a sampled scan is not O(1).
- `add` / `delete` on an array container shift up to 4,096 entries, so they print a
  max-single-op line. They are bounded but spiky, and never labelled O(1).

**Not this:** 64-bit Roaring (an ART over the high 48 bits) is out of scope until SegmentedU
settles the 32-bit ceiling. JS numbers are exact to 2^53, so a JS "64-bit" form is 53-bit
(2^37 chunks). It needs the paged chunk table first (RESEARCH.md 12.12 item 6). A 64-bit
FastBit in this suite uses two Uint32 lanes, never BigInt / BigUint64Array on a hot path. A lite-o1 member: the roster is closed. A RUNTIME dependency on lite-o1 or
lite-fastbit32 (amended 2026-10-22: devDependencies for oracles / foils / harness pieces, or an
OPTIONAL caller-injected peer, are allowed and encouraged; the main file never imports one).

## LiteBisect adoption lead (note added 2026-11-12 from the LiteBisect orchestrator, corrected the same day; a LEAD, not a plan)

`@zakkster/lite-bisect` (../LiteBisect) ships per-type sorted-array search kernels for Float64Array,
Float32Array, Uint32Array, Uint16Array and Int32Array, each called as `(a, lo, hi, x)` on a half-open sub-range:
lowerBound / upperBound in a branchless and a branchy form, lowerBoundHint (gallops from the previous
answer; coherent query streams only), segment (upper - 1), nearest (tie -> lower index), and cold
assertRange / assertSorted. Status: 1.0.0 NOT released yet (its P3: the STATISTICAL A/B and a week of
green nightly CI come first). Inventory and plan: ../LiteBisect/ROADMAP.md sections 2 and 8 (P2 adoption).
Expected payoff here is low: most of the value flows the other way (LiteBisect's inherited evidence, its
LEDGER I1-I8, comes from this package's RESEARCH 16-18).

Sites here (LiteBisect inventory 2026-11-10; line numbers re-checked 2026-11-12 at LogLogN.js 013f97a9, i.e.
BEFORE Batch B: its B2 moves the k = 2 searches in has / add / delete / successor / predecessor onto a new
`_lbArr` LUT window, leaving `_lb16` in `_rangeScanN` / `_rangeScanR` and `_chunkHasLo`; re-check after Batch B):
- YFastTrie._lb (LogLogN.js:1133): lower bound on Uint32Array buckets; FEEDS copyWithin. Fit:
  lowerBoundBranchyU32 (shared code, no expected speed change).
- _lb16 (LogLogN.js:2421): Uint16Array; FEEDS copyWithin; branchless since 2026-11-08 (RESEARCH 17).
  NOT a candidate: lowerBoundBranchlessU16 is a different body (103 B, a `0 - (cmp | 0)` mask, a half-open
  range with an empty-range check) from ours (91 B sign-shift over base + len). 103 B breaks the
  `_lb16 <= 94` gate and would bring back the has-in-caller boxing of LEDGER #52 (LiteBisect LEDGER I2 says
  the same).
- _lbRun (LogLogN.js:2432; callers 2599 / 2774 / 2817 / 3251 / 3310): compound key (start + len over
  runs). No fit (LiteBisect R-6).
- intersect gallop + exact (inventory lines 3628 / 3635, not re-checked): RESEARCH 17.5 left it branchy.
  lowerBoundHint is a gallop with a different contract; not a candidate unless measured.
  Note 2026-12-31: `_intersectArrayArray` now hands close sizes to `_mergeArrayArray` (RESEARCH 30); the
  gallop's own search is unchanged.

Rules if this is ever picked up:
- Adoption is this package's own reviewed change, with its own A/B that times the consumer, not the
  search alone (LiteBisect LEDGER law 1). Start only after lite-bisect 1.0 is on npm.
- Suite law: zero runtime deps. Using lite-bisect at runtime needs a maintainer decision first
  (peerDependency, or a copied kernel pinned by sha); ask before adding it.
- A site whose result feeds a write (splice / copyWithin) stays branchy unless measured. `_lb16` is the
  measured exception: its add + delete cost (1.09-1.22x, RESEARCH 18, LEDGER #53) was ACCEPTED by the
  maintainer on 2026-11-10, and Batch B's mode b A/B measures a branchy write path as a REPORTED third
  column B' (PLAN addendum B-A1, Q-W1 ruled 2026-11-11); adopting B' would be a separate PROPOSAL.
- Cross-CPU (REPORTED): LiteBisect LEDGER C11 (hosted run 2026-11-12, F64 kernels, not this package's code)
  reads the feeds-write slowdown in the same direction on x86 (AMD EPYC: 1.196 / 1.249 at n = 16 / 128) and
  an Apple M1 VM (1.617 / 1.433), vs 1.489 / 1.482 on the M4 Pro; read-only branchless stays FASTER
  (0.326..0.431 on x86). One run per OS.
- LiteBisect's speed evidence covers n <= 65,536 Float64 (powers of two); larger arrays are unmeasured.

---

## Knuth TAOCP 4A intake: LEAD KN1 (note added 2026-12-14 from the lite-fastbit32 orchestrator; DONE 2026-12-27)

RESEARCH.md section 24. StratifiedBitset, vEBTree and the array-container search: nothing to add.

- **KN1 (done 2026-12-27, released in 0.7.2; engine, cold path): `RoaringSet.runOptimize()` bitmap -> runs by run edges** instead of testing 32
  bits per partly filled word (the old loop). At most 4,094 steps per container (one per run edge,
  at <= 2,047 runs), against 32 tests per partly filled word (up to 65,536 per container). Same output, no API change.
  Gates and traps are in RESEARCH 24. Sequencing: the Box-free guard unit (same main file) landed
  (ba77fd9); KN1 came after the patch release 0.7.1 (maintainer, 2026-12-25). The kill rule is in RESEARCH 24.
  Outcome: same output; unoptimized code still boxes in the run-count loop (unchanged). Timing result:
  the kill rule is met, no loss at 10 runs and 2.90x faster at 1,000 (REPORTED, provenance in RESEARCH 24).
  The KN1 figures were taken on build sha256 f3f99e7d... (a working-tree build, not on `main`), whose
  `runOptimize` code is identical to that of 1694a39 / c465eb08.

---

## Carry-save popcount: LEAD CS1 (note added 2026-12-30 from the lite-fastbit32 orchestrator; a LEAD, not a plan)

RESEARCH.md section 28. Harley-Seal adds 8 words with carry-save adders and pays one SWAR popcount per group. Measured in sibling probes; in this package only the bitmap x bitmap half (2026-12-31, RESEARCH 30).

- **CS1 (engine candidate, cold paths, no API change): `RoaringSet.rank` on a bitmap chunk** (`_rankIn`). It counts up to 2,047 consecutive words one at a
  time, a loop like the ones that read 1.7x to 2.0x from 256 words up in the sibling probes (REPORTED, one host). The gain here is EXPECTED, not
  measured. Whether short prefixes need the plain loop is open. No stored counts, so `add` / `delete` do not change (unlike the live counts of
  RESEARCH 27, a WALL).
- **Second site BUILT (2026-12-31, unreleased, for 0.8.0; RESEARCH 30): `_intersectBitmapBitmap`,** directly only for a group of 32 words that are non-empty in both containers (`(sumA & sumB) === -1`). With random
  keys that is about half the groups at 13% density and almost all at 20%; practically none at 6% or below (arithmetic).
- `_rangeScanN` has the same consecutive loop as `rank`; the run-start counts in `runOptimize` and `_rangeScanR` always visit all 2,048 words. `_selBmp` does
  not fit directly.
- The `rank` half stays a lead. First step: an untracked probe with the kill rules of RESEARCH 28.4 (the `rank` rule was ruled 2026-12-30), no source
  edit. That probe is not approved, and the `rank` half is not in 0.8.0 unless the maintainer rules it.
- **Reopens with:** the maintainer's word, or a consumer that ranks bitmaps or compares dense sets often.

MIT (c) Zahary Shinikchiev
