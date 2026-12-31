# lite-loglogn -- the ledger

*Every design refused, every defect caught, every measurement trap, and the laws they produced,
for the StratifiedBitset / XFastTrie / YFastTrie / vEBTree / RoaringSet line. Each entry names
the commit, sha8 or `.handoff/` evidence it rests on; nothing here comes from memory. Nothing
here is re-litigated without a new mechanism that clears every gate the original decision
cleared.*

Numbering note: entries are numbered once, in section order (A #1-#16, B #17-#29, C #30-#39, D
#40-#46, #54); #55 is at the end of section A; #47-#51 are the 2026-11-06 pre-release audit (end of
section B); #52 and #53 are in section C (after #39). #56 and #57 are at the end of section B (after #51); #58 is at the end of
section C (after #53). #59 is at the end of section A (after #55); #60 at the end of section B (after #57); #61 and #62 at the end of section C (after #58). #65 and #66 are at the end of section B (after #60, under "Pre-release audit 2026-12-07"); #67 at the end of section C (after #62); #68 at the end of section D (after #54); #69 at the end of section C (after #67). #63 and #64 are the audit fix burst's batch b (both section B, placed after #66). #70, #71 and #72 are at the end of section D (after #68). #73 is at the end of section C (after #69). #74 and #76 are at the end of section D (after #72, in that order); #75 is at the end of section C (after #73). #77-#80 are the 2026-12-26 pre-release audit (end of section B, after #64, under its own heading). #81 is at the end of section D (after #76). #82 and #83 are the 2026-12-27 scoped audit (end of section B, after #80, under its own heading). #84 is at the end of section C (after #75). #85 is at the end of section A (after #59). #86 is at the end of section D (after #81). #87 is at the end of section A (after #85). #88 is at the end of section C (after #84). #89 is at the end of section B (after #83, under "Scoped audit 2026-12-31"). #90 is at the end of section A (after #87). A new entry takes the next free number (#91 on) and is placed at the end of its
section; existing numbers never move. Commit ids are as on `main` after the maintainer's
message rewrites (see #42); a pre-rewrite id appears only in #42, as the id that moved
(a57c46f, f480ab4, 5601706 are not on main). `.handoff/` is gitignored: its paths resolve in
the maintainer's main checkout only; so does `audit/` (gitignored: each audit's
<model>_FINDINGS.md, <model>_reproductions.mjs and TRIAGE.md). SPEC =
`.handoff/archive/0.6.0/SPEC-roaringset.md` (A-ids are its addenda, C-ids its CURRENT rules);
PROPOSAL = `.handoff/archive/0.6.0/PROPOSAL-roaringset.md`; DECISIONS =
`.handoff/research/roaring/DECISIONS.md`; HISTORY.md = `.handoff/HISTORY.md`; NEXT.md =
`.handoff/NEXT.md`; vEB PLAN = `.handoff/archive/0.5.0/PLAN-vebtree.md` (its ids are written
vEB PLAN A9, vEB PLAN C-19).

---

## The laws that fell out (read this first)

1. **A gate fails open until a control proves it closed.** Every checker row needs a control
   that fails on that row alone; an unknown kind, a NaN, a write undone before the compare, a
   crashed or timed-out mutant is a FAIL, never a pass. An exemption outlives the line it
   excused unless a must-fail deletes it with that line. *(#22, #23, #24, #25, #26, #28, #49, #60, #61, #63, #64, #70, #71, #72, #75, #77, #79, #80, #81, #82, #83, #84, #85, #86, #87, #88)*
2. **An expected value never comes from the thing it checks.** Not from the code or list under
   test, not from a constant, not from one PRNG stream that also draws the ops. *(#27, #46, #70, #83)*
3. **Bytes in a hot body are the budget.** A dead exit, an inline `instanceof`, an early reject
   or a size-class promote costs bytecode the inliner counts; every hot body is pinned and
   every shrink is re-counted. *(#3, #5, #11, #35, #63)*
4. **No hot-path tax for a cold benefit.** Optimise, rank and reject in a cold call the user
   chooses, never on every add / delete / has. *(#5, #7, #85, #87)*
5. **At large U, space picks the layout.** A design that costs a fixed share of U up front
   loses to one that pays per live chunk, even at +1 to +4 reads. *(#1, #4, #9)*
6. **A timing verdict is only as good as its control's isolation and the host state.** A
   shared instance, a lane-structural probe drift or a loaded host each moved a verdict; quote
   ranges across runs, never one run. *(#31, #33, #34, #61, #62, #85, #90)*
7. **Timers and floors come from a measured worst, with headroom, on the build they guard.**
   *(#32, #37)*
8. **Counts, traces and searches each prove one thing.** Counts are not time; EXPECTED is not
   TRACED; a hill-climb maximum is a lower bound. *(#35, #36, #73, #78)*
9. **A doc claim is gated, engine-derived, or removed.** An exception recorded in one place
   (an ADR) reaches every surface that states the rule. *(#29, #40, #48, #64, #66, #71, #74, #76, #78, #89)*
10. **A REJECT chain names a class: close the class, not the survivor; park after the second
    REJECT.** *(#40, #41, #74, #86)*
11. **Name a build by its content, not its commit id.** Rewrites and autostash move ids and
    files under a running burst. *(#42, #44)*
12. **When engine and contract disagree, the maintainer picks which one moves, and the loser
    is recorded.** *(#12, #17, #21)*
13. **Quote the claim, not the reviewer's sentence.** *(#45, #70)*
14. **A DETERMINISTIC gate may not rest on an unverified JIT decision.** A control that only
    flips when TurboFan boxes a value either checks the tier or reports no verdict; otherwise
    load turns it into a coin. *(#31, #50, #73, #75, #84, #88, #89)*
15. **One auditor is a sample, not a census.** Two blind auditors with one brief found
    disjoint sets; a cold pass that "checks" a contract once can miss its second application.
    The 2026-12-07 audit is a second source: 3 of 8 distinct findings common, 1 Opus-only, 4
    Fable-only (audit/2026-12-07/TRIAGE.md "Overlaps and misses").
    The 2026-12-26 audit is a third: 2 of 8 common, 2 Opus-only, 4 Fable-only (audit/2026-12-26/TRIAGE.md).
    The 2026-12-27 scoped audit is a fourth: 3 of 9 common, 2 Opus-only, 3 Fable-only, 1 by the orchestrator
    (audit/2026-12-27/TRIAGE.md). The 2026-12-31 scoped audit is a fifth: 3 of 7 common, 1 Opus-only, 3 Fable-only
    (audit/2026-12-31/TRIAGE.md). *(#47, #51, #63, #64, #66)*

---

## A. Designs refused or parked

### #1 -- One direct chunk table as the only layout *(RULED 2026-11-04)*
- R0 measured the direct table (`best`) against a paged table (`best-paged`, pageBits 8) at
  U = 2^32: empty floor 746,294 vs 31,548 B; the paged table costs +1 to +4 reads per op.
- Ruled D-R1, then amended by Q-1: the default constructor stays direct at every U; paging is
  chosen by C-5's bytes rule when the caller lowers maxPages (`paged` is the getter). Paged < direct at 2^32 pb8 iff maxPages <= 254 (computed, re-derived by
  the PROPOSAL reviewer).
- Sources: DECISIONS D-R1; PROPOSAL section 3 and section 6 (Q-1 / Q-2); 65b7d53; 789f6d8.
- Rule: a paged layout is an option the caller sizes, not a default that moves every read.

### #2 -- Dropping the bitmap summary *(RULED 2026-11-04)*
- With the 66-word summary a bitmap successor / predecessor read at most 6 words; without it a
  scan is up to 2,048 words (EXPECTED, computed, not measured). Cost: 66 `_bSum` moves per
  array -> bitmap conversion.
- Sources: DECISIONS D-R2; PROPOSAL section 3.
- Rule: the summary is the bounded-successor edge over standard Roaring; it stays.

### #3 -- vb2 size classes in R1 *(RULED 2026-11-04; moved to R2)*
- vb2 (classes 8 / 16 / 64) shrank 1e6 sparse at 2^32 from 9,003,700 to 4,939,286 B, but
  `_promoteSmall` grew to 485 B (over the 460 B single-inline limit), has +42 B, and U6 timed
  has at 9.11 x SB, the highest of the variants (REPORTED, 1 run).
- Sources: DECISIONS D-R3; PROPOSAL section 3.
- Rule: a space win that pushes a hot helper over the inline limit waits for its own planner.

### #4 -- PagedBitset as a shipped tier *(RULED 2026-11-04)*
- At U = 2^32: 17,318,716 B empty, 138,366,876 B at 1e6 sparse, vs best-paged pb8 31,548 /
  9,270,198 B.
- Ruled oracle / baseline only (a test and benchmark foil).
- Sources: DECISIONS D-R5; PROPOSAL section 3.

### #5 -- Per-chunk headers WITH the has early reject *(RULED 2026-11-04)*
- V-d's `_cMin` / `_cMax` headers cut min / max to 5 reads in every row; its has early reject
  added +2 has reads (13 / 19 / 30 vs 11 / 17 / 28).
- Adopted without the early reject. P-5 also ruled a shrink task for the bodies V-d had made
  dead (the -1 exits; landed as #35).
- Sources: DECISIONS V-d, P-5; PROPOSAL section 3.

### #6 -- No hysteresis between kinds *(RULED 2026-11-04)*
- At the 64 / 65 edge a no-hysteresis build converted 10,000 times per 10,000 ops; with
  DEMOTE_SMALL 32 / DEMOTE_BITMAP 2048, once. bitmap-4097 delete 2,116 -> 4 reads. Cost:
  delete +6 B.
- Sources: DECISIONS V-e (ve-thrash.log, u1-ve.log); PROPOSAL section 3.
- Rule: every promote / demote pair keeps a gap; a thrash row is part of the count ledger.

### #7 -- Auto-optimize on chunk close; Fenwick rank *(RULED 2026-11-04)*
- P-3: auto-optimize lost as a hot-path tax on add; the clustered win ships as `addRange` plus
  a documented `runOptimize` cadence (1e6 clustered 32,862,360 -> 1,241,074 B).
- P-4: a Fenwick rank lost as a tax on every add; R2 gets a cold `buildRank()` (no measurement
  in R0: EXPECTED only).
- Sources: DECISIONS P-3, P-4; PROPOSAL section 3.

### #8 -- A result API or a U cap for keys >= 2^31 *(RULED 2026-11-04; API deferred to R2)*
- A returned key >= 2^31 is not a Smi on Node: RoaringSet hi.successor / hi.predecessor ~32,
  hi.min / hi.max ~16 B/op (r3-u4-best.log); vEBTree CV7 1,048,584 B / 65,536 calls = 16 B per
  call, cause traced on V8 14.6 (the bodies are not inlined).
- Ruled: document the box in R1 as vEBTree does; `successorInto(key, out)` / a signed API is R2;
  capping U at 2^31 lost.
- Sources: DECISIONS P-1; RESEARCH.md 14.7; `.handoff/evidence/veb-g4bi-inlining-trace-2026-11-03.log`.

### #9 -- vEBTree per-leaf summary word and a whole-tree leaf to w = 10 *(RULED 2026-11-02)*
- The maintainer first said yes to a per-leaf summary word, then reversed it on the space
  table: 1.094 - 1.105x StratifiedBitset at w >= 12, 1.235x at w = 9. A whole-tree leaf up to
  w <= 10 would close w = 9 / 10 at the price of a 32-word scan; refused.
- Shipped: leaf cutoff w <= 8, per-width split table, no leaf summary (L-06, ADR 0009). The
  14.8 sweep later showed the leaves are exactly where vEB reads more than SB; reopening it
  needs a vebCost re-model first.
- Sources: 7911358; 1bfc4e3; RESEARCH.md 14.5, 14.6, 14.8; ROADMAP.md L-06.

### #10 -- Lookup tables for vEBTree *(REFUSED 2026-11-03)*
- In-word scans are already `31 - Math.clz32(...)`; a byte LUT adds a loop and table reads
  that raise the pinned counts; the real leaf cost (finding the next non-empty word) is
  something only the refused leaf summary (#9) could skip.
- The one LUT that pays is in-word select, for a future rank / select. Argued from code and
  instruction counts, not timed. (Measured 2026-12-30, RESEARCH.md section 27.2: the table wins as a
  kernel, but not in a whole bitmap select against a table-free kernel; `select` is built table-free.)
- Sources: 03767e6; RESEARCH.md 14.7.

### #11 -- Inline `instanceof` guard in the set ops *(REFUSED 2026-11-05, A8)*
- `!(other instanceof RoaringSet)` inside the 4 set-op methods moved add 838 -> 840 and delete
  899 -> 903 B: naming the class inside its body gives the class a context, so module binding
  reads go one context deeper. Shipped: a module-private `isRoaringSet(o)` helper.
- The G4 bytecode pins (#35) now catch any later class-body reference.
- Sources: a8ec86d; SPEC A8 (C-2, C-6).

### #12 -- A joint precount engine change for the transient-slot throw *(RULED docs-only 2026-11-05, A15)*
- Pre-existing before and after F1 (#17): U = 3 chunks, maxSmall 1, maxLarge 1, chunk 0 a
  100-key array, chunk 2 smallRuns [10, 65535]: `addRange(65536 + 65000, 131082)` throws pool
  exhausted because the first partial chunk needs a large slot transiently in write order;
  two calls succeed.
- Ruled: clarify the docs (write-order precount) and pin the row (C-27), not amend C-8.
- Sources: SPEC A15; `.handoff/evidence/roaring-f1-review.md` r1 design note (1).

### #13 -- A steady-state runOptimize lane; a 4 ms pause gate in torture *(RULED 2026-11-05, A13 / A10)*
- A13: "runOptimize allocates nothing" closes on the 6 gated torture lanes that call it every
  cycle; the docs scope it to conversions; no `runOpt.steady` lane (R count stays 93).
- A10: the page-churn lane gates gc maxMajor 0 only; `maxPauseMs: 4` is a fixed timing
  threshold, which the tier rule keeps out of verify, so its maxMs is REPORTED.
- Sources: SPEC A10, A13; 11e7304; a91a6f8.

### #14 -- A per-round drift detector as the witness --veb verdict feed *(REPLACED 2026-11-03)*
- The per-round Page-Hinkley detector tripped on 6 / 6 FULL runs (#34). Its replacement feeds
  the verdict from per-ABBA-run medians (`hostDriftRuns`, DRIFT_RUN_THRESHOLD 0.75 NOMINAL);
  the per-round line stays REPORTED. Its must-fail mutants show why both knobs matter: threshold
  2.0 misses a sustained 1.10x step, k = 1 fires on the lane pattern.
- Sources: c227030; `.handoff/research/veb-drift-2026-11-03.md` sections 5 and TASK 4.

### #15 -- The YFastTrie chi-square row *(DROPPED 2026-10-25)*
- The bucket chi-square row was dropped: the structure draws no RNG, so it would be vacuous.
  The vectors pin size-band histograms and a seed-changes-levels check instead.
- Source: ROADMAP.md (YFastTrie ASSERTIONS, "The chi-square row is DROPPED, RULED 2026-10-25").
- Rule: a statistical row on a deterministic structure gates nothing; drop it.

### #16 -- The draft's `_q` field *(DROPPED 2026-11-04, planner)*
- The planners dropped `_q`: the byteLength constant is 8,460 and every shipped byteLength is
  24 B below the PROPOSAL's (2^32 default 3,036,204 -> 3,036,180 B; SPEC C-3). R0's counts already excluded `_q` reads; the d.ts
  "2,184 writes" figure later proved stale because R0 counted 65 `_q` writes.
- Sources: HISTORY.md 2026-11-04 planner burst; ROADMAP.md (RoaringSet planned); 4602bcc;
  `.handoff/evidence/roaring-g4-b1-review.md` r1 (FILLERS A2).

### #55 -- A second search body in has's tree: Batch B's `_lbArr` declined at S1; one shared call fits *(PARKED 2026-11-18, Batch B S1; spike R-LUT 2026-11-18)*
- The wall: Batch B's B2 swapped has's k = 2 `_lb16` call for a LUT-window `_lbArr` (150 B). has + `_lb16` + `_lbArr` =
  435 + 91 + 150 = 676 > 640, the ceiling #52's arithmetic gives has's tree (766 - 126 of non-search inlinees). The
  planner delta (B-A2) predicted it from the PROPOSAL's nominal 153 B and made S1 a stop gate, so B3 / B4 were never
  written; the B1 + B2 diff is parked as `roaring-lut-b1` (LogLogN.js 4c6f0f33).
- Shrinking the body does not reach the 114 B room: literals 146 B, an absolute slab index 156 B, `_lbArr` calling `_lb16`
  puts `_lb16` in has's tree twice (712). The empty-bucket test is not dead: a 4,096-key array with empty top buckets reads
  one past `_lU16` in the slab's last slot without it (mutant noguard(D): 61,440 out-of-bounds reads per stale fill;
  the parked `_lbArr` without its guard: 141,314 oracle errors).
- What fits (spike R-LUT, probe builds only): has's k = 1 and k = 2 branches share ONE `_lb16` call (design D3; k = 2
  window = the LUT bucket). has 445 B, tree 536 B; the mix caller charges 662 of 766; `mix hi` 0.0447 B/op (control 16.04).
  Timed with the LUT built: has A / D3 1.284..1.474 on arrays, 1.214..1.221 mixed, 0.998..1.002 on small containers.
- Rule: count the search bodies a hot caller inlines, not just their sizes. A merged call site can remove a whole body
  from the tree; a smaller body only trims one.
- Provenance: Apple M4 Pro, Node v26.8.2, V8 14.6.202.34. Sizes DETERMINISTIC. Trace REPORTED: one non-strict
  `quiet-lock run`, QUIET at the lock (load1 3.04, baseline 2.21). The bin printed NO-VERDICT because the brief's `--fn`
  named `_lbArr`, which frozen A lacks; the reading comes from its decision and budget lines. Timing: two runs, one
  PRELIMINARY and one `quiet-lock run --strict` (2026-11-18 01:45:32..01:46:02Z, QUIET, load1 2.11 -> 2.50, exit 0); K = 11,
  A/A 0.979..1.013, SLOW 2.46..3.17x. No timing claim about the shipped engine. RULED 2026-11-18 (PROPOSAL section 8.5):
  Q-L1 "D3 (Recommended)"; Batch B resumes after a planner delta (PLAN B-A9).
- Sources: `.handoff/evidence/roaring-search/b-b1/S1.md`; `.handoff/rejected/roaring-lut-b1/`; PLAN-roaring-search.md B-A2,
  B-A8; `.handoff/research/roaring-lut/` (INTAKE-2026-11-18.md, PROGRESS.md, r1-sizes.mjs, logs/r1-sizes-2.log, r2/R2.md,
  r3/R3.md, r3/logs/prelim.log, r3/logs/strict.log); RESEARCH.md section 21; PROPOSAL-roaring-search.md section 8.

### #59 -- B': a branchy `_lbArr` loop in add / delete read NOT FASTER than Batch B's branchless one *(REPORTED 2026-11-26, mode b strict runs 4 + 5, harness 5e6cda3d)*
- Question (LiteBisect R-3, this site only): with the LUT in place, does the old branchy baa2818d loop over the bucket [b, b + w), in `add` / `delete` only, beat B's branchless `_lbArr`? Third build B' (`_lbArr` + `_lbArrBr`, bprime-patch.json d2454463, composed LogLogN.bprime.js 1c388df9), a REPORTED column beside A 013f97a9 and B c435f38c; it never ships (C-31). Maintainer's B-A1 ruling: if B' beat B on the pair lanes in both strict runs, adopting it would be a separate PROPOSAL; it did not.
- Measured (`mode-b/run4.log`, `run5.log`, both exit 0, host QUIET at the lock: load1 1.90 / 1.68, baseline 2.34; run4's header also records one node at 10.8% at start; Node v26.8.2, one CPU, Apple M4 Pro). P5/B5 per pair lane `[q1..q3]`, run4 then run5: pair:32 1.023 [1.013..1.029] WITHIN / 1.030 [1.025..1.046] WITHIN; pair:128 1.041 [1.040..1.055] WITHIN / 1.057 [1.028..1.066] SLOWER; pair:512 1.057 [1.054..1.063] SLOWER / 1.062 [1.030..1.082] SLOWER; pair:2048 1.046 [1.041..1.074] WITHIN / 1.064 [1.055..1.080] SLOWER; pair:4095 1.032 [1.021..1.048] WITHIN / 1.027 [0.996..1.037] WITHIN; pair:mixed 1.100 [1.080..1.108] SLOWER / 1.080 [1.061..1.121] SLOWER. Range 1.023..1.100 (run4), 1.027..1.080 (run5). Each log's last pair line: `RESULT B' NOT FASTER (6/6 conclusive, 0 FASTER; FASTER iff every conclusive lane FASTER and >= 4 conclusive)`. A/A 0.983..1.009 and SLOW 1.751..3.020 alive in every pair lane, 0.0000 B/op.
- Words are WITHIN or SLOWER, never FASTER (C-42). No lane is quotable as "B' is slower" beyond WITHIN / SLOWER: the word is the harness's, per lane, against the fixed 0.95..1.05 band (ab.mjs `word`: SLOWER iff med > 1.05 and q1 > 1, FASTER iff med < 0.95 and q3 < 1).
- Does not show: any other site (B' changes only the `_lbArr` calls in add / delete), or a law about branchy vs branchless. It answers R-3 for add / delete on this build and one host. Related: #53 (the add + delete cost of the branchless search); B' did not recover it on top of the LUT, on these lanes.
- Sources: `.handoff/evidence/roaring-search/mode-b/run4.log`, `run5.log` (RESULT pair lines), `bprime-patch.json`, `.handoff/PLAN-roaring-search.md` C-31 / C-42 / B-A1 / B-A21; RESEARCH.md section 22; #53.

### #85 -- Live rank counts in RoaringSet: a tax on add / delete in every form *(WALL 2026-12-30, spike R2 S1 / S2; engine v0.7.2 / c6af4dea)*
- Question: can `rank` / `select` be bounded without taxing the writes? Kill rule, fixed before the run: an inlining decision lost in add / delete, or an
  add + delete pair above 1.10 x base with q1 > 1.
- Refused: counts per 1,024 bits in a bitmap (pair 1.105 to 1.136); a count pyramid over chunks (1.01 to 1.51, over 1.10 in 3 of 6 lanes, and `_topSet` / `_topClear` leave add / delete); Fenwick over
  chunks (1.15 to 2.13, over 1.10 in 6 of 6, same inlining loss). Fenwick had lost in #7 on an expectation only; it now has a measurement.
- Passed: a cold `buildRank()` with one stale mark per write (pair 0.97 to 1.03; add and delete +5 B each). #7 already ruled a cold
  `buildRank()` into R2, without a measurement; RULED 2026-12-30 (PROPOSAL-roaring-r2.md Q-3): uncached `rank` / `select` ship first, `buildRank()` waits for a
  named consumer.
- Not needed at all: an array chunk (<= 4,096 keys) ranks in <= 17 reads through the 0.7.0 LUT.
- Trap (Law 1): the writer proof passed one mutant (runOptimize) in both cold forms at first. A stale mark is sticky, so only the first write after a build can expose a missing one; a random fuzz
  almost never lands there. Test every writer as the first write after a build.
- Trap: a stale select can loop forever, not only answer wrong (the addRange mutant, both cold forms, killed at 40 s). Bound the walk as well as marking it.
- Trap (Law 6): a must-fail SLOW of fixed size stops failing on a long op. Size it per lane.
- Does not show: that a caller who ranks bitmaps often would lose with live counts. The tax is about 1.4 to 1.8 ns per pair, one scan about 760 ns (PRELIMINARY, 1 run). Such a consumer is the new
  mechanism that reopens this entry.
- Tier: bytes, reads and the proof DETERMINISTIC; ratios REPORTED (Apple M4 Pro, Node v26.8.2, K = 11, 3 compilations). Runs: S1 and S2 PRELIMINARY 2026-12-29 23:30Z / 23:35Z (load1 2.9 to 3.6), then the deciding lanes once in one `quiet-lock run --strict` hold, 23:41:11 to 23:42:36Z, host QUIET (load1 2.24 at the lock, 2.79 at the end). Ranges above cover both runs unless marked.
- Sources: RESEARCH.md section 27; `.handoff/research/roaring-r2/` (INTAKE-r2-2026-12-30.md, PROGRESS.md, logs/); #2, #5, #7; prior art: Java FastRankRoaringBitmap #871.

### #87 -- An unchecked container scan for forEach *(REFUSED 2026-12-30, ruling Q-3)*
- Question: may `forEach` scan each container and ignore what the callback writes (`raw`), with "do not change the set" in the docs?
- Refused: `raw` gave wrong visits in 5,492 of 6,000 seeded scenarios (325 of them write nothing), with keys that were not in the set, and no error.
- What it would have gained with six callbacks: bitmaps 0.75 to 0.77 x the successor loop against 1.00 to 1.04 for the checked scan; one-key chunks 0.90 against 1.19 (REPORTED, Apple M4 Pro, Node v26.8.2, K = 11, two runs on 2026-12-30, run 1 QUIET, run 2 PRELIMINARY; the 1.19 is run 2 only).
- A stamp written by every add and delete, plus a throw, is refused by Law 4: a hot-path cost for a cold feature.
- Built instead (unreleased, for 0.8.0): the checked scan, which visits what the successor loop would.
- Trap (Law 1): four row-check mutants survived the first proof, until directed cases moved a metadata page and a slot to another chunk.
- Sources: RESEARCH.md section 29; `.handoff/PROPOSAL-roaring-foreach.md`; `.handoff/research/roaring-foreach/` (builds.mjs, f0-proof.mjs, logs/).

### #90 -- The array merge cut at 16x *(REFUSED 2026-12-31, probe runs 4 to 6)*
- Question: should `_intersectArrayArray` merge when the longer side is < 16 x the shorter?
- Refused: with the 16x cut a lane at 23x, which takes the gallop, got slower. Moving the merge to its own method did not remove that (1.093). Cutting at 8x did in the same run (0.998 at 23x, highest array lane 1.011), but not in the later 13-round strict run: 1.035 at 23x, 1.056 at 15x, 1.082 at 18x (`final-timing--strict.log`).
- The cause is NOT known.
- Trap (Law 6): a 7-round plain run read "no loss" where 13 strict rounds read up to 8%. A "no loss" verdict needs the longer run.
- Built instead (unreleased, for 0.8.0): `_mergeArrayArray`, used when the longer side is < 8 x the shorter.
- Sources: RESEARCH.md section 30; `.handoff/research/lemire-setops/logs/` (ls1-run4.log, ls1-run5.log, ls1-run6p.log, final-timing--strict.log).

---

## B. Defects found and fixed

### #17 -- addRange left the first partial chunk in the wrong kind *(FIXED 2026-11-05, U0 / audit F1)*
- In a two-chunk range, addRange decided the FIRST partial chunk's kind before the LAST partial
  chunk returned a small slot: kind 4 (runs, 8 KB) where runOptimize picks kind 5; a later add
  could then throw "large container pool exhausted".
- Ruled "fix the engine" (C-8 text unchanged): a cold post-pass demotes the first chunk when
  the last one freed a small slot. Gates fail on the frozen f9e7f613 build; reviewer fuzz
  ~407k ranges: head 0 violations, base 33. LogLogN.js 73293e41.
- Sources: be8bdea; SPEC A12; `.handoff/evidence/roaring-f1.md`, `roaring-f1-review.md`.

### #18 -- `_rangeKind` off by one at the 2,049th run *(FIXED 2026-11-05, G3-B3a)*
- r1 REJECTED 2 LITERAL: `_rangeKind` was off by one at a 2,049th run with n0 = 4,095, and the
  self-check missed the exact cap edges. Fixed with a PLAN S-3 erratum; r2 APPROVED.
- Sources: c95451c; HISTORY.md 2026-11-05 G3 burst 2.
- Rule: a capacity cap is tested AT the cap and one past it, in the self-check too.

### #19 -- The runOptimize crossover tie survived the vectors *(FIXED 2026-11-04, G1-B3)*
- The B1 reviewer found that the `<` -> `<=` crossover mutant survived; it is killed only by a
  tie row (U 184,942,592), not the 254 / 255 rows the brief had named. G1-B3 gained a
  runOptimize ties row and 3 must-fail tie mutants.
- Sources: 4d9c29a; HISTORY.md 2026-11-04 planner burst and G1 coder burst.
- Rule: a comparison's mutant is killed by the equality row; name the tie explicitly.

### #20 -- R0 draft boxed on bitmap predecessor / max; 12.11 bounds wrong *(FOUND 2026-11-04, research)*
- The base draft boxed 16 B/call on bitmap predecessor / max: a raw Uint32Array load fed into
  `clz32`; `| 0` fixes it. Summary reads were doubled (bitmap successor / predecessor 7, min 5).
  The 12.11 run / predecessor bounds were wrong (runs-2048 has 25, not 13).
- All fixed in `RoaringDraft.best.mjs` before the planners.
- Sources: 65b7d53; `.handoff/research/roaring/R0-FINDINGS.md`; HISTORY.md 2026-11-04 R0 session 1.

### #21 -- A corrupt vEB layout hangs instead of misanswering *(GATED 2026-11-02)*
- 7 of the B2 reviewer's 20 vEB mutants HANG (unbounded leaf scans). Mutation gates over the
  engine run in a Worker with a kill timer (vEB PLAN C-19); the later in-process V3 torture lane hung
  the same way and moved into a Worker (FILLER 1).
- Same unit: the absent delete stops at a header that proves the key absent where the literal
  vEB PLAN C-12 descended (F-B5-1); the maintainer ruled "Stop at header" and the count gate models it.
- Sources: ef16b2b; 48323bd; c455782; RESEARCH.md 14.7.

### #22 -- The count-ledger Meter failed open five ways *(FIXED 2026-11-05, G4-B1)*
- r1: `Object.keys` missed non-enumerable fields; the Proxy lacked descriptor traps; a query's
  write was undone before the hash compare. r2: the own-key set was frozen at construction
  (parked `g4-b1`). r3: no field-identity check (a replaced typed array was hidden by the
  restore), non-index keys passed the Proxy, the shape check compared names only. r4 APPROVED:
  25/25, each fix piece ablated fails exactly one test.
- Sources: 3768dfa; `.handoff/evidence/roaring-g4-b1-review.md`; `.handoff/archive/0.6.0/rejected/g4-b1.restored-*`.
- Rule: an instrumenting harness checks what the measured call can change -- keys, identity,
  descriptors, prototype -- both since construction and inside the call.

### #23 -- witness:roar: fail-open stats, unjudged x2, a parked chunk, an unknown kind *(FIXED 2026-11-05, G7-B1)*
- r1: `quant([1,2,3], 2)` returned undefined (now NaN); an unjudged x2 control could exit 0
  (A14: exit 2). r2: the sizing searched maxSmall against the minimal maxLarge, so a <= 64-key
  chunk parked in a large slot in 5 D groups, the timed container in two (parked `g7-b1`; A16:
  R0 maxSmall floor + a parked-chunk census). r3: the census counted any other `_kind` as no
  slot, and a non-integer `inconclusive` made NaN, so `NaN * 4 > cellsAll` was false -> exit 0.
- Sources: b271ee4; SPEC A14, A16; `.handoff/evidence/g7/g7-b1.md`.
- Rule: a verdict input is validated before the comparison; NaN through `>` is a pass.

### #24 -- RoarWitness gate had no teeth on shape, verdicts or units *(FIXED 2026-11-05 / 2026-11-06)*
- G7-B2 r1: `makeShape` never called (a qHas seed-salt mutant passed 16/16); iso / gc / ret
  verdicts forced ok passed (must-fails missing); the no-timing regex let `-0.12 ns` through.
  FILLER A24's r1 then REJECTED 3 LITERAL again: fail-open content, fail-open class, no must-fail.
- Sources: 96d7a46; 575aa88; `.handoff/evidence/g7/b2/README.md`; HISTORY.md 2026-11-06.

### #25 -- wbError read non-live rows and free pages as clean *(FIXED 2026-11-05, FILLERS t6)*
- r1: rows the top pyramid does not reach and a paged set's zero page were never checked. r2:
  the new `_runs` check had no control. The final gate kills an engine mutant (`_rangeFull`
  without `this._runs[m] = 0;`) that the frozen 88d5f5bd test passes 21/21.
- Sources: 52dae44 (landed with G4-B2); `.handoff/evidence/fillers-t6.md`.

### #26 -- A mutant that never ran counted as a kill *(FIXED 2026-11-04 / 2026-11-05)*
- G1-B5 r1: a non-parsing mutant counted as killed -> ABORT class (88e6cdc). vEB B4: a crashed
  mutant counted as a kill (48323bd). R0 harness r2: a crashed u1-teeth child passed. FILLERS
  t6 A12c: a hanging mutant's TIMEOUT counted as a kill on the frozen 34c8e28d test; a TIMEOUT
  now kills only with `mayTimeout: true` and its `want` reason seen.
- Sources: 88e6cdc; 48323bd; 52dae44; `.handoff/evidence/fillers-t6.md`; HISTORY.md 2026-11-04.
- Rule: a kill is the named FAIL reason, seen; abort, crash and timeout are their own classes.

### #27 -- Ops and keys drawn from one PRNG stream *(FIXED three times)*
- vEB B1 r1: shared PRNG, no coverage floor (e8999c9). vEB B5 r1: one PRNG for ops and keys
  (48323bd). U0 F1 r1: `fixpointStream` drew op and keys from one xorshift stream; fixed with
  `rkey = xs32(seed ^ 0x9E3779B9)` for all 11 key draws (be8bdea).
- Sources: e8999c9; 48323bd; be8bdea; `.handoff/evidence/roaring-f1-review.md`.
- Rule: independent op and key streams, every time; a reviewer checks it first.

### #28 -- Gates that passed without exercising their target *(FIXED 2026-11-04 / 2026-11-05)*
- G5-B1a: ops / gap lanes passed without running their method (0c51510). G5-B2: required
  controls matched across jobs, not per job (761005e). G5-B3a: the retention universe was
  posted from a constant; G5-B3b: counts printed, never asserted (11e7304). G3-B2a: coverage
  floors counted REQUESTED layouts, while C-5 never built a paged set at the planned args (C-25,
  ce1bf73). G5-B1b: the CR-box control read clean twice under load (be60851, #31).
- Sources: the commits above; HISTORY.md 2026-11-04 / 2026-11-05.

### #29 -- Doc claims no gate could see *(FIXED 2026-11-03 .. 2026-11-06)*
- G2-B1: the class JSDoc stated the direct byteLength for every set (DESIGN; C-23, 789f6d8).
  G4-B2: a JSDoc "never -1" was false after the shrink (52dae44). G6-B6a / B6b r1: 11 LITERAL,
  incl. present-tense unlanded gates and a "torture" source for an R0-only figure (f5b999f).
  vEB G4a: a shipped `.handoff/` path and an unmeasured SB WIN row (aea631e). G6-B6d / e r1:
  leaked `.handoff` paths and SPEC C-ids, a missing addRange write-order caveat (b90e054).
- Sources: the commits above; SPEC A4; HISTORY.md.
- Rule: DocSync checks numbers against the engine (C-26); every other claim names its gate.

### Pre-release audit 2026-11-06

Two blind auditors, one brief, on a `git archive` of b90e054 (LogLogN.js 0bc05f40): Opus 5.5
and Fable 5.1 (high). Neither found an engine wrong answer or a zero-GC breach (Opus: 2.94M
seeded ops on 980 sets; Fable: a seeded model, all 49 set-op kind pairs, 0 B/call controls).
Sources: audit/2026-11-06/TRIAGE.md; SPEC A19 (C-27 amended, C-28, C-29).

### #47 -- runOptimize() was not idempotent *(FIXED 2026-11-06, f97f1b0)*
- The bitmap branch re-encoded as runs whenever runs <= 2047, with no array compare
  (LogLogN.js:3153 at 0bc05f40); the next call turned the same chunk into an array (:3207).
  Repro: 2,400 keys in 2,000 runs: bitmap -> runs -> array. `_rangeKind` k = 3 mirrors it.
- No earlier gate compared two runOptimize() passes on a 2,049..4,096-key bitmap: runCase
  calls it 3x with no compare between passes, roaringFuzz's "idempotent" row is a FULL chunk,
  and the F1 fixpoint gate checks addRange's result (test/RoaringRange.test.js:247, :927;
  test/helpers/roaringFuzz.mjs:928 at b90e054).
- Fixed: the bitmap branch and `_rangeKind` k = 3 pick an array when card <= 4096 and card <
  2 x runs (SPEC C-28, ties in A20); an idempotence gate fails on 0bc05f40 (f97f1b0).
- Sources: audit/2026-11-06/opus-5.5_FINDINGS.md O-2; TRIAGE.md; SPEC C-28, A20; f97f1b0.
- Rule: a normalising operation is gated by f(f(x)) == f(x) on seeded states, not by one call.

### #48 -- A contract exception lived only in the ADR *(FIXED 2026-11-06, f97f1b0 / 787df11)*
- addRange can leave its first partial chunk as a large-slot array (n < 2r) where an add loop
  + runOptimize() gives small runs; runOptimize() keeps it, so the fixpoint gate holds. ADR
  0010 P-3 recorded the exception; the d.ts, JSDoc, README, llms.txt and CHANGELOG stated C-8
  without it.
- Sources: opus-5.5_FINDINGS.md O-3; SPEC C-27 (A19 amendment), A20 (JSDoc + RoaringRange row in
  f97f1b0); 787df11 (d.ts / README / llms / CHANGELOG / ADR).
- Rule: an exception is written wherever the rule is written, in the same unit.

### #49 -- A doc-gate exemption outlived its line *(FIXED 2026-11-06, 787df11)*
- DocSync still exempted README_B6D_LINE ("Later tiers (..., RoaringSet) are queued") after
  G6-B6d removed the line (b90e054); re-inserting the stale line left DocSync (R d) green.
- Sources: opus-5.5_FINDINGS.md O-4 (mutant run in a temp copy); 787df11.
- Rule: deleting a doc line deletes its exemption, and a must-fail proves the gate closed.

### #50 -- A DETERMINISTIC control flipped on host load *(FIXED 2026-11-06, 97e806c / 787df11)*
- torture's vEBTree CV7 box control read 72 B instead of 1,048,584 B in 1 of 2 runs on
  identical bytes (load1 ~40-50 vs 5-8), so `npm run torture` exited 1; README / llms said
  these count gates "do not depend on" host load. The lane tier is UNCHECKED (tf=UNCHECKED).
- Fixed for the true JIT-inlining controls only (vEBTree CV7, RoaringSet hi.*); CR-box, CV9 and CV2
  allocate at every tier, so their non-flip is a blind lane and stays FAIL (SPEC A21, 97e806c).
- Sources: fable-5.1_FINDINGS.md F-1 (two logged runs); NEXT.md FILLER 33; SPEC C-29, A21;
  97e806c (torture verdict); 787df11 (README / llms provenance).
- Rule: an UNCHECKED tier + a non-flipping JIT-dependent control = INCONCLUSIVE (exit 2), never
  FAIL or PASS; a control that allocates at every tier is not JIT-dependent.

### #51 -- Two blind auditors, disjoint findings *(process, 2026-11-05 / 2026-11-06)*
- 2026-11-06: Opus 5.5 found O-1..O-5, Fable 5.1 found F-1; zero overlap. 2026-11-05: the
  local Fable audit missed the cloud review's F1 (addRange kind), fixed in be8bdea.
- Sources: audit/2026-11-06/TRIAGE.md "Cross-auditor misses"; audit/2026-11-05/
  fable-5.1_TRIAGE.md; SPEC A12.
- Rule: a release audit runs >= 2 independent auditors on one frozen snapshot, then a triage
  that re-runs every reproduction.

### #56 -- A selftest injection bent its own copy, not the object production times *(FIXED 2026-11-18, B-B4 r2 + fix round, ab.mjs fe36d77b -> ff91a911, review r3 APPROVED; timed selftest PENDING)*
- `bent-bprime` (ab.mjs :1092, fe36d77b) built a separate bent column, `column(bFile, bp.concat(bent))`, while the P5 run timed the unbent `bprime` object (`{ ...bprime }`).
  Mutant `const bprime = column(bFile, [], "B'")` (P5 = B5, no B' at all) still exited ORACLE: survived (`b-b4/review-r1/REVIEW.md` blocker 1).
- Fix (B-A11 literal (1)): bend the P5 object itself, `col: { ...bprime, name: 'P-P5', text: bent.length === 0 ? bprime.text : applySubs('P-P5', bprime.text, bent) }`.
  Proven in scratch on fe36d77b (`b-b4/review-r1/fixcheck.log`: row still ORACLE, the mutant now ANCHOR); on r2 the row exits ORACLE (83cc75c0) and the mutant exits ANCHOR (`P-P5: sub`) at step t2, before the B-6 check; on 83cc75c0 the B-6 check fires first (`B': 0 x _lbArrBr`) (`b-b4/r2/mutants.log`, T2).
- Rule (Law 1): an injection must go through the object production uses; a fault bent into a private copy proves the copy, not the gate.
- Sources: `.handoff/evidence/roaring-search/b-b4/review-r1/REVIEW.md`, `b-b4/review-r1/fixcheck.log`, `b-b4/r2/mutants.log`, `b-b4/review-r2/REVIEW.md` (r3), `.handoff/PLAN-roaring-search.md` B-A11 / C-30.

### #57 -- A mutant judge that accepted either of two oracles let one wiring go *(FIXED 2026-11-18, B-B2 review r2)*
- B-B2 mutant M2 (E3 `_lutBuild` skipped in `_demoteBitmapToArray`) was judged killed by a `lut-inv` reason from EITHER the fuzz checkSet or the scripted rows (`test/RoaringLut.test.js` :82 is its row, `lut` mode).
  M2 is also killed by the scripted E3 rows; the fuzz checkSet emits `lut-inv` for it in 4 SCEN rows (`run spill on add`, `run spill on delete`, `edge 2048/2049 + walk down`, `best hysteresis + vf edges`; `b-b2/review-r1/m2fuzz.log`).
  So with checkLut's fuzz wiring removed (review's CL8) M2 stayed green; only M1 / M3 caught it (`REVIEW.md` r1).
- Review r1 REJECTED, CLASS LITERAL (spec B6 says "from the fuzz checkSet"). Fixed by naming the oracle per mutant: M1 / M2 / M3 now require `r.fuzzFails.some(/lut-inv/)`; the scripted rows stay as extra E-site coverage.
  Review r2 APPROVED (51 pass / 0 fail, 4 files): CL8 is now caught by M1, M2 and M3.
- Rule (Law 1): name the oracle per mutant; an "either" judge lets one oracle's wiring be removed silently.
- Sources: `.handoff/evidence/roaring-search/b-b2/review-r1/REVIEW.md`, `b-b2/review-r2/REVIEW.md`, `b-b2/B-B2.md`, `test/RoaringLut.test.js` :82.

### #60 -- Three gate-teeth defects in the Unit CP / B-B4c harness work: a crash read as a catch, an unpinned loop bound, an untested comparator *(FIXED 2026-11-18 .. 2026-11-26, CP review r1, B-B4c reviews r1 / r2 / r3, ab.mjs 8b8da2f8 -> 5e6cda3d)*
- (b) A must-fail judged by exit code counted a crashed oracle as a catch (Unit CP review r1, REJECTED LITERAL). `cp/must-fail.mjs` now counts a catch only on exit 1 WITH a `CP-ORACLE FAIL ... mismatches>=1` verdict line (`STOP IDENTITY` for the identity mutant); a crashed child is no catch. Tooth: a syntax-error patch (`let acc = 0 +;`, scratch only) reads SURVIVED (`cp/CP.md` "Review r1 fix"); must-fail.mjs 7df2f3a3 catches 5 / 5 (`cp/must-fail.log`: MUST-FAIL OK).
- (c) A bend at an interior LUT entry left the check's loop bound unpinned (B-B4c review r1, blocker B1, LITERAL): mutants M1b / M1c of `lutCheck`'s loop bound survived. Fix: bend the LAST entry (selftest row `bent-lut`, marker "LUT entry 32"; the entry-7 bend stays as `bent-lut-mid`) (PLAN B-A19, B-A20; `b-b4c/fix-r2/t05..t08`).
- (d) A per-lane control routing change needs a DETERMINISTIC tooth: a timing must-fail cannot pin it (r1 blocker B2, DESIGN: mutant `opCols = (d) => ctx.cols` passed the selftest). MAINTAINER RULED "Always on, per-injection table" (B-A19): `spinRoute` parses the spin counts from each composed SLOW text and compares them with a LITERAL `ROUTE_WANT` table (not the `PAIR_SPIN` / `E_SPIN` constants that build the columns); each spin injection declares its expected deviation in `ROUTE_DEV`; mismatch = exit 1 ANCHOR. Then the comparator itself needed in-process teeth: review r2 (REJECTED LITERAL) found head-blind (w1), "deviation must take" removed (w2), first-head-only (w4) and no-table-entry-accepted (w11) all survived every lane-level row; exact fix = 12 `classifierTeeth` lines (`b-b4c/review-r2/fix-b3.txt` aea2546d, +12 / -0 verbatim, 7b159222 -> 5e6cda3d); w1 / w2 / w4 / w11 each now exit 1 CLASSIFIER (review r3 APPROVED-PENDING-TIMED, then APPROVED by the maintainer's B-A21 ruling, see #62).
- Rule (Law 1): judge a mutant by the verdict it prints, not by a non-zero exit; pin the far end of every checked range; a gate that selects which control runs is itself a gate with its own mutants, so its comparator gets in-process teeth.
- Sources: `.handoff/evidence/roaring-search/cp/CP.md`, `cp/must-fail.mjs`, `cp/must-fail.log`, `b-b4c/review-r1/REVIEW.md` (B1, B2), `b-b4c/fix-r2/FIX-R2.md`, `b-b4c/review-r2/REVIEW.md` (r2, r3), `b-b4c/fix-r2/r3/teeth.log`, `.handoff/PLAN-roaring-search.md` B-A19 / B-A20 / C-28 / C-38.

### Pre-release audit 2026-12-07

Two blind auditors, one brief, on a `git archive` of d68b0b3 (LogLogN.js c435f38c): Opus 5.5
at high effort and Fable 5.2 at xhigh. Neither found an engine wrong answer, a stale offset
table, a hot-path allocation or a fail-closed breach. 11 findings raised (Opus 4, Fable 7) = 8
distinct after overlaps, all reproducing; judged 0 CRITICAL, 0 HIGH, 2 MEDIUM, 3 LOW, 3 INFO.
Both auditors: 3 of the 8 (T1, T3, T4); Opus only 1 (T2); Fable only 4 (T5, T6, T7, T8): Law
15 again. The fixes land in the audit fix burst 2026-12-07 (no commit id yet; builds are named
by file sha8). Sources: audit/2026-12-07/TRIAGE.md, opus-5.5_FINDINGS.md, fable-5.2_FINDINGS.md.

### #65 -- A branchless rewrite changed a private helper outside its callers' domain *(FIXED in docs 2026-12-07, audit fix burst; engine comment landed 2026-12-27, KN1 unit)*
- `_lb16(arr, base, len, lo)` at `len` 0: the v0.6.0 loop returned 0, the branchless body (Batch A,
  4954cc0) reads `arr[base]` and may return 1. Found by both auditors (opus-5.5-4 = fable-5.2-4,
  T4, INFO); unreachable: all 11 call sites pass `len >= 1` or are guarded (`has`: `w === 0`).
  Reproduced by the orchestrator: frozen v0.6.0 (baa2818d) NOT-REPRODUCED; after A (013f97a9) and
  after B (c435f38c) REPRODUCED. Parity had been proven on `len >= 1` only.
- Ruled "Docs + LEDGER, no engine edit" (maintainer, 2026-12-07): the `len >= 1` precondition is
  written in ADR 0010 (Addendum 2026-11-09); the one-line engine comment waits for the next engine
  edit (LogLogN.js stays c435f38c).
- Landed 2026-12-27 (KN1 unit): the comment is above `_lb16` in LogLogN.js.
- Rule: a rewrite's parity is proven over the old function's whole domain, or the narrower domain
  is written where the contract lives (the ADR), not only in a source census
  (`test/RoaringLb16.test.js` rows A-3 / B-10 pin the call sites).
- Sources: audit/2026-12-07/TRIAGE.md T4 and "Rulings"; opus-5.5_FINDINGS.md, fable-5.2_FINDINGS.md.

### #66 -- Doc copies of gated numbers were bound to nothing *(OPEN 2026-12-07; FILLER A2, not fixed in the audit fix burst)*
- 10 of 10 doc mutants survive DocSync and 2 of 2 controls die (opus-5.5-2, T2, LOW; static
  reproduction; the log is audit/2026-12-07/opus-5.5/work/batch5.log). The doc copies of the
  bytecode pins, the d.ts read bounds and the test totals are checked by no gate.
- The instance that reached the tree is T1: the README :981 and llms.txt :453-454 totals read 1287
  while the s4 gate log has 1320 / 1319 / 1 skipped; /release re-cuts them.
- This burst does NOT fix it: the maintainer ruled T2 a FILLER ("T5 now; T2, T6 FILLERS"). The
  fix is a DocSync block binding those doc copies to their gates.
- Rule (Law 9): a doc claim is gated, engine-derived, or removed; until FILLER A2 lands, the total
  and the pins in the docs are re-cut by hand at release.
- Sources: audit/2026-12-07/TRIAGE.md T1, T2 and "Rulings"; opus-5.5_FINDINGS.md.

### #63 -- A derived ceiling rested on a term nothing pinned *(FIXED 2026-12-07, audit fix burst)*
- HAS_TREE's 640 = 766 - 126 assumed `_mi` + `_lbRun` = 126 B from frozen A's texts, but neither body was
  pinned: `_mi` + `_lbRun` could grow 120 B with every Roaring gate and `gates:bytecode` green (fable-5.2-2,
  T5, MEDIUM). The same 30-line pad in `_lbRun` left RoaringBytecode 16 / 16 green (445 + 91 + 47 + 199 = 782
  > 766) while the same pad in `_lb16` failed 5 tests.
- Fixed (maintainer ruling "T5 now"): `_mi` 47 and `_lbRun` 79 pinned in `test/RoaringBytecode.test.js`
  (4496a32a, was 18c10a17) and in `test/tools/bytecode-gate.mjs` (9d8f2e30), the second oracle's copy; a row
  HAS_CHARGE (has + every body its text calls, per call site, <= 766 on any V8); must-fail controls LBRUNPAD /
  MIPAD, each failing HAS_CHARGE and its pin while HAS_TREE stays green; two gate rows PADDED-LBRUN /
  PADDED-MI in `test/gates/BytecodeGate.test.mjs` (393099b9). Measured with the file's own driver on
  V8 14.6, engine c435f38c (`.handoff/evidence/audit-070/unit-t.md`). Review r1's fix round made HAS_CHARGE
  fail closed on a call form it cannot key (mutants `this._cold (x)`, `?.(`, `['_cold'](`).
- Rule (Law 1, Law 3): every term of a budget is pinned or summed; a ceiling derived by subtraction is a
  gate only while each subtracted term is gated.
- Sources: audit/2026-12-07/TRIAGE.md T5 and "Rulings"; fable-5.2_FINDINGS.md; `.handoff/evidence/audit-070/unit-t.md`.

### #64 -- A pin in a script no gate runs went red unseen *(FIXED 2026-12-07, audit fix burst)*
- `demo/Demo.test.mjs` pinned the 0.6.0 engine sha (baa2818d); `npm run test:demo` has been red since Batch A
  (4954cc0) until the audit (29 tests, 28 pass, 1 fail), and neither `npm test` nor `verify` runs it
  (fable-5.2-7, T8, MEDIUM).
- Fixed (maintainer ruling "Re-pin + release step"): the pin re-cut to the engine c435f38c in
  `demo/Demo.test.mjs` (67ebae8e, was bb4dee76), and `npm run test:demo` is a named release step, re-cut with
  every engine change; the test forbids adding demo to `verify`.
- Rule (Law 1, Law 9): a check outside `npm test` / `verify` needs a named release step or it is not a gate.
- Sources: audit/2026-12-07/TRIAGE.md T8 and "Rulings"; fable-5.2_FINDINGS.md; `.handoff/evidence/audit-070/unit-t.md`.

### Pre-release audit 2026-12-26

### #77 -- A claim over a range was gated far from its end point *(FOUND 2026-12-26, pre-release audit, both auditors; T1, MEDIUM; FIXED 2026-12-26)*
- The claim is "the key guard loads no non-Smi field for in-range keys below 2^30". The B/call gate measured keys 5, 9 and
  777 on U = 2^20; the last key the claim covers, x === `_lo`, had no row.
- Mutant: `x > this._lo` -> `x >= this._lo` in 5 of the 25 guards (vEBTree delete / successor / predecessor, RoaringSet successor /
  predecessor; c8afa67b). It adds 16 B/call at x === `_lo` in the interpreter and Sparkplug, gives the same answers and the same bytecode
  sizes, and passes all 1,624 `npm test` tests (run by group, 1 skipped), `gates:bytecode` and torture. With all 25 guards
  changed the B/call gate still passes 51 / 51.
- The claim is true: both auditors measured 0 B for the guard at x === `_lo` on the engine 79cbbcd1.
- FIXED 2026-12-26: `test/BoxFreeBcall.test.js` has a second row per method at x === `_lo` (16.00 pinned on the StratifiedBitset and
  RoaringSet `successor` rows at interpreter and Sparkplug, else 0.00) and a must-fail copy with all 25 guards `x >= this._lo`.
- Rule (Law 1): a claim over a range gets a row at each end of the range; the off-by-one of each comparison is a named mutant.
- Sources: audit/2026-12-26/TRIAGE.md T1; fable-5.2_FINDINGS.md (fable-5.2-1); opus-5.6_FINDINGS.md (opus-5.6-3);
  audit/2026-12-26/triage/logs/ (repro.log, m1b-paged.log, m1b-mutants.log).

### #78 -- A limit that named one engine read as "not on yours" *(FOUND 2026-12-26, pre-release audit, both auditors; T2 / T8, LOW; docs fixed 2026-12-26; engine comments landed 2026-12-27, KN1 unit)*
- `LogLogN.d.ts` and ADR 0011 said "unoptimized code on a 31-bit-Smi engine may still allocate elsewhere". Node (32-bit Smi) does too: an
  unoptimized read of a `Uint32Array` word >= 2^31 boxes a 16 B HeapNumber, 16 or 32 B per call measured (a StratifiedBitset word with bit 31 set, the empty vEBTree header,
  a RoaringSet bitmap word); the 0.7.0 engine reads the same.
- At the audit the B/call gate read 0.00 on all 75 rows because its four keys {5, 9, 1000, 70000} never put such a word on a measured path: a zero
  from a path that never reads the trigger says nothing about the trigger.
- The older "hot methods allocate 0 bytes" sentences had the same hole; only `runOptimize` had been corrected. README, llms.txt and
  `LogLogN.d.ts` now say "in optimized code"; the comments in LogLogN.js wait for the next engine edit.
- Landed 2026-12-27 (KN1 unit): those comments now say "in optimized code". The same unit changed the
  bitmap -> runs loop of `runOptimize()` (RESEARCH.md section 24). Its timing result: the kill
  rule is met (RESEARCH.md section 24).
- Rule (Law 9, Law 8): a limit names its mechanism, or no engine at all; a 0 B claim names the condition it was measured in.
- Sources: audit/2026-12-26/TRIAGE.md T2, T8 and "Rulings"; fable-5.2_FINDINGS.md (fable-5.2-2, -6); opus-5.6_FINDINGS.md (opus-5.6-1);
  audit/2026-12-26/triage/logs/repro.log.

### #79 -- A cheap pre-check in front of a guard turned fail-closed into fail-open *(FOUND 2026-12-26, pre-release audit, Fable 5.2; T6, INFO; FIXED 2026-12-27, KN1 unit)*
- `x > this._lo && x >= this._u` skips the range check when `_lo` is missing: `x > undefined` is false for every x. With `_lo` deleted by
  hand, `add(U)` is accepted on all five classes for U < 2^32 (at 2^32 the uint32 check still rejects it); the 0.7.0
  engine throws RangeError. No public API makes such an instance.
- `!(x <= this._lo) && x >= this._u` falls back to the old compare. The auditor measured the same 25 bytecode sizes and 64 / 64 box-free
  tests with it (fable-5.2/work/mut/alt; not re-run in the triage).
- Fixed 2026-12-27 (KN1 unit): the 25 key guards read `!(x <= this._lo) && x >= this._u`. The same class
  was open in the StratifiedBitset and RoaringSet `successor` bound checks: in 0.7.1 (188941d / f3b4d595) with `_lo` deleted,
  `successor(U - 1)` answered 1048576 on a StratifiedBitset(2^20) holding {7} and 0 on a RoaringSet(2^32) holding {0}
  (holding {5}: 5); an empty set answered `undefined`. They read `!(x < this._lo) && ..` now.
  Gate: `test/BoxFreeParity.test.js`.
- Rule (Law 1): write a fast accept as "accept only if the test is true", never as "check only if the test is true": undefined and NaN
  must land on the slow, checking side.
- Sources: audit/2026-12-26/TRIAGE.md T6 and "Rulings"; fable-5.2_FINDINGS.md (fable-5.2-4); audit/2026-12-26/triage/logs/repro.log.

### #80 -- A child wrote an end-of-run protocol that its judge never read *(FOUND 2026-12-26, pre-release audit, Opus 5.6; T4, LOW; FIXED 2026-12-26)*
- `test/helpers/bcallChild.mjs` keeps exit code 3 until its END line is printed. `test/BoxFreeBcall.test.js` reads neither: with a throw
  added before END, every real child dies after its rows and 51 / 51 tests pass.
- Fable 5.2 saw the same gap and did not report it as a finding, because it found no reading that the gap hides today.
- FIXED 2026-12-26: the judge requires exit code 0 and exactly one well-formed END line, each with a must-fail transcript.
- Rule (Law 1): a child's verdict needs its exit code AND its end marker, with a must-fail fake for each; a protocol nobody reads is a comment.
- Sources: audit/2026-12-26/TRIAGE.md T4; opus-5.6_FINDINGS.md (opus-5.6-4); fable-5.2_FINDINGS.md "Not reproduced".

### Scoped audit 2026-12-27

### #82 -- The other half of the same guard is still fail-open, on `_u` *(FOUND 2026-12-27, scoped audit, both auditors; U1, INFO; DEFERRED by ruling R1; FIXED 2026-12-30, unreleased, for 0.8.0)*
- With `_u` missing or NaN, the 25 key guards and 2 bound checks accept keys >= U: `x >= this._u` is false for every x.
  Pre-existing, the same in 0.7.1. Unreachable through the public API. The class of #79.
- Closed form: `!(x < this._u)`; in the bound checks `!(i < this._u)` / `!(x + 1 < this._u)`. All 25 bytecode sizes stay the
  same with it (Fable 5.2). With only the 25 key guards changed, the exact pins of vEBTree and RoaringSet hold (Opus 5.6).
- DEFERRED by ruling R1 to the next engine edit. NOT in 0.7.2: 0.7.2 ships the engine code both auditors checked.
- FIXED 2026-12-30 (unit BF-84, unreleased, for 0.8.0): the 25 key guards and the 2 bound checks have the closed form.
  Same answers, all bytecode sizes unchanged (V8 14.6; REPORTED). Gate: `test/BoxFreeParity.test.js`, 54 `_u` cells.
- Lesson: `rank()` of the unreleased rank / select unit already had the closed form. After the edit, the anchor of one
  mutant in `test/RoaringRankMutants.test.js` was no longer unique (1 hit became 26), and the guard text that the slip
  control and the text census count is there 26 times, not 25. Before such an edit, a sweep for text that breaks must
  also grep for anchors on the NEW text.
- Rule (Law 1): the rule of #79 applies to every operand a guard loads, not only to the one a finding named.
- Sources: audit/2026-12-27/TRIAGE.md U1 and "Rulings"; opus-5.6_FINDINGS.md (opus-5.6-2); fable-5.2_FINDINGS.md (fable-5.2-1).

### #83 -- The property a new field was added for had no gate *(FOUND 2026-12-27, scoped audit, both auditors; U2 = BF-77, LOW; FIXED 2026-12-28, ruling R2)*
- `_lI32` and the `e === -2147483648` branch of `runOptimize()` exist only so that the edge walk does not box in unoptimized
  code. A build with neither gives the same answers and passed all of `npm test` and torture (Opus 5.6). A build that keeps
  both but reads the words through the `Uint32Array` also passed all of `npm test` (Fable 5.2).
- The changelog called the 0 B figure "REPORTED, no gate": honest wording, but an allocation count is in the DETERMINISTIC tier.
- FIXED 2026-12-28: `test/RoaringRunAlloc.test.js` reads the exact bytes of one whole interpreted call on three bitmaps. The
  expected bytes were derived by hand from the source before the first run (Law 2). Must-fail builds: no `_lI32` read, no
  branch.
- Limit: it reads the sum of the count loop and the walk. A box moved from one to the other reads the same.
- Rule (Law 1): when a change is made for a property, the gate for that property lands with the change; "no gate" beside a
  DETERMINISTIC claim is a finding, not a tier.
- Sources: audit/2026-12-27/TRIAGE.md U2 and "Rulings"; opus-5.6_FINDINGS.md (opus-5.6-1); fable-5.2_FINDINGS.md (fable-5.2-2).

### Scoped audit 2026-12-31

### #89 -- A count past 2^31 boxed once per loop step, and the docs said once per call *(FOUND 2026-12-31, scoped audit, both auditors; T1, MEDIUM; `select` fixed for TurboFan, the rest documented; unreleased, for 0.8.0)*
- On the set of all 2^32 keys, `select(2^32 - 1)` allocated 524,304 B per call in TurboFan code; `rank` and the set-op sizes 8 to 16 KB per call in Maglev code. No answer was wrong.
- Mechanism: one tagged loop variable. `let r = k` started as the caller's HeapNumber, so every `r -= n` made a new one.
- FIXED in `select`: `let r = +k`. It reads 32 B per call in TurboFan code (gated, `test/RoaringRankAlloc.test.js`).
- NOT fixed in Maglev code: there `select` still reads about 524 KB per call, with and without the `+` (review r3).
- Trap: the fix was first described as a fix for the call. It holds in one tier only, so every sentence on it names the tier.
- Rule (Law 9, Law 14): an allocation claim names the tier it was read in, and its gate checks that tier. In no law yet: a count that can pass 2^31 starts as a double.
- Provenance: Node v26.8.2, V8 14.6, darwin arm64, 2026-12-31; bytes, not time. The Maglev figures are REPORTED: two auditors (rank, set ops) and review r3 (select, natural tier-up). Only the 32 B is gated.
- Sources: audit/2026-12-31/TRIAGE.md T1; `.handoff/evidence/isx/reviews/review-code-D-r3.md`, `hd-RoaringRankAlloc-1.log`.

---

## C. Measurement lessons

### #30 -- The quiet lock is a host fact: BUSY means PENDING *(standing)*
- vEB burst 4: the closing verify found the lock BUSY at two checks (lite-signal); not retried
  in a loop; one run after the commits. Roaring burst 4: every timed channel PENDING while
  lite-fastbit32 held the lock 02:39-~05:50Z. Burst 7: the closing verify BUSY -> PENDING.
- Sources: HISTORY.md 2026-11-03 vEB burst 4, 2026-11-05 burst 4, 2026-11-06 burst 7;
  `.handoff/evidence/veb-g4bi-verify-2026-11-03.log`.

### #31 -- PRELIMINARY is not QUIET: load flips gates that look deterministic *(standing)*
- CV7 bigSucc flaked on every heavy-load run (load1 48-118) and flipped at load1 <= 6
  (FILLER 33); it flaked once at load1 92 in the G2 burst and passed at 3.8.
- The G5-B1b CR-box control read its transient half clean twice under load (an all-surviving
  box); the fix is a throttled heap-slot box, ~458,7xx B per window.
- Sources: HISTORY.md 2026-11-04 G2 burst, 2026-11-05 G3 burst 1 and burst 3; be60851.
- Rule: a control's signal must survive the loaded host the suite actually runs on.

### #32 -- KILL_MS sized from a quiet guess timed out on a loaded host *(FIXED 2026-11-05, U-0)*
- KILL_MS 120,000 timed out the live direct-setops / paged-setops / mixed-pair torture jobs at
  load1 17.9 -> 25.1. New rule: max(120,000, 4.5 x the slowest COMPLETED job wall), rounded up
  to 10 s: 4.5 x 90.5 s -> 410,000. The driver's own "550000" counted a 120 s TIMEOUT wall as a
  job wall; not used. Must-fail: 18/18 jobs at 300 ms -> TIMEOUT, exit 1.
- Sources: be4b770; `.handoff/evidence/roaring-u0-killms.md`; `.handoff/evidence/burst-close/README.md`.
- Rule: a timeout never takes a timed-out wall as its input.
- 2026-12-30: KILL_MS is 550,000 by the same rule (sixth set-op lane: 38.3 s -> 50.9 s at low load,
  x 1.329 on the 90.5 s job = 120.3 s, an estimate; x 4.5, rounded up). The equal number is a
  coincidence, not the rejected timed-out figure.

### #33 -- The x2 control shared its instance with a third runner *(FIXED 2026-11-06, FILLER A24 / SPEC A18)*
- G7-B3 attempts 1 and 2 exited 2 ONLY on the x2 cell (D w16 n4096 successor): SB-AA / SB
  drifted HIGH both times (x1.110, x1.188) while SB-x2 / SB sat in band (x1.760, x1.784). That
  cell alone ran a 4th runner on the SB instance.
- Fix: SB-x2 on its own StratifiedBitset (a shared instance is a FAIL); ONE --strict attempt 3:
  exit 0, x2 x1.695, 3 / 147 INCONCLUSIVE. Lost: shipping G6 with no timing, quoting attempt 2
  as INCONCLUSIVE, a blind third attempt.
- Sources: 575aa88; SPEC A18; `.handoff/evidence/g7/a2/g7-b3.md`, `.handoff/evidence/g7/a3/`.
- Rule: a systematic exit on the same cell twice is a harness question, not a re-run.

### #34 -- The witness --veb drift trip was lane-structural *(DIAGNOSED 2026-11-03)*
- Both QUIET FULL runs exited 2 at probe round 100 / 103 of 615; 4 instrumented runs fired too
  (6 / 6). The probe carries a scenario-family modulation (random-key runs above the median,
  leaf-far + SH1 band runs below, gap 3.9 - 8.2 %); a synthetic lane-shaped series fires at
  +-4 %. Ruled out: warm-up residue, shared JIT feedback, GC.
- Per-cell spread across the 4 QUIET logs reached 171.3 % (SH1 successor past max, w = 32);
  6 / 38 verdicts disagree, so docs quote min-max ranges, never one run.
- Sources: b483bd9; c227030; RESEARCH.md 14.9; `.handoff/research/veb-drift-2026-11-03.md`.

### #35 -- Bytecode budgets: EXPECTED inlining is not TRACED inlining *(standing)*
- vEB G4b-i: "never inlined" was EXPECTED, not traced. Traced on V8 14.6 / node v26.8.2
  (Maglev 100 B, TurboFan 460 B): every decision on successor / predecessor = "exceeds bytecode
  limit"; TurboFan declines delete; has / add inline. The sb inlining check on the default
  `--fn` list is NO-VERDICT; the padded control DIFFs.
- RoaringSet G4-B2 dropped the dead miss exits: succ 647 -> 610, pred 785 -> 727, NextGEQ
  411 -> 363, PrevLEQ 373 -> 332 B, 0 count rows moved. G4-B3 pins every hot body.
- Sources: edcf851; `.handoff/evidence/veb-g4bi-inlining-trace-2026-11-03.log`;
  `.handoff/evidence/veb-g3-inl-*.log`; 52dae44; ac50b34; DECISIONS P-5.

### #36 -- Counts are not time; a searched maximum is a lower bound *(standing)*
- 14.8: vEB reads fewer words only where a header answers (min / max 1 vs SB 2 - 7); SB reads
  fewer everywhere else (has 1 vs 3 - 5). The sweep says what to time, not what users feel.
- R0 U1 counts are "lower bounds by search"; the PROPOSAL r1 review required the count tier
  to say so ("LOWER bounds found by search").
- Sources: 366605b; RESEARCH.md 14.8; `.handoff/research/roaring/R0-FINDINGS.md` (U1);
  HISTORY.md 2026-11-04 PROPOSAL pass.

### #37 -- A probe baseline is bimodal across fresh Workers *(FIXED 2026-11-03, fillers-1-2)*
- vEB PLAN A9 read the nsExcess offset (~-1,088) as baseMin; the real baseMin was ~2,872 B, so the STOP
  line (2,048) and the ceiling margin were wrong (DESIGN REJECT, parked). The probe: 40 fresh
  Workers, cold 1,784 x24 / 2,760-2,872 x16, warm 1,784-1,816. vEB PLAN A12: warm once at the call site,
  NS_BASE_MAX by formula from a measured warm max (4,096); a cold 8,192 ceiling was rejected.
- Sources: c455782; HISTORY.md 2026-11-03 vEB bursts 5 and 6.
- Rule: measure the baseline distribution before setting a bound on it.

### #38 -- The R0 harnesses needed their own review before their numbers counted *(2026-11-04)*
- U2 round 2 fixed two fairness bugs (a knob-aware fit; a generous-pool runOptimize lane). The
  harness review r1 found a shared step call site behind the hi.has flake, a fail-open GC
  window and nsBase drift; r2 found the eval cache still shared the site. After r3: U4 verdicts
  55 / 55 identical across two sequential base runs.
- Sources: 65b7d53; HISTORY.md 2026-11-04 R0 sessions 1 and 2.

### #39 -- Iterate on targeted tests; prove at the boundary *(standing)*
- Re-running the full suite on every coder iteration wasted wall time; one full run at burst
  end caught everything in lite-loglogn ("good"). Each burst records a boundary `npm test`
  (e.g. 1098 = 1097 + 1 skip, 0 fail, HEAD + U0 + G5-B4) and a closing verify.
- Sources: ~/.claude/LESSONS.md 2026-10-12; HISTORY.md 2026-11-05 bursts 4-6;
  `.handoff/evidence/burst5/`, `burst6/`, `burst7/`.

### #52 -- A 37 B callee growth at 2 sites crossed the caller's cumulative TurboFan budget *(FIXED 2026-11-09, RoaringSet search Batch A)*
- Mechanism: with a 98 B `_lb16` (v0.6.0: 61 B), `has` dropped out of a mixed-kind caller loop:
  has@TF charged 322 B, 452 + 322 = 774, x1.2 reserve = 929 > cumulative 920 (v0.6.0: 700,
  x1.2 = 840). 700 + 2 x (body - 61) <= 766 (766 = floor(920 / 1.2)) gives body <= 94 B.
- Why nothing saw it: the single-kind trace (Law 3 / #35) and torture's 4-kind `hi.has` lane.
  Consequence measured: 16.04 vs 0.04 B/op on keys >= 2^31 in a 7-kind (`mix hi`) loop. The
  16.04 applies to `mix hi` ONLY and read in 13 of 15 concurrent-recompilation runs and 6 of 6
  sync runs of the 98 B control. The reviewer's boundary measurement: 94 B reads 0.0447, 95 B
  reads 16.04 (`mix hi`, pinned flags, sync, 2 runs each; review r2's own probe, no log on disk, load not recorded).
- Fix: sign-shift body, 91 B; gate `_lb16 <= 94` in `test/RoaringBytecode.test.js`. It is a
  bytecode-size gate, not a JIT-decision gate (Law 14). The `mix hi` B/op itself is not gated: hibox.mjs is evidence, not a test.
- The measurement trap: hibox.mjs read 0.0459 even with `--no-turbo-inlining` on default
  semi-space flags (the probe was blind), so only runs with `--min-semi-space-size=4
  --max-semi-space-size=4` count. One concurrent 0.04 read proves nothing for the 98 B control.
- Provenance: PRELIMINARY host (load1 3.28-8.34, baseline 2.21), V8 14.6, 2026-11-08. No timing
  claim about the branchless search is made. Sources: `.handoff/evidence/roaring-search/a-fix/`,
  `a-fix.md`, `review-r2.md`, `.handoff/evidence/roaring-search/boundary/inl-mix.log` (the 322 / 452 + 322 / 700 numbers).

### #53 -- The add + delete slowdown is the search result feeding the move *(MEASURED 2026-11-10, spike S10; cost ACCEPTED by the maintainer 2026-11-10)*
- Batch A's branchless `_lb16` reads 0.355..0.524 of the old body on `has`, but `add(x)` + `delete(x)` of an absent key reads 1.089..1.224 SLOWER at 16..2,048
  keys. A kernel with both bodies verbatim and no RoaringSet reproduces it (1.189 / 1.185 / 1.104 at 16 / 128 / 2,048, QUIET).
- Three hypotheses, all out by rules fixed before their runs: H3 integration (P0 reproduced without the set; traced inlining identical, old and new, three kernel shapes);
  H1 repeat prediction (no writes: new stays 0.408 / 0.473 / 0.501 of old on repeated keys); H2 aliasing (moves on a twin the search never reads: 1.191 / 1.215 / 1.154, still SLOWER).
- The mechanism, H4, a rung added by the maintainer after P2: on the same twin layout, positions taken from the search's `j` read SLOWER (1.193 / 1.191 / 1.105), and positions taken from a
  precomputed reference read FASTER (0.902 / 0.757 / 0.886), `j` still computed and checked. The old column does not move between the two lanes; the new column drops 14.3 to 38.0 ns per pair.
  So the cost is the data flow from the search result into `copyWithin`: the old body's result comes out of predicted branches and its move does not wait. This names the flow, not the queue or stage beneath it.
- Rule: a branchless search's time is not its caller's time. Its result is data at the end of a chain of loads, and whatever consumes it waits; time the consumer.
  Measurement trap: a move-length axis at a fixed key position gives the old body a fixed search path, so that axis compares predictability, not moves (`end:m` +52 to +97 ns against `bnd:m` -14 to +35 ns).
- Provenance: Apple M4 Pro only, V8 14.6. Two runs of each rung: first P0 QUIET, P1 / P2 / P2b PRELIMINARY (load1 2.95..4.05); then all four in one `quiet-lock run --strict` hold, 2026-11-10 00:21..00:24Z, exit 0, selftest 5 / 5, host QUIET at the lock (load1 2.86, baseline 2.21); load1 2.81 at the first PROV line and 3.19..3.78 at the later ones (the run itself included), one other node at 12.8% at one PROV pair (`logs/strict-1.log`). The figures above are the first run; the strict run reads P0 1.239 / 1.147 / 1.117, rep 0.411 / 0.465 / 0.493, twin 1.188 / 1.182 / 1.133, `jfed` 1.186 / 1.166 / 1.118, `jfree` 0.910 / 0.746 / 0.880, new column drop 15.9 to 41.1 ns. All 12 kill-rule verdicts match between the two runs.
  A branch-prediction or memory-ordering finding does not transfer to another CPU by assumption. Not fixed: the maintainer accepted the cost ("Accept, do Batch B", 2026-11-10), so it stands as Batch B's baseline. Reopening it needs a PROPOSAL inside `_lb16 <= 94` and `has` 452 B.
- Sources: `.handoff/research/roaring-pair/` (INTAKE-2026-11-09.md, PROGRESS.md, pair-lab.mjs, logs/p0-1.log, p1-1.log, p2-1.log, p2b-1.log, inl-*.log); RESEARCH.md section 18.

### #58 -- A control whose premise is a speed relation between two builds died when the engine got faster *(FIXED 2026-11-18, B-B4 r2 + fix round, ab.mjs fe36d77b -> ff91a911, review r3 APPROVED; timed selftest PENDING)*
- The selftest row `slowed-tree` timed the tree plus a 128-iteration spin (SLOW - A ~= 43 ns, the spin's cost) against frozen baa2818d, on the premise tree ~= frozen, so the spin alone decides the verdict.
  On the Batch B tree (0c946a9, LogLogN.js c435f38c) that premise is gone: the tree reads ~2.4x faster than frozen on PRELIMINARY runs (review r1's inference from the 43 ns spin; `pred-hit:2048` reads tree/frozen 0.316 in the same runs), so tree + spin lands on frozen.
- Measured: `has-miss:4095` tree/frozen 0.985 [0.983..0.987] (harness a8d2818f, `slowed-frozen.log`), 1.020 [1.007..1.030] (harness fe36d77b, `slowed-new.log`), 0.977 (selftest, from review r1); AA in band 4 / 4 per log (0.980..1.022 across the two logs),
  SLOW alive (1.47..2.10 across all lanes), exit 0, so the measurement held and the row was dead by design. All three reads are PRELIMINARY (load1 7.63 / 11.31 / 9.32, the last `b-b4/selftest.log`; baseline 2.21); no number here is a timing claim about the engine.
- The reader (ab.mjs :1352, fe36d77b) labelled that exit-0, in-band, SLOW-alive miss LOAD-DEFEATED (= PENDING): a design failure hidden as host noise. T-A5 (iii) cites the row as part of mode b's FAIL-side proof, so that leg was missing.
- Fix, ruled by the maintainer ("Twin baseline", 2026-11-18; PLAN-roaring-search.md B-A11 / CURRENT C-30): time tree + spin against an unmodified TWIN of the same text through the same lane runner. Exit 0 with AA in band and SLOW alive but the ratio missed = FAIL.
  On r2 the teeth are in-process: restoring the old reading (exit-0 miss = LOAD-DEFEATED), dropping the band check, the exit-2 branch or the lane-set check each exits CLASSIFIER (`b-b4/r2/mutants.log`, T1 rows). The exit-2 half was still open at ff91a911 (every VOID reason read LOAD-DEFEATED); the maintainer ruled a deterministic VOID (ALLOC, NOT-TF, NAN, EMPTY, GC-WINDOW) reads FAIL (B-A13 (2), C-47); unit B-B4b (ab.mjs 8b8da2f8, review r2 APPROVED 2026-11-18) closes it once installed.
- Rule (Law 6, Law 1): a control whose premise is a speed relation between two builds is void the day the engine moves; build the control against a twin of the same text, and treat an in-band, alive-control miss as FAIL, never as load.
- Sources: `.handoff/evidence/roaring-search/b-b4/review-r1/REVIEW.md` (blocker 3), `b-b4/slowed-frozen.log`, `b-b4/slowed-new.log`, `b-b4/selftest.log`, `b-b4/r2/mutants.log`, `b-b4/review-r2/REVIEW.md` (r3), `b-b4b/review-r1/REVIEW.md` (r2), `.handoff/PLAN-roaring-search.md` B-A11 / C-30 / B-A13 / C-47.

### #61 -- A SLOW control sized for one lane family died on a lane ~50x costlier, and smoke never evaluated it *(FIXED 2026-11-18 / 2026-11-26, B-B4c, ab.mjs 8b8da2f8 -> 5e6cda3d; strict pair 1 VOID)*
- Mode b strict pair 1 (2026-11-18 07:11Z / 07:12Z, host QUIET: load1 1.40 / 1.59, baseline 2.21, busy none; `mode-b/run1.*`, `run2.*`) exited 2 `AB VOID SLOW-DEAD`: E3 SLOW 1.178 [1.169..1.188] / 1.168 [1.162..1.185] against the rule med > 1.25 and q1 > 1.10. E2 and E3 shared one SLOW column, an 8192-iteration spin at the `_lutBuild` header. E2 B5 reads 250.12 / 252.20 ns per call (SLOW 10.329 / 10.323x), E3 B5 12,639.33 / 12,775.39 (about 50x), so the same spin added ~0.17x on E3 (B-A17). Every other lane's AA and SLOW were in band. No number was quotable; verdict PENDING.
- Why no earlier gate saw it: smoke never evaluated SLOW, so the Unit CP and B-B4 smokes could not show it.
- Fix, ruled by the maintainer ("Per-lane E spin, B-B4c", B-A17): `E_SPIN { E2: 8192, E3: 32768 }`, smoke evaluates `slowOk` on every lane (a dead control fails smoke), plus the always-on routing check of #60 (d). E3 SLOW after the fix: 1.708 [1.657..1.744] (run4), 1.754 [1.665..1.833] (run5); E2 stays 10.350 / 10.077 (`mode-b/run4.log`, `run5.log`).
- Rule (Law 6, Law 1): a control sized from one lane family is a guess about every other lane; size it per lane from a measured cost, and make smoke evaluate the control on every lane it will run on.
- Sources: `.handoff/evidence/roaring-search/mode-b/run1.log`, `run2.log`, `run4.log`, `run5.log`, `.handoff/PLAN-roaring-search.md` B-A17 / C-28 / C-39.

### #62 -- Small-K timing rows in a selftest read LOAD-DEFEATED in 2 of 3 runs on a QUIET host *(MEASURED 2026-11-26, B-B4c r3 confirm; ruled B-A21)*
- Rows with K = 1 (`e3-old-spin`, mode a smoke) have no median to absorb a bad round, and K = 5 (`slowed-tree`) only a median of five rounds, against K = 11 in a real run. Three selftest runs (harness 7b159222, then 5e6cda3d twice; 5e6cda3d adds only the 12 classifierTeeth lines): 20 / 20 (2026-11-26 08:27-08:30Z, `b-b4c/fix-r2/selftest.log`, load1 1.49 at the end); 19 / 20, LD `e3-old-spin` (09:17Z, `fix-r2/r3/run1-0917Z/selftest.log`, load1 2.66 at the end; its K = 1 SLOW read alive at E3 1.352, an alive read the row cannot tell from load); 19 / 20, LD `slowed-tree` (09:23Z, `r3/run2-0923Z/selftest.log`, load1 1.92 at the end; AA in band 3 / 4). A different row each time; quiet-lock read QUIET at each start, and the 15-minute load average was 7.5 before run1 (a sibling package's verify). Run1's mode a smoke also read SLOW-DEAD at `has-hit:mixkind` 1.183 (exit 2). No run had a FAIL row.
- MAINTAINER RULED "LD = PENDING, run the pair now" (B-A21): the r3 confirm passes on 0 FAIL rows + every deterministic row PASS + clean parity; a LOAD-DEFEATED timing row reads PENDING, not a stop. B-B4c APPROVED on 5e6cda3d, strict pair run4 / run5 followed (run3 exit 76, refused NOISY, measured nothing).
- Rule (Law 6): a small-K timing row is evidence, not a deterministic gate; the deterministic rows carry the verdict, and the timing rows read PENDING under load. Three runs are a sample, not a rate.
- Sources: `.handoff/evidence/roaring-search/b-b4c/fix-r2/selftest.log`, `fix-r2/r3/run1-0917Z/`, `run2-0923Z/`, `.handoff/PLAN-roaring-search.md` B-A21 / C-39.

### #67 -- A HANG verdict that was the harness *(MEASURED 2026-12-07, audit Fable 5.2)*
- On Node v26.8.2 / V8 14.6 a child that calls `process.exit()` while a background Maglev compile
  job waits for a GC can deadlock in `uv_thread_join`: 3 of 13 short failing runs with piped stdio,
  0 of 6 with file stdio (audit/2026-12-07/fable-5.2/work/out-q-exitprobe.txt, two `sample` dumps).
  Rows the auditor had labelled HANG were that, not mutant behaviour.
- Rule (Law 1, Law 6): classify a child from its output, never from a hang; set
  `process.exitCode` instead of calling `process.exit()`; cap the child with a timeout.
- Sources: audit/2026-12-07/TRIAGE.md "Not findings, recorded" (harness trap).

### #69 -- An allocation verdict read non-zero only after other cells had run: a non-Smi field loaded by unoptimized code *(MEASURED 2026-12-08, Benchmark-ADOPT burst 4; engine change DEFERRED by the maintainer; done in ba77fd9, see #73)*
- In the 40-cell quick in-process bench run, YFastTrie / D6 (delete-then-add churn, U 2^20) read
  16 B per 512 ops at n 256 (0.03125 B/op, 3 of 3 runs); the same cell read 0 in a one-cell
  process and in the spawned `--cell` child.
- Cause, measured: the load of `this._u` in the key guard of XFastTrie.add / delete
  (LogLogN.js:596 / :634 at 8b8072bd, reached from YFastTrie._split / _shrink) allocates one 16 B
  HeapNumber per call while that function has no optimized code AND the `_u` field of the class
  holds a non-Smi number. The field turns non-Smi for every instance of the class once one
  instance is built with a universe that arrives as a HeapNumber (`2 ** w` computed at run time,
  benchmark/Witness.mjs:503, reached by D1 of every member) or with a universe >= 2^31.
  Reproducer (engine only, add pinned unoptimized by `%NeverOptimizeFunction`): 16.000 B per
  add(present) call after `new XFastTrie(2 ** 12, 16)` or `(2 ** 32, 16)`, 0 after
  `new XFastTrie(4096, 16)`; non-zero 5 of 5, control 0 of 5, re-run once by the orchestrator.
  Forcing Maglev or TurboFan code returns the reading to the fresh one. The heap sampler puts
  the bytes on `_split > add`, only in a polluted process. Node v26.8.2, V8 14.6, arm64, pointer
  compression off; byte counts, 7 lock holds, host PRELIMINARY.
- Not measured: why the cold function stays unoptimized for more than 1 M ops; the same guard
  shape in the other classes and in YFastTrie's own methods; a pointer-compressed engine.
- Trap: an allocation reading depends on the tier of a COLD function and on a per-class field
  state that any earlier instance can change. A zero read in one process is not a zero for
  another process.
- Rule (Law 6, Law 8): an allocation verdict is taken in a process that has run exactly one cell
  (one cell per child, as `npm run bench` does); a process that has run other cells reports its
  reading as a reading, never as the verdict.
- Ruled (maintainer, 2026-12-08, Law 12): LogLogN.js is not changed inside Benchmark-ADOPT; a
  research-first engine unit follows the program (a bound guard that boxes at no tier:
  canonicalize at the store, or keep U - 1 as int32 bits -- only the second covers U >= 2^31).
  The bench keeps one cell per process and A5 stays a spawned-child gate (bench PLAN AD-26).
- Sources: `.handoff/research/d6-yft/REPORT.md` (repro.mjs, table1.txt .. table4.txt, prof.txt,
  decisive.txt, verify-orchestrator.txt); `.handoff/evidence/bench-adopt-3/a-b2-cells-2.txt`;
  `.handoff/PLAN-bench-adopt.md` AD-25, AD-26.

### #73 -- A field's boxing reading is a per-class, per-lifetime, per-engine fact: the `_u` guard research *(MEASURED 2026-12-09 / 2026-12-10, Box-free guard research burst; E-c RULED 2026-12-10; LANDED 2026-12-26, ba77fd9, LogLogN.js 79cbbcd1)*
- Every `_u` KEY guard of all five classes (has / add / delete / successor / predecessor; 25
  methods) allocates one HeapNumber per `_u` load while the method runs without optimized code AND
  an instance of that class holding a non-Smi universe is ALIVE: 16 B on node v26.8.2 (32-bit Smi),
  12 B on a pointer-compressed Electron 44.9.1 engine (pc measured: XFastTrie has / add / delete),
  where the trigger already starts at U = 2^30. When the last such instance dies and a GC runs, a
  new Smi instance reads 0 from its first call (R0 drop rows) -- #69's "for every instance of the
  class once one instance is built" holds only while one is reachable. The set-op / range `_u` loads
  (LogLogN.js:3513, :3540, :3567, :3578, :3887) were not measured.
- `node --expose-gc` alone reproduces it (no natives): the first ~2,560 add(present) calls of a Smi
  instance read 16 B each while one `2 ** 12`-universe XFastTrie is alive; the D6-shaped add +
  delete path tiers up after 128 calls. The D6 tail's stall (~2,150 inner add calls, no tiering
  line) is not reproduced.
- test/torture.mjs and the X / Y perf files DO build non-Smi-universe instances (2^31, 2^31 + 1,
  2^32: torture :745, :1409, :1437, :2163, the roaring workers :431 / :432 and :1247; XFastTriePerf
  :105, YFastTriePerf :117): their zero readings are claims about their own process order. The
  bench's HeapNumber is born at Witness.mjs:503 `2 ** w` and Subjects.mjs:234 `[universe, n]`
  (double elements box the capacity too), D7 at Dimensions.mjs:721-722.
- On the pc engine, unoptimized HEAD code with a Smi universe also allocates outside the guard;
  those bytes decay at a pinned tier (interpreter 0 by window 7; Sparkplug has still 24 at window
  7), site not located.
- Options on XFastTrie copies (parity PASS for all; MUT failed the oracle): E-a canonicalize at the
  store still boxes with a U >= 2^31 instance alive (OUT); E-b2 sign-flipped int32 bound is never a
  Smi on a 31-bit-Smi engine and reads worse than HEAD there; E-d typed-array bound boxes on a U
  2^32 instance; E-c (an always-Smi `_lo` = min(U - 1, 2^30 - 1) pre-check, `_u` loaded only for
  keys above `_lo`) reads 0 at every tier for in-range keys below 2^30 on node (measured: key 5) and
  removes the guard's box on the pc engine, +10 bytecode bytes per method. R4 (one --strict hold,
  QUIET host, n 45) re-read the byte rows identically (one cell differs: R3's one-window artefact,
  E-c Sparkplug big31 p32 add, 37.33 -> 32.00) and put E-c's add / has medians inside E0's IQR. At
  all five classes (Q-BF-3 copies) every key-guard method costs +10 B (+20 at each two-load
  successor in the Q3B form, the planner input; RoaringSet.successor +27 in Q3A), RoaringSet#has
  stays inside HAS_TREE / HAS_CHARGE (546 / 672 vs 640 / 766), parity 0 of 20,191.
- Trap (R4): a B/op lane whose BOX control allocates more than the new space reads low (7.7 for 16
  B/op): a scavenge mid-lane undercounts (cause inferred: no scavenge count was taken). The control
  caught it; the lane gave no verdict. Size a lane under one semispace, and keep the control that
  proves it.
- Trap: a Smi on one engine is not a Smi on another; an "int32 bits" field is only box-free where
  int32 fits the Smi. And a tier decoder that prints words from an old bit table is wrong (#69,
  again in R1): read the numeric status against a calibration dummy in the same child.
- Rule (Law 14, Law 8): an allocation probe pins the tier and checks it against a same-child
  calibration dummy, keeps the polluter alive for the whole reading, and names the engine's Smi
  width.
- Landed (ba77fd9, 2026-12-26): E-c in the key guards of all five classes, ADR 0011, held by
  test/BoxFreeBcall.test.js (B/call) and test/BoxFreeParity.test.js (parity). Known limits of the B/call
  gate: a box inside `fmix32` can be missed, as can one in a helper at Maglev; one key and one path per
  method (two keys since the 2026-12-26 gate fix, #77); TurboFan is not measured.
- Sources: `.handoff/research/boxfree/` (INTAKE-2026-12-10.md, PROGRESS.md R0..R4, Q-BF-3,
  `r0*.txt`, r1.txt, r2-out/, `r3-*.txt`, `r4*.txt`, q3/, review-proposal.md,
  review-proposal-r2-r3.md); `.handoff/PROPOSAL-boxfree-guard.md`.

### #75 -- A meter pinned the measured methods but not everything its window runs *(FIXED 2026-12-25, box-free G2, before ba77fd9; G2-P3, G2-P4)*
- Node's `getHeapSpaceStatistics`, unpinned, went to Maglev at about the 27th `win()` and its own cost
  dropped 2872 -> 1832 B for good; census pass 1 stopped with `add empty VOID` on 33 of 34 children.
- The library helpers the methods call were unpinned too: with a box put in `_slot`, the YFastTrie
  interp and spark children still read CLEAN, 5 of 5 runs each, while the true cost was 80 B/call.
- Both are now pinned (G2-P3, G2-P4). Limits that stay (G2-A13): a box in `fmix32` can be hidden, as can
  one in a helper at Maglev; one key and one path per method (two keys since the 2026-12-26 gate fix, #77).
- Rule (Law 14, Law 1): pin EVERY function a measured window runs (methods, helpers, the meter, node
  builtins written in JS), or name the unpinned one as a known limit.
- Sources: `.handoff/evidence/boxfree-impl/g2/meter-step/out.txt`; HISTORY.md (box-free G2 gate run:
  items 6 and 8); `.handoff/evidence/boxfree-impl/reviews/review-g2b1-r1.md`, `review-g2b1-r2.md`;
  `.handoff/PLAN-boxfree-g2.md` G2-A1, G2-A13.

### #84 -- The heap readout was heavier than the limit it judged *(FOUND 2026-12-28 / 29, 0.7.2 release gates; FIXED 2026-12-29)*
- `npm test` went red twice on the 0.7.2 bytes, once per run, in two tests of `test/Bench.test.mjs`: the A5 RoaringSet D6 cell, then
  "A5 control", where an EMPTY op read zeroAlloc false. The second lane runs no LogLogN code.
- Mechanism: `v8.getHeapSpaceStatistics()` allocates, usually 2,872 B per window early and 1,784 to 1,832 B later (260 processes). The
  step is 1,088 B, the limit 1,024 B. `allocCurve` took min(op windows) - min(baseline windows), so a step between the two lanes
  was charged to the op. The old build read the empty op at up to 1,088 B, over the limit in 3 of 100 processes under load.
- The first red printed no reading (the assertion stopped before the points). The mechanism fits it; that is not proven.
- FIXED: each window reads twice on both sides and takes off the LOWER of the two readout costs; the limit is unchanged. New build: 0 of 160
  over, largest 16 B; a control of one box per 60 ops reads its exact 1,104 / 4,384 / 17,488 B in 160 of 160.
- Not changed: the lanes of `test/torture.mjs`, `test/_veb-torture-worker.mjs` and `test/_roaring-torture-worker.mjs` use the old form with the
  same 1,024 B limit.
- Traps: 140 probes of the first red found nothing, because they repeated the subject and not the instrument. "Noise in one window cannot turn
  a min red" was wrong: a min that is SUBTRACTED turns it red.
- Trap: the first pin of the fix passed on the old build: a missing field crossed JSON as null and Math.abs(null) is 0. The mutant run showed it;
  the pin now asks for integers, and `windowGrowth` is checked on hand-computed rows.
- Rule (Law 14, Law 1): a meter's own cost is measured beside each reading, never once in another lane; an allocation assertion prints its raw
  readings.
- Sources: `.handoff/evidence/release-0.7.2/` final-test.log, r2-test.log, a5-red/PREREG-3.txt, readout/table.txt.

### #88 -- An allocation window that can scavenge, and a proof instance that took the code with it *(FOUND 2026-12-30, forEach unit, code review r1 and the allocation child; FIXED before release)*
- The semi-space was not pinned. A window that passes it scavenges, the used size wraps, and `windowGrowth` sees that only when the last read is below the first. A returned 32 B object per restart read 144 / 528 B and the file was green; pinned to 64 MB the same mutant reads 1,048,624 / 4,194,544 B and is red.
- `test/RoaringRankAlloc.test.js` had the same class and is pinned too; its 0 B claims stay, re-run on the pinned gate.
- A temporary subclass instance, used for a proof inside a lane process, died in the first gc and took the TurboFan code of a shared method with it ("embedded weak objects cleared"): the lane read "lazy". Code flushing was the first guess and was refuted. The count now runs in its own process.
- Rule (Law 1, Law 14): pin the semi-space in every allocation window, and keep a throwaway instance out of a process that measures.
- Sources: `.handoff/evidence/rfe/reviews/review-code-r1.md` blocker 1; `.handoff/evidence/rfe/h2-flush-probe.mjs`, `h2-flush-trace.log`; `test/RoaringForEachAlloc.test.js`, `test/helpers/forEachAllocChild.mjs`.

---

## D. Process lessons

### #40 -- The DocSync REJECT chain: eight rounds on one test-only unit *(2026-11-04 .. 2026-11-05)*
- G6-B6c: r1 3 LITERAL; r2 a prefix exemption (3-line fix, over the 2-line allowance: parked);
  r4 unanchored `includes` let digit-extended formulas pass; maintainer: "the next round must
  close the class (anchored tokens everywhere, fixtures per hole class), not one survivor".
  r5 8 LITERAL + 1 DESIGN; r6 4 LITERAL (allow-list '1' masked engine bounds; NUM_RE skipped
  glued numbers); A10: one literal fix round + re-review; r7 3 LITERAL; r8 APPROVED.
- The same shape earlier: "3 of 3 r1 reviews REJECTED again despite the briefed rule".
- Sources: 755634f; SPEC A9 (C-26), A10; HISTORY.md 2026-11-04 / 2026-11-05;
  `.handoff/archive/HISTORY-2026-10-22-to-2026-11-01.md`.

### #41 -- Park after the second REJECT; restore by sha *(standing)*
- Parked units: `g2-b1`, `g5-b1a`, `g6-b6c` (four times), `g3-b2a`, `g4-b1`, `g7-b1`, each
  kept under `.handoff/rejected/<unit>.restored-*` (archived to `.handoff/archive/0.6.0/rejected/`
  at the 0.6.0 release). The next burst restored them "with matching
  shas" before the fix round. A fix over the 2-line third-round allowance parks the unit.
- Sources: `.handoff/archive/0.6.0/rejected/`; HISTORY.md 2026-11-04 G2 burst 2; `.handoff/evidence/roaring-g4-b1-review.md` r2.

### #42 -- Rewords and autostash move ids and files mid-burst *(standing)*
- The maintainer reworded commits mid-burst (same trees): G2-B2 / B3 -> 62905d7 / ead5c90;
  G3-B4 / G5-B3 / G6-B6c -> f51bc5d / 11e7304 / 755634f; G3-B5 a57c46f -> c227030. A rebase
  autostash reset torture.mjs (to an old rejected 3411b668) and QaAudit (to HEAD); both were
  restored from the review overlays. Earlier: NEXT.md named f480ab4 / 5601706, the log had 09cf045 / ad6ecf7.
- Sources: HISTORY.md 2026-11-03 vEB bursts 4, 5, 8; 2026-11-05 G3 burst 1, burst 4;
  `.handoff/archive/HISTORY-2026-10-22-to-2026-11-01.md`.
- Rule: verify a build by sha8 and tree, never by an announced commit id.

### #43 -- Turn caps are a sizing signal *(standing)*
- The G2-B1 paging coder hit its 70-turn cap once; the vEB G2 planner and the G6-B6e docs
  helper were each resumed once at their caps; an earlier gates planner hit its 25-turn cap.
- Sources: HISTORY.md 2026-11-02 vEB burst 2, 2026-11-04 G2 burst, 2026-11-06 burst 7;
  `.handoff/archive/HISTORY-2026-10-22-B2b-to-XftB2.md`.
- Rule: resume, never restart; size the next plan smaller.

### #44 -- Unique scratch dirs; verify before the last docs review *(2026-10-23)*
- A shared scratchpad dir named `revert` was overwritten by a coder (LogLogN.js symlinked to
  the live file): a revert check silently tested 0.3.0. The same burst's verify found stale
  counts two reviews had missed.
- Source: `.handoff/archive/HISTORY-2026-10-22-to-2026-11-01.md` (lessons (1) and (2)).
- Rule: every agent gets a unique dir prefix; run verify BEFORE the last docs review.

### #45 -- A spec quoted a reviewer's sentence that the same delta made false *(2026-11-03)*
- vEB PLAN A14: the CV9 comment text came from REVIEW.txt, whose sentence was false once cv9Flip
  gained nsBaseOk; r1 REJECTED 1 LITERAL on the comments.
- Source: HISTORY.md 2026-11-03 vEB burst 6 ("Lesson: ... the spec should quote the claim,
  not the sentence").

### #46 -- Expected values from the list they check; controls masked by siblings *(2026-10-22 .. 2026-10-23)*
- 3 of 5 r1 rejects were GATE TEETH sub-classes: an oracle derived from the code under test
  (BAD_OPS, hard-coded COLS), an unpinned file list, a printed-not-asserted count. Later: a
  checker row with no fake that trips ONLY it, and a control that flips on ANY violation.
- Brief rules that followed: "an expected value must never be computed from the list / code it
  checks"; a per-control mutant table; "each control must fail on the ONE row / metric it
  names, alone".
- Sources: `.handoff/archive/HISTORY-2026-10-22-B2b-to-XftB2.md`;
  `.handoff/archive/HISTORY-2026-10-22-to-2026-11-01.md`.

### #54 -- Four ways a lite-utils gate passed while measuring nothing *(FIXED 2026-11-17 .. 2026-11-18, unit L0)*
- (a) `node --test <glob>` that matches no file exits 0 with 0 tests: a `verify` step that
  measures nothing. Caught in review (L-A5); `test:liteutils` names its files explicitly.
- (b) A narrowing option (`--member` / `--lib`) could turn a FAIL into exit 0 because the failing
  member was never run. A narrowed run that would pass is NO-VERDICT (exit 2); only the
  no-option run passes (L-A5).
- (c) The upstream driver mode defaults `--fn` to `$ME`, else `m0`: a caller that omits it
  silently measures the wrong function. `lu-pair` requires `--fn` (L-A3).
- (d) lite-utils refusals print `VERDICT NO-VERDICT` on stderr only, so a "stdout VERDICT
  required" check must special-case a refusal (exit 2) while any other missing stdout VERDICT is
  exit 3; a stderr VERDICT never rescues a stdout one (L-A3 (1), L-A6).
- Law 1 (fail closed): each trap was a pass on an unverified state; each fix is a must-fail row
  that trips exactly that cause.
- Sources: `.handoff/PLAN-liteutils.md` L-A3, L-A5, L-A6.

### #68 -- One lock acquisition for a serial mutant table *(2026-12-07, audit Fable 5.2)*
- The Fable auditor's first mutant batch held the host lock for 36 min in one acquisition
  (2026-12-07 03:21-03:57Z) and starved other sessions; the lock has no queue and the waiters
  expired (NEXT.md "Lock lessons"); ql.sh had no hold cap.
  The auditor split to one acquisition per mutant after the main session's note.
- Rule: one lock acquisition per mutant, <= ~5 min per hold, and the brief states it.
- Sources: audit/2026-12-07/TRIAGE.md "Not findings, recorded" (process);
  `.handoff/NEXT.md` "Lock lessons".

### #70 -- A test author's own mutant table read clean while a third of fresh mutants survived; a brief carried a wrong id into a doc *(2026-12-08, Benchmark-ADOPT burst 5)*
- The A-B4 test author (test/Bench.test.mjs, 46 -> 114 tests) worked from two reviewers' mutant
  lists and its own table read 55 of 56 killed. The reviewer's 31 fresh mutants: 20 killed, 11
  survived. One blocker class: the D5 rows took the expected bundle sizes back from the cell
  under test (Law 2), so a cell that always bundled one member passed. One fix round closed 9
  of the 11; the last two sit on lanes no test input reaches (bench NEXT.md FILLER BA-32).
- In the same burst the docs brief said "Bench v2 pure pieces" (the ROADMAP's wording) where
  bench PLAN AD-2 says v3; the helper copied it into a CHANGELOG sentence and the doc
  review rejected it (Law 13).
- The author's driver counted a kill as "fail count > 0 inside the pattern"; the reviewer's
  required ERR_ASSERTION in the NAMED test. The two rules disagree on a crash.
- Rule (Law 1, Law 2, Law 13): an author's mutant table is a sample of the mutants the author
  thought of, never the review; a kill is ERR_ASSERTION in the named test, in the author's
  driver too; a brief quotes the addendum by id and text, not a roadmap paraphrase of it.
- Sources: HISTORY.md (Benchmark-ADOPT burst 5: "Review", FILLERS BA-32, BA-37, BA-38);
  `.handoff/evidence/bench-adopt-5/a-b4-mutants.txt` (the table on the final bytes);
  `.handoff/overlay/bench-adopt-5-u1-r1/mut/`.

### #71 -- A true plan assertion had no test, and the task's new test file sat outside the `npm test` glob *(FOUND 2026-12-08, Benchmark-ADOPT burst 6 qa; the gate rows are PARKED)*
- qa mapped the 22 plan assertions to named tests: 24 of 24 revert rows were killed, and two
  rows read UNGATED. One was bench PLAN A8, "`npm run bench` stays out of `verify`": true on
  HEAD f65fbe0, read by no test, so appending the bench to `verify` or `test` in package.json
  turned no gate red.
- The burst's task text allowed qa one new file, test/BenchQa.test.mjs. The `test` script is
  `node --test test/*.test.js test/Bench.test.mjs`: a second `.mjs` test file is run by no
  script (#54 (a) is the same trap from the other side). The qa brief named the glob and told
  qa to stop rather than add the file; nothing was added.
- Rule (Law 1, Law 9): a static assertion (a script line, a `files[]` entry, an import ban) gets
  a row that reads the file it speaks about, with a control; a brief that names a new test file
  names the script that runs it.
- Ruled (maintainer, 2026-12-08): the A8 rows go into test/Bench.test.mjs (bench PLAN AD-27).
- The first rows were REJECTED at review r1, read without a run: a pre / post hook of a reached
  script was not walked, two branches of the checker had no control, and an `npm` token the
  walker could not resolve (`npm run -s bench`) was skipped as clean. Ruled (maintainer,
  2026-12-08, Law 1): the checker fails closed on such a token (bench PLAN AD-28). The rows are
  parked; at the end of burst 6 A8 is still UNGATED.
- Sources: `.handoff/evidence/bench-adopt-6/qa-table.md` (F-2), `qa-revert.out`,
  `u3-review-r1.md`; `.handoff/bench-adopt/brief-b6-qa.md` :55-57;
  `.handoff/PLAN-bench-adopt.md` AD-27, AD-28.

### #72 -- A fail-closed checker's must-fail rows passed for any reason: a name read as its prefix, and controls that counted offenders *(2026-12-09, Benchmark-ADOPT bursts 7 and 8)*
- Burst 7, the A8 reach walker, review r1: "B1 :564 / :565 fail-open: an unreadable token treated as
  resolved (`npm run torture+bench` follows `torture`; rows H1, H1b)". The name capture had no
  end-of-token check, so a prefix was read as the whole name. Fix: "`(?![^\s;&|()<>])` after the name
  capture in both walker regexes + 2 rows + comment". Plan AD-29 (2) then pins the rule: "a name the
  walker cannot read to its end is unresolved; every reach row of the control carries the ONE offender
  entry it must produce and asserts no `unresolved` entry".
- Burst 8, the A6 U5 scanner, review r1: the nits taken in the fix included "U5 control rows assert the
  exact offender" (nits a-c); review r2: "C1-C7b (mutants on the new exact asserts) KILLED, and each
  survives with its assert weakened back to `.length`" (plan AD-31 records the approved bytes).
- Rule (Law 1): in a fail-closed checker a must-fail row passes for any reason unless the
  control names the ONE offender it must produce; an offender count (`.length`) or a bare "it
  threw" is not that. A name or token capture ends with an end-of-token check, and a control feeds
  the near-miss (`torture+bench`) that a prefix read would swallow.
- Sources: `.handoff/evidence/bench-adopt-7/u1-review.md` (r1 B1);
  `.handoff/evidence/bench-adopt-8/u1-review.md` (r1 nits, r2 C1-C7b);
  `.handoff/PLAN-bench-adopt.md` AD-29 (2), AD-31.

### #74 -- A pins sweep for a main-file edit listed only bytecode and size pins *(FOUND 2026-12-10, box-free guard burst; re-cut in ba77fd9)*
- The planner's pins sweep covered bytecode / size pins only. It, the plan, two full plan reviews (r1, r2)
  and two delta re-reviews (r3, r4) missed two source-TEXT pins (region sha / bytes in
  test/vectors/parity.json and parity-prefix.json).
- B1's stop rule ("any other red: STOP") caught them as 2 unplanned reds (Parity, ParityPrefix).
- The same class one level out: two doc sentences that the re-cut made false (README.md:660,
  llms.txt:457-458 at the time).
- Rule (Law 10, Law 9): a pins sweep for an edit to the main file lists every test that hashes, slices or
  byte-counts the main file's text, and every doc sentence that cites those pins.
- Sources: `.handoff/research/boxfree/plan/pins-sweep.md`, `pins-sweep-text.md`;
  `.handoff/PLAN-boxfree-guard.md` A23..A27, C-16, C-21;
  `.handoff/evidence/boxfree-impl/b1-1b-reds.txt`; HISTORY.md BF-16.

### #76 -- A plan missed a test that pinned the sentence it wanted to edit *(FOUND 2026-12-25, box-free G3; fixed before ba77fd9)*
- The G3 plan cited test/Bench.test.mjs:165-176 (rendered strings only checked non-empty) and missed that
  Bench.test.mjs:1585 pins Report.mjs's D6 sentence. The edit was narrowed to the parenthesis after it.
- A line re-cite in benchmark/Matrix.mjs left the file's own "every cite is as of build X" header
  (:24-25) false; a cite sweep found it, and it was reworded.
- Rule (Law 9): before editing a string or a cite, grep the tests for its text and the file for its
  own provenance header.
- Sources: `.handoff/PLAN-boxfree-g3.md` O-A, G3-A1, G3-A3; test/Bench.test.mjs:1585;
  benchmark/Matrix.mjs:24-25; `.handoff/evidence/boxfree-impl/g3/sweep-cites.md`.

### #81 -- An anchor sweep for an inserted line read only one side of the insertion *(FOUND 2026-12-27, KN1 unit, first run)*
- The unit added a comment line above `_lb16`. The pins sweep looked for anchors that START at the
  signature. It missed mutant B1a in `test/RoaringMutants.test.js`, whose anchor ENDS in the signature.
- The first run found it: 3 reds. The anchor now ends at the new comment line.
- Rule (Law 1): for an inserted line, grep the text on BOTH sides of the insertion point.
- Sources: `.handoff/evidence/kn1/sweep-pins.md`; `.handoff/evidence/kn1/r1/roaring.log`;
  `test/RoaringMutants.test.js` row B1a.

### #86 -- A pins sweep missed a call census, and "never writes" was gated on valid calls only *(FOUND 2026-12-30, rank / select unit; fixed before release)*
- The pins sweep for the `rank` / `select` insertion listed anchor files it had not read and did not
  list the `_lb16` / `_lbArr` call census in `test/RoaringLb16.test.js`. The planner found it.
- The JSDoc and the `.d.ts` said a bad argument "never writes". The field hash ran only on valid
  arguments, so no gate stood behind that half of the claim. Review round 1 found it; lane A-4 now
  hashes the set after every refused call and a mutant that writes on a refused `x` must be killed.
- Rule (Law 10, the class of #74): a test that COUNTS call sites of the main file is a pin too.
  Rule (Law 1): a "never writes" claim is checked on the refused inputs, not only on the accepted ones.
- Sources: `.handoff/PLAN-roaring-rank-select.md` RISK, P-5; `.handoff/evidence/r2-build/sweep-pins.md`;
  `.handoff/evidence/r2-build/reviews/u1-code-r1.md` blocker 1.
