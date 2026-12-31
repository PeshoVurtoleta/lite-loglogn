# 0010 -- RoaringSet: a compressed ordered set over a fixed universe, fixed pools, direct or paged

- Status: ACCEPTED (2026-11-04; ships in 0.6.0, version slot ruled P-6)
- Severity: S1 (the fifth member and the compressed-set reference; it fixes the container kinds, the
  pool contract and the layout rule every later RoaringSet gate measures)
- Date: 2026-11-04
- Session: RoaringSet (0.6.0), unit G6 (docs), batch B6b
- Source: `.handoff/SPEC-roaringset.md`, section CURRENT (C-1 .. C-21) and addendum A1;
  `.handoff/PROPOSAL-roaringset.md` (sections 1 - 6, rulings Q-1 .. Q-5); the R0 decision table
  (`.handoff/research/roaring/DECISIONS.md`, 17 rows D-R1 .. V-f, all RULED at the 2026-11-04
  handshake); background RESEARCH.md section 12.13; `.handoff/PLAN-roaringset-G6.md` TASK 3

## Context

A sorted set of 32-bit keys is either a flat bitmap (O(U) space, StratifiedBitset), a trie over
hashes (XFastTrie, YFastTrie) or a fixed tree (vEBTree). None of them compresses the data it
holds: a million clustered keys cost the same as a million scattered ones, and a dense range
costs the same as an empty universe. Roaring bitmaps are the standard answer: split the key
space into 2^16-key chunks and hold each chunk in the smallest container that fits. The usual
implementations allocate a container object per chunk and grow arrays on demand, which this
package forbids on any hot path (zero allocation, bytes in a hot body).

The requirement, in four parts:

- ordered ops (`has`, `add`, `delete`, `successor`, `predecessor`, `min`, `max`) over a FIXED
  universe [0, U), 1 <= U <= 2^32;
- 0 B/op on the hot path for keys < 2^30, with the box above that stated, not hidden;
- space that follows the DATA (singletons, runs and full chunks cost little), with every pool
  preallocated and never grown, so the byte cost is known at construction;
- every failure closed: pool exhaustion throws BEFORE any write and the set is unchanged.

This ADR records the shipped shape: the container kinds, the pool and layout rules, and what the
17 ruled research decisions and the 5 proposal rulings fixed. The R0 drafts (`RoaringDraft.best.mjs`
sha256/8 fd261191, the direct layout; `RoaringDraft.best-paged.mjs` 8a1b4667, the paged layout)
are research copies; the shipped class is appended to `LogLogN.js` under the banner
`// --- RoaringSet (0.6.0) ---` and must be proven against them (see Proof obligations).

## Expected loss row (published up front)

RoaringSet is EXPECTED TO LOSE ON TIME to StratifiedBitset on `has`, `add` and `delete`, and to
WIN only on `min` and `max`. `successor` / `predecessor` also sit above 1 x SB in the table
below. It trades time for space that follows the data.

R0 U6, ratio of median time against StratifiedBitset (x SB; lower is faster), 7 ops, best (the
direct draft fd261191) against best-paged (pageBits 8, 8a1b4667). REPORTED, not a gate:

    op (conclusive cells)   best    best-paged pb8
    has (14)                5.86    4.52
    add (15)                8.73    8.94
    delete (15)             8.40    8.69
    successor (13)          1.84    2.07
    predecessor (14)        1.73    2.11
    min (15)                0.53    0.65
    max (11)                0.50    0.63

- Provenance: 1 run, 2026-11-04 06:38Z, `quiet-lock run --strict`, QUIET (load1 1.54 -> 1.24
  against a baseline of 2.21), Apple M4 Pro (12 cores), Node v26.8.2 / V8 14.6.202.34-node.28,
  K 15 interleaved rounds, 105 cells of which 8 INCONCLUSIVE are excluded, keys < 2^30
  (`u6-best.log`, `u6-best-digest.md`). Worded as a measurement of the R0 DRAFTS, not of the
  shipped build.
- Loses: `has` 4.5 - 5.9 x, `add` 8.7 - 8.9 x and `delete` 8.4 - 8.7 x the time of StratifiedBitset.
  Wins: `min` / `max` at 0.50 - 0.65 x. `successor` / `predecessor` sit at 1.73 - 2.11 x in
  these runs: slower than StratifiedBitset, not a win.
- Paged against direct: +0.12 .. +0.38 x SB on six of the seven ops; `has` is faster paged in
  this run (5.86 -> 4.52), cause unmeasured.
- The shipped build's own timing comes only from this cycle's `npm run witness:roar` run, after
  the final gate run, with provenance (C-16). Until then docs carry no RoaringSet timing and
  point to RESEARCH.md 12.13.
- Per-op read counts quoted in this record are the R0 drafts' (DETERMINISTIC on the drafts); the
  shipped counts are gated exactly by `test/RoaringCount.test.js` (lands with G4).

What the member is for: compressed storage with ordered queries. The space follows the data
(SINGLE 0 B, FULL 0 B, runs for clusters), the pools are fixed so the cost is a constructor
argument, and `min` / `max` are answered from per-chunk headers. It is not the fastest `has`
(that is StratifiedBitset) and not the hash-free worst-case reference (that is vEBTree).

## Decision

One `export class RoaringSet`, appended after vEBTree in `LogLogN.js`. Chunk c = key >>> 16
holds the keys in [c * 65536, c * 65536 + 65535]. Every decision below is quoted as ruled at the
2026-11-04 handshake (every ruling was the recommended option) unless an amendment is named.

**Layout and space (D-R1, amended by Q-1; C-3, C-5, C-19).**

- D-R1: the chunk table is either DIRECT (one row per chunk, always allocated) or PAGED (a
  directory plus pooled 2^pageBits-row pages; page 0 is a shared zero page), chosen ONCE at
  construction. Paged fields are `_kind`, `_slot`, `_card`, `_runs`, `_cMin`, `_cMax`: 11 B per row.
  Ruled: paged at large U (2^32), direct at small U, with the planner fixing the crossover.
- Q-1 AMENDS D-R1. The crossover is a BYTES rule, one line (C-5): the set is paged only when the
  paged metadata is STRICTLY smaller than 11 x C (C = ceil(U / 65536) chunks):

      11 * (maxPages + 1) * 2^pageBits + 2 * ceil(C / 2^pageBits) + 4 * maxPages + 2  <  11 * C

  `maxPages` defaults to ALL pages, so the DEFAULT constructor is direct at every U: with every
  page present, paged costs more bytes and +1 .. +4 reads. "Paged at 2^32" therefore holds only
  when the caller sizes `maxPages`: at 2^32 and pageBits 8 the set is paged iff `maxPages <= 254`
  (of 256). The strict `<` is gated by a TIE row (C-13). The `paged` getter reports the choice.
- Q-2: one exported class; the constructor picks the layout (a row map `_mi(c)`: identity for
  direct, one directory read for paged). A direct set allocates zero-length `_dir` / `_pLive` /
  `_pFree` in the same property order, so there is one hidden class (C-5).
- C-3: the `_q` instrumentation counters of the drafts are DROPPED. Shipped
  `byteLength` (direct) = 8,460 + 11 C + 130 maxSmall + 8,456 (maxLarge + 1) + 2 maxLarge;
  paged replaces 11 C by 11 (maxPages + 1) 2^pageBits + 2 ceil(C / 2^pageBits) + 4 maxPages + 2.
  Every byteLength figure in the R0 and PROPOSAL files is 24 B HIGHER than the shipped values.
  Examples at U = 2^32, shipped values: default pools (direct) 3,036,180; `(0, 1)` direct
  746,270; `(0, 1, maxPages 1)` paged 31,524; `(0, 1, maxPages 254)` paged 744,984. At the
  crossover edge: 2^25 with `(0, 1, 1)` is DIRECT at 31,006 (the paged metadata 5,642 B is not
  below the direct 5,632 B); 2^26 with `(0, 1, 1)` is paged at 31,020.
- C-19: PROPOSAL 2.4 column 3 ("paged, all pages") cannot occur under the strict rule and is
  NEVER QUOTED here or in any doc. Paging pays only below the page count.
- R0 evidence behind the ruling (DETERMINISTIC, from the drafts, so 24 B higher than shipped; the
  differences between layouts are unaffected): at 2^32, empty floor 746,294 (direct) against
  31,548 (paged, minimal pools, maxPages 1); 1e6 dense 1,000,034 against 285,288; 1e3 clustered
  after `runOptimize` 746,814 against 40,528. Uniform sparse keys touch every page and gain
  nothing: 1e3 sparse 747,724 against 729,518; 1e6 sparse 9,265,844 against 9,270,198. At 2^20 the
  paged empty floor is +5,464 B over direct. Paging costs +1 read on 175 of 211 changed rows, +2
  on 21, +3 on 8, +4 on 6, and -1 on 1; a page free moves 768 words.

**Container kinds (D-R2, D-R4, V-a, V-b1, V-d, V-e, V-f).** Each chunk is held in the kind
its key count selects (`add` never re-encodes; `runOptimize` applies fixed rules (audit O-2), and a
large-slot array may stay where small runs would fit, P-3): SINGLE (1 key, 0 B pool), small array (2 .. 64 keys, a 128 B small slot), array
(up to 4,096 keys, an 8 KB large slot), bitmap (8 KB plus a 66-word summary), runs (a large
slot), small runs (<= 32 runs, a 128 B small slot) and FULL (all 65,536 keys, 0 B). The
`dump()` kind names are single, small, array, bitmap, runs, smallRuns, full.

- D-R2 (ruled: keep the summary). The 66-word bitmap summary stays. `successor` / `predecessor`
  inside a bitmap read at most 6 words; without a summary a scan is up to 2,048 words
  (EXPECTED, computed from 65,536 / 32, not measured). Cost: 66 moves on every array -> bitmap
  conversion.
- D-R3 (ruled: fixed pools, no growth). Small pool, large pool and one spare slab; every
  conversion builds aside and swaps handles. vb2 size classes (8 / 16 / 64 in one small-data
  array) are an R2 planner task: they cut 1e6 sparse from 9,003,700 to 4,939,286 B but
  `_promoteSmall` grows to 485 B, over the 460 B single-inline limit.
- D-R4 (ruled: runs ship in R1). Runs, `runOptimize`, small runs (kind 5) and FULL (kind 6) ship.
  1e6 clustered keys at 2^32: 32,862,360 B before `runOptimize`, 1,241,074 B after.
- D-R5 (ruled: oracle / baseline only). PagedBitset is a test and benchmark foil, not a shipped
  tier (17,318,716 B empty at 2^32 against 31,548 B (draft value)).
- V-a (adopt). Small runs (kind 5, <= 32 runs in a 128 B slot) and FULL (kind 6, 0 B): a
  full-65536 `has` drops 3 -> 1 reads and `delete` 4 -> 3. Cost: the 32 / 33-run edge converts
  (runs-32 add 22 -> 103 reads).
- V-b1 (adopt). SINGLE (kind 7): the low 16 bits live in `_slot`, 0 B pool. Singleton `has`
  5 -> 2 reads.
- V-d (adopt, WITHOUT the `has` early reject). Per-chunk `_cMin` / `_cMax` headers: `min` /
  `max` cost 5 reads on every shape. The early reject would have cost +2 `has` reads and is
  not shipped. In the paged layout the two header fields are 4 of the 11 B per row.
- V-e (adopt). Hysteresis, module constants DEMOTE_SMALL 32 and DEMOTE_BITMAP 2048 (not knobs):
  a small array moves to a large slot at its 65th key and returns at <= 32 keys when a small
  slot is free; an array promotes to a bitmap at its 4,097th key and a bitmap demotes when a
  delete leaves 2,048. The 64 / 65 thrash drops from 10,000 to 1 conversion per 10,000 ops.
- V-f (adopt). The bitmap summary is built while setting (one write per slab word): the 4,097th
  add drops from 10,322 to 4,115 reads and a run spill from 8,291 to 6,179.
- A three-level top pyramid over the chunks (2,115 words) answers next / previous live chunk.

**Policy (P-1 .. P-7, Q-2 .. Q-5).**

- P-1 (ruled: document the box, as vEBTree CV7). Keys >= 2^31 box; see the Boxing note. A
  signed or `successorInto(key, out)` result API is an R2 task. Capping U at 2^31 was refused.
- P-2 (ruled). Deleting from a FULL chunk when the small pool is empty falls back to a large
  slot, as `add` does; it throws only when both pools are empty, before any write. So `delete`
  can throw on a present key (pool exhaustion), with the set unchanged.
- P-3 (ruled) + Q-3. `addRange(lo, hi)` over the half-open [lo, hi), 0 <= lo <= hi <= U, builds
  runs directly; `lo === hi` is a no-op; same set as the add loop; each touched chunk ends in
  the kind `runOptimize` would choose at the post-call pool state; it precounts slots and pages
  and throws RangeError before any write; a bad bound throws with nothing touched (C-8). The
  `runOptimize` cadence is documented, not automatic (no hot-path tax on `add`).
  Two consequences of the write-order precount, both documented in the d.ts: under pool pressure
  `addRange` can succeed where the equivalent `add` loop would throw part-way, and a range can throw
  where its final state would fit. Also (the same family as the `runOptimize` kind-2 keep rule):
  with the small pool empty when the first partial chunk cF is decided, and the last partial chunk
  returning a small slot afterwards, cF can end as a large-slot array with n <= 64 keys (n < 2r);
  `runOptimize` keeps such an array (2r >= n), so the end-state fixpoint holds as written, at 8 KB
  where small runs would take 128 B.
- P-4 (ruled). R2 rank is a cold `buildRank()` that freezes the set (no tax on `add` /
  `delete`); not in R1.
- P-5 (ruled). A shrink of `successor` / `predecessor` (dead -1 exits first) is a planned task: the
  in-chunk guards become unconditional and the dead -1 exits of `_bmpNextGEQ` / `_bmpPrevLEQ` go
  (C-9, lands with G4). R0 draft sizes (before the shrink): `successor` 621, `predecessor` 759,
  `add` 946, `delete` 960 B direct (paged draft: `successor` 647, `predecessor` 785), all over the
  460 B limit; `has` 439 and `min` / `max` 45 are within. The shipped bytecode figures are the G4
  pins, not these. G4 (V8 14.6, Node v26.8.2, 2026-11-05): has 452, add 838, delete 899,
  successor 610, predecessor 727, min / max 56 B; `_bmpNextGEQ` 363, `_bmpPrevLEQ` 332 B
  (`test/RoaringBytecode.test.js`); the shipped class has one body for both layouts (647 / 785 B
  before the shrink).
- P-6 / P-7 (ruled). Version slot 0.6.0; this record is `decisions/0010-roaringset.md`.
- Q-4 (ruled). Positional constructor `(universe, maxSmall = 1024, maxLarge = 256, maxPages = all,
  pageBits = 8)`; universe REQUIRED in [1, 2^32]; maxSmall [0, 65535]; maxLarge [1, 65534];
  pageBits [1, 15]; maxPages [1, ceil(C / 2^pageBits)]. No `KNOBS` export (C-4). A bad knob
  throws RangeError; pool exhaustion throws `pool exhausted (capacity N)`; page exhaustion
  throws `metadata page pool exhausted`.
- Q-5 (ruled). R1 has no iterator, `forEach`, rank or select; iteration is the documented
  `min()` / `successor()` loop. `dump()` ships (cold, allocating; kind NAMES, not ids).
- Set ops (C-6): `intersects`, `intersectionSize`, `unionSize`, `differenceSize` count, never
  materialize; `other` must be a RoaringSet of the same universe, either layout, any pageBits
  (a direct x paged pair gets its own fuzz row).
- Semantics: `successor` / `predecessor` are STRICT; -0 aliases key 0; a bad key touches nothing
  (`has` / `delete` -> false, `successor` / `predecessor` -> undefined, `add` -> RangeError).

## Boxing note

The siblings' caveat applies. The hot methods are 0 B/op on keys < 2^30. A returned key >= 2^31
boxes a HeapNumber on Node when the returning call is not inlined (>= 2^30 on Chrome / Electron,
pointer-compressed); P-1 documents it, as vEBTree CV7 does.

- Measured on keys in [2^31, 2^32), identical on the direct and paged drafts (`r3-u4-best.log`,
  `r3-u4-bestp.log`): `has` 0 B/op; `successor` ~32, `predecessor` ~32, `min` ~16, `max` ~16 B/op;
  a non-inlined caller also boxes the ARGUMENT (the non-inlined `has` lane, ~16 B/op). Every
  core lane (42 of 42) reads 0 B/op on both drafts. The ~32 / ~16 figures are REPORTED
  (control lanes that fail by design, run-to-run jitter), not gated values; the gate is a
  torture CONTROL that must read > 0 on the high-key lanes.
- The `ni.*` lanes and the per-lane TurboFan check stay REPORTED from those R0 logs (C-11);
  torture gates only the `hi.*` controls and prints `tf=UNCHECKED`.
- Set-op counts >= 2^31 on Node (>= 2^30 pointer-compressed) may box up to one HeapNumber per
  chunk both sets hold, not one per call (REPORTED, Node v26.8.2, `audit/2026-12-31`, LEDGER #89: about 16 KB per call in
  Maglev on two sets of all 2^32 keys). The same holds for the counts of `rank` and `select`;
  `select` keeps its count unboxed in TurboFan code only.
- `addRange` (C-17, verbatim): "Allocates nothing for bounds < 2^30; a bound >= 2^31 boxes at a
  non-inlined call site (as has)."
- Torture steps that use keys >= 2^31 run on the TRANSIENT lane only.

## Literature (conclusions only)

No hardware, dates or ops-per-second are cited.

- Roaring bitmaps: Lemire, Kaser, Kurz, Deri, O'Hara, Saint-Jacques, Ssi-Yan-Kai, "Roaring Bitmaps: Implementation of an
  Optimized Software Library", Software: Practice and Experience, 2018; the earlier papers are
  Chambi, Lemire, Kaser, Godin, "Better bitmap performance with Roaring bitmaps", Software: Practice
  and Experience, 2016, and Lemire, Ssi-Yan-Kai, Kaser, "Consistently faster and smaller compressed
  bitmaps with Roaring", Software: Practice and Experience 46(11), 2016 (not re-checked against the papers in
  this cycle: titles, authors, venues and years are from general knowledge). The array / bitmap / run
  container design over 2^16-key chunks is the origin of the chunk size and of the array / bitmap /
  run kinds here (SINGLE, small and FULL are this package's own). This record does NOT adopt its
  serialization format or its growable allocation. No number is taken from it.
- The package's own FastBit1024 grown one level is the bitmap summary (D-R2): a bounded
  `successor` inside a bitmap, an edge over the standard bitmap scan.

## Proof obligations

- The shipped class must be proven against a Set model and against the R0 drafts (fd261191 direct,
  8a1b4667 paged) on seeded streams; parity of every prior member stays byte-identical outside
  the appended section (C-20).
- Every behavior change carries a gate that FAILS on the old code (revert check against the
  frozen 'before' build `.handoff/frozen/LogLogN.65b7d53-55efef65.js`); a mutant anchor whose
  count is not 1 is a FAIL.
- Mutant kill sets (what the test gates now): RoaringMutants = 55 mutant rows: 49 fuzz rows (47
  killed, 2 reasoned equivalents B1 and S9) plus 6 CONTRACT rows outside the 49 (the 4 throw-site
  hoists, the universe-default mutant, and the maxSmall-default mutant), the first 5 killed by an
  oracle child, the maxSmall-default one in the test process (a default-constructed byteLength),
  with one unmutated control per job kind (a mutant that does not parse is an ABORT and FAILS its
  row): 53 of 55 killed, 2 equivalents, 0 unexplained (C-10a; `test/RoaringMutants.test.js`
  EXPECT_KILLED 53 / EXPECT_EQUIV 2). History: before the G4 shrink the roster held B2c / B2d
  (dead-exit mutants) and was 49 of 53 killed, 4 equivalents; the shrink dropped those two with
  their code, the broken anchors B2a / va-m9 were re-cut, and the 4 set-op mutants (va-m1 / va-m10b /
  S7 / S8) came back with G3-B4 (C-9, C-21).
- The crossover mutant `<` -> `<=` is killed by the TIE row (U 184,942,592, `(0, 1, 10, pb8)`);
  the 254 / 255 rows kill the zero-page mutant (C-13).
- Exact byteLength: a test-owned formula (K = 8,460 plus the Q-1 rule) against the engine in
  ten configurations (DocSync rows, PLAN-G6 A-1), expected values never read from the engine.
- Exact read counts: a ledger cut from the DRAFTS before the shrink (C-9); no `addRange` or
  `runOptimize` count rows (C-12): `addRange` is gated by the add-loop identity and the Set
  model.

## Alternatives rejected

- **A direct table at every U (D-R1).** Rejected for large U where the caller sizes the pages:
  746,294 against 31,548 B empty at 2^32 (minimal pools, maxPages 1; draft values). Kept as the
  default (Q-1) and at small U.
- **A fixed U rule (paged iff U > 2^24) and a small default maxPages (Q-1 options 2 / 3).**
  Rejected: option 2 makes the default 2^32 set paged at more bytes than direct and +1 .. +4
  reads for nothing; option 3 makes uniform sparse keys throw `metadata page pool exhausted`
  past the 17th page.
- **One layout only, or two exported classes (Q-2 options 2 / 3).** Rejected: option 2 pays
  +1 .. +4 reads at every U; option 3 voids the single contract and splits the surface.
- **Dropping the bitmap summary (D-R2).** Rejected: a bitmap successor up to 2,048 words
  (EXPECTED) against 6 measured.
- **vb2 size classes in R1 (D-R3).** Rejected for R1: `_promoteSmall` 485 B (> 460 B), `has` +42 B,
  U6 `has` 9.11 x SB (REPORTED: 1 run, 2026-11-04 04:17Z, Apple M4 Pro, Node v26.8.2, QUIET load1
  2.52 vs baseline 2.21, keys < 2^30, u6-timing.log); moved to R2.
- **Runs deferred to R2 (D-R4).** Rejected: 1e6 clustered 32,862,360 -> 1,241,074 B only with
  runs and `runOptimize`.
- **PagedBitset as a shipped tier (D-R5).** Rejected: 17,318,716 B empty at 2^32.
- **Headers WITH the `has` early reject (V-d).** Rejected: +2 `has` reads (13 / 19 / 30 against
  11 / 17 / 28).
- **No hysteresis (V-e).** Rejected: 10,000 conversions per 10,000 ops at the 64 / 65 edge.
- **A signed / Into result API now; capping U at 2^31 (P-1).** Rejected for R1: the box is
  documented (vEBTree parity); the API is R2.
- **Throwing on a FULL delete with no small slot (P-2).** Rejected: asymmetric with `add`.
- **Auto-optimize on chunk close; doc only (P-3).** Rejected: a hot-path tax on `add`; no
  ingestion path.
- **Fenwick rank (P-4).** Rejected: a tax on every `add`; R2 uses a cold `buildRank()`.
- **Accepting the hot-body sizes (P-5).** Rejected: the dead -1 exits are removable bytes.
- **Inclusive or best-effort `addRange` (Q-3 options 2 / 3).** Rejected: option 3 is not
  fail-closed (writes chunks before it throws).
- **A default universe, required pools, an options object (Q-4 options 2 / 3 / 4).** Rejected:
  no sibling defaults its universe; a hidden 2.3 MB default pool is a pool-sizing choice, kept
  visible in the docs; the harnesses port unchanged with the positional order.
- **`forEach`, `[Symbol.iterator]`, no `dump()` (Q-5 options 2 / 3 / 4).** Rejected for R1.
- **Version 0.7.0; another ADR number (P-6 / P-7).** Rejected: 0.6.0 is free; this is the next
  free number.

## Consequences and gates

Tiers: DETERMINISTIC gates run in `npm test` on every run (a flake is a bug in the test);
REPORTED gates nothing. Gates marked "lands with G<n>" do not exist yet at the time of this
record and are not claimed to pass.

- G1 (the engine, DETERMINISTIC): `test/RoaringSet.test.js`; `test/RoaringFuzz.test.js` (seeded
  fuzz against the Set model); `test/RoaringMutants.test.js` (53 of 55 killed, 2 reasoned
  equivalents, C-10a); `test/RoaringVectors.test.js` (pinned traces). Lands with G1.
- G2 (layout, DETERMINISTIC): `test/RoaringPagedSpace.test.js` (byteLength rows incl. the TIE and
  254 / 255 rows); `test/RoaringDirectParity.test.js` (the direct set against its frozen
  hot-body record); `test/RoaringPagedFuzz.test.js`; `test/RoaringPagedMutants.test.js`. Lands
  with G2.
- G3 (set ops and ranges, DETERMINISTIC): `test/RoaringSetOps.test.js`;
  `test/RoaringRange.test.js`. Lands with G3.
- G4 (counts and bytecode, DETERMINISTIC): `test/RoaringCount.test.js` (exact read counts;
  paged rows use maxPages 16); `test/RoaringBytecode.test.js` (post-shrink size pins, cut once,
  C-9). Lands with G4.
- G5 (torture, DETERMINISTIC): `node --expose-gc test/torture.mjs` R lanes 38 -> 76 -> 93 plus
  controls and retention, with the `hi.*` box lanes as CONTROLS that must read > 0 (their
  magnitude is REPORTED). Lands with G5.
- G6 (docs, DETERMINISTIC): the DocSync RoaringSet rows (byteLength formula against engine,
  `paged` against the rule, README and llms sections carrying the byte figures, stale-phrasing
  rows); `npm run test:types` (the RoaringSet block, each `@ts-expect-error` its own control).
  Lands with G6 (B6c).
- G7 (witness, REPORTED): `test/RoarWitness.test.js` is a DETERMINISTIC smoke (the harness runs
  and prints); timing itself is `npm run witness:roar` (`test/witness-roar.mjs`), REPORTED,
  OUTSIDE `verify` and `test:perf`, no exit code gates, one run on the shipped build through
  quiet-lock `run --strict` (C-14, C-15: paged and mixed children at w 32 only). Lands with G7.
- Gates REPORTED only: box B/op (~32 / ~16), the `ni.*` lanes and the TurboFan check (R0 logs),
  every timing figure above.
- README and llms.txt timing comes only from this cycle's G7 run (C-16); none, no numbers.
- Measured (REPORTED, one run, gates nothing): `npm run witness:roar` on the shipped engine,
  2026-11-06, QUIET host, Apple M4 Pro, Node v26.8.2; the digest and its provenance are in the
  README's witness:roar block and in `llms.txt`. In that run RoaringSet read slower than
  StratifiedBitset on has / add / delete in every digest column and faster on min / max.
- Consequence for users: the byte cost is a constructor argument and the default constructor
  is direct at every U; sizing `maxPages` is how a caller buys the small paged floor.

## Addendum 2026-11-09 -- branchless `_lb16` (RoaringSet search program, Batch A)

- `_lb16`, the container lower bound, became branchless. The ruled body is the sign-shift form
  (91 B), not the boolean form (98 B). No API, answer, `byteLength` or threshold change.
- Why 91 and not 98: the caller's cumulative TurboFan budget. `has` with the 98 B body dropped
  out of a mixed-kind caller loop; the body is gated at `_lb16 <= 94` in
  `test/RoaringBytecode.test.js` (a bytecode-size gate, not a JIT-decision gate; LEDGER #52).
- Mutant kill sets: RoaringMutants 55 rows, 53 killed, 2 equivalents -> 62 rows, 59 killed,
  3 equivalents, 0 unexplained (`test/RoaringMutants.test.js`; census and the new lb-m1 .. lb-m6
  kills in `.handoff/evidence/roaring-search/a-fix.md`). The new equivalent is lb-eq1.
- Precondition (audit 2026-12-07, T4): `_lb16(arr, base, len, lo)` requires `len >= 1`. At `len` 0
  the branchless body reads `arr[base]` and may return 1, where the 0.6.0 loop returned 0.
  Unreachable through any shipped caller: the 11 call sites pass `len >= 1` or are guarded (`has`:
  `w === 0`), pinned by `test/RoaringLb16.test.js` rows A-3 / B-10. The engine comment waits for
  the next engine edit. (It landed 2026-12-27; see the Addendum of that date.)
- The bytecode figure above supersedes none of the G4 pins (has 452, add 838, ...); it adds `_lb16`.
- No timing claim is made: speed numbers need the two planned QUIET A/B runs (LEDGER Law 6).

## Amendment 2026-12-06 -- offset LUT in array containers (RoaringSet search program, Batch B)

History above is unchanged. This Amendment supersedes the figures named below.

- Decision (D3). Every array container carries a small offset table `_lLut`: T = 5, so LUT_N = 32
  buckets of 2,048 keys and LUT_S = 33 `Uint16` entries per large slot. `has` makes ONE `_lb16`
  call over the LUT window (two table entries bound it); `add`, `delete`, `successor` and
  `predecessor` search with a new `_lbArr`. `_lutBuild` rebuilds a row in one pass at the five
  conversion sites into an array container; `add` / `delete` keep the row current with the inline
  +-1 maintenance W1 / W2. No API or answer change.
- Space. A large slot is 8,522 B (8,192 slab + 264 summary + 66 LUT), was 8,456. The direct
  `byteLength` is 8,460 + 11 C + 130 maxSmall + 8,522 (maxLarge + 1) + 2 maxLarge. This supersedes
  C-3 (lines 102, 105-108): default pools at U = 2^32 3,036,180 -> 3,053,142; `(0, 1)` direct
  746,270 -> 746,402; `(0, 1, maxPages 1)` paged 31,524 -> 31,656; `(0, 1, maxPages 254)` paged
  744,984 -> 745,116; 2^25 with `(0, 1, 1)` direct 31,006 -> 31,138; 2^26 paged 31,020 -> 31,152.
  The DocSync-checked tables in README and llms.txt carry the current values.
- Bytecode gate. HAS_TREE = `has` plus the search body at each of `has`'s search call sites,
  counted PER INLINED SITE, <= 640 (640 = 766 - (700 - 452 - 2 x 61); maintainer ruled 2026-11-18,
  "Per inlined site"). Measured: `has` 445 + `_lb16` 91 = 536. Pins (V8 14.6, DETERMINISTIC,
  `test/RoaringBytecode.test.js`): `has` 445, `_lb16` 91, `_lbArr` 150, `add` 932, `delete` 992,
  `successor` 577, `predecessor` 694. These supersede the G4 pins at lines 180-181 for those names
  (452 / 838 / 899 / 610 / 727); `min` / `max` 56, `_bmpNextGEQ` 363 and `_bmpPrevLEQ` 332 stand.
  Audit 2026-12-07 (T5) adds, keeping the sentences above: the 126 B (700 - 452 - 2 x 61) is `_mi`
  47 + `_lbRun` 79, both pinned on V8 14.6 in `test/RoaringBytecode.test.js` since that audit and
  carried by `npm run gates:bytecode`, so 640 no longer rests on their texts being unchanged. A
  second row, HAS_CHARGE = `has` + every body `has`'s text calls, per call site, one level deep,
  must stay <= 766 = floor(920 / 1.2) on any V8; must-fail controls LBRUNPAD / MIPAD (a 30-line
  pad in `_lbRun` or `_mi`) fail it while HAS_TREE stays green. V8 14.6 measurement of 2026-12-07:
  662 = 445 + 47 + 91 + 79; padded `_lbRun` 199 or padded `_mi` 167 gives a charge of 782 (LEDGER
  #63). Bytes only: no claim is made that `has` stops inlining at 782 B (unmeasured; LEDGER
  Law 14).
- Declined alternative. A second search body in `has`'s tree (`_lbArr` for the k = 2 branch):
  `has` + `_lb16` + `_lbArr` = 676 > 640, so it was parked and has's two branches share one
  `_lb16` call instead (LEDGER #55). The 676 is 435 + 91 + 150 (`has` 435 in the parked build,
  `_lb16` 91, `_lbArr` 150; LEDGER #55); `has` is 445 in the shipped engine.
- Verdict (REPORTED, 2 planned strict quiet runs, 2026-11-26; per-lane table in CHANGELOG). Q2:
  g >= 1.10 on mixed 4:1 reads:writes over mixed sizes read 1.191..1.211, PASS. Q4: T = 6 needed
  a ratio above 1.05 at both mixes and read 0.970..1.018, so T = 5. The build lane kept the
  one-pass `_lutBuild`.
- Accepted cost. `add` + `delete` of one absent key at 32 keys is slower (new / old 1.083..1.086)
  and the 1:1 mix at 32 keys is within the A/A band. Batch A's pair slowdown was traced to the
  search result feeding the move (LEDGER #53, cost accepted 2026-11-10); the mechanism was not
  re-measured for Batch B.
- Read counts. On a 4,096-key array `has` / `successor` / `predecessor` read 14 / 15 / 16 in
  total when evenly spaced (17 / 19 / 20 before), but the worst found by search, a LOWER bound, is
  18 / 19 / 20 (17 / 19 / 20 before), reached when one table bucket holds more than 1,024 keys,
  because the table costs 2 reads and the narrower window saves only 1; `has` on a 2,048-key
  one-bucket array goes 16 -> 18 in the same search, not a gated row; `test/RoaringCount.test.js`
  gates the evenly spaced rows and the worst rows `rs1-skew-4096-b13-hole`.

## Addendum 2026-12-25 -- box-free key guard (ADR 0011)

History above is unchanged. This Addendum supersedes the figures named below, for the build of sha256
79cbbcd1... (`decisions/0011-boxfree-key-guard.md`).

- Pins (V8 14.6): `has` 455, `add` 942, `delete` 1002, `successor` 597, `predecessor` 704, in place of
  445 / 932 / 992 / 577 / 694. The other pins stand.
- HAS_TREE 536 -> 546 (<= 640). HAS_CHARGE 662 -> 672 = 455 + 47 + 91 + 79 (<= 766). With a padded
  `_lbRun` or `_mi` the charge is 792, was 782.
- "`has` is 445 in the shipped engine" above is true of 0.7.0 as published.

## Addendum 2026-12-27 -- `_lb16` comment and the `_lI32` alias (KN1 unit)

- The `len >= 1` precondition of `_lb16` is now a comment above the method in `LogLogN.js`.
- `runOptimize()` converts a bitmap to runs by walking run edges. Same output.
- New own field `_lI32`: an `Int32Array` alias of the slab buffer, read by that loop. It adds no buffer
  bytes (`byteLength` is unchanged); the typed-array object itself costs about 110 to 130 B of JS heap per
  set (REPORTED: +112 and +127 B in two runs, 2026-12-27, Node v26.8.2).

## Addendum 2026-12-30 -- uncached `rank` / `select` (0.8.0 unit 1)

History above is unchanged. This Addendum amends P-4 (R2 rank is a cold `buildRank()`) and Q-5 (no
rank or select). Iteration is unchanged: there is still no iterator and no `forEach`.

- Built, released in 0.8.0: `rank(x)` is the number of keys < x, x an integer in [0, universe], with
  `rank(universe) === size`. `select(k)` is the k-th smallest key, 0-based, with
  `select(rank(x)) === x` for every key x. A bad argument returns `undefined`; neither method throws
  or writes. No new field and no new byte: `byteLength` is unchanged.
- Uncached. No prefix counts are kept, so `add` / `delete` pay nothing. A call reads one count per
  live chunk below the key (two when paged), one `_top` word per 32 chunks (at most 2,048), then the
  key's chunk: at most 17 reads on an array chunk, up to about 2,075 on a bitmap or
  runs chunk.
  The exact read pins are in `test/RoaringRank.test.js`.
- Low end only: the walk starts at chunk 0, never at the nearer end. The nearer end would halve the
  worst reads (`rank` 2,051 -> 1,030 and 67,585 -> 33,786, counted on the R2 research probe,
  `.handoff/research/roaring-r2/logs/s0-floor.log`; not built in the engine), but it needs
  5 more walks proven (6 in place of 3 in `select`, plus `rank`'s), adds 2 reads on small shapes
  (the clump row 17 -> 19, which breaks the "<= 17" statement) and would make `rank` depend on the
  size. There is no timing and no consumer. It can be added later with no API change.
- In-word select is the table-free SWAR halving over the bitmap word's partial popcounts, written in
  line, so no 32-bit word crosses a call (ruling Q-5 of `.handoff/PROPOSAL-roaring-r2.md`).
- Bounded walk. `select` is bounded by the 2,048 `_top` words, the live runs and the slab's 2,048
  words, so inconsistent counts cannot make it loop.
- No live counts: they tax `add` + `delete` (LEDGER #85). A cold `buildRank()` waits for a named
  consumer and then comes behind the same two methods.

## Addendum 2026-12-30 -- `symmetricDifferenceSize`

History above is unchanged. This Addendum amends C-6: it gains a fifth counting op.

- Built, released in 0.8.0: `symmetricDifferenceSize(other)` is the number of keys in exactly one of the two
  sets, |A| + |B| - 2|A n B|, over one intersection pass. Same `other` contract as
  `intersectionSize`.
- No new field, and no change to any existing method.
- The torture R lanes go from 93 to 96.

## Addendum 2026-12-30 -- `forEach`

History above is unchanged. This Addendum amends Q-5 (R2 gets `forEach`; R1 had no iterator) and the
"there is still no iterator and no `forEach`" line of the rank / select Addendum. There is still no
iterator.

- Built, released in 0.8.0: `forEach(fn)` calls `fn(key, set)` for every key in ascending order. Rulings
  Q-1..Q-4 of `.handoff/PROPOSAL-roaring-foreach.md`: the arguments are `(key, set)`; the return
  value of `fn` is ignored and `forEach` returns undefined; `fn` may change the set and the visits
  equal the `min()` / `successor()` loop; a `fn` that is not a function is a `TypeError` before the
  first call, also on an empty set.
- The form is a checked scan: one scan per container kind that, after every call, checks that the
  row is still the chunk's and that kind and slot are the same (and, per kind, that the position is
  still right), else it searches again from key + 1.
- No new field, and no change to any existing method. Two methods (`forEach`, `_eachIn`) and one
  module function (`throwRFn`) are added.
- Not built: an unchecked scan, and a stamp plus a throw (LEDGER #87).

## Addendum 2026-12-31 -- three counting loops

History above is unchanged, except the set-op line of the Boxing note, corrected on 2026-12-31 (LEDGER #89).

- Built, released in 0.8.0: array x bitmap with no branch per key; a carry-save adder (`csAnd32`) for a
  32-word group whose words are non-empty in both bitmaps; a 4-key-skip merge (`_mergeArrayArray`)
  for two arrays when the longer is < 8 x the shorter. `intersects` keeps its early exit and its old
  paths.
- No new field, same answers, same errors. No hot body changes.
- Full record, what was tried and dropped, and the known cost: RESEARCH.md section 30.
