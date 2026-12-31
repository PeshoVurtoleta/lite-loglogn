# lite-loglogn Research Notes

**Status**: Living research document
**Scope**: Design decisions, theoretical anchors, and experimental directions for a tree-shakeable,
zero-GC family of **sub-logarithmic integer data structures** in JavaScript/TypeScript that doubles as a
teachable textbook -- each member solves a real predecessor/successor/ordered-integer problem AND proves
that it beats O(log n) by exploiting a bounded integer universe under the word-RAM model. It is the
deliberate O(log log U) sibling of [[lite-logn]] (O(log n)) and [[lite-o1]] (O(1)); the three span the
"how fast is your structure, and can you prove it?" spectrum from the constant, through the logarithm, to
the double-logarithm.

> **The one honesty that governs everything below**: these structures are O(log log **U**) in the
> UNIVERSE size U (the key bit-width), NOT O(log log n) in the element count. They win ONLY for integer
> keys drawn from a bounded universe [0, U). Outside that niche they lose to [[lite-logn]]'s comparator
> structures. The package name is the banner; the bound, the model, and the space cost are stated on every
> member. See sections 2 and 5.

---

## 1. Core Identity

- **The complexity class IS the product.** Every member's headline op (predecessor / successor / member /
  min / max over an ordered integer domain) is O(log log U) -- worst-case (van Emde Boas), or expected /
  amortized (y-fast trie) -- and the library's job is to PROVE the double-logarithm, not assert it (see
  section 2). "O(log log U)" without evidence is a claim; the witness makes it a shape you can see.
- **Bounded integer universe, word-RAM model.** Keys are w-bit integers in [0, U), U = 2^w. The
  sub-logarithmic bound depends on standard arithmetic and bitwise ops on a w-bit word being O(1) (the
  word-RAM model). In JS that means w <= 32 naturally (bitwise ops are 32-bit); wider universes need a
  labeled split-word or BigInt variant (section 5). `null` is not zero; an absent key returns `undefined`,
  never key 0. Fail closed on every unverified state.
- Zero garbage collection on the steady-state hot path (0 B/op). This is the family's HARDEST problem yet:
  a textbook vEB is a RECURSIVE tree of cluster objects, an x-fast trie is w hash tables of node objects --
  both allocate per level. lite-loglogn removes it by flattening every recursion into typed arrays and
  bit-packed level tables (see "the honest unifying thread").
- Structure-of-Arrays (SoA) + typed-array substrate for cache locality. Ordering is by the integer key
  itself (the universe is the order) -- never by boxing keys into comparator objects.
- Tree-shakeable: import ONE structure and extend it. No barrel forces the others into the bundle.
- Single-file ESM per package, zero runtime dependencies, `node:test` only, ASCII-only source.
- **"Measure the double-logarithm, and state the space" as the primary product differentiators** (sections
  2 and 5). Speed is half the story here; space is the other half, and the honest members say so.

The library does not compete on generality with a comparator BST, nor on breadth with a collections
package. It wins on a narrow, sharp axis: the integer predecessor/successor structures that actually beat
O(log n) when your keys are bounded integers (entity IDs, timestamps compressed into a universe, ports,
LBAs, priorities), each zero-GC, each shipped with a harness that DEMONSTRATES the doubly-logarithmic cost
curve against an O(log n) foil, and each written to teach the trick -- recursing on the universe, not on
the data -- that buys the log log.

### The honest unifying thread

O(log log U) structures are heterogeneous the same way the O(log n) family is: a van Emde Boas tree, an
x-fast trie, and a fusion tree share no single swappable interface. What unifies them is:

1. **The complexity guarantee** -- every member's headline op is O(log log U) (or O(log_w U) for the
   stratified-bitset member), ALWAYS labeled which flavor: worst-case, expected, or amortized (section 5),
   and ALWAYS in U, never in n.
2. **The bounded-integer domain** -- keys are w-bit integers in [0, U); the order is the integer order.
   Every member supports the predecessor/successor spine (`has` / `min` / `max` / `successor(x)` /
   `predecessor(x)` / `add` / `delete`); structure-specific extras extend it.
3. **The recurse-on-the-universe substrate** -- two shapes, chosen per member:
   - **Array-embedded / bit-packed** structures (the stratified hierarchical bitset; a flattened vEB
     layout) live in flat `Uint32Array`s with implicit index arithmetic (`x >>> 5` to climb a summary
     level, `& 31` for the bit) -- no nodes at all, naturally zero-GC. The count-trailing-zeros /
     count-leading-zeros word primitive (`Math.clz32`) is the O(1) word-RAM op the whole family leans on.
   - **Pointer-free node/level tables** (x-fast / y-fast trie) replace `new Node` and hash-table objects
     with open-addressing `Uint32Array` level tables (one bit-prefix table per trie level) plus a
     pointer-free representative index. A "pointer" is an integer index; a "null pointer" is a reserved
     sentinel (`NIL = 0`). This is the family's teachable substrate and the counterpart to [[lite-logn]]'s
     `NodePool` and [[lite-o1]]'s `SlotPool` -- reconcile, do not fork (section 6).
4. **The doubly-logarithmic-growth witness** -- one measurement harness (section 2) proves the log log for
   every member the same way: a straight line against `log2(w)` (the universe bit-width axis), far flatter
   than the O(log n) foil.

The predecessor/successor spine DOES fit every member here (unlike the heterogeneous O(log n) family),
because the whole package is about one operation: "given x, what is the nearest present key?" over a
bounded integer universe. That shared spine is a real asset lite-logn could not claim.

---

## 2. The Analytical Anchor: The O(log log U) Witness (doubly-logarithmic growth)

### Why it belongs in the project

lite-lru's killer feature is "% of Belady optimal." lite-filter's is "measured vs theoretical FPR."
[[lite-o1]]'s is the **O(1) Witness** (flat ops/ms). [[lite-logn]]'s is the **O(log n) Witness** (a
straight line vs `log2(n)`). lite-loglogn inherits the discipline (measure the real structure against a
provable reference, never a marketing number) but its anchor is a different, subtler shape:

> **lite-loglogn's analytical anchor is doubly-logarithmic growth made visible: per-op cost that rises by
> a CONSTANT ADDITIVE STEP each time the universe BIT-WIDTH `w` DOUBLES (i.e., each time `log U` doubles)
> -- one extra level of the universe recursion per doubling of the bit-width. The bound is O(log log U).**

The critical twist versus lite-logn: the independent variable is NOT `n`, it is the universe bit-width `w
= log2(U)`. Plot per-op time against `log2(w)` and an O(log log U) structure draws a STRAIGHT LINE:
doubling the bit-width (16-bit keys -> 32-bit keys) adds one constant step of work. Because `w` itself
only ranges over a handful of values in practice (16, 24, 32, ... up to 32 in JS), the ABSOLUTE movement
is tiny -- and that near-flatness, contrasted with an O(log n) structure whose cost climbs steadily with
`n` on the SAME data, is exactly the theorem made visible.

Two complementary sweeps make the shape legible, and the witness runs BOTH:

- **The U-sweep (the defining shape).** Hold `n` fixed (a dense-enough fill), sweep the universe
  `U = 2^16, 2^20, 2^24, 2^28, 2^32`. ns/op vs `log2(w)` is the doubly-logarithmic straight line; the fit
  `nsPerOp = intercept + slope*log2(w)` gives `R^2 >= floor` and a small `slope`. (For the stratified
  bitset the natural axis is `w` itself, giving O(log_w U) = O(w / log w) levels -- still far flatter than
  log n; the member declares which axis it fits.)
- **The n-sweep (the payoff vs the foil).** Hold `U` fixed at 32 bits, sweep `n = 1e3 .. 1e7`. The
  member's ns/op stays NEARLY FLAT (its cost is bounded by `log log U <= 5`, independent of n) while the
  O(log n) foil -- a balanced BST / skip list, or [[lite-logn]]'s own members -- climbs its straight
  `log2(n)` line and crosses above the member as `n` grows. This is the "why you would ever use this"
  panel.

**Why it is a killer feature**:

- "A vEB tree is fast" is meaningless without the axis. "vEB predecessor's ns/op fits `a + b*log2(w)` with
  R^2 = 0.98, slope ~ constant across w = 16..32, and on a fixed 32-bit universe it stays flat at ~X ns/op
  from n=1e3 to n=1e7 while a red-black-tree foil climbs from Y to 3Y" is immediately convincing: the
  double-log is real, it is bounded by the WORD SIZE not the data, and it overtakes the O(log n) default a
  working programmer would reach for.
- Almost no JS library ships an O(log log U) integer structure at all, let alone the evidence that the
  bound survives a real engine (megamorphic sites, GC, cache misses) AND an honest accounting of its space
  cost. This one does both.

### The witness, precisely

Per member, over each sweep:

- **ns/op at each point** across the geometric sweep (U-sweep: over w; n-sweep: over n).
- **The log-linear fit** on the U-sweep: least-squares `nsPerOp = intercept + slope * log2(w)`.
  O(log log U) => high `R^2` (a straight line fits vs `log2(w)`) and a small bounded `slope`. An
  accidentally-O(log U) member (e.g. an x-fast UPDATE path) would fit `log2(w)` poorly but fit `w` well --
  the harness fits both axes and reports which wins, so a mislabeled bound is caught.
- **The crossover** on the n-sweep: the `n` at which the member's ns/op drops below the O(log n) foil's.
  Reported as a fact ("wins for n above ~K on a 32-bit universe"), the honest answer to "is this worth it
  for my size?"
- **Step constancy**: the first-difference of ns/op per bit-width doubling should stay ~constant. A rising
  trend betrays a hidden O(log U) or O(w) term masquerading as O(log log U).

Paired with the suite's zero-alloc proof (`0 B/op` via lite-leak + lite-gc-profiler) AND the space report
(section 5), the witness closes all THREE parts of an honest O(log log U) claim: **the double-log is a
straight line, there is no per-op allocation, and the space cost is stated.** Space is not optional
color here -- a vEB's O(U) space is the reason the whole niche is "bounded universe," so the space number
sits beside the speed number, always.

### Reference harness (the witness)

```js
/**
 * The O(log log U) Witness: doubly-logarithmic growth under a growing universe.
 *
 * U-sweep: times a fixed batch of the hot op at each universe bit-width w, reports ns/op,
 * then fits ns/op = intercept + slope*log2(w). O(log log U) => a straight line vs log2(w)
 * with a small slope; an O(log U) impostor fits w (not log2(w)) far better -- so the
 * harness fits BOTH axes and returns both R^2 values, and the caller asserts the log2(w)
 * fit wins. Warms up to defeat JIT tiering, then measures. An OFFLINE proof tool, never a
 * hot-path dependency.
 *
 * @param {(w:number)=>{op:(i:number)=>void}} build  builds a warmed structure over a
 *                                                   universe of 2^w keys and returns its
 *                                                   hot op closure
 * @param {number[]} widths   bit-width sweep, ascending (e.g. [16,20,24,28,32])
 * @param {number}   batch    ops timed per width (fixed, so ns/op is comparable)
 * @returns {{rows:{w,opsPerMs,nsPerOp}[], slopeLogW:number, r2LogW:number, slopeW:number, r2W:number, steps:number[]}}
 */
export function logLogWitness(build, widths, batch) {
    const rows = [];
    for (let s = 0; s < widths.length; s++) {
        const w = widths[s] | 0;
        const { op } = build(w);
        for (let i = 0; i < batch; i++) op(i);            // warm-up: tier up to optimized code
        const t0 = performance.now();
        for (let i = 0; i < batch; i++) op(i);
        const dt = performance.now() - t0;
        rows.push({ w, opsPerMs: dt > 0 ? batch / dt : Infinity, nsPerOp: dt > 0 ? (dt * 1e6) / batch : 0 });
    }
    const ys = rows.map(r => r.nsPerOp);
    const fit = (xs) => {                                  // least-squares slope + R^2 of ys vs xs
        const m = xs.length;
        let sx = 0, sy = 0, sxx = 0, sxy = 0;
        for (let i = 0; i < m; i++) { sx += xs[i]; sy += ys[i]; sxx += xs[i] * xs[i]; sxy += xs[i] * ys[i]; }
        const denom = m * sxx - sx * sx;
        const slope = denom !== 0 ? (m * sxy - sx * sy) / denom : 0;
        const intercept = (sy - slope * sx) / m;
        let ssTot = 0, ssRes = 0; const ymean = sy / m;
        for (let i = 0; i < m; i++) {
            const pred = intercept + slope * xs[i];
            ssRes += (ys[i] - pred) * (ys[i] - pred);
            ssTot += (ys[i] - ymean) * (ys[i] - ymean);
        }
        return { slope, r2: ssTot > 0 ? 1 - ssRes / ssTot : 0 };
    };
    const logW = fit(rows.map(r => Math.log2(r.w)));       // the O(log log U) axis
    const linW = fit(rows.map(r => r.w));                  // the O(log U) impostor axis
    const steps = [];                                      // ns added per bit-width doubling
    const lx = rows.map(r => Math.log2(r.w));
    for (let i = 1; i < ys.length; i++) steps.push((ys[i] - ys[i - 1]) / ((lx[i] - lx[i - 1]) || 1));
    return { rows, slopeLogW: logW.slope, r2LogW: logW.r2, slopeW: linW.slope, r2W: linW.r2, steps };
}
```

### The foil (making the shape legible)

Every member's bench ships two foils on the identical data, so the reader sees the payoff and the price:

- **The O(log n) foil (the payoff).** A balanced BST / skip list from [[lite-logn]] (or a sorted array
  with binary search) doing the SAME predecessor/successor queries. On the n-sweep at a fixed 32-bit
  universe, the member stays flat (log log U) while the foil climbs log n and is overtaken -- the honest
  "this is when the double-log wins" picture. This is the primary foil.
- **The O(1) hash-set counter-foil (what you give up in ORDER, what they give up in SPACE).** A native
  `Set` answers `has` in O(1) but CANNOT answer `successor`/`predecessor`/`min` without an O(n) scan; the
  bench shows the `Set` winning raw membership and losing the moment order is required -- and, on the
  space axis, shows the member's universe-proportional footprint versus the `Set`'s n-proportional one
  (the honest reverse: sometimes the hash set is the right tool precisely because of space).
- **The naive bitset foil (the family's own poor cousin).** A single flat bitset answers `has` in O(1)
  but `successor` by a linear word scan (O(U/w)); the stratified member adds the summary pyramid to make
  that scan O(log_w U). Showing both makes the summary hierarchy's value legible.

---

## 3. The Benchmark Suite (the ecosystem MVP)

**`benchmark/` is the flagship deliverable, not a supporting tool** -- exactly as in [[lite-o1]] and
[[lite-logn]]. The O(log log U) Witness of section 2 is the analytical ANCHOR, but the growth shape is
NECESSARY and far from SUFFICIENT: for this family especially, it hides the SPACE cost that defines the
whole niche, plus latency tails, cache effects, GC jitter, and real workloads. The suite ships both
TABLES and GRAPHS and compares every member against the language builtins (`Set`/`Map`) and against a
[[lite-logn]] O(log n) baseline, so a user sees exactly where the library wins and where it does not.

The witness (section 2) is dimension 1. **These are the same eight dimensions [[lite-o1]] defines** (the
user's authoritative benchmark spec), adapted where O(log log U) changes the emphasis:

1. **Growth shape + fit quality (the witness).** The U-sweep double-log fit AND the n-sweep crossover vs
   the O(log n) foil. Reports which axis (log2(w) vs w) the member fits -- catching a mislabeled bound.
2. **Latency distribution.** p50/p90/p99/p99.9/max per op, WITH and WITHOUT forced GC. The y-fast trie's
   bucket splits/merges and any rehash of a level table produce a tail; the vEB's recursion is worst-case
   flat -- the distribution proves which member is truly worst-case and which is amortized/expected.
3. **Amortized cost over long mixed traces.** Millions of interleaved add/delete/successor ops; cumulative
   cost/op should track `log log U`, not drift as the structure fills and empties.
4. **MEMORY footprint and stability -- promoted to co-headline here.** Bytes per LIVE element AND bytes
   per UNIVERSE slot. This is THE dimension for this package: a vEB is O(U) (a 2^24 universe is already
   heavy; 2^32 is infeasible), an x-fast trie is O(n*w), a y-fast trie is O(n), a stratified bitset is
   O(U/w). The suite plots footprint vs both U and n so the reader sees exactly which member to pick for
   their density. High-water after fill -> delete -> refill; retained bytes after `clear()`.
5. **Cache and memory-subsystem behaviour.** Array-embedded/bit-packed members (stratified bitset,
   flattened vEB) are cache-friendly; the level-table members chase indices across `Uint32Array`s. The
   `Math.clz32` word primitive's throughput matters. Sequential vs random-key access gap.
6. **GC pressure and allocation rate.** Allocs/op and total GC pause -- the axis that exposes a per-level
   `new` in a naive recursive vEB. Extends the `0 B/op` gate into a curve.
7. **Scalability across universe sizes, densities, and key distributions.** U = 2^16 .. 2^32; density
   n/U from sparse to near-full; sequential vs random vs clustered vs adversarial key streams (clustered
   keys are where a stratified bitset's summaries stay hot and where an x-fast trie's shared prefixes
   matter). Load factor of the level tables.
8. **Workload micro-benches.** Predecessor/successor sweeps (IP-longest-prefix-ish, interval stabbing by
   nearest key), ordered iteration by repeated `successor`, min-drain (priority-queue-by-integer-key),
   nearest-timestamp lookup, gap-finding (`successor(x) - x`).

> **Authoritative steer (user, 2026-09-16):** the eight-dimension benchmark suite is **COMPLETE** and is
> NOT to be reinvented. lite-o1 shipped it as Bench v2 -- the full-rigor blueprint (strong baselines +
> bootstrap CI + Mann-Whitney + overhead-subtraction + a load-factor curve) with a `Template.mjs` and a
> `METHODOLOGY.md` **written expressly for the siblings to copy**. lite-loglogn ADOPTS that framework
> wholesale: copy the harness, the child-process-per-cell orchestrator, the honesty header, the vacuity
> gate, and the inline-SVG report renderer verbatim, then swap in only what is genuinely O(log log U)-
> specific -- the U-sweep double-log FIT (both axes, section 2) in dimension 1, the O(log n) [[lite-logn]]
> foil with its crossover, and the MEMORY kernel (footprint vs U AND vs n), which is this family's
> co-headline dimension. There is no "design the suite" session and no reuse-vs-fork question: the suite
> exists as a dev-only shared blueprint; the member-specific work is a port plus the memory kernel and the
> double-log fit, not a rebuild.

---

## 4. The Candidate Roster (all candidates)

O(log log U) here means the HEADLINE op; every member states its exact bound, its flavor (worst-case /
expected / amortized), AND its space bound (the honesty co-headline, section 5). Build order is one concept
per release, simplest-and-most-implementable-zero-GC first. **The roster folds in the user's candidate
list (van Emde Boas, x-fast trie, y-fast trie, fusion tree) as the authoritative input, plus the
stratified bitset as the practical array-embedded entry point.**

### Tier 1 -- core roster (the members to ship)

| Structure        | Headline op(s)                                   | Time bound (flavor)          | Space   | Why it earns a slot |
|------------------|--------------------------------------------------|------------------------------|---------|---------------------|
| **StratifiedBitset** | add / delete / has / successor / predecessor / min / max | O(log_w U) worst-case (w=32) | O(U/w)  | The array-embedded, naturally-zero-GC ENTRY POINT -- a pyramid of `Uint32` summary words, find-next via `clz32`. Not strictly O(log log U) (it is O(log_w U) = a handful of levels for 32-bit keys), but it TEACHES the "recurse on the universe" idea with real, correct, allocation-free code and gives the cleanest witness. The BinaryHeap-equivalent headline: simplest correct member first. |
| XFastTrie        | successor / predecessor / has                     | successor O(log log U) worst; update O(w) | O(n*w)  | The teachable building block: a bit-prefix trie whose `successor` is a BINARY SEARCH over the `w` levels (O(log w) = O(log log U)). Introduces the level-table substrate. The honest caveat is baked in: fast query, O(w) update, O(n*w) space -- which y-fast then fixes. |
| YFastTrie        | add / delete / successor / predecessor            | O(log log U) expected/amortized | O(n) | The PRACTICAL member: an x-fast trie over O(n/w) representatives + balanced buckets of O(w) keys, dropping space to O(n) and making update O(log log U) amortized. The "you can actually use this on a 32-bit universe" answer, and the space-fix teaching beat. |
| vEBTree          | add / delete / has / successor / predecessor / min / max | O(log log U) worst-case      | O(U)    | THE named structure and the worst-case showpiece: every op deterministically O(log log U) via the recurse-on-sqrt(U) split (summary + clusters). Flattened into typed arrays for zero-GC. The O(U) space is the honest ceiling -- ship it for modest universes and cross-link y-fast for large ones. |

### Tier 2 -- strong candidates (next releases)

| Structure        | Headline op(s)                        | Bound (flavor)                 | Note |
|------------------|---------------------------------------|--------------------------------|------|
| FusionTree       | predecessor / successor                | O(log_w n) worst-case (static) | Word-level parallelism packs `w` keys into one machine word and compares in O(1); beats a BST only for large `w` and is notoriously subtle (sketch compression, most-significant-differing-bit). Likely a RESEARCH-track member with an honest "why this is hard and when it pays" note, not an early ship. In JS w=32 caps the win; label it. (2026-11-08: spike S0-S3 hit a clear WALL at the full node, 1.8-3.4x slower than a linear scan of k <= 5 keys; no member, no fast path -- section 16.) |
| IntUniverseMap   | successor + a VALUE column (handle)    | inherits the chosen index      | Any Tier-1 member + a parallel value/handle column so it maps integer keys to payloads (the ordered-int-map use case), not just membership. A composition, shipped once the index members exist. |
| SegmentedU       | 53-bit / split-word keys              | O(log log U) with a 2-level split | The honest answer to "JS bitwise is 32-bit": split a wider key into a high word (a Tier-1 structure) and low words, or use BigInt on a cold path. A labeled variant, not the default. |
| EliasFano        | successor / predecessor / select / access | successor O(log(U/n)); select O(1) | **SHIPPED IN lite-o1 1.9.0 (amended 2026-10-20; ADR 0025 there): re-adopt, do not rebuild. Since lite-o1 1.11.2, access is O(1) typical / worst-case O(log n).** The SUCCINCT monotone-sequence member: store a sorted set of n keys from [0, U) in ~`n(2 + log2(U/n))` bits -- near the information-theoretic minimum -- with `select(k)` (the k-th key) in O(1) via a rank/select bitvector and `successor` in O(log(U/n)). Old but gold (Elias 1974 / Fano). The space HERO of the family: where vEB is O(U) and y-fast is O(n) pointers, Elias-Fano is compressed n-proportional bits. STATIC (build-once from a sorted array). The niche: huge sparse sorted-integer sets, inverted-index postings, compressed successor. |
| RoaringSet       | add / delete / has / successor / rank / iterate | bounded O(log) has (amended 2026-10-20: array containers are binary-searched); O(log) successor, or a bounded walk with the section 12 summaries | The PRACTICAL space-adaptive integer set: partition the 32-bit universe into 2^16 chunks, each stored as whichever container is smallest -- a sorted `Uint16` array (sparse), a bitset (dense), or a run-length list (clustered). The real-world workhorse (Lucene / Druid / Spark all ship Roaring). Not asymptotically exotic, but the honest "what you actually reach for when the density varies across the universe" member, with predecessor/successor and rank/select over the containers. The adaptivity is the teaching beat: no single representation wins every density. |

### Tier 3 -- adjacent / substrate (evaluate; may fold in or cross-reference)

| Structure        | Role                                   | Note |
|------------------|----------------------------------------|------|
| LevelTable       | open-addressing `Uint32Array` integer->slot table | The pointer-free hash substrate the x-fast / y-fast tries need. Shares DNA with [[lite-o1]]'s SparseSet and [[lite-logn]]'s NodePool -- reconcile, cross-link, do NOT fork (section 6). Substrate, not a headline member. |
| clz/ctz helpers  | `Math.clz32`-based word primitives     | The O(1) word-RAM ops (highest/lowest set bit, next-set-bit-in-word). Possibly a tiny shared internal; if it grows, it belongs in [[lite-fastbit32]], not reimplemented here. |
| RankSelectBits   | rank(i) / select(k) over a bitvector   | O(1) rank/select with an o(U) index | **SHIPPED IN lite-o1 1.8.0 as RankSelect (amended 2026-10-20; ADR 0024 there): re-adopt as substrate, never fork. As of lite-o1 1.11.2, select is worst-case O(log(nbits/2048)), bounded but not O(1).** The succinct PRIMITIVE under EliasFano, RoaringSet, and any wavelet member: `rank(i)` = set bits <= i, `select(k)` = position of the k-th set bit, both O(1) via a two-level (superblock + block) `Uint32` index costing o(U) extra bits (rank9 / poppy layout). Substrate, not a headline member -- but the reusable engine three Tier-1/2 members lean on. Shares DNA with StratifiedBitset's summary pyramid; reconcile, do NOT fork. |

### Tier 4 -- exotic but a golden niche (research track; each a dedicated future member with an honest "when it pays" note)

The far corners of the bounded-integer / succinct-predecessor literature. Each owns a niche no Tier 1-2
member covers; each is "old but gold" in its subfield; each ships ONLY with the witness AND the honest
caveat (expected-not-worst-case, a distribution assumption, or a within-a-word constant). Build any of
these only after the core roster and only when a real use case names it.

| Structure            | Headline op(s)                        | Bound (flavor)                        | The golden niche it owns |
|----------------------|---------------------------------------|---------------------------------------|--------------------------|
| ExponentialSearchTree | successor / predecessor / add / delete | O(log log n) or O((log log n)^2) DETERMINISTIC dynamic | The deterministic dynamic predecessor structure (Andersson-Thorup): O(log log U) WITHOUT the randomized hashing y-fast leans on. The "I need the double-log AND worst-case determinism" member. Subtle (a tree of exponentially-growing degree over sketched keys); the honest "here is the price of dropping the coin flip" teaching case. |
| InterpolationSearchTree | successor / predecessor / member    | O(log log n) EXPECTED (smooth key distribution) | The distribution-aware member: for keys drawn from a smooth/near-uniform distribution, interpolation search hits O(log log n) EXPECTED -- and degrades to O(log n) / O(n) on adversarial keys, which the witness must show. Old but gold (Willard, Mehlhorn-Tsakalidis). The honest "measure YOUR key distribution" specialist, the loglogn cousin of lite-filter's "measure your own keys". |
| WaveletMatrix        | rank / select / quantile / rangeCount  | O(log sigma) per op                    | Rank/select/quantile over a sequence from an integer alphabet -- the succinct range member. Overlaps [[lite-logn]]'s WaveletTree candidate; the boundary call is which package owns it (lean: the succinct/bit-packed WaveletMatrix form lives HERE, on the RankSelectBits substrate; the pointer form is lite-logn's). Cross-linked, not duplicated. |
| DynamicFusionNode    | predecessor within one node            | O(1) predecessor over ~w^{1/2} keys    | The modern building block (Patrascu-Thorup): pack ~sqrt(w) keys into a single machine word and answer predecessor in O(1) by word-parallel comparison -- the deterministic dynamic replacement for a fusion-tree node. Deeply exotic, w=32-capped in JS; a research-track note on "how O(1)-within-a-word predecessor is even possible", not an early ship. |
| VebLayoutSearch      | static predecessor over a sorted array | O(log n) but CACHE-OBLIVIOUS (van Emde Boas memory layout) | Not a new bound but a new LAYOUT: store a static search tree in van-Emde-Boas memory order so binary search is cache-oblivious (O(log_B n) block transfers with no knowledge of B). The bridge between the vEB NAME (recursion) and the vEB LAYOUT (memory); a beautiful teaching cross-link to lite-o1's cache-proxy benchmark dimension. Static. |

### The boundary -- explicitly NOT in lite-loglogn (out of scope, and why)

Naming the boundary is the honesty discipline (as lite-lru kept LIRS out of v1, lite-o1 keeps heaps out,
and lite-logn keeps vEB out -- pointing HERE). These are fine structures, but they do not belong here:

- **O(1) integer structures** -- sparse set, ring deque, union-find, bucket queue, hash map. That is
  [[lite-o1]]. A bounded-integer priority queue by bucket is O(1) (Dial); lite-loglogn's members answer
  ORDER (predecessor/successor), which a bucket queue cannot in O(1).
- **O(log n) comparator structures** -- binary heap, skip list, Fenwick, segment tree, balanced BST. That
  is [[lite-logn]]. lite-loglogn beats O(log n) ONLY by requiring bounded INTEGER keys; the moment keys
  are general comparables or the universe is unbounded, the correct tool is a lite-logn member. The README
  must say this in the first screen.
- **General comparator keys / strings / floats-as-keys** -- the word-RAM trick needs integer keys in a
  known universe. Float or string keys must be order-preservingly encoded into integers by the CALLER (a
  documented recipe), or they belong in lite-logn.
- **Unbounded / 64-bit-plus universes on the hot path** -- JS bitwise ops are 32-bit. A > 32-bit universe
  is a labeled `SegmentedU` variant (Tier 2) or out of scope; never a silent BigInt hot path.
- **Approximate membership / sketches** -- Bloom/quotient/cuckoo/HLL are [[lite-filter]]. lite-loglogn is
  EXACT.

If a use case wants "sub-logarithmic but the keys are not bounded integers," the honest answer is: there
is no such deterministic structure -- use [[lite-logn]]. lite-loglogn holds the line at the
double-logarithm precisely because it holds the line at the bounded integer universe.

---

## 5. The Honesty Hooks (bound-in-U, the flavor, and the SPACE price)

This family carries THREE honesty hooks, one more than its siblings, because the double-logarithm comes
with strings the reader must see:

**(a) The bound is in U, not n.** O(log log U) is stated with U, always. For 32-bit keys `log log U <= 5`,
so on a FIXED universe these are effectively small-constant-time structures whose win over O(log n) is a
real but BOUNDED factor that only materializes as `n` grows past the crossover (section 2's n-sweep). The
witness reports the crossover `n` as a fact; the README never implies "log log U beats log n" without "for
n above K on a w-bit universe." Conflating log log U with log log n is the dishonesty this family refuses.

**(b) The time flavor.** Like lite-logn:
- **Worst-case O(log log U)** -- vEB, StratifiedBitset (as O(log_w U)). Every single op is bounded. The
  strongest promise; preferred for the core.
- **Expected / amortized O(log log U)** -- y-fast trie (bucket splits/merges amortize; the representative
  BSTs are expected). Ship deterministic seeding where RNG is involved, document the tail, let the witness
  report the ACTUAL distribution. This is lite-loglogn's "measure your own workload."
The witness reports MAX single-op time so an amortized spike or a rehash shows as a tall bar.

**(c) The SPACE price -- the defining caveat (this family's BlockedBloom-FPR-floor).** Speed is only half
an honest claim here; the other half is footprint, and it is stated on every member with the SAME
prominence as the time bound:
- **vEB: O(U).** A 2^24 universe is ~megabytes of summary/cluster arrays even for a handful of keys; 2^32
  is infeasible. vEB is for MODEST universes; the card and README say so and point to y-fast for large U.
- **x-fast: O(n*w).** Fast query, but w level-entries per key.
- **y-fast: O(n).** The space fix -- the practical member for large universes.
- **StratifiedBitset: O(U/w).** One bit per universe slot plus the summary pyramid (~1/31 overhead);
  excellent when the universe is modest OR dense, independent of a per-key node cost.
The benchmark's dimension 4 (memory) is a co-headline, not an afterthought, precisely because of this.

Fixed-capacity / fixed-universe members that fail closed (rather than silently growing a level table and
paying an amortized rehash) are PREFERRED, matching the suite's "fail closed on every unverified state"
law. Where growth is offered (the level tables), its amortized cost and its rehash tail are labeled.

---

## 6. Boundaries with sibling packages (no duplication)

The suite ships one clear niche per package. lite-loglogn must not re-implement what a sibling owns:

- **[[lite-logn]]** (the O(log n) family) is the closest sibling and the intended pair: lite-logn holds
  the logarithm with GENERAL comparator keys; lite-loglogn beats it to the double-logarithm by REQUIRING
  bounded integer keys. Cross-link heavily; the O(log n) foil in every lite-loglogn witness IS a lite-logn
  member (or an equivalent), and the "when do I use which" table lives in both GUIDEs. Keep the witness
  harnesses recognizably kin (flat / straight-log / straight-loglog lines, same fit machinery).
- **[[lite-o1]]** (the O(1) family) -- a bounded-integer O(1) membership/priority need goes there
  (SparseSet, Dial). lite-loglogn is chosen only when ORDER (predecessor/successor) is required.
- **NodePool / LevelTable / lite-o1 `SlotPool` / lite-arena** -- ONE free-list / open-addressing integer
  substrate across the suite. The x-fast/y-fast level tables and lite-o1's SparseSet and lite-logn's
  NodePool are the same DNA; reconcile ownership before the first level-table member. Do NOT fork. (The
  single most important cross-package call, shared with lite-logn.)
- **[[lite-fastbit32]]** (branchless 32-bit flag manager) -- the `clz32`/`ctz`/next-set-bit word
  primitives the stratified bitset needs are its territory; use it as a policy-local dev dependency or
  cross-link the recipe, never a reimplementation that drifts.
- **[[lite-filter]]** owns approximate membership; lite-loglogn is EXACT. No overlap.

---

## 7. Reference Implementation: StratifiedBitset (the headline member)

The cleanest demonstration of "recurse on the universe" with real, correct, allocation-free code:
array-embedded, no nodes, no level tables. A pyramid of `Uint32` bitsets, each higher level a summary of
the level below (one bit per 32 words), so `successor` climbs to find the next nonzero summary and
descends picking the lowest set bit -- O(log_w U) levels, each a single `clz32`-class word op.

```js
/**
 * StratifiedBitset -- a zero-GC sub-logarithmic integer set over a bounded universe [0, U).
 *
 * Bits live in a pyramid of Uint32Array levels: level 0 is the raw bitset (U bits), and
 * each higher level has one bit per 32-bit WORD of the level below (set iff that word is
 * nonzero). add/delete/has are O(levels); successor/predecessor climb to the next nonzero
 * summary then descend by lowest/highest set bit. levels = ceil(log32(U)) -- 7 for U=2^32.
 * That is O(log_w U): a handful of `clz32` word ops, no allocation per op, no nodes. `null`
 * is not zero: an absent successor returns undefined, never key 0.
 *
 * Space is O(U/w) (~1.03 bits per universe slot) -- footprint scales with the UNIVERSE, the
 * family's defining trade (section 5). Best for modest or dense universes.
 */
export class StratifiedBitset {
    constructor(universe) {
        if (!Number.isInteger(universe) || universe < 1 || universe > 2 ** 32)
            throw new RangeError("[lite-loglogn] universe must be an integer in [1, 2^32]: " + String(universe));
        this._u = universe;
        this._levels = [];
        let words = Math.ceil(universe / 32);
        for (;;) {                                   // build the summary pyramid bottom-up
            this._levels.push(new Uint32Array(words));
            if (words <= 1) break;
            words = Math.ceil(words / 32);
        }
        this._size = 0;
    }

    get size() { return this._size; }
    get universe() { return this._u; }

    /** Membership. O(1). A bad key is ABSENT, never a throw (null is not key 0). */
    has(x) {
        if (typeof x !== "number" || (x >>> 0) !== x || x >= this._u) return false;
        return (this._levels[0][x >>> 5] & (1 << (x & 31))) !== 0;
    }

    /** Insert x. O(levels): set the bit at every level. Fail closed on a bad key. */
    add(x) {
        if (typeof x !== "number" || (x >>> 0) !== x || x >= this._u)
            throw new RangeError("[lite-loglogn] key out of universe [0, " + this._u + "): " + String(x));
        if (this.has(x)) return this;                // idempotent; size counts distinct keys
        let idx = x;
        for (let L = 0; L < this._levels.length; L++) {
            this._levels[L][idx >>> 5] |= (1 << (idx & 31));
            idx >>>= 5;                              // one summary bit per 32 words below
        }
        this._size++;
        return this;
    }

    /** Remove x. O(levels): clear upward while a word empties. true iff present. Never throws. */
    delete(x) {
        if (!this.has(x)) return false;
        let idx = x;
        for (let L = 0; L < this._levels.length; L++) {
            const word = idx >>> 5, bit = 1 << (idx & 31);
            this._levels[L][word] &= ~bit;
            if (this._levels[L][word] !== 0) break;  // stop climbing once the word is still nonzero
            idx = word;                              // the emptied word clears its summary bit above
        }
        this._size--;
        return true;
    }

    /** Smallest present key > x (STRICT, as shipped), or undefined. O(levels): climb to a nonzero summary, descend. */
    successor(x) {
        if (typeof x !== "number" || (x >>> 0) !== x) return undefined;
        if (x >= this._u) return undefined;
        let idx = x, L = 0;
        // Climb: at each level, mask the current word for bits at/above idx; if none, go up.
        for (; L < this._levels.length; L++) {
            const word = idx >>> 5;
            const masked = this._levels[L][word] & (0xFFFFFFFF << (idx & 31)); // bits >= idx in this word
            if (masked !== 0) { idx = (word << 5) + ctz32(masked); break; }    // found in this word
            idx = (word >>> 5) + 1;                  // advance to the next word's summary position
            if ((idx << (5 * L)) >= this._u && L + 1 >= this._levels.length) return undefined;
        }
        if (L >= this._levels.length) return undefined;
        // Descend: from the summary bit just found, pick the lowest set bit at each lower level.
        for (; L > 0; L--) {
            L--;                                     // paired step handled by the loop body below
            const child = this._levels[L][idx];
            idx = (idx << 5) + ctz32(child);
            L++;
        }
        return idx < this._u ? idx : undefined;
    }

    /** The minimum present key, or undefined. O(levels): descend from the top summary. */
    min() {
        const top = this._levels[this._levels.length - 1];
        if (top[0] === 0 && this._size === 0) return undefined;
        let idx = 0;
        for (let L = this._levels.length - 1; L >= 0; L--) {
            const child = this._levels[L][idx];
            if (child === 0) return undefined;
            idx = (idx << 5) + ctz32(child);
        }
        return idx < this._u ? idx : undefined;
    }

    /** Empty in O(total words): zero every level. Not a hot-path op. */
    clear() { for (let L = 0; L < this._levels.length; L++) this._levels[L].fill(0); this._size = 0; }
}

/** Count trailing zeros of a nonzero 32-bit word, via clz32 -- the O(1) word-RAM primitive. */
function ctz32(v) { return 31 - Math.clz32(v & -v); }
```

The teaching beat: `add`/`delete`/`successor` each touch one word per level, and there are
`ceil(log32(U))` levels (7 for a full 32-bit universe), so the cost is a small constant number of `clz32`
word ops -- the witness's near-flat line, made of bitwise ops and zero allocation. The foil (a lite-logn
skip list, or a single flat bitset scanned linearly for the successor) climbs off that line as the data
grows or the gaps widen. (The `successor` descend loop above is written to show the climb/descend
structure; the coder session will tighten its index bookkeeping and prove it against a brute-force oracle
-- see section 11's threshold note.)

Why it is the headline (the BinaryHeap-equivalent, per lite-logn): it is the ONE member that is fully
array-embedded, provably zero-GC with no substrate to settle first, correct in a page of code, and gives
the cleanest witness -- so it brings up the `logLogWitness` harness and the standing torture/perf gates in
session 1, before the harder recursive/level-table members.

---

## 8. Experimental Direction: the x-fast trie (the trick worth teaching)

The member whose Big-O is most delightfully non-obvious and most in need of the witness: `successor` in
O(log log U) by BINARY-SEARCHING the `w` levels of a bit-prefix trie. "How is finding the next integer a
binary search over the KEY'S BITS rather than over the data?" is exactly the claim a reader should demand
proof of.

The idea (substrate to be finalized in its session, hence "direction," as lite-logn treated SkipList):

- A key `x` of `w` bits has `w+1` prefixes (the empty prefix, the top bit, the top two bits, ...). Level
  `k` holds the set of length-`k` prefixes that are prefixes of some present key -- stored as an
  open-addressing `Uint32Array` LevelTable (prefix -> slot), NOT a hash of node objects.
- A present prefix at level `k` records, on a leaf-threaded doubly-linked list of the actual keys, the
  MIN and MAX key under it. The leaves (level `w`) are the keys themselves, threaded in sorted order by
  `succ`/`pred` index columns (pointer-free).
- **`successor(x)`**: binary-search the `w` levels for the LONGEST present prefix of `x` (present at level
  `mid` => search longer; absent => search shorter). That longest present prefix's stored min/max leaf,
  plus one hop on the threaded leaf list, is the successor. The binary search is `O(log w) = O(log log U)`
  level probes, each an O(1) LevelTable lookup.
- **`add`/`delete`**: touch all `w` levels (insert/remove each prefix) and splice the leaf thread --
  O(w) = O(log U), and O(n*w) space. THIS is the honest caveat, and it is the whole motivation for the
  y-fast trie (section 4): put only O(n/w) REPRESENTATIVES in the x-fast trie and hang balanced buckets of
  O(w) keys off each, dropping space to O(n) and update to O(log log U) amortized.

```js
// Sketch of the successor binary-search over levels (the log log U heart):
//   lo = 0, hi = w;  // search the prefix LENGTH
//   while (lo < hi) {
//       const mid = (lo + hi + 1) >> 1;
//       if (levelTable[mid].has(x >>> (w - mid))) lo = mid;   // this prefix is present -> go longer
//       else hi = mid - 1;                                    // absent -> go shorter
//   }
//   // levelTable[lo] holds the longest present prefix p of x; its stored min/max leaf +
//   // one threaded-leaf hop gives successor(x). Each `has` is an O(1) Uint32 LevelTable probe;
//   // the loop runs O(log w) = O(log log U) times. Zero allocation per query.
```

Why it is the "experimental direction" slot (the Fenwick / UnionFind counterpart in the siblings): the
binary-search-over-bit-lengths is the trick that BUYS the double-log, it is invisible until you see it, and
the witness turns "trust me, successor is O(log log U)" into a measured near-flat line across the U-sweep.
The full zero-GC x-fast trie (LevelTable substrate + threaded pointer-free leaves) and its y-fast wrapper
are their own sessions once the LevelTable ownership (section 6) is settled.

---

## 9. The Demo (in the style of lite-lru / lite-o1 / lite-logn)

A repo-only dev artifact, never shipped in the tarball, modeled beat-for-beat on the siblings' demos:

- **One shared op-stream fed to all members side by side.** The "trace" is a seeded stream of integer ops
  (adds/deletes/successor/predecessor queries) over a chosen universe U and size n. Each panel is drawn
  STRICTLY from that member's live `dump()`/`inspect()` snapshot -- no shadow state.
- **The headline stat is the O(log log U) witness -- shown as TWO dials.** A ns/op reading with the
  double-log fit, AND, crucially for this family, a bytes/element (or bytes/universe-slot) reading beside
  it: the demo never shows speed without space. As you crank U up by orders of magnitude, the member's
  latency point barely moves (the double-log) while its MEMORY dial climbs for vEB and holds for y-fast --
  the trade-off made visible. A second lane runs the O(log n) [[lite-logn]] foil, whose latency climbs and
  crosses above as n grows: the "when the double-log wins" moment, live.
- **Each panel draws the STRUCTURE, from its snapshot.** StratifiedBitset: the summary pyramid, the
  climb/descend path lighting up on each successor. vEB: the summary + clusters recursion, the O(log log U)
  descent highlighted. x-fast/y-fast: the level tables and the binary-search-over-levels probing, the
  threaded leaf list.
- **Architecture mirrors the five-file demo.** `Visualize.mjs` (headless engine, imports only the package
  main, Node-main prints a per-member ns/op + fit + bytes table), `renderers.mjs` (pure, one renderer per
  member, each declares its snapshot `fields` + a `model(snap)` the test deep-equals against `dump()`),
  `serve.mjs` (zero-dep http, computes the seeded op-stream + the foil timings, serves statics),
  `visuals.html` (dark terminal-green, one canvas panel per member, controls: structure / workload / seed
  / **U** / **n** / play / step / speed), `Demo.test.mjs` (model==dump, renderer teeth, determinism,
  zero-alloc engine step, leak-free build/run/reset, fail-closed serve + fetch matrix).
- **The honesty caveats rendered:** the max single-op bar for the amortized y-fast trie; the SPACE dial
  always beside the speed dial; and a "universe" readout so the viewer never forgets the bound is in U.

The demo and any build/insertion animations are their own later sessions, as with the siblings; the first
demo shows steady-state ops + the doubly-logarithmic-growth witness + the space dial.

---

## 10. Recommended Path

1. Settle the model + substrate FIRST (a short pre-member-1 discussion, section 11): the word-RAM /
   bounded-universe framing and the EXACT identity wording (O(log log U), bound-in-U, space co-headline);
   the LevelTable/NodePool ownership against [[lite-o1]]'s SlotPool / [[lite-logn]]'s NodePool /
   lite-arena (so the x-fast/y-fast members do not fork an allocator); and the `clz32` word-primitive
   boundary vs [[lite-fastbit32]].
2. Ship **StratifiedBitset** as the headline member (array-embedded, provably zero-GC with no substrate to
   settle first, the cleanest witness) + the `logLogWitness` harness (section 2, both sweeps) as a core
   feature from day one, alongside the standing zero-alloc perf gate (@zakkster/lite-perf-gate).
3. Add **XFastTrie** (the trick worth teaching -- binary search over levels; introduces the LevelTable
   substrate) once LevelTable ownership is settled, then **YFastTrie** (the O(n)-space fix, the practical
   member), then **vEBTree** (the worst-case recursive showpiece, flattened for zero-GC, O(U) space stated
   up front).
4. Ship the demo (section 9) once 3-4 members exist, so the witness comparison and the space dial have
   range.
5. **ADOPT the completed benchmark suite (section 3):** the eight-dimension framework is DONE in lite-o1
   (Bench v2 -- `Template.mjs` + `METHODOLOGY.md` written for the siblings to copy). Port it verbatim,
   then add the U-sweep double-log fit (dimension 1), the O(log n) foil + crossover, and the loglogn-
   specific MEMORY kernel (footprint vs U AND n) promoted to co-headline. A copy-and-wire session (plus
   the one new kernel), not a design-from-scratch one; do it once 3-4 members exist.
6. Move into Tier 2: EliasFano (amended 2026-10-20: shipped in lite-o1 1.9.0; re-adopt, do not rebuild), RoaringSet (the
   practical space-adaptive set), FusionTree (research-track, honest "when it pays" note), IntUniverseMap
   (value column), SegmentedU (wider keys) -- one concept per release.
7. **Tier 4 (exotic but a golden niche)** -- ExponentialSearchTree (deterministic dynamic log log n),
   InterpolationSearchTree (expected log log n for smooth keys), WaveletMatrix (succinct range, boundary
   with lite-logn), DynamicFusionNode (O(1)-within-a-word predecessor), VebLayoutSearch (the cache-
   oblivious vEB LAYOUT) -- each a dedicated future member built ONLY when a real use case names it, each
   shipped with the witness AND its honest caveat (expected-not-worst, a distribution assumption, or a
   within-a-word constant). The "old but gold / exotic" reserve, not the near-term queue.
8. [Gate wording superseded 2026-10-22 by decisions/0004 Amendment 1: counts are the hard gate, fits REPORTED.] Every member proven by `node --expose-gc test/torture.mjs` (0 B/op) AND the witness gate (the
   double-log fit stays within its `R^2` floor and slope band across the U-sweep, and beats the O(log n)
   foil past the reported crossover on the n-sweep) AND the perf gate AND a stated SPACE number. No gate
   output is a FAIL.

Cadence (per the user, mirroring lite-o1 / lite-logn): ONE member per session, DISCUSSION-DRIVEN -- the
planner produces the spec, it comes back to the user to study and refine BEFORE any code, then
coder -> reviewer -> qa + the torture, witness, and perf gates. A+ bar per member.

---

## 11. Open Questions

- **The package name.** RECOMMENDED: `@zakkster/lite-loglogn` -- folder `LiteLogLogN` (already created),
  single PascalCase main file `LogLogN.js`, error tags `[lite-loglogn]`; the exact parallel of
  `lite-logn` / `LogN.js`. Rejected leans (confirm with the user): `lite-loglog` (drops the `n`, reads as
  "log of a log" with no structure connotation) and `lite-log-log-n` (npm hyphen-token discoverability
  problem, the same reason `lite-logn` beat `lite-log-n`). DECIDE before scaffolding.
- **The identity wording -- the load-bearing call.** Is the package "strictly O(log log U)
  (vEB/x-fast/y-fast), with StratifiedBitset as an O(log_w U) practical cousin," or "sub-logarithmic
  bounded-integer predecessor/successor, spanning O(log_w U) to O(log log U)"? This decides the headline
  member (StratifiedBitset vs vEB), the witness's primary axis, and every card. Lean: the latter, honest
  framing with StratifiedBitset first -- but it is the user's call and shapes everything.
- **The witness's fit thresholds.** [SETTLED 2026-10-22 by decisions/0004 Amendment 1 + 0006: no R^2 floor or slope band is gated.] What `R^2` floor and slope band make a fair, non-flaky gate across a
  SHORT bit-width sweep (only ~5 points: w = 16..32) and CI noise? The short axis is the real risk -- fewer
  points than lite-logn's n-sweep. Settle empirically in the StratifiedBitset session; expect the same
  steady-window / median-of-9 / do-not-widen-the-floor discipline as lite-o1's flatness gate
  (ADR-0004 amendment), and record it in an ADR. The n-sweep crossover vs the O(log n) foil may be the
  more robust gate than the U-sweep fit -- decide which is the hard gate and which is reported.
- **LevelTable / NodePool ownership.** Re-export lite-o1's `SlotPool`, depend on lite-arena, share
  lite-logn's NodePool, or ship a separate open-addressing integer table? The single most consequential
  cross-package call (section 6). Blocks x-fast/y-fast; StratifiedBitset and vEB (flattened) do not need
  it, so it can wait until the XFastTrie session -- but decide the DIRECTION before member 1.
- **The 32-bit ceiling.** JS bitwise ops are 32-bit, so the natural universe is <= 2^32. Is a 53-bit
  (double-safe-integer) or 64-bit `SegmentedU` variant in scope, and is it a split-word Tier-1 concern or
  a Tier-2 labeled variant? Lean: 32-bit default, `SegmentedU` as Tier 2.
- **vEB flattening strategy.** Recursive-object vEB is the textbook form but allocates; the zero-GC form
  flattens the summary+clusters recursion into typed arrays (a vEB-layout array, or an iterative
  high/low-word split). Which flattening keeps the worst-case O(log log U) AND 0 B/op AND stays readable
  enough to teach? Settle in the vEBTree session.
- **Benchmark framework -- RESOLVED (user, 2026-09-16): ADOPT, do not fork or reinvent.** lite-o1's
  Bench v2 is complete and shipped a `Template.mjs` + `METHODOLOGY.md` expressly for the siblings to copy.
  lite-loglogn ports that harness verbatim (a dev-only shared blueprint, zero RUNTIME deps preserved) and
  adds only the U-sweep double-log fit, the O(log n) crossover foil, and the loglogn-specific MEMORY
  kernel (footprint vs U) as the co-headline dimension. The only open sub-questions are calibrating the
  witness thresholds over the short bit-width sweep (the item above), not the harness.
- **What does further user research add or reorder?** (This roster folds in the user's candidate list --
  vEB, x-fast, y-fast, fusion -- plus the StratifiedBitset entry point; treat any additional notes as
  authoritative input at planning time.)

---

## 12. RoaringSet -- design notes (addendum 2026-10-20)

Sources: a maintainer Q&A in the lite-o1 session of 2026-10-20; the papers (Chambi, Lemire,
Kaser, Godin 2016; Lemire et al. 2016 for run containers); `../Research/BITWISE_RESEARCH.md`
section 10 (the five tests, the summary-generalization rule, the bitset size ladder). Nothing
here is measured. Brief: `ROADMAP.md` section 10 (R1-R3, D-R1 to D-R4).

### 12.1 Standard Roaring, as the starting point

- **Two-level split.** For a 32-bit value v, the high 16 bits (`v >>> 16`) pick the chunk, and
  the low 16 bits (`v & 0xFFFF`) are stored in that chunk's container. Only non-empty chunks
  exist. The top level is a sorted array of keys with parallel container and type-code columns.
- **Three containers:**

| Container | Used when | Space | `has` | Notes |
| --- | --- | --- | --- | --- |
| array | cardinality <= 4,096 | 2 B per value (sorted `Uint16`) | binary search, <= 12 probes | insertion shifts up to 4,096 entries |
| bitmap | cardinality > 4,096 | 8 KB fixed (2,048 `Uint32` words in JS) | one bit test, O(1) | bulk AND / OR word by word |
| run | `runOptimize` finds runs smaller | 2 + 4 x runs bytes, as (start, length - 1) pairs | binary search over runs, <= 11 probes (<= 2,048 runs) | for clustered / sorted data |

- **Why 4,096:** 2 B x 4,096 = 8,192 B = one bitmap container, so the representations cost the
  same there. Below it the array is smaller; above it the bitmap is.
- **Set algebra** aligns the two key arrays, then combines containers by type pair (bitmap x
  bitmap is word-wise; array x array uses galloping intersection). A container present in only
  one operand is copied or dropped, depending on the operation. (This is standard Roaring. This
  package's own counting loops changed on 2026-12-31: section 30.)
- **Portable format** (RoaringFormatSpec): a cookie, a header with (key, cardinality - 1) per
  container, an optional offset table, then the containers. Java / C / Go / Rust bitmaps are
  interchangeable through it.

### 12.2 The proposed change: a summary pyramid at both levels

Standard Roaring finds the next non-empty chunk by binary search over the keys, and finds the
next set bit inside a bitmap container by scanning up to 2,048 words. Both can be replaced by
lite-o1 BitSet's existential summary (BITWISE 10.1 explains why this is exact for "non-empty"):

- **Between chunks:** a 2^16-bit presence bitmap over the keys, with summary levels, so the next
  non-empty chunk is a bounded walk.
- **Inside bitmap containers:** a FastBit1024-style two-level summary (2,048 words -> 64 -> 2).
  It costs about 3% per container, and the next set bit becomes a bounded walk. Copied by design
  parity from lite-fastbit32; no dependency.
- **Result:** `successor` over the full 32-bit universe touches about 30 directory words in the
  worst case, independent of n. That number is NOMINAL and unmeasured; the witness must count
  probes, not time them.
- **Risk:** every bulk op (union / intersect / clear / conversion) must leave both summaries
  coherent. A stale summary bit silently corrupts `successor`. This is the same trap
  `../LiteO1/ROADMAP.md` records for BitSet's bulk ops.

### 12.3 Honest bounds (state them in the README from the first draft)

| Op | Bound | Why |
| --- | --- | --- |
| `has` | bounded O(log): <= 16 key probes (or O(1) with a direct key table) + <= 14 reads inside a full array container (13 probes + 1 confirm; corrected 2026-11-04, 12.11) | never "O(1)" for the set as a whole |
| `successor` / `predecessor` | bounded walk (nominal ~30 words) with 12.2; O(log) without it | independent of n either way |
| `add` / `delete` | bounded, but up to a 4,096-entry shift in an array container, plus conversions | prints a max-single-op line |
| `union` / `intersect` | O(containers + their sizes) | bulk, disclosed |
| space | adaptive; never above about 8 KB per non-empty chunk + the top level | the SPACE co-headline (section 5) |

### 12.4 Zero-GC in JS

- Container growth and conversion allocate unless they come from a pool. Use fixed 8 KB slabs for
  bitmaps, and capacity classes for array and run containers; a conversion moves a container
  between pools.
- Pool growth is a cold, disclosed allocation, never on a hot op. Peer: lite-arena, by design
  parity.
- There is no SIMD and no 64-bit popcount in JS: use `Uint32` words and the SWAR popcount from
  lite-fastbit32's field guide. Never BigInt (BITWISE section 7: 30x slower, and it allocates).

### 12.5 Open questions

1. Is there a real consumer? lite-search keeps `Map<gram, Set<id>>` (`../LiteSearch/Search.js:189`),
   but it scores overlap counts rather than intersecting sets. Find one before positioning this
   as a product rather than a teaching member.
2. Prior art in JS: native and WASM ports exist. Is any of them pure JS and zero-GC? Verify
   before claiming the gap. **Answered 2026-10-21 (12.6): one pure-TS port exists (`bitrun`), and
   it allocates per operation. No pure-JS, zero-GC Roaring was found.**
3. D-R1 to D-R4 in `ROADMAP.md` section 10.

### 12.6 JS prior art (addendum 2026-10-21; registry and GitHub pages fetched that day)

**Source:** a maintainer note on Roaring in JS and what it combines with, fact-checked against
registry.npmjs.org and GitHub on 2026-10-21. Download counts are one week (2026-10-12 to 10-18).
The npm search for "roaring bitmap" returns over 1,000 hits, so "none found" below is a lead,
not proof.

| Package | Kind | Facts (2026-10-21) | Zero-GC? |
| --- | --- | --- | --- |
| `roaring` (Salvatore Previti, `SalvatorePreviti/roaring-node`) | native Node addon over CRoaring 4.5.0 | 2.7.0 (2025-12-19); prebuilt binaries via node-pre-gyp, source-build fallback; AVX2 / SSE4.2; portable format; Node only (no browser); Apache-2.0; ~10.7k/week | not applicable: the memory is native and is not visible to the JS heap |
| `roaring-wasm` (same author) | CRoaring compiled to WASM (Emscripten) | 1.1.0 (2024-10-08); Node, browser, Deno (browsers call `roaringLibraryInitialize()` first); portable format; Apache-2.0; ~2.8k/week | the WASM heap is outside the JS GC |
| `@jeange/roaring-wasm` (Jean Ge) | Rust -> WASM (wasm-pack) | 0.1.4 (2026-08-10, first published 2026-08-04); no repo link in its metadata; MIT; ~8/week; portable format UNVERIFIED | unknown |
| `bitrun` (David Estevez, `destbreso/bitrun`) | **pure TypeScript**, zero dependencies | 0.1.3 (2026-08-13); array / bitmap / run containers on typed arrays; claims portable-format byte compatibility (tests against `roaring`, not checked); MIT; ~8/week, 0 stars | **no**: set algebra returns a fresh result per operation, `deserialize` copies into fresh containers, and its README gives ~300 B of typed-array wrapper overhead per non-empty block |
| `fastbitset`, `typedfastbitset` (Daniel Lemire) | pure JS, **plain** (uncompressed) bitsets | 0.5.2 / 0.8.0 (2026-02-26); `typedfastbitset` has in-place ops and a `SparseTypedFastBitSet` | not Roaring; the comparison point for dense sets, like lite-o1 BitSet |

- The RoaringBitmap GitHub org has 22 repositories and none of them is JS, TS or WASM. The Node
  and WASM ports are third-party, though `roaring` calls itself the "official port".
- Not Roaring implementations: `@cloudbitmaps/roaring` (object-storage plumbing over native
  `roaring`), plus several WASM forks and templates (`roaring-wasm-papandreou`,
  `smart-roaring-bitmap-wasm`), and `roaringbun` (Bun FFI to CRoaring).
- **The gap, stated precisely:** native and WASM ports are fast but cannot run where native
  addons are banned (`roaring`), or keep memory outside the GC that must be freed by hand
  (WASM). The only pure-TS port allocates on every set operation. A pure-JS Roaring with POOLED
  containers, in-place / out-param set algebra and 0 B/op hot paths does not exist on npm as far
  as this search found. That is a real niche, **but test 1 (a consumer) is still open (12.8)**.
- Consequences for the API (they go into R2 / R3, see `ROADMAP.md` section 10):
  - set algebra writes into a caller-supplied target (`a.and(b, out)`) or works in place
    (`a.andInPlace(b)`); it never returns a fresh set on a hot path;
  - add counting forms that materialize nothing: `intersectionSize(a, b)`, `intersects(a, b)`,
    `unionSize(a, b)`. CRoaring has the same idea (`and_cardinality`);
  - deserialization fills pooled containers, so it allocates only on pool growth.

### 12.7 Reading the portable format in JS: traps (from the spec; not yet prototyped)

Spec: `github.com/RoaringBitmap/RoaringFormatSpec` (checked 2026-10-21). Cookie 12346 =
`SERIAL_COOKIE_NO_RUNCONTAINER`, 12347 = `SERIAL_COOKIE`, and the offset header is present for
12346, or for 12347 when there are at least `NO_OFFSET_THRESHOLD` = 4 containers.

- **Alignment.** With cookie 12347, the run-container bitset is ceil(n / 8) bytes, so every field
  after it can start at an ODD byte offset. `new Uint16Array(buf, off)` throws a `RangeError` on an
  odd offset, and a `Uint32Array` view over a bitmap container needs a multiple of 4. A reader
  must use `DataView` reads, or copy each container into an aligned pooled slab. Never assume
  aligned views over a foreign stream.
- **Endianness.** The format is little-endian. Typed arrays use the host's byte order. Every
  practical JS host is little-endian, but the reader checks once at load (a `Uint16Array` /
  `Uint8Array` probe) and fails closed on a big-endian host, or reads through `DataView` with
  `littleEndian = true`.
- **Validation (fail closed, each with a must-fail stream):**
  - keys strictly increasing;
  - each container's type matches its cardinality (cardinality - 1 <= 4,095 is an array unless
    the run bit is set);
  - run pairs neither overlap nor pass 65,535;
  - offsets and lengths stay inside the buffer;
  - the stream does not end early.

  A malformed stream must throw, never yield a partial set.
- **A zero-copy read-only view** (a candidate, not yet in R1-R3): with the offset header, `has`
  and `successor` can binary-search the keys and jump straight to one container without parsing
  the rest. That gives a `RoaringView` over an `ArrayBuffer` with no per-container allocation,
  which suits sets shipped to a browser or a worker. It inherits the alignment trap above, so it
  reads through `DataView`, or it requires the caller to pass a stream that is aligned and was
  validated once.
- CRoaring's "frozen" serialization is a different, aligned format and is not portable across
  implementations. Do not confuse the two (UNVERIFIED detail: check the CRoaring docs before
  citing it).

### 12.8 What Roaring combines with, scored against this suite (addendum 2026-10-21)

The maintainer note lists the standard combinations (A-J). Roaring is a 32-bit integer-set
primitive inside an outer index. Each combination is scored here against a real consumer in this
suite. Consumers were found by sweeping every package's main source for "key -> set of numeric
ids" on 2026-10-21.

| # | Combination | Suite consumer (file:line) | Verdict |
| --- | --- | --- | --- |
| A | inverted index (term -> ids) | **lite-search** `gramIndex: Map<gram, Set<id>>` (`../LiteSearch/Search.js:175`, `:189`). Ids come from `++autoId` for objects (`:168`), but `Search.d.ts:36` allows `string \| number`, so string ids need interning first | **the only real lead.** The query scores n-gram OVERLAP with a counting `Map` (`:181`), which is the T-occurrence problem (ScanCount / MergeOpt; Li, Lu, Lu, ICDE 2008), not a plain AND. Roaring helps memory and candidate iteration. A threshold count needs counters or a bit-sliced sum (row K). Measure memory against `Set` first |
| B | map of bitmaps (tag -> ids) | `../LiteAudioManager/AudioManager.js:23-24` (sound name -> active play ids), `../LiteAudio/Compat.js:110`, `../LiteMedia/Media.js:217` (root -> rule ids) | no: these sets hold a handful of ids, and `Set` wins below thousands |
| C | ordered map whose values are bitmaps | none; lite-logn C1 `BPlusTree` is awaiting a decision, and section 7's `IntUniverseMap` is the composition point | later, as a recipe once both exist |
| D | per-value bitmap index for low-cardinality columns | lite-table T2 (`../LiteDataTable/ROADMAP.md`) is a bitmap index inside a bounded row universe | no: rows <= 2^25 fit lite-o1 BitSet or a rank directory. Roaring only above 2^25 rows or for very sparse columns |
| E | graph adjacency | the suite's graphs (lite-di-graph, lite-canvas-graph) are small | no consumer |
| F | hierarchical index over Roaring | this IS RoaringSet's D-R1 (b) + D-R2 design (12.2) | already planned |
| G | ECS live-slot set | lite-ecs E1 (`../LiteEcs/ROADMAP.md`) | no: slot ids are dense, so SparseSet / BitSet beat Roaring. E1 uses query sets |
| H | event / version sets | lite-journal keeps per-reader cursors over a ring; a "changed since T" bitmap cannot serve several readers | no |
| I | ACL / feature flags | none in the suite | no consumer |
| J | dense BitSet for the hot window + Roaring for the cold tail | none | hold. Note BITWISE 10.1: an AND across the two tiers cannot use the summaries |
| **K** | **bit-sliced index (BSI)**: one bitmap per bit of a numeric column, so `value >= x`, `between` and `sum over a set` become bitmap arithmetic (O'Neil and Quass, SIGMOD 1997; RoaringBitmap Java ships a `bsi` package, UNVERIFIED here) | lite-table numeric column filters (none today); lite-search threshold counts (A) | hold: not in the note, and the natural R2 follow-up if A becomes a consumer |
| **L** | Roaring next to EliasFano (lite-o1 1.9.0) | boundary docs | a boundary line, not a feature: EliasFano is smaller for STATIC sorted lists with uniform gaps; Roaring is dynamic, with fast set algebra |
| **M** | Roaring next to HyperLogLog (lite-sketch) | boundary docs | Roaring gives EXACT union and intersection sizes; HLL gives approximate ones across thousands of sets in kilobytes. A boundary line |

- **The pattern the note names is right:** an outer index (hash / B-tree / sorted array) -> a
  Roaring set of 32-bit ids -> an optional per-id payload. In this suite: interning (strings ->
  dense ints) -> RoaringSet -> `IntUniverseMap` for payloads.
- **The note's practical advice ("prefer the native `roaring` on Node") holds for applications.**
  It cannot apply inside this suite, because of the zero-runtime-deps law. It also hides two
  costs worth stating:
  - every single-element call into a native addon crosses the N-API boundary, so per-element
    `add` / `has` loops lose to batch APIs (EXPECTED, not measured);
  - WASM memory is outside the GC. Sets must be freed by hand, and a `memory.grow` detaches
    every typed-array view over the old buffer.
- **Corrections to the note:**
  - `roaring` is a native addon with prebuilt binaries, and has no browser support;
  - `roaring-wasm` and `@jeange/roaring-wasm` are different packages by different authors, and
    the second is six weeks old;
  - `bitrun` exists but is weeks old and lightly used (about 8 downloads a week, 0 stars), with
    self-reported benchmarks only (1.3-14x slower than native);
  - Lemire's JS packages are plain bitsets, not Roaring;
  - "Redis modules" should read "Redis". The project's own adopter list (`roaringbitmap.org`)
    includes Lucene, Elasticsearch, Druid, Pinot, ClickHouse, Spark, Bleve, Redis, InfluxDB and
    Netflix Atlas;
  - Pilosa / FeatureBase is not on that list (UNVERIFIED).
- **Papers (confirmed via `roaringbitmap.org/publications/`):**
  - Chambi, Lemire, Kaser, Godin, SPE 46(5):709-719, 2016, arXiv 1402.6407;
  - Lemire, Ssi-Yan-Kai, Kaser, SPE 46(11):1547-1569, 2016, arXiv 1603.06549 (run containers);
  - Lemire, Kaser, Kurz, Deri, O'Hara, Saint-Jacques, Ssi-Yan-Kai, SPE 48(4), 2018,
    arXiv 1709.07821 (the CRoaring implementation paper).

### 12.9 "RoaringSet" vs "Roaring bitmap"

The two names are the same structure. "Roaring bitmap" is the published design. **RoaringSet**
is this package's name for its own member: an integer SET (has / successor / iterate), not a
bitmap of fixed width. It keeps the 2^16 chunking, the array / bitmap
/ run containers, the 4,096 crossover and the portable format (R3), so it reads and writes the
same bytes. It adds three things standard Roaring does not have:
- a summary pyramid at BOTH levels (D-R1 (b), D-R2), so `successor` is a bounded walk;
- pooled containers with 0 B/op hot paths;
- out-param / in-place set algebra.

Without those three it would be a plain port, and there would be no reason to build it next to
`bitrun`.

### 12.10 Tiers at their best -- the Timsort analogy (maintainer, 2026-10-22)

Timsort does not pick one algorithm: it runs insertion sort on short runs and merges above them,
because each wins in its own range. The suite's bitsets split the same way. Nothing below is
measured; every speed line is EXPECTED until a release-time A/B says otherwise.

| Tier | Model (suite) | Universe | Best at | Missing |
| --- | --- | --- | --- | --- |
| one word | lite-fastbit32 FastBit32 | U <= 32 | flags, masks, lowest / highest in one op | anything past 32 bits |
| 32 words + summary | lite-fastbit32 FastBit1024 | U <= 1,024 | lowest free slot (`acquire`), next set bit through its summary word | predecessor past 1,024 |
| fixed 3-level summary | lite-o1 BitSet | U <= 2^25 | O(1) nextSet; bulk and / or / xor, popcount | predecessor, max, U above 2^25 |
| log_32 U pyramid | StratifiedBitset (this package) | U <= 2^32 | strict successor AND predecessor, min / max, U to 2^32 | bulk set algebra (not in 0.2.0) |
| per-chunk choice | RoaringSet (Tier 2) | 2^32, any density | sparse or clustered sets, compressed space | worst-case O(1) anything |

Where the idea lands: (1) GUIDE.md gets this table as a "which bitset" guide plus a user-side
recipe that imports the packages it needs (docs burst). (2) RoaringSet uses it as its design
rule (ROADMAP section 10). (3) A hybrid tiered member is queued as PROPOSED (ROADMAP section 7,
Tier 2). (4) StratifiedBitset 0.2.0 gets tiered fast paths in one class, a new rung after the
general pyramid is approved, with the general form as its parity oracle
(`.handoff/PLAN-stratifiedbitset.md` ADDENDUM 15+).

### 12.11 First full draft, reviewed (2026-11-04, orchestrator; research copy only)

The maintainer supplied a full RoaringSet draft. It is a pure-JS, zero-GC class:
- a 4-level chunk pyramid (2,115 words);
- five container kinds: empty, small array (<= 64), full array, bitmap with a 66-word summary, runs;
- fixed pools plus one spare slab, so every conversion builds aside and swaps handles;
- counting set algebra.

Checked with a differential fuzz against a Set + sorted-array model: 6 scenarios x 40 seeds x 4,000 ops, plus 6 targeted cases. Untimed; allocation not measured.

What holds:
- The top and bitmap pyramid walks are correct at every word boundary (fuzz-agreed).
- The API matches the other members: guards, `throwKey`, undefined out of range, `delete` never throws.
- Every pool exhaustion fails closed, with state equal to the model after the throw.

Two bugs, both missed by the random fuzz and caught only by targeted cases:
- (a) `_demoteBitmapToArray` hard-codes the chunk count to 4,096 keys. The 2049-run spill paths demote with fewer, so `has` / `successor` / `predecessor` read stale slab words.
- (b) `_intersectBitmapBitmap` reads B's summary from A's `_bSum`. `intersects` and the three size ops are wrong when both sets hold a bitmap in one chunk; a self-test hides it.

Five improvements were applied in the fixed copy:
- argument checks before `other._size`;
- `min` / `max` top-down in 4 reads;
- `clear()` restores the fresh layout;
- add / delete copy loops moved into cold helpers;
- `runOptimize` also turns runs back into an array when that is smaller.

Bound corrections, computed, then MEASURED in R0 (12.13; u1-base.log / u1-best.log). A lower bound over n entries is
ceil(log2(n + 1)) probes plus one confirm read; predecessor reads one more (rank j-1 after a failed confirm); a run
probe reads 2 halfwords:

| target | computed | measured has / successor / predecessor | stated |
| --- | --- | --- | --- |
| full array (4,096) | 13 + 1 = 14 | `_lU16` 14 / 14 / 15 | 12 (12.3 and ROADMAP section 7; both corrected 2026-11-04) |
| small array (64) | 7 + 1 = 8 | `_sData` 8 / 8 / 9 | -- |
| runs (2,048) | 2p + 1 = 25, predecessor 2p + 3 = 27 (p = 12) | `_lU16` 25 / 25 / 27 | 13 (12.11 counted probes, not halfwords) |

- A bitmap successor / predecessor reads 6 words after the summary-read hoist (the draft read 7: a summary word read
  twice); has reads 1. A top-pyramid next-chunk reads up to 7. min / max: 4 top reads (5 with the per-chunk header
  read in the best draft).
- Kind 2 holds 1..4,096 keys, not 65..4,096: it takes chunks when the small pool is empty.

R0 measured them (12.13).

The draft settles D-R1 (b), D-R2, D-R3 (fixed pools) and D-R4 (runs in R1) by construction. Those are still the maintainer's calls (ROADMAP section 10), along with:
- a 64 / 65 promote-demote thrash (a demote threshold of ~32 fixes it);
- the missing iterate, `rank` / `select` and writing set ops;
- the version slot (the draft says 0.7.0; ROADMAP gives v0.6.0 to the next Tier 2 member);
- the cited decisions/0010, which does not exist yet.

Sources (gitignored): `.handoff/research/roaring/` holds README.md, the original and fixed drafts, and `roaring-fuzz.mjs`. The original fails 5 / 6 targeted cases: 2 bugs plus 3 improvement checks. The fixed copy passes 6 / 6, and both pass the random scenarios.

### 12.12 The draft against the sibling tiers, and what production hybrids add (2026-11-04, orchestrator)

Desk research: library documentation, the Roaring papers and the draft's code. Nothing here is built or measured, beyond the `byteLength` figures, read from the fixed draft. Every gain is EXPECTED until the R0 session (ROADMAP section 10) measures it.

**What the draft takes from each tier (12.10):**

| tier | best part | in the draft |
| --- | --- | --- |
| FastBit32 | one-word idioms (`31 - clz32(v & -v)`, SWAR popcount) | yes, everywhere |
| FastBit32 | `rank` / `select` | no (R2) |
| FastBit1024 | 32 words + a summary word, incremental counts, walk only the active part | yes. The bitmap's 66-word summary is FastBit1024 grown one level. `_card` / `_size` are incremental. `clear()` and demotion walk only active parts. |
| FastBit1024 | `_full` (next clear / acquire) | no. That is held for a consumer (15.2), and RoaringSet does not need it. |
| lite-o1 BitSet | fixed-depth summary | yes, and better: the 4-level chunk pyramid is fully unrolled, with no `_s3` loop |
| lite-o1 BitSet | bulk and / or / xor | counting forms only. The writing forms are missing (R2). |
| StratifiedBitset | bounded successor AND predecessor, min / max | yes, at both levels. This is the edge over standard Roaring, which binary-searches a key list. |
| StratifiedBitset | pruned intersects | yes, with the same honest bound (15.2). Inside two bitmaps, evens vs odds still reads every word. |

**Lessons carried over from vEBTree (14.7 / 14.8):**
- **(v1) Singletons need no container.** vEBTree's lazy min keeps a lone key out of the recursion. In the draft, a chunk with one key takes a 128 B small slot.
  - At U = 2^32 with sparse random keys, almost every chunk holds one key: about 128 B per key, plus 7 B of chunk metadata.
  - A "single" kind could keep the low 16 bits in `_slot` itself: 0 B of pool.
  - Smaller small-array size classes (8 / 16 keys) are the general form (D-R3).
- **(v2) [min, max] headers decide out-of-range queries in one read.** That was vEB's only read win over StratifiedBitset in 14.8. Applied per chunk, a bitmap's min / max would cost 1 read instead of up to 4.
  - The cost: two compares per add, and a re-search when the min or max is deleted. This is the S-H1 trade.
- **(v3) The 16 / 16 split.** vEBTree at w > 24 splits lo = 16, the same 2^16 chunk as Roaring, so the two layouts line up by design.
- **(v4) Flat size tables.** vEBTree's `_g` per-width table is the model if RoaringSet adopts several pool size classes: one precomputed table of slab offsets, with no division on the hot path.

**What production hybrids add, ranked by value for this design:**

1. **Small run containers and a full-chunk form.**
   - Lucene `IndexedDISI` has an ALL block for a full 65,536-key range.
   - `RoaringDocIdSet` stores the complement as a short[] once a block holds more than 2^16 - 2^12 keys.
   - The draft gives every run container an 8 KB slab, even a single run.
   - Run containers of up to 32 runs fit the 128 B small slot. That covers full chunks, nearly full chunks and a few ranges.
   - Clustered keys are the typical analytics shape, so this is the largest space win, and cheap: the run code exists.
2. **A paged chunk table (D-R1).**
   - Measured from the draft: the chunk metadata is 458,752 B at U = 2^32 with an empty set, and the default pools take the total `byteLength` to 2,774,060 B.
   - ClickHouse keeps a cardinality of 32 or less as a plain set before switching to Roaring.
   - The two-level 11 / 11 page table already recommended for PagedBitset (15.5) cuts the metadata floor to a few KB, for one extra read.
   - It is also the prerequisite for any 53-bit form (item 6).
3. **rank / select (R2).**
   - Lucene DENSE blocks keep a rank entry every 512 bits, 8 to 12 bits recommended.
   - For RoaringSet, a running count per 1,024 bits (one per L1 summary word) costs 128 B per bitmap and one +1 / -1 per add.
   - In-word select is the one lookup table that pays (14.7).
   - The cross-chunk prefix is the real cost. A Fenwick tree adds ~16 writes to every add. A cold `buildRank()` that freezes the set, as Lucene does on immutable segments, adds none. That is a maintainer call.
4. **Writing set ops with lazy cardinality.**
   - The Roaring paper (arXiv 1603.06549) cites a ~30 % slowdown from recounting bits after each bitmap union. Production code marks the count unknown (-1) and repairs it once at the end (CRoaring `roaring_bitmap_repair_after_lazy`).
   - In the draft, that needs a dirty bitset beside `_card`, since a `Uint16Array` cannot hold -1.
   - This becomes the R2 union / intersect / xor into a caller target.
5. **Snapshot = memory layout.**
   - Weaviate's roaring-set LSM strategy uses sroar, whose in-memory bytes are its on-disk bytes, so a load needs no decode.
   - The draft already keeps every container in one ArrayBuffer plus five metadata typed arrays. A private snapshot is a copy of those, and a load is a copy back.
   - The portable RoaringFormatSpec stays R3; the zero-copy view stays R4.
6. **64-bit.**
   - CRoaring's `roaring64` indexes the high 48 bits with an adaptive radix tree. That is a third-party claim (zroar), not checked in CRoaring's source.
   - Java layers a sorted map over 32-bit bitmaps (Chambi, Lemire, Godin).
   - In JS, numbers are exact to 2^53, so "64-bit" means 53 bits = 2^37 chunks. A direct table is impossible, so item 2 comes first.
   - For a FastBit 64 in this suite: two `Uint32` lanes, never `BigInt` / `BigUint64Array` on a hot path. Each element read from a `BigUint64Array` is a BigInt, normally a heap object; V8 can sometimes avoid it, but no suite gate can prove that.

**Smaller items:**
- Build the bitmap summary while setting the 4,097 keys, instead of rescanning 2,048 words.
- Add promote / demote hysteresis (12.11).
- SIMD / WASM are out: single file, pure JS.

**Sources:**
- Lucene: [IndexedDISI](https://lucene.apache.org/core/api/core/org/apache/lucene/codecs/lucene90/IndexedDISI.html), [RoaringDocIdSet](https://lucene.apache.org/core/api/core/org/apache/lucene/util/RoaringDocIdSet.html), [SparseFixedBitSet](https://lucene.apache.org/core/api/core/org/apache/lucene/util/SparseFixedBitSet.html)
- Weaviate: [roaringset package](https://pkg.go.dev/github.com/weaviate/weaviate/adapters/repos/db/lsmkv/roaringset), [sroar README](https://go-mod-viewer.appspot.com/github.com/weaviate/sroar@v0.0.0-20230210105426-26108af5465d/README.md)
- ClickHouse: [bitmap functions](https://docs-content.clickhouse.tech/docs/en/sql-reference/functions/bitmap-functions)
- Roaring papers: [lazy unions, arXiv 1603.06549](https://arxiv.org/pdf/1603.06549), [CRoaring, arXiv 1709.07821](https://arxiv.org/pdf/1709.07821v5), [64-bit Roaring (Chambi, Lemire, Godin)](https://r-libre.teluq.ca/930/1/Roaring64bits.pdf)
- [zroar on CRoaring's 64-bit ART](https://ziggit.dev/t/zroar-serialized-roaring-bitmaps-in-zig-outperforms-croaring-2x-to-9x/17321)
- All fetched 2026-11-04.

### 12.13 R0: the draft measured, the best version (2026-11-04, orchestrator; research copy only)

R0 measured the maintainer's draft (the fixed copy of 12.11, 1799ce67) and built `RoaringDraft.best.mjs` (fd261191) and `RoaringDraft.best-paged.mjs` (8a1b4667) from it. Sources (gitignored): `.handoff/research/roaring/`; logs in `logs/`, named below. Nothing here touches `LogLogN.js`.

**What was measured:**
- U1 counts: every typed-array read, write and move per (shape, op), by search plus hill-climb, checked against a Set model (1,919,196 calls on the base, 0 mismatches; u1-base.log). DETERMINISTIC.
- U2 space: `byteLength` of the minimal pools per (n, shape), at U = 2^20 and 2^32, against StratifiedBitset, YFastTrie, PagedBitset (u2-best.log). DETERMINISTIC.
- U3 seven one-change variants (va, vb1, vb2, vc, vd, ve, vf), each with its own fuzz and mutants.
- U4 allocation: 42 core lanes plus hi-key info lanes (alloc-harness a60602e4). DETERMINISTIC.
- U5 bytecode bytes per hot function against the 460 B single-inline limit. DETERMINISTIC.
- U6 timing: interleaved A/B against StratifiedBitset. REPORTED (session 1: fixed + 7 variants; session 2: fixed / vd / best / best-paged, u6-best.log).
- The harnesses were reviewed: round 1 REJECTED (5 literal blockers), round 2 REJECTED (a shared eval call site; a crashed u1-teeth child), round 3 APPROVED (orchestrator record).

**Base defects found (fixed in best):**
- The `Math.clz32` box: `Math.clz32` of a raw `Uint32Array` load with bit 31 set boxes. Three core lanes FAIL on the base: bitmap.predecessor ~17.79 B/op, bitmap.max ~16.00, gap.predecessor ~5.83 (r3-u4-base-a.log, 39/42 ok; base-b ~17.79 / ~16.00 / ~5.85). `| 0` on the 11 loads gives 42/42 on best and best-paged (r3-u4-best.log, r3-u4-bestp.log).
- Double summary reads: `_bmpNextGEQ` / `_bmpPrevLEQ` / `_chunkMin` read a summary word twice. A bitmap successor read 7 words on the base (bmp-poles-4098: `_lU32` 2 + `_bSum` 5, u1-base.log) against 6 after the hoist (`_lU32` 2 + `_bSum` 4, u1-best.log). The base bitmap min read 5 words (bmp-high-4097); the hoisted-only min of 4 is EXPECTED (computed), not measured (best has headers: 0 words).
- Superseded from the session-1 digest: the `hi.has` flake came from all lanes sharing one step call site. With per-lane sites `hi.has` reads 0.000 on every module (r3-u4-base-a / -base-b / -best / -bestp / -va..-vf.log; the ctl-alloc-has control reads ~32.01 by design); the shared-site run still reads ~16.00 (r3-u4-base-shared.log).

**Corrected bounds (worst typed-array reads per op; computed bound from 12.11, then measured in best):**

| kind (n) | search | computed (12.11) | has / successor / predecessor in-kind reads | rdX has / succ / pred |
| --- | --- | --- | --- | --- |
| small (64) | `_sData` | 7 probes + 1 = 8 | `_sData` 8 / 8 / 9 | 11 / 13 / 14 |
| array (4,096) | `_lU16` | 13 + 1 = 14 | `_lU16` 14 / 14 / 15 | 17 / 19 / 20 |
| runs (2,048) | `_lU16` | 12 + 1 = 13 | `_lU16` 25 / 25 / 27 | 28 / 30 / 32 |
| bitmap | words | successor / predecessor 6 (12.11 stated only "bitmap successor <= 6"; predecessor was never stated) | 1 / 6 / 6 words (has `_lU32` 1; successor / predecessor `_lU32` 2 + `_bSum` 4) | 3 / 10 / 10 (poles) |

- Source: u1-best.log, shapes small-64, full-4096, runs-2048, bmp-poles-4098. rdX = reads excluding `_q`, the whole op.
- Runs: a `_lbRun` probe reads 2 halfwords, so has / successor = 2p + 1 = 25 and predecessor = 2p + 3 = 27 (p = 12).
- Predecessor on small / array reads one more than the 12.11 bound (rank j-1 after a failed confirm): 9 vs 8, 15 vs 14.
- Top pyramid holds: successor / predecessor <= 7, min / max = 4 top reads (+1 header read in best = 5).
- Largest single-op work: array add at the 4097th key 4,117 reads, 2,184 writes, 2,114 moves; runs-2048-lean delete at the run-split spill 8,288 reads (u1-best.log conversion row).

**Variants (U1 from u1-<x>.log; U2 from u2-summary.md / u2-all.log; U5 from u5-compare-<x>.txt):**

| variant | change | win | cost | in best |
| --- | --- | --- | --- | --- |
| va | small runs (kind 5) + FULL (kind 6) | full-65536 has 3 -> 1; 1e6 clustered 32,600,216 -> 978,930 B | runs-32 add 22 -> 103 reads; has +44, add +40 B | yes |
| vb1 | SINGLE (kind 7) | add 875 -> 752 B; 1e3 sparse 612,460 -> 485,580 B | has +15, successor +34 B | yes |
| vb2 | size classes 8 / 16 / 64 | 1e6 sparse 9,003,700 -> 4,939,286 B | `_promoteSmall` 485 B (>460); has +42, delete +61 B | no (D-R3) |
| vc | paged chunk table | 2^32 empty floor 484,150 -> 29,500 B (pb8) | +1 read per metadata access; at 2^20 +3,480 B | best-paged only |
| vd | `_cMin` / `_cMax` headers | min / max 7..11 / 8..10 -> 5 / 5 in every non-empty row (u1-base.log vs u1-vd.log, u1-best.log) | +262,144 B at 2^32 direct; has +2 reads with the early reject (dropped in best) | yes, no has reject |
| ve | demote at 32 / 2048 | 64 / 65 thrash 10,000 -> 1 conversions (ve-thrash.log); bmp-4097 delete 2,116 -> 4 reads | delete +6 B | yes |
| vf | summary built while setting | 4097th add 10,322 -> 4,115 reads; run spill 8,291 -> 6,179 | none | yes |

- Fuzz: best 124 ok rows (best-fuzz.log); best-paged 168 ok rows at each of pb 6 / 8 / 10 (bestp-fuzz-p6.log, bestp-fuzz.log, bestp-fuzz-p10.log). Mutants: best 47 / 51 killed, 4 reasoned equivalent, 0 unexplained (best-mutants.log); best-paged 17 / 17 (bestp-mutants.log).
- fuzz2 floors (kinds@check >= 100 on every non-exempt kind): base + 7 variants green (r2-fuzz2-*.log). The port to best is green: 124 ok rows, 0 FAIL, exit 0, load1 at end 2.37 (best-fuzz-r2.log; R-scenario kinds@check at U=2^32: 1:13373 2:1852 3:1297 4:144 5:25553 6:1397 7:168115). The best-paged port is green: 168 / 168 at pageBits 8, 6 and 10 (bestp-fuzz-r2.log, -p6, -p10), with the same floors plus an R-only kind 7 (SINGLE) floor (lowest 1,085).
- Harness teeth: u1-teeth 6/6 incl. writes, moves and a cached-local read (r3-u1-teeth.log); U4 controls flip: conv ~100.01 B/op, has ~64.01 (r3-u4-controls.log); U4 verdicts identical in 55/55 lanes over two base runs (r3-u4-determinism.txt; B/op identical in 51/55, raw window bytes in 26/55, so jitter is real and only verdicts are gated).

**best and best-paged, U1 (worst rdX; base / best / best-paged; u1-base.log, u1-best.log, u1-bestp.log):**

| shape | has | add | delete | successor | predecessor | min | max |
| --- | --- | --- | --- | --- | --- | --- | --- |
| singleton | 5 / 2 / 3 | 6 / 5 / 9 | 9 / 6 / 9 | 8 / 6 / 7 | 12 / 9 / 11 | 7 / 5 / 6 | 8 / 5 / 6 |
| small-64 | 11 / 11 / 12 | 76 / 76 / 77 | 11 / 12 / 13 | 13 / 13 / 14 | 12 / 14 / 15 | 7 / 5 / 6 | 8 / 5 / 6 |
| full-4096 | 17 / 17 / 18 | 10322 / 4117 / 4118 | 17 / 18 / 19 | 19 / 19 / 20 | 18 / 20 / 21 | 7 / 5 / 6 | 8 / 5 / 6 |
| bmp-4097 | 3 / 3 / 4 | 6 / 6 / 9 | 2116 / 7 / 8 | 7 / 7 / 8 | 13 / 9 / 11 | 9 / 5 / 6 | 9 / 5 / 6 |
| full-65536 | 3 / 1 / 2 | 6 / 5 / 9 | 4 / 3 / 4 | 7 / 5 / 6 | 13 / 9 / 11 | 9 / 5 / 6 | 9 / 5 / 6 |
| runs-32 | 16 / 16 / 17 | 22 / 103 / 104 | 18 / 101 / 102 | 17 / 18 / 19 | 18 / 20 / 21 | 7 / 5 / 6 | 9 / 5 / 6 |
| runs-2048 | 28 / 28 / 29 | 8290 / 6178 / 6179 | 8291 / 6180 / 6181 | 29 / 30 / 31 | 30 / 32 / 33 | 7 / 5 / 6 | 9 / 5 / 6 |
| u32-edge | 6 / 6 / 7 | 6 / 6 / 9 | 9 / 7 / 9 | 14 / 10 / 12 | 17 / 10 / 12 | 7 / 5 / 6 | 8 / 5 / 6 |

- worst rdX = condensed search worst; conversion rows read up to +2 more (e.g. runs-2048 delete split spill 6,182 vs 6,180, runs-2048-lean delete split spill 8,288 vs 8,287, u1-best.log conversion rows).

- Paging (best -> best-paged, u1-compare-bestp.txt, 211 changed rows): +1 read on 175, +2 on 21, +3 on 8, +4 on 6, -1 on 1. A page free moves 768 words (singleton delete, 0 -> 768).
- Model cross-check: best 1,919,129 calls, best-paged 1,919,122 calls, 0 mismatches each.

**best and best-paged, U2 (bytes; u2-best-summary.md, minimal pools, min of pre / post runOptimize):**

| U = 2^32 | base | best | best-paged pb8 | StratifiedBitset | YFastTrie |
| --- | --- | --- | --- | --- | --- |
| empty | 484,150 | 746,294 | 31,548 | 554,189,364 | 4,695 |
| 1e3 sparse | 612,460 | 747,724 | 729,518 | 554,189,364 | 64,637 |
| 1e3 clustered | 509,524 | 746,814 | 40,528 | 554,189,364 | 64,637 |
| 1e6 sparse | 9,003,700 | 9,265,844 | 9,270,198 | 554,189,364 | 47,484,715 |
| 1e6 clustered | 32,600,216 | 1,241,074 | 1,245,428 | 554,189,364 | 47,484,715 |
| 1e6 dense | 737,890 | 1,000,034 | 285,288 | 554,189,364 | 47,484,715 |

- U = 2^20 empty floor: base 25,510; best 25,574; best-paged pb8 31,038. 1e6 sparse: 152,380 / 152,444 / 157,908.
- best-paged pb6 / pb10 empty floor at 2^32: 28,860 / 48,060.
- The clustered win needs runOptimize at chunk edges (best pre 32,862,360); see DECISIONS P-3.

**best and best-paged, U4 and U5:**

| module | core lanes | hi.has | hi.successor | hi.predecessor | hi.min | hi.max | log |
| --- | --- | --- | --- | --- | --- | --- | --- |
| base | 39/42 | 0 | ~32 | ~36.98 | ~16 | ~16 | r3-u4-base-a.log |
| best | 42/42 | 0 | ~32 | ~32 | ~16 | ~16 | r3-u4-best.log |
| best-paged | 42/42 | 0 | ~32 | ~32 | ~16 | ~16 | r3-u4-bestp.log |

- All three fail the 5 `ni.hi.*` lanes (result and argument box on keys >= 2^31); the result box on successor / predecessor / min / max is the vEBTree CV7 class (14.7), a docs and API call (P-1).

| fn (bytes) | base | best | best-paged | over 460 B single-inline |
| --- | --- | --- | --- | --- |
| has | 380 | 439 | 452 | no (best, best-paged) |
| add | 875 | 946 | 908 | yes |
| delete | 751 | 960 | 989 | yes |
| successor | 511 | 621 | 647 | yes |
| predecessor | 661 | 759 | 785 | yes |
| min / max | 45 | 45 | 56 | no |

- Source: u5-compare-best.txt, u5-compare-bestp.txt. `_chunkMin` / `_chunkMax` shrink 286 / 327 -> 11 B (headers). `_addRun` 695 -> 1,007, `_deleteRun` 632 -> 935.

**U6 timing, session 1 (REPORTED, not for best):** u6-timing.log + u6-timing-high.log, digests u6-digest.md, u6-digest-high.md. 2026-11-04 04:17Z, Apple M4 Pro 12 cores, Node v26.8.2, V8 14.6.202.34-node.28, quiet-lock `--strict` QUIET (load1 2.52 start / 1.10 end, baseline 2.21), K 15 interleaved rotated rounds, statistic = median of per-round ratio vs StratifiedBitset (x SB; < 1 = faster), A/A control SB-AA in [0.9, 1.1]. Default lane 105 cells, 12 INCONCLUSIVE (excluded). Keys < 2^30: no boxing and not full 32-bit coverage (the key cap).

| op (cells) | vEBTree | YFastTrie | BitSet | fixed | va | vb1 | vb2 | vc | vd | ve | vf |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| has (14) | 3.60 | 108.76 | 1.00 | 6.26 | 7.46 | 5.20 | 9.11 | 5.69 | 4.87 | 5.41 | 5.35 |
| add (14) | 2.72 | 33.89 | 0.86 | 7.61 | 7.64 | 6.93 | 7.50 | 8.05 | 7.49 | 7.58 | 7.51 |
| delete (14) | 4.62 | 30.25 | 0.81 | 6.89 | 6.76 | 6.52 | 7.19 | 7.80 | 7.05 | 6.75 | 6.71 |
| predecessor (14) | 3.16 | 13.88 | n/a | 2.14 | 1.96 | 1.87 | 2.46 | 2.57 | 1.68 | 1.98 | 2.02 |
| min (15) | 0.29 | 0.44 | 0.63 | 0.76 | 0.79 | 0.77 | 0.92 | 0.89 | 0.53 | 0.76 | 0.76 |
| max (9) | 0.37 | 0.39 | n/a | 1.03 | 1.03 | 1.04 | 1.26 | 1.30 | 0.58 | 1.04 | 1.02 |
| successor (13) | 3.80 | 11.80 | 1.05 | 2.12 | 1.93 | 2.23 | 2.52 | 2.53 | 1.71 | 2.00 | 2.09 |

- Worst cell of the whole table: YFastTrie has 108.76. Worst Roaring cells: has 9.11 (vb2) and 7.46 (va); add 8.05 (vc); delete 7.80 (vc). Fixed base has / add / delete run 6.26 / 7.61 / 6.89 x SB. These are medians over the conclusive cells of each op, one run, one host.
- High lane (w = 32, keys in [2^31, 2^32), returned keys box), n 4096 / 65536, 2 cells per op: fixed has 2.07, successor 0.95, predecessor 0.92, min 0.55, max 1.21; worst variant cell has 2.96 (vd), max 1.27 (vc); vEBTree has 3.73, YFastTrie has 80.01 (u6-digest-high.md).

**U6 best / best-paged (REPORTED; 1 run each lane).** `quiet-lock run --strict`, QUIET both lanes. Default: 2026-11-04 06:38Z, load1 1.54 start / 1.24 end vs baseline 2.21, 105 cells, 8 INCONCLUSIVE (A/A control drift; excluded), wall 131.83 s, exit 0 (u6-best.log / .json, digest u6-best-digest.md). High: load1 1.24 / 1.20, 10 cells, 0 INCONCLUSIVE, exit 0 (u6-best-high.*, u6-best-high-digest.md). Same shapes and K 15 as session 1; default lane keys < 2^30 (no boxing, not full 32-bit coverage), high lane keys in [2^31, 2^32). Fixed and vd re-run in the same process as anchors. x SB time, median over conclusive cells:

| op (cells) | vEB | YFT | BitSet | fixed | vd | best | best-paged pb8 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| has (14) | 3.66 | 104.33 | 0.99 | 6.49 | 4.39 | 5.86 | 4.52 |
| add (15) | 2.78 | 35.09 | 0.91 | 8.38 | 8.52 | 8.73 | 8.94 |
| delete (15) | 4.68 | 33.39 | 0.89 | 8.10 | 8.28 | 8.40 | 8.69 |
| successor (13) | 3.39 | 17.25 | 1.00 | 2.42 | 2.65 | 1.84 | 2.07 |
| predecessor (14) | 3.27 | 13.06 | n/a | 2.12 | 1.79 | 1.73 | 2.11 |
| min (15) | 0.29 | 0.44 | 0.63 | 0.77 | 0.53 | 0.53 | 0.65 |
| max (11) | 0.37 | 0.34 | n/a | 1.04 | 0.50 | 0.50 | 0.63 |

High lane (w = 32, keys in [2^31, 2^32), 2 cells per op): has fixed 2.11 / vd 2.94 / best 1.34 / best-paged 1.79; successor 0.97 / 0.87 / 0.84 / 0.92; predecessor 0.95 / 0.69 / 0.67 / 0.75; min 0.56 / 0.43 / 0.43 / 0.50; max 1.16 / 0.92 / 0.45 / 0.52.

- Reading: best is at or below the fixed base on successor / predecessor / min / max (successor 2.42 -> 1.84, max 1.04 -> 0.50) and within +0.35 x SB on add / delete (8.38 -> 8.73, 8.10 -> 8.40). Paging (best -> best-paged) costs +0.21 / +0.29 x SB on add / delete, +0.23 / +0.38 on successor / predecessor, +0.12 / +0.13 on min / max. On has, best-paged reads 4.52 vs best 5.86: has is the one op where the paged build is faster in this run. One run on one host; the cause is unmeasured.

**Provenance (2026-11-04, Apple M4 Pro, 12 cores, Node v26.8.2, V8 14.6.202.34-node.28; load1 from each log header):**

| unit | log | UTC | load1 | runs | tier |
| --- | --- | --- | --- | --- | --- |
| U1 base / best / best-paged | u1-base.log / u1-best.log / u1-bestp.log | 03:09 / 05:49 / 06:09 | 5.63 / 4.20 / 8.94 | 1 each, seed 6221147 | DETERMINISTIC |
| U2 all modules | u2-best.log | 06:10 | 4.82 | 1 | DETERMINISTIC |
| U4 base a / b / best / best-paged | r3-u4-base-a.log, -base-b.log, -best.log, -bestp.log | 05:57 / 05:58 / 06:02 / 06:02 | 5.92 / 5.68 / 8.57 / 6.56 | 2 base, 1 each | DETERMINISTIC |
| U5 base / best / best-paged | u5-base.log / u5-best.log / u5-bestp.log | 03:18 / 05:50 / 06:09 | 17.81 / 4.59 / 5.99 | 1 each | DETERMINISTIC |
| fuzz best | best-fuzz.log | 04:51 | 95.30 | 1 (40 seeds x 4000 ops) | DETERMINISTIC |
| U6 session 1 default + high | u6-timing.log, u6-timing-high.log | 04:17 | 2.52 / 1.10 | 1, K 15 | REPORTED |
| U6 best default + high | u6-best.log, u6-best-high.log | 06:38 / 06:40 | 1.54 / 1.24, 1.24 / 1.20 (baseline 2.21) | 1 each, K 15 | REPORTED |

- Load was parallel-agent load on a shared host; for DETERMINISTIC counts it is provenance only.
- Harness shas: alloc-harness a60602e4, roaring-fuzz2 4e139485, compare-counts 4de3c9e2, u1-teeth.mjs 9b1d2486, count-harness a543acc0.

**Handshake (maintainer, 2026-11-04; every ruling = the recommended option; full rows in `.handoff/research/roaring/DECISIONS.md`):**
- D-R1 paged chunk table (pageBits 8) at large U, direct table at small U, chosen at construction (crossover: planner). D-R2 keep the bitmap summary. D-R3 fixed pools in R1; size classes (vb2) in R2. D-R4 runs + runOptimize + small runs + FULL in R1. D-R5 PagedBitset stays an oracle / baseline only.
- Variants: adopt va, vb1, vd (without the has early reject), ve, vf -- the best draft as measured.
- P-1 keys >= 2^31 box: documented in R1 (as vEBTree CV7); a signed / `successorInto` API in R2. P-2 delete-from-FULL falls back to a large slot. P-3 `addRange` building runs directly + a documented runOptimize cadence. P-4 R2 rank: cold `buildRank()`. P-5 a planner task shrinks successor / predecessor. P-6 version 0.6.0. P-7 ADR `decisions/0010-roaringset.md`.

**PROPOSAL handshake (maintainer, 2026-11-04; `.handoff/PROPOSAL-roaringset.md` section 6).** Q-1 bytes rule for
the layout (paged at 2^32 pb8 iff maxPages <= 254, computed: 2,816 (P + 1) + 512 + 4 P + 2 < 720,896); default
pools at 2^32: direct 3,036,204 B, paged with every page 3,040,558 B (byteLength of fd261191 / 8a1b4667, computed
2026-11-04). Q-2 one class + `paged`; Q-3 half-open fail-closed `addRange`; Q-4 positional, universe required;
Q-5 no iterator in R1, `dump()` with kind names.

**Planner note (2026-11-04).** R1 drops the drafts' 24 B `_q` instrumentation counters: shipped byteLength =
8,460 + 11 C + 130 maxSmall + 8,456 (maxLarge + 1) + 2 maxLarge (direct), every value in this section 24 lower
(read counts unchanged: rdX already excludes `_q`). The Q-1 crossover's strict `<` is visible only at a tie: U =
184,942,592 (C = 2,822), pools (0, 1), maxPages 10, pb8 gives 31,042 = 31,042 -> direct (computed; a planner
derivation, re-checked by the G2 gate).

---

## 13. Research intake (2026-10-22) -- inverse Ackermann, compositions, exotic candidates

Source: a maintainer Q&A in the StratifiedBitset B1c session, 2026-10-22, added at the maintainer's
request. Every citation was web-checked on 2026-10-22 (venues, bounds and models corrected inline;
the remaining gaps are named where they sit). Nothing here is measured or scheduled. Verdicts: 13.4.

### 13.1 Inverse Ackermann alpha(n): where it applies, and where it cannot

- General dynamic predecessor cannot reach alpha(n). The optimum is a min over regimes (fusion-like
  log_w n, vEB-like log log U), and nothing near alpha is possible with polynomial space (Patrascu and
  Thorup, STOC 2006, pp. 232-240, "Time-space trade-offs for predecessor search"; a STATIC
  cell-probe result whose optimum is a min of four terms; vEB is optimal when w = Theta(log n)
  and space is n polylog n).
- alpha appears only in RESTRICTED problems:
  - **Decremental successor** ("next free slot", delete-only): union-find gives alpha(n) amortized.
    Gabow and Tarjan (JCSS 30(2):209-221, 1985; STOC 1983) give O(m + n) TOTAL time when the
    union tree is known in advance (interval union-find qualifies, general union-find does not),
    on a RAM, with table look-up on small sets plus the general algorithm over blocks. That is StratifiedBitset's level 0 plus union-find over
    its summary.
  - **Interval union-split-find** (both operations): Theta(log log n), the Mehlhorn, Naher and Alt
    lower bound (SIAM J. Comput. 17(6):1093-1102, 1988; ICALP 1987) in the POINTER-MACHINE model, so
    it does not bind word-RAM structures. It is the package's own bound turning up as a lower bound, which makes it a
    good teaching beat.
- Verdict: implementable zero-GC (Int32Array parents, path halving), but at U <= 2^32
  StratifiedBitset's worst successor is 2Lc-1 = 13 word reads at about 1 bit per universe slot, while
  union-find costs 4+ bytes per key and is amortized. A note and maybe a demo comparison, NOT a
  member. Section 4's boundary already puts union-find in lite-o1; a "NextFree" member would need its
  own scope ruling.

### 13.2 Compositions keep the double-log (and JS flattens the ranking)

- Most classic bounds ARE compositions: y-fast = x-fast over representatives + buckets of size
  log U (indirection), log log U time with O(n) space; exponential search trees (Andersson and
  Thorup, JACM 54(3), 2007) make a static polynomial-space structure dynamic in linear space,
  deterministic O(sqrt(log n / log log n)); Beame and Fich (STOC 1999; JCSS 65(1):38-72, 2002) give
  static Theta(min(log log U / log log log U, sqrt(log n / log log n))).
- Rule: stacked layers ADD their costs; a dispatch by regime gets the MIN of the bounds. That is the
  theory behind the Hybrid tiered member (ROADMAP section 7, Tier 2) and RoaringSet's two summaries.
- **Ranking frame for every candidate (proposed):** with w = 32, log log 2^32 = 5 and
  log_32 2^32 = 6.4, so the asymptotic gaps collapse into small constants. Rank candidates by WORDS and
  cache lines touched per op (the count model StratifiedBitset gates as A2 / A9), not by big-O. The
  B1c finding that no tier saves a word (plan ADDENDUM 19) is the first instance.

### 13.3 Exotic candidates not yet in the roster

| Candidate | Bound | Note |
| --- | --- | --- |
| **Z-fast trie** (Belazzougui, Boldi, Vigna, "Dynamic z-fast tries", SPIRE 2010, LNCS 6393; static roots SODA 2009 with Pagh) | predecessor O(log max(abs(x), abs(x+), abs(x-))) = O(log w) = O(log log U) for w-bit keys; updates in EXPECTATION (hashing); 12n pointers + n integers beyond the keys (CHECKED, from the abstract) | the practical successor of x-/y-fast ("fat binary search"), no bucket juggling. Strongest pick; needs the zero-GC LevelTable (L-03). |
| **PGM-index** (Ferragina, Vinciguerra, PVLDB 13(8):1162-1175, 2020) | worst-case bounded predecessor / range / update, optimal for static predecessor; space grows with the number of linear segments, set by the error eps (CHECKED). The intake's "~O(log log n) on smooth data" is NOT supported by any source found; dropped | the modern InterpolationSearchTree: a "measure your key distribution" member. Exact query formula UNVERIFIED (paper section 3). |
| **Decremental successor / interval union-find** (Gabow-Tarjan) | O(1) amortized | see 13.1; niche, teaching value |
| **Monotone integer priority queues**: radix heap (Ahuja, Mehlhorn, Orlin, Tarjan, JACM 37(2), 1990); Thorup (STOC 2003 / JCSS 2004: monotone PQ, O(1) insert + decrease-key; JACM 54(6), 2007: PQ = sorting, deterministic O(log log n) per op via Han's sort) | radix heap O(log C) per element over a monotone drain (the per-op split depends on the potential) | a successor structure used as a Dijkstra queue; overlap with lite-o1 BucketQueue checked in 13.4 |
| **Tango / multi-splay trees** (Demaine, Harmon, Iacono, Patrascu, FOCS 2004 / SICOMP 2007; Wang, Derryberry, Sleator, SODA 2006) | O(log log n)-COMPETITIVE | log log n as a competitive ratio, not a time bound: a docs aside, never code |

### 13.4 Verdicts, and the Timsort-style combinations (evaluated 2026-10-22)

How this was checked (2026-10-22): every citation in 13.1-13.3 web-checked; a prior-art sweep of npm
and GitHub (registry search, exact-name probes, `gh api`); a sweep of every suite main file for a
consumer of an ordered integer set. "None found" below is a lead, not proof.

**Shared result, test 1 (a real consumer): NONE.** No suite main file consumes an ordered integer
set today; the only hits are lite-fastbit32's own word scans and two lowest-set-bit channel picks in
LiteAudio (`Audio.js:2782`, `:2878`). This holds for StratifiedBitset too: every member below is a
TEACHING member until a consumer turns up, and the README says so.

**Shared result, test 3 (JS prior art): the gap is real.** The only JS vEB trees (`van-emde-boas`
1.0.1, `vebt` 1.0.1) are object-based, at about 2 and 6 downloads a week. No JS x-, y- or z-fast
trie, PGM-index, radix heap or fusion tree was found (the npm names `radix-heap`, `xfast`,
`pgm-index`, `vebtree` are unclaimed). The popular bitsets (`fastbitset`, `typedfastbitset`,
`bitset`, `mnemonist`) are flat, with no successor / predecessor; `hibitset-js` (4 Uint32Array
layers) has no next / prev query and allocates iterators.

Ranked by the 13.2 frame (words touched per op at w = 32), best first:

| # | Candidate | Verdict | Why |
| --- | --- | --- | --- |
| 1 | **Stree, the 32-bit stratified tree** (Dementiev, Kettner, Mehnert, Sanders, ALENEX 2004, pp. 142-151; read from the KIT PDF) | **ADOPT as a design: the strongest combination found** (2026-11-07: superseded as a MEMBER shape -- SEA 2021 measured Stree slowest and most memory-hungry; the Hybrid tiered member is FOLDED, ROADMAP section 7; still the design reference for L-06 and RoaringSet D-R1 (b)) | It IS the FastBit32 + BitSet + level-table combination, published and measured. A NON-recursive 3-level tree: a 2^16-entry root array (key bits 16-31), then open-addressing hash tables on 8-bit chunks (sizes 4..256, a 256-table is perfect), a singleton stored as a direct pointer, min / max per node, and 32-ary OR-summary bit pyramids on every level (root t1[65536] / t2[4096] / t3[64]; lower levels t1[256] / t2[8]) over a sorted doubly linked list. Measured fastest for locate against STL map, LEDA (2,16)-trees and two plain vEB codes (up to 4.1x for small n, 2.9x at the largest; insert / delete comparable; 2 GHz Xeon, 2004). Uses: the reference for vEBTree's flattening (L-06), for RoaringSet D-R1 (b) (the same 2^16 root with a summary), and a likely shape for the Hybrid tiered member. Zero-GC needs pooled hash tables and an index-threaded list. |
| 2 | **Z-fast trie** (13.3) | **Tier 4 candidate; decide against YFastTrie at its planning** | O(log w) predecessor, O(n) space, no bucket juggling, but updates are EXPECTED (hashing) and it needs the LevelTable (L-03). No JS port anywhere (one Rust repo). Make "y-fast or z-fast" a D-call of the YFastTrie session. **2026-10-22:** plain x-fast was ruled for 0.3.0 (PLAN-xfasttrie); z-fast remains that YFastTrie D-call. |
| 3 | **PGM-index** (13.3) | **Tier 4 candidate; it takes the InterpolationSearchTree slot** | Worst-case bounded, distribution-adaptive space; no JS or WASM port (C++, Rust, Go only). Static at heart, so it sits next to lite-o1 EliasFano as a comparison point (the "measure your key distribution" member). |
| 4 | **Small-n front, then promote** (Timsort's minimum run) | **A POLICY, not a member** | A sorted inline Uint32Array scanned linearly until n > K, then promotion. It already exists as RoaringSet's array container (<= 4,096) and as y-fast's buckets. Record K as a calibrated constant inside those members and the Hybrid member. |
| 5 | **BucketQueue + a summary pyramid over its buckets** | **Cross-package suggestion for lite-o1, not a member here** | lite-o1 BucketQueue (O1.js:1573-1587) is amortized O(1) over a monotone drain, but one extractMin is O(gap) and its buckets cost O(ceiling) memory (ceiling <= 2^31 - 1). A StratifiedBitset-style "bucket non-empty" pyramid bounds a single extractMin to O(log_32 ceiling) words with the amortized O(1) kept. Record it for lite-o1's own roadmap session (one package at a time). |
| 6 | **Radix heap** (+ a FastBit32 mask over its log C buckets, so the min bucket is one ctz) | **Note; not this package** | It is the low-memory answer for a large key range (O(n + log C) memory against BucketQueue's O(ceiling)), but its bound is O(log C) = O(log U) per element, not sub-logarithmic. Boundary: a lite-logn candidate, or a lite-o1 note beside BucketQueue. No JS prior art at all. |
| 7 | **Decremental successor / interval union-find** (13.1) | **Note only** | O(m + n) total only with a known union tree; amortized; 4+ bytes per key. The zero-GC, worst-case answer to "lowest free slot above 1,024" is a second "not full" summary pyramid (`../Research/BITWISE_RESEARCH.md` 10.2 G), which also has no consumer yet. |
| 8 | **Elias-Fano + a pyramid over its upper bits** | **Drop** | The known worst-case nextGEQ is already O(1 + log(U/n)) via select0 plus a binary search in one bucket (Pibiri and Venturini, ACM Computing Surveys 2021); Vigna's skip pointers (WSDM 2013) are expected-constant only. A pyramid over the upper bits does not replace select0, so it adds space for no bound. Partitioned EF (Ottaviano and Venturini, SIGIR 2014) is the real two-level form; it is lite-o1's to weigh. |
| 9 | **Bentley-Saxe / LSM run merging** (Timsort's merge stack; J. Algorithms 1(4), 1980) | **Drop** | The logarithmic method multiplies the query by O(log n) and has no deletions in its basic form, so it gives back the bound this package exists for. |
| 10 | **Tango / multi-splay** (13.3) | **Docs aside** | a competitive ratio, not a time bound |

Test 5 (a must-fail control) is available for every adopted row: a stale summary bit (rows 1, 5), a
wrong-level hash probe (rows 1, 2), a model error past eps (row 3), and a promotion at the wrong K
(row 4).

---

## 14. vEBTree research intake (2026-11-01) -- for the 0.5.0 planner

Source: maintainer-supplied notes from an outside LLM (two drafts plus its own audit round, and a hybrid
question), kept verbatim at `.handoff/research/veb-notes-2026-11-01.md`. Everything below is marked
VERIFIED (checked here, how) or UNVERIFIED. Treat the notes as leads, not verdicts.

### 14.1 Verified

- **A flat vEB sketch that passes an oracle fuzz.** The notes' final code (`.handoff/research/veb-sketch.mjs`)
  keeps the whole tree in ONE Int32Array: internal nodes hold a [min, max] header with min NOT stored in
  its cluster; bitmap leaves at w <= 5 (1 word) and w = 6 (2 words) carry no header; child offsets come
  from a precomputed size table (summary at base + 2, cluster i at base + 2 + S(ceil(w/2)) + i * S(floor(w/2))).
  add is single-path (an empty cluster gets an O(1) singleton write, then only the summary is entered);
  delete is single-path via the singleton test (header min === max, or `(v & (v - 1)) === 0` on a leaf
  word) plus a <= 4-frame preallocated `_path` to refresh max on the way up. VERIFIED 2026-11-01 by
  `.handoff/research/veb-fuzz.mjs`: a seeded fuzz against a `Set` over 22 universes (2 .. 2^20 + 7,
  odd and non-power-of-two) on add / delete / has / successor / predecessor / min / max / size, 0
  divergences. A scratch check, not a shipped gate.
- **Memory** (measured `byteLength`, both built here):

  | U    | flat vEB (leaf w <= 6) | flat vEB (leaf w <= 5 only) | StratifiedBitset 0.2.0 |
  |------|------------------------|-----------------------------|------------------------|
  | 2^16 | 19,540 B               | 19,540 B                    | 8,460 B                |
  | 2^20 | 143,508 B              | 143,508 B                   | 135,300 B              |
  | 2^24 | 2,163,224 B            | 11,750,204 B (5.4x)         | 2,164,804 B            |
  | 2^28 | 160,769,628 B (computed) | same                      | ~34.7 MB (formula)     |
  | 2^32 | 1,280,592,988 B (computed) | same                    | ~555 MB (formula)      |

  NEW (computed here, not in the notes): the leaf cutoff must be a per-width table, not "5 or 6". With
  bitmap leaves up to w <= 8 (8 words = 256 bits) and the sketch's balanced split: 8,232 B at 2^16,
  143,508 B at 2^20, 2,163,224 B at 2^24, 33,949,728 B at 2^28, 539,500,592 B at 2^32. CORRECTED in 14.5:
  that is NOT "at or below StratifiedBitset at every width" (2^20 is 1.06x, and w = 18 / 19 are 2.12x);
  the bound needs a per-width SPLIT table too. The price of 256-bit leaves is a leaf scan of <= 8 words;
  still O(1) per leaf, so the worst-case O(log log U) bound holds.
- **Siblings:** FastBit1024 has `nextSetBit` but no `prevSetBit` (LiteFastBit32/FastBit32.js:540-705);
  lite-o1 BitSet is successor-only; both are design-parity only, never runtime imports. The notes' first
  code round broke all of this (imports, a `new FlatVEB` per level per op, leaf objects detached from
  the store, -1 vs `undefined`, `delete` returning `this`); its own audit round caught it.
- **Sources exist** (abstracts / records found 2026-11-01): Dementiev, Kettner, Mehnert, Sanders, ALENEX
  2004 (abstract: direct vEB implementations do not compete with good comparison-based trees; their
  tuned non-recursive 3-level structure beats them on SEARCH); Nash and Gregg, ACM JEA 15 (2010),
  "Comparing integer data structures for 32- and 64-bit keys"; Dinklage, Fischer, Herlez, SEA 2021,
  arXiv 2104.06740 (engineered predecessor structures incl. universe reduction and y-fast, up to 4x
  faster than STL with under a third of the memory).

### 14.2 Corrections to the notes

- **Stree is not a vEB.** Dementiev's structure is a fixed 16-8-8 radix split with hashed L2 / L3 tables
  (expected, not worst-case) and flat 32-ary bit-array "tops" -- a StratifiedBitset-style pyramid. Its
  delete is not the vEB delete. The notes' first round conflated the two; their audit round fixed it.
- **"StratifiedBitset uses half the memory of a flat vEB"** holds only at 2^16 (2.3x); parity at 2^20 /
  2^24 with w = 6 leaves; 4.6x / 2.3x the other way at 2^28 / 2^32 unless leaves widen (14.1).
- **"Iterative"** is not quite true: successor's summary step (`_succFrom`) and `predecessor` (`_predFrom`)
  recurse (bounded depth <= 3, no allocation). `successor` carries a dead `shift` variable; `add` calls
  `has` first (a second descent -- count it). The sketch caps U at 2^24.
- **The benchmark table** (hardware, dates, ops/s per study) is UNVERIFIED: none of it appears in the
  abstracts found. Cite the papers' conclusions, never those numbers.
- **The word-count crossover** ("vEB reads fewer words only from w >= 36") is derived in the notes and
  UNVERIFIED here. Our count gates are the arbiter: the planner derives exact per-op counts from the
  chosen layout (as XftCount / YftCount do) and the README's loss row cites measured counts plus
  REPORTED timings against StratifiedBitset.

### 14.3 What this means for the vEBTree 0.5.0 planner

- **Expected loss row:** every source found agrees a direct vEB loses on time to word-parallel bit
  structures at practical U; expect vEBTree to lose to StratifiedBitset for all w <= 32. That is not a
  reason to drop it: it is the deterministic worst-case reference (no hashing, no reseeds, no amortized
  splits) and its witness MAX bar is the flat one (ROADMAP gate_note). Publish the loss row up front.
- **L-06 (flattening) candidate:** the sketch's layout -- one Int32Array, size-table offsets, header-free
  bitmap leaves -- with the leaf cutoff chosen PER WIDTH (up to 256-bit leaves) so space never exceeds
  StratifiedBitset's, and the sketch kept as an independent oracle, not as the engine.

### 14.4 Hybrids proposed in the notes (candidates only; none scheduled)

- H1 dual-width / wider bitmap leaves: part of L-06 above.
- H2 bit-bucketed y-fast (an upper XFastTrie over 1024-key chunks, FastBit1024-parity pages): a real
  idea (Dinklage et al. study bucketed universe reduction). Density-dependent: one key per chunk costs
  ~132 B / key vs YFastTrie's ~32 B / key measured; "beats y-fast at all densities" is UNVERIFIED. Tier 3.
- H3 paged StratifiedBitset (a pyramid top + pooled 1024-bit pages): overlaps RoaringSet (Tier 2,
  section 12); fold into the RoaringSet notes, not a new member.
- H4 Stree-style (vEB min / max headers + bitset summaries): this IS Stree, and likely converges on
  StratifiedBitset plus headers; consider only if the measured vEBTree is disappointing.

### 14.5 Settled with the maintainer (2026-11-01, second round)

The maintainer's outside reviewer agreed with 14.2's three critiques and extended the leaf finding.
Checked here; what holds is settled, what does not is marked.

- **Literature: conclusions only.** Docs cite a paper's qualitative conclusion, never its hardware,
  dates or ops/s. VERIFIED (abstract): ALENEX 2004 -- direct recursive vEB implementations trail good
  comparison trees; their non-recursive 3-level bit-top structure (Stree) wins on locate. UNVERIFIED
  paraphrase: "SEA 2021 shows two-level bit-vector hierarchies beating O(log log U) tries" -- not in
  the abstract found; do not cite it until checked against the paper.
- **Word counts belong to the count gates** (decisions/0004 Amendment 1), never to prose. The notes'
  per-op counts are ASSERTION candidates for the vEBTree count test, to be derived from the chosen
  layout: vEB `min` / `max` = 1 header read vs StratifiedBitset's top-to-level-0 walk (4, 4, 5, 6, 7
  reads at w = 16 .. 32; LogLogN.js:275-305); StratifiedBitset `has` = 1 read (LogLogN.js:155-157) vs
  vEB's per-level header checks (min is not in its cluster, so has / add / delete start at the root);
  vEB `successor(x < min)` = 1 read. Expected verdict stays 14.3's loss row; the counts decide the
  per-op table.
- **L-06 leaf cutoff + split table (computed; `.handoff/research/veb-size.mjs`, words, exact).** Leaf
  cutoff w <= 8. Depth D(w) = ceil(log2(w / 8)): 0 for w <= 8, 1 for 9 .. 16, 2 for 17 .. 32 -- the same
  depth as balanced halving, so the bound is unchanged. Within that depth the space-minimal split makes
  the clusters whole 8- or 16-bit subtrees (lo = 8 for w <= 24 at depth 2 and for w <= 16 at depth 1,
  else lo = 16) and gives the summary the rest (hi = w - lo). Result vs StratifiedBitset:

  | split rule (leaf w <= 8)     | worst ratio            | above StratifiedBitset at        | w >= 16  |
  |------------------------------|------------------------|----------------------------------|----------|
  | balanced, hi = ceil(w / 2)   | 2.12x (w = 18, 19)     | w = 9, 10, 11, 18 .. 23          | 0.97 - 2.12x |
  | per-width table (above)      | 1.118x (w = 9)         | w = 9 (19 vs 17 words), 10 (35 vs 33) | 0.973x |

  w = 9 / 10 are inherent at cutoff 8 (8 bytes each); a whole-tree leaf up to w <= 10 would close them
  at the price of a 32-word scan -- the planner's call. A 1-word summary per leaf (Stree tops) costs
  +12.5% and puts the vEB above StratifiedBitset (~1.09x); not free.
- **Notes' numbers rechecked:** the w = 16 / 24 / 28 / 32 word totals and the 4.64x / 2.31x w <= 6 bloat
  match 14.1. "14.69 MiB smaller at 2^32" is 14,688,740 B = 14.69 MB = 14.01 MiB. Its w = 20 alternatives
  (8 / 12 -> 33,802 words; 4 / 16 -> 32,931) are right; the table above finds 32,901 (12 / 8).
- **Where vEB wins, where it cannot** (structural, EXPECTED until counted and timed): wins on `min` /
  `max`, out-of-range successor / predecessor, and singleton clusters answered from the header; loses on
  `has`, same-word neighbours and common-case add / delete, which StratifiedBitset does in one word.
  Keeping min inside the leaf bitmaps to fix that turns the structure back into a bit pyramid.
- **Industry context: prose only, UNVERIFIED, never cited.** Fixed / dense domains use multi-level
  word bitmaps (Linux sbitmap, TLSF's two-level bitmaps); sparse ones use radix / B-tree hybrids (Linux
  XArray re-implements the radix tree; the Maple Tree replaced the VMA rbtree) and Roaring-style
  containers (array / bitmap / run). The reviewer's "Linux has zero vEB trees" and "IBM DB2 BLU" lines
  are not checked here.

### 14.6 As settled for 0.5.0 (2026-11-02; ADR 0009, `.handoff/PLAN-vebtree.md` CURRENT)

- The maintainer ruled: leaf cutoff w <= 8 (no whole-tree leaf to w = 10); Uint32Array(s); U <= 2^32;
  NO per-leaf summary word. The last was first "yes", then reversed on the 14.5 space table; the planner's
  recomputation with the split table confirms the cost: 1.094 - 1.105x StratifiedBitset at w >= 12, 1.235x
  at w = 9.
- The sketch (14.1) is superseded where the spec differs: Int32Array -> Uint32Array; the -1 empty marker
  -> EMPTY = min > max (stored [0xFFFFFFFF, 0]; 0xFFFFFFFF is a real key at U = 2^32); U <= 2^24 ->
  U <= 2^32; the 4-frame `_path` -> <= 2 frames (depth <= 2). It stays an oracle only.
- New, not in 14.x: the ROOT's cluster count is trimmed to ceil(U / 2^lo) (C-13; cold, only shrinks
  non-power-of-two U: U = 2^24 + 1 costs 2,115,708 B, not ~4.2 MB).

### 14.7 What the G1 engine showed (2026-11-02; fceb851 / 998bcbd, LogLogN.js 538a16dc)

- Bytecode sizes of the flattened hot bodies (node v26.8.2): has 218, add 450, delete 1285, successor 850,
  predecessor 838, min 114, max 133. delete / successor / predecessor exceed V8's default inlining bytecode
  limit (460), so they are EXPECTED to stay out-of-line calls; has / add sit under it. Expected, not traced:
  the G2 VebBytecode / inlining-tool lane is the gate.
- With unbounded leaf scans, a corrupt layout HANGS rather than misanswers (7 of the B2 reviewer's 20 mutants).
  Mutation gates over the engine therefore run in a Worker with a kill timer (PLAN C-19).
- Absent deletes: the engine stops at an internal node whose header proves the key absent; the literal C-12
  reading descended. Maintainer ruling F-B5-1 "Stop at header" kept the engine; the count gate models the
  stop (PLAN C-18 (6)).
- Lookup tables (2026-11-03, maintainer question): none helps vEBTree.
  - In-word scans are already `31 - Math.clz32(v & -v)` / `31 - Math.clz32(v)`: one clz plus a few ALU
    ops, no memory read. A byte LUT adds a loop plus bounds-checked table reads, which also raise the
    counts VebCount pins.
  - Leaves are up to 8 words (w <= 8), not one 32 / 64-bit word. Their real cost is finding the next
    non-empty word, which a byte table cannot skip; only the rejected per-leaf summary word could (C-7).
  - Successor inside one summary word is a mask plus `clz32`.
  - The per-width table already exists: `_g` (Int32Array(33)). The split `w > 24 ? 16 : 8` is one compare.
  - vEBTree has no rank / select (size is a counter).
  - The one LUT that pays is in-word select (byte popcount + a 256 x 8 table), for a future rank / select:
    see the lite-pick consumer lead (ROADMAP section 7).
  - Argued from the code and instruction counts; not timed. (Measured 2026-12-30, RESEARCH.md section 27.2: the in-word select table wins as a kernel, but not in a whole bitmap select against a table-free kernel.)
- Keys >= 2^31 (G2 torture, 2026-11-03, PRELIMINARY host, 1 run each; .handoff/evidence/veb-g2-b2-torture-*):
  - STORED keys >= 2^31 add 0 B per 65,536 ops while every argument / return stays < 2^30 (V4, U = 2^31 + 1,
    16 / 16 windows): the raw uint32 header slots (C-11) do not box.
  - A RETURNED key >= 2^31 boxes: 16 B per call (CV7: 1,048,584 B / 65,536 calls). Cause TRACED on V8 14.6
    (Node v26.8.2, default flags, untimed, 4 runs): successor / predecessor (850 / 838 B) exceed Maglev's 100 B
    and TurboFan's 460 B limits and every traced decision declines them; TurboFan also declines delete; has /
    add inline into a hot caller (.handoff/evidence/veb-g4bi-inlining-trace-2026-11-03.log). Other V8s: not
    claimed.
  - The siblings' boxing caveat applies unchanged.

### 14.8 vEBTree vs StratifiedBitset: word reads per op (2026-11-03, sweep)

Method:
- Exact counts with the VebCount / Count technique: a Proxy counts every numeric-key read on vEB `_t` and SB `_bits`.
  vEB's `_g` reads (1 - 4 per op) are NOT added to its column, so the comparison is generous to vEB.
- Engine code of 998bcbd (538a16dc; 53cba8a / f8915227 differs only in a header comment). Every answer is
  cross-checked vEB == SB == a `Set` model (0 mismatches).
- TYPICAL: random sets n = 64 / 4096 / min(65536, U / 4), 20,000 random queries per op.
- ADVERSARIAL: a hill-climb over sets (|S| <= 48) and the query, 4 objectives (max vEB, max SB, max and min of the
  gap), 2 seeds at w = 9 .. 28, 1 seed at w = 32. The maxima are LOWER bounds on the true worst case.
- DETERMINISTIC counts, not timings. Script and logs: `.handoff/research/veb-sb-sweep.mjs`,
  `veb-sb-sweep-{a,b,w32,w32-typical}-2026-11-03.log`.

Worst found, vEB `_t` reads / SB reads (each column's maximum is searched separately):

| w | has | add | delete | successor | predecessor | min / max |
| --- | --- | --- | --- | --- | --- | --- |
| 9 | 3 / 1 | 11 / 2 | 21 / 2 | 19 / 3 | 17 / 3 | 1 / 2 |
| 12 | 3 / 1 | 11 / 3 | 21 / 3 | 19 / 5 | 19 / 5 | 1 / 3 |
| 16 | 3 / 1 | 11 / 4 | 35 / 4 | 26 / 7 | 22 / 7 | 1 / 4 |
| 20 | 3 / 1 | 21 / 4 | 39 / 4 | 37 / 7 | 37 / 7 | 1 / 4 |
| 24 | 3 / 1 | 21 / 5 | 54 / 5 | 44 / 9 | 40 / 9 | 1 / 5 |
| 28 | 5 / 1 | 15 / 6 | 39 / 6 | 29 / 11 | 29 / 11 | 1 / 6 |
| 32 | 5 / 1 | 15 / 7 | 41 / 7 | 29 / 13 | 29 / 13 | 1 / 7 |

Typical means, vEB / SB (`has` is always 3 - 5 vs 1; min / max always 1 vs SB's level count):

| w | add, n = 64 | successor, n = 64 | add, n = 4096 | successor, n = 4096 |
| --- | --- | --- | --- | --- |
| 16 | 9.99 / 2.35 | 10.35 / 4.15 | 3.14 / 1.13 | 3.53 / 1.81 |
| 20 | 14.77 / 3.06 | 14.96 / 5.67 | 8.52 / 1.90 | 9.92 / 3.32 |
| 24 | 19.98 / 3.88 | 21.98 / 7.42 | 12.75 / 2.77 | 14.06 / 4.94 |
| 28 | 8.85 / 4.77 | 8.83 / 8.86 | 10.79 / 3.60 | 7.20 / 6.61 |
| 32 | 13.99 / 5.60 | 14.28 / 10.49 | 7.52 / 4.33 | 7.43 / 8.20 |

What it shows:
- vEB reads fewer words only where a header answers:
  - min / max: 1 vs SB's 2 - 7;
  - successor / predecessor decided at a header (x beyond the max or below the min): 1 vs up to 13 at w = 32;
  - typical successor / predecessor at w >= 28 on sparse sets: rough parity (vEB 7.43 vs 8.20 at w = 32, n = 4096).
- Everywhere else SB reads fewer: `has` 1 vs 3 - 5 always; worst add / delete / successor 2 - 10x fewer.
- Cause: leaf clusters (w <= 8, up to 8 words) carry no header and no summary (C-7).
  - add's emptiness test, delete's emptied test and every successor / predecessor leaf visit scan up to 8 words.
  - At w <= 24 (lo = 8), a miss routes through two such leaves.
  - At w >= 25 (lo = 16), clusters are internal nodes with headers, which is why w = 28 / 32 cost less than w = 24.
- S-H1 targets exactly vEB's wins. With [min, max] headers, SB would answer min / max and out-of-range
  successor / predecessor in 1 read. It would then read no more than vEB on every op class found here (EXPECTED;
  S-H1 is not built).
- Counts are not time. vEB keeps every op inside one array at depth <= 2, while SB's top levels stay cache-hot. G3
  (timing, QUIET window) decides what users feel. These counts say what to time: sparse w = 16 .. 24 add / delete /
  successor, and w = 28 / 32 successor.
- Maintainer decisions this raises (none taken here):
  - (1) ship 0.5.0 as built, positioned honestly (WIN / LOSE wording, no counts, per C-4);
  - (2) reopen C-7 before the release: a per-leaf summary word (1.094 - 1.105x SB space at w >= 12) is EXPECTED to cap
    a leaf visit at about 2 - 3 reads (needs a vebCost re-model, then an engine change: planner + coder + review;
    HOLD-RELEASE already holds 0.5.0);
  - (3) S-H1's priority, now that its target is measured.

### 14.9 witness --veb drift trip: lane-structural, not host (2026-11-03, burst 6 / 7 diagnosis)

- Symptom: both QUIET FULL `witness --veb` runs on b90506a exited 2 ("host drift detected"), the per-round
  Page-Hinkley detector tripping at probe round 100 / 103 of 615. Four diagnostic runs fired too (6 / 6).
- Cause: the probe series is not flat. It carries a scenario-family MODULATION that repeats at every width:
  random-key runs sit above the series median, leaf-far + SH1 band runs below (gap 3.9 - 8.2 %, per-run median
  spread 13 - 20 %). The longest low stretch (w = 16 leaf-far + band, 90 rounds) is enough to cross the
  threshold at about round 100. A synthetic lane-shaped series fires at +-4 % already.
- Ruled out: warm-up residue (5 extra untimed probe blocks: unchanged), shared JIT feedback (probe on an
  isolated module copy: unchanged), GC / heap growth (gc() runs only at width drops; the level follows the
  family, not the width).
- Best-supported reading: the probe measures a host state (DVFS / memory system) that the preceding A / B
  blocks leave behind. ABBA rounds give a and b that same state, so the A/B pairs stay unbiased; only the
  drift feed was wrong.
- Fix (G3-B5, a57c46f; PLAN A15 / A16): the verdict's drift input is `hostDriftRuns` over per-ABBA-run medians
  (k = K), DRIFT_RUN_THRESHOLD 0.75 NOMINAL; the per-round `host: drift` line stays REPORTED; a 5th control
  (`CONTROL drift runs`) flips on a 1.25x / 0.8x / 1.10x step and stays quiet on the +-8 % lane pattern.
  Re-run on the B5 build: QUIET x2, exit 0 / 0, `drift runs` false; the per-round line still fired (101 / 166).
- Open: XFT / YFT SMOKE logs of 2026-10-25 also fired per-round in every QUIET run (index 13 - 17 of 27 / 33):
  probably the same effect, not measured. Docs quote the --veb ratios as min-max ranges over the 4 strict
  logs (A17), not one run.
- Source: .handoff/research/veb-drift-2026-11-03.md and veb-drift-* scripts / logs (gitignored).

## 15. Cross-primitive intake (2026-11-01) -- FastBit32 / FastBit1024 / lite-o1 BitSet / StratifiedBitset

Source: a maintainer-supplied outside review comparing `LogLogN.js`, lite-fastbit32 `FastBit32.js` and
lite-o1 `O1.js`, with a PagedBitset sketch. Checked here against the live files (`LogLogN.js` at
e0d3191, `../LiteO1/O1.js` at 1.11.3, `../LiteFastBit32/FastBit32.js`). Leads, not verdicts.

### 15.1 What holds

- StratifiedBitset already uses the FastBit32 word idioms (`31 - Math.clz32(v & -v)` / `31 -
  Math.clz32(v)`, LogLogN.js:275-305) and its pyramid ends in one top word. Nothing to port there.
- lite-o1 BitSet (`O1.js:3739-4158`): the summary stops at `_s3` (<= 32 words), `_firstWordFrom`
  scans the rest of `_s3` in a loop (`:4026-4069`), `clear()` fills all four arrays (`:3828-3833`),
  `size` is a full popcount (`:3766`), there is no `lastSet` / `prevSet`, and `and` / `or` / `xor` /
  `andNot` run over every word then rebuild the summary. All as the review says.
- FastBit1024 (`FastBit32.js:540-710`) keeps `_n`, `_active`, `_full` incrementally and clears /
  intersects by walking `_active` -- the patterns the review proposes to copy.
- Drop the runtime facade that swaps BitSet <-> StratifiedBitset by density: both preallocate
  Theta(U / 32) words, so a swap saves nothing, and a swap after construction allocates.
- **The PagedBitset sketch is correct.** `.handoff/research/paged-sketch.mjs` (its logic, verbatim,
  over the shipped StratifiedBitset) passes `.handoff/research/paged-fuzz.mjs`: a seeded fuzz vs a
  `Set` over 9 universe / pool shapes (U = 1 .. 70,000, pool-full throws included) plus the 2^31 /
  2^32 - 1 edge keys, 0 divergences. Pool exhaustion fails closed before any write.

### 15.2 Corrections

- **"nextSet drops from 35 word reads to 4" with a 1-word `_s4` root:** counted from the code it is
  <= 38 -> <= 9 typed-array reads (from-word, `_s1`, `_s2`, `_s3`, then the 31-word loop, the
  descent and the data word; with `_s4`: one field read replaces the loop). And it only matters for
  nbits > 2^20 (below that `_s3` is one word and the loop never runs). A constant-factor cut; the
  bound is already worst-case O(1) because the 2^25 cap fixes the loop length.
- **PagedBitset space, "554 MiB -> a few MiB" at 2^32: false.** Measured `byteLength`: the page table
  alone (`Int32Array(2^22)`) is 16 MiB, so the floor is 17,318,692 B with one page; 26,231,452 B with
  65,536 pages (scattered keys) -- about XFastTrie's footprint and ~12x YFastTrie's ~32 B / key. At
  2^24 with every page live it is 2,296,012 B vs StratifiedBitset's 2,164,804 (1.06x). Its win is
  CLUSTERED keys in a huge universe with hash-free worst-case O(log_32 U) ops, not sparse space.
  Fixes worth a planner's look: a `Uint16Array` page table when maxPages < 2^16 (halves the floor),
  or a two-level page table (directory + pooled leaf tables, a second capacity knob, one more read).
- **Top-down pruned intersection is not O(k log_32 U).** Pruning only skips subtrees where one side's
  summary bit is 0. Evens vs odds: every summary word ANDs non-zero, every data word ANDs to 0, so
  `intersects` / `forEachIntersection` read every word: worst case O(U / 32), output-insensitive.
  "Disjoint in 1 read" holds only when the sets are disjoint at the top word's granularity.
- **A `_full` pyramid** (FastBit1024's `_full`, scaled up) gives bounded `nextClear` / `acquire`, but
  it taxes every add / delete with a second summary update and ~3% more words. lite-o1 already holds
  this exact idea as Q1 (`../LiteO1/ROADMAP.md` section 10: maintainer decision, hold for a
  consumer); it is the same decision for StratifiedBitset.

### 15.3 Where each idea lands

| idea | home | status |
| --- | --- | --- |
| BitSet `_s4` root scalar; O(1) `size` counter; summary-guided bulk ops; `lastSet` / `prevSet` | lite-o1 (`../LiteO1/ROADMAP.md` section 11) | proposed there |
| BitSet summary-guided `clear()` | lite-o1 P2 | already planned |
| `nextClear` / `acquire` via a "not full" pyramid | lite-o1 Q1 + StratifiedBitset (same hold) | hold for a consumer |
| StratifiedBitset `intersects` / `intersectionSize` (pruned, materialize nothing) | lite-loglogn, beside RoaringSet R2's counting forms | candidate (ROADMAP section 10) |
| PagedBitset (StratifiedBitset directory + pooled FastBit1024 pages) | lite-loglogn RoaringSet line: the bitmap-only, fixed-pool core | candidate D-R5 (ROADMAP section 10) |
| BitSet <-> StratifiedBitset facade | -- | dropped |

### 15.4 Second round (2026-11-02; checked by the vEBTree planner burst against the code and 14 / 15)

- **[min, max] headers inside StratifiedBitset** (the reverse of Stree / H4): two header words in the
  same typed array turn `min` / `max` from 4 - 7 reads (w = 16 .. 32, LogLogN.js:275-305) into 1, and
  answer an out-of-range successor / predecessor in 1 read. Cost: two compares per add, plus a bounded
  O(log_32 U) successor / predecessor search when the min or max itself is deleted. It erases most of
  vEBTree's measured wins, so it is decided AFTER vEBTree's count gate (B5) measures them; a behaviour
  change to a shipped member, so never in 0.5.0 (prior members stay byte-identical). Candidate S-H1.
- **"O(1) page free" in a paged design: wrong bound.** Freeing an emptied page still clears summary bits
  up the levels until a word stays non-zero: O(log_32 U), as StratifiedBitset's delete already does in
  one pass. What a paged design needs is a live-bit counter per page (FastBit1024's `_n`), so an empty
  page is found without a popcount. A detail of D-R5, not a separate idea.
- **Range ops do not need a path stack.** StratifiedBitset can clear / set a range with no allocation:
  mask the level-0 words, then recompute the touched summary words level by level. In vEBTree a range
  delete stays O(k log log U), one key at a time (its path stack exists only because a cluster does not
  store its own min). `clearRange` / `addRange`: a feature only when a consumer asks.
- Already covered: per-width leaves (14.5 / 14.6), the bitmap y-fast bucket (H2, 14.4), the flat
  offset layout (StratifiedBitset is already one Uint32Array with a level-offset table, LogLogN.js:129-139).

### 15.5 Three sparse-bitset patterns (2026-11-02; maintainer-supplied overview, checked here)

The overview names three patterns: paged / blocked, hierarchical sparse, and offset + bit-block lists.

Space model: U = 2^32 with 1,024-bit pages (2^22 page ids). It counts page and table words only, without the
directory. It is a COMPUTED model, not a measured implementation: `.handoff/research/sparse-shapes.mjs` and its
2026-11-02 log.

| shape | flat table (D-R5 as filed) | 2-level 11/11 table (+1 read) | fanout-32 hierarchy (+4 reads) | offset + word list |
| --- | --- | --- | --- | --- |
| 65,536 scattered pages | 24.25 MiB | 24.26 MiB | 15.26 MiB | 0.50 MiB |
| 65,536 clustered pages | 24.25 MiB | 8.52 MiB | 8.52 MiB | 16.00 MiB |
| 100 clusters | 24.25 MiB | 9.27 MiB | 8.55 MiB | 16.00 MiB |
| 10 pages | 16.00 MiB | 0.09 MiB | 0.01 MiB | ~0 |

- **Paged / blocked = D-R5 (a candidate, not approved).** Its open ship / oracle / drop decision waits for
  RoaringSet's settle step.
  - Corrections to the overview:
    - space is NOT proportional to live pages with a flat table: the table alone is 16 MiB;
    - has / add / delete are O(1), but successor is O(log_32 U) through the directory.
  - The table shows the floor fix: a 2-level 11 / 11 page table costs one read and no space in the scattered
    worst case, and removes the floor when pages are few or clustered. It supersedes the `Uint16Array` option
    as D-R5's recommended floor fix.
  - "A small vEB as the directory" buys nothing: vEBTree is ~0.973x StratifiedBitset's space at 2^22 (14.6),
    and StratifiedBitset has shipped.
- **Hierarchical sparse bitsets: a note, not a member.**
  - It is the D-R5 floor fix applied at every level. Against the 2-level table it saves < 1 MiB clustered
    and ~9 MiB scattered, for 6 reads per op instead of 3.
  - RoaringSet with D-R1 (b) + D-R2 is already a two-level hierarchical sparse bitset with adaptive leaves
    (12.8 row F).
  - "Fast set algebra by skipping empty subtrees" carries 15.2's caveat: pruning skips only where one side
    is empty, so evens vs odds is still output-insensitive.
  - `hi_sparse_bitset` (Rust; docs.rs, checked 2026-11-02) is a FIXED three-level tree whose AND-ed level
    masks prune empty branches. That depth caps the index (16,777,216 with 256-bit blocks), so it does not
    reach 2^32.
  - Java `SparseBitSet` (com.zaxxer; Haddon's design, preserved by Brett Wooldridge) is real, but its
    "three levels" are UNVERIFIED: its README says only "virtual-memory-like".
- **Offset + bit-block lists: dropped.**
  - The overview describes Mercury's `sparse_bitset` correctly (mercurylang.org, checked 2026-11-02): a
    sorted linked list of (offset, bits) cells, a cell deleted when its bits reach 0, plus "fat" / "fatter"
    variants with more bit words per cell.
  - In a typed array, add / delete shift entries: O(#blocks), n-dependent, outside this family's
    bounded-in-U theme.
  - Its one win, scattered sparse keys (0.50 vs 24 MiB), is RoaringSet's array container (~2 B / key,
    bounded search).
  - Clustered, it is ~2x the pages (16 vs 8.5 MiB).
  - Static read-only lists already have lite-o1 EliasFano.
  - At most a boundary line in RoaringSet's docs.

*This document consolidates the design identity, the doubly-logarithmic-growth-witness anchor, the full
candidate roster with its explicit boundary, the space-honesty hook that defines the niche, reference
implementations, and the demo direction for the lite-loglogn project. It is an internal research
reference, modeled on lite-logn/RESEARCH.md and lite-o1/RESEARCH.md, and is a PLAN, not a go: no building
until the user greenlights it, and every member's load-bearing design is settled with the user first.*

## 16. FusionTree spike (2026-11-08) -- magic or wall: WALL at S3

Method: ROADMAP section 6 "Spike first" (maintainer 2026-11-07). Smallest measurable kernel, add one capability per
step, a kill criterion fixed before each run, a maintainer ruling between steps. It ran as a research-only session
beside Demo burst 2 / 3 (maintainer ruling 2026-11-08). Probes, logs and the full per-step notes are in
`.handoff/research/fusion/PROGRESS.md` (the decision sheet); the input is `.handoff/research/fusion/INTAKE-2026-11-07.md`.
Nothing here touched LogLogN.js.

Every number is PRELIMINARY: one shared, busy host (load1 2.4 -> 10, baseline 2.21), Node v26.8.2 / V8
14.6.202.34-node.28, Apple M4 Pro x12. Per-run provenance is in the PROGRESS file. No claim below enters README,
llms.txt or CHANGELOG.

### 16.1 The ladder

| step | question | result | verdict |
|---|---|---|---|
| S0 | best scalar predecessor over k sorted keys, k 2-128, widths 8 / 16 / 32 | crossover k* = 16 at every width; linear for k <= 4, a tie at k = 8, Eytzinger for k >= 16 (1.2-4.8x over linear, 1.5-2.6x over plain branchy binary); branchless binary within noise of Eytzinger up to k = 64; no width effect (all in L1); 0 B/op | DONE |
| S1 | SWAR rank on Int32 lanes, no sketch | 7-bit keys (4 lanes per word) WIN 1.5-1.6x at k = 8 and 16 (1.80 vs 2.89 ns; 2.37 vs 3.77 ns, both runs within 4%); borderline at k = 32; LOSE from k = 64; 15-bit keys (2 lanes) never win robustly | WIN (narrow) |
| S2 | sketch without PEXT, k <= 5 32-bit keys | byte-LUT sketch alone 0.63x of S0's best at 256 nodes (no WALL-A); the r-step loop sketch loses to linear there; LUT sketch + one-word rank 0.79 / 0.80x (exactly on the 1.25x line, WALL-B borderline) | borderline |
| S3 | the full static fusion node, true predecessor, k <= 5 | 2.68x SLOWER than a linear scan of 5 keys at 256 nodes (9.9 vs 3.7 ns), 1.8-3.4x slower in every cell, 1.84x slower even with every table L1-hot; the second half (neighbour choice by clz32, two data-dependent branches, phantom-key mask, second sketch + rank) costs ~7 ns vs ~2.8 ns for the first | WALL (clear) |

Outcome (maintainer, 2026-11-08: "Close spike, hand off"): no FusionTree member and no fusion fast path. The first
wall is S3, as the literature predicted (INTAKE-2026-11-07 section 1: no published fusion node beats a B-tree-style
node, even with PEXT). In 32-bit JS the word holds k <= 5 keys, and a linear scan of 5 keys wins.

### 16.2 Findings that outlive the spike

- **Single-compilation A/A bias (harness).** An identical second compilation of the same branchy kernel ran up to
  ~20% faster or slower, reproducibly, in the same cells across runs (likely code placement / branch-predictor
  aliasing; UNVERIFIED). One compilation per kernel cannot resolve a gap under ~1.25x. Timing each column as 3
  independent compilations, warmed in a seeded shuffled order, with the per-round time = the median over copies,
  shrank the bias to 0.93-1.13. Any suite timing that compiles each kernel once has the same blind spot.
- **The linear / binary crossover is a property of the PAIR.** Sorted linear vs plain branchy binary crosses at
  n ~ 40-64 (Int32Array and Smi Array); against branchless binary or Eytzinger, at ~16. LiteKeyframe's `n <= 16`
  (linear, then branchy binary) is safe but conservative for its pair.
- **SWAR ordered rank works for 7-bit lanes.** It refutes LiteYggdrasil LEDGER #3 ("SWAR helps equality only, not
  ordered seek") for 7-bit lanes at k = 8-16. It has no landing site here: raw 7-bit keys are better served by a
  128-bit bitmap (untested foil), and wider keys need a sketch, which eats the margin (S2).
- **Outside table recheck (maintainer-supplied, 2026-11-08).** An outside "linear (unsorted) vs binary" ops/s table
  matches SORTED linear early-exit vs BRANCHY binary: the shape HOLDS, magnitudes are 20-40% lower here at n =
  12-24; read literally as unsorted membership it is WRONG from n = 16; its flat binary curve is a harness artifact
  (branchy binary grows 2.31x over n = 12 -> 64 here).
- **Inlining limits.** The SWAR kernels (108-112 B of bytecode) are over Maglev's < 100 B single-inline limit; every
  win above holds for TurboFan-inlined code only. The monolithic fusion node exceeded TurboFan's 460 B inline
  budget and boxed (8 B/op) until factored.

### 16.3 Spin-offs (none is a PROPOSAL)

- RoaringSet array containers (<= 4,096 sorted Uint16, up to 13 branchy probes): current search vs branchless binary
  vs linear vs a top-bits offset LUT, plus the LUT's write cost. Approved by the maintainer 2026-11-08 as the next
  probe; spec and results in `.handoff/research/layouts/` (INTAKE-2026-11-08.md, PROGRESS.md), which also records the
  fact-checked layout research (Khuong-Morin arXiv:1509.05053; Algorithmica "Binary Search").
- A quiet-window re-run of S0-S3 would drop PRELIMINARY; the S3 wall is ~25x the residual A/A bias, so it would not
  change the verdict.

## 17. RoaringSet array-container search (layouts probes L1-L1c, 2026-11-08)

Method: the spike-first ladder of section 16 (a kill rule fixed before each run, a maintainer ruling between steps),
run as a research-only session after the FusionTree spike closed. Input: `.handoff/research/layouts/INTAKE-2026-11-08.md`
(the fact-checked layout research: Khuong-Morin arXiv:1509.05053, Algorithmica "Binary Search", an unsourced LUT
answer). Probes, logs and per-step notes: `.handoff/research/layouts/PROGRESS.md`. Same S1 harness as section 16: 3
independent compilations per column, an A/A column, a SLOW must-fail control, an oracle on every op before timing,
a 0 B/op lane, and the TurboFan tier checked at start and end. Nothing here touched LogLogN.js (sha256 prefix
baa2818d = v0.6.0). The PROPOSAL built on it is `.handoff/PROPOSAL-roaring-search.md`.

Tiers. The ladder ran PRELIMINARY (one valid run per probe, load1 5.4-10.7 against a 2.21 baseline). A quiet
confirm then re-ran the four probes unchanged (byte-identical copies, same flags and defaults; only the output
paths moved) in ONE `quiet-lock run --strict` hold: host QUIET at the lock (2026-11-08 02:33:15Z, load1 3.21, the
lock's own check), load1 3.4-3.9 during (the probe's own core included), no other busy node at any probe's start
or end except L1's start (node pid 60598 at 10.2%: the quiet-lock holder process itself); one run per probe, ~3.5 min in all; logs in `.handoff/research/layouts/confirm/logs/`. The numbers below
are that QUIET run (1 run each, Node v26.8.2 / V8 14.6.202.34-node.28, Apple M4 Pro x12); the PRELIMINARY run agrees
except where marked. Memory figures are arithmetic; bytecode lengths are DETERMINISTIC on that Node. Nothing here
enters README, llms.txt or CHANGELOG.

### 17.1 The question and the baseline

`RoaringSet._lb16` (LogLogN.js:2421) is a branchy lower bound, `m = (l + h) >>> 1`, used by all 16 search calls
of the small (k = 1, <= 64 keys) and array (k = 2, 2..4,096 keys in a fixed 8 KB slot; 33..4,096 while a small slot is free) containers: has, add,
delete, successor, predecessor, `_chunkHasLo`, `_rangeScanN` / `_rangeScanR`. At n = 4,096 it makes 12-13 probes,
about half of them mispredicted on random queries. The probes copy it verbatim (and the has / predecessor tails,
the container's `copyWithin` writes, `_promoteSmallToArray`'s copy loop and `_demoteBitmapToArray`'s decode).

### 17.2 The ladder (QUIET confirm)

| step | question | result | verdict |
|---|---|---|---|
| L1 | read kernels vs `_lb16` at n = 32..4,096, 1 and 64 containers; the LUT's write upkeep | branchless lower bound (bfb) WINs in all 32 read cells: has x0.50-0.73, predecessor x0.49-0.76 (pred n = 4,096: 22.4 vs 43.3 ns L1-hot, 38.3 vs 59.5 ns over 64 containers); a top-bits offset LUT + bfb in the bucket x0.22-0.35 (T = 6) / x0.33-0.49 (T = 4); linear never wins from n = 64; LUT write pair x1.53 at n = 32, x0.99 at n = 4,095 (T = 6, 64 containers) | PASS |
| L1b | real mixed streams (predecessor or insert + delete pair, random container of 64), 1:1 and 4:1 | bfb alone: mF / mC 0.86-1.03 in uniform pools, 0.88 / 0.72 in the mixed-size pool; a LUT in EVERY array container (mL): mL / mF 0.81-0.84 (1:1) and 0.61-0.69 (4:1) at n >= 128, 0.91 / 0.76 mixed; a 256-key hybrid (mH) >= 1.10x over bfb in the same 7 / 12 cells as PRELIMINARY | KEEP LUT |
| L1c | the LUT's cost at conversions and in the tightest small <-> array churn cycle; T = 5 / 6 / 7 | churn cycle (build + 32 deletes + 32 re-inserts) CHEAPER with the LUT at T = 5 (-213 of 2,704 ns, x0.92); T = 6 ties (-42 ns, x0.99 [0.98..1.00]); build +121 ns on a 36 ns small -> array copy, +3.5 us on a 4.6 us bitmap -> array decode (T = 5); mixed pool vs bfb: T = 5 x0.90 / x0.77, T = 6 x0.91 / x0.72, T = 7 x0.98 / x0.78 (1:1 / 4:1) | KEEP (b); T open |

Controls (QUIET): L1 A/A drifted in 11 / 48 cells (0.84-1.13; under the 1/4 rule), L1b in 1 / 12 (1.061), L1c
churn and T sweep in none; SLOW x1.54-x9.00, ok in every cell; every kernel copy 0 B/op; every runner TurboFan at
start and end; state restored after every lane. All four probes exit 0.

### 17.3 Findings

- **bfb is a drop-in.** Same sorted layout, no upkeep, no memory; every `_lb16` site gains. Reads 1.3-2.0x; once the
  writes' `copyWithin` is in the stream, 1.0-1.4x (the memmove dominates a write; at n = 32 and 1:1 it is a tie,
  mF / mC 1.03 in a cell whose A/A drifted to 1.061).
- **The LUT is the bigger read win and pays for itself.** 2^5 + 1 = 33 Uint16 offsets on the key's top 5 bits =
  66 B per 8 KB large slot (0.8%; arithmetic). Upkeep is a +1 / -1 on <= 32 offsets per array write, beside the
  memmove. Over today's search (mC), a LUT in every array container is 0.78-1.00 (1:1) and 0.53-0.61 (4:1) in
  uniform pools, 0.80 / 0.53 in the mixed pool. Small containers (64-key slots) are out of scope.
- **A threshold only helps below it, and only by losing.** The 256-key hybrid gives the LUT's win away in n <= 128
  pools (mH / mF 1.00 vs mL / mF 0.84 / 0.65 at n = 128) and is within the A/A band of mL everywhere else (QUIET
  mixed pool: 0.92 vs 0.91 at 1:1, 0.78 vs 0.76 at 4:1). The PRELIMINARY run showed a wider mixed-pool gap at 4:1
  (0.83 vs 0.71) that the QUIET run does not reproduce.
- **T is 5 or 6, not settled.** At 1:1 T = 5 and T = 6 tie (mL5 / mL6 0.986 [0.96..1.00]); at 4:1 T = 6 is faster
  (1.083 [1.03..1.14]; PRELIMINARY: a tie, 1.000). T = 5 has the cheaper writes: the churn row (-213 vs -42 ns), the
  65-key build (+121 vs +177 ns) and half the table (66 vs 130 B). T = 7 loses at both mixes in QUIET (PRELIMINARY 4:1: a tie, 1.012; up to 128 increments
  per write; build x9.4 on the 65-key promotion). T = 4 reads slower than T = 6 in every L1 cell.
- **A one-pass build looks cheaper on long containers (NO verdict: l1d exit 2, PENDING).** `l1d-build.mjs` (derived
  from l1c-churn by count-checked replacements) adds a one-pass build over the sorted keys (t[u] set at each bucket
  boundary; no count chain, no prefix sum). Its run exits 2: the b65 cell's A/A drifted (0.925, 1 of 2 cells), so no
  claim at 65 keys (+107 vs +118 ns, inside the drift). The b2048 cell's own controls passed (A/A 0.979, SLOW x2.40):
  one-pass +1,405 ns vs count-then-prefix +3,114 ns on the 2,048-key demotion, 0.45x the build cost.
- **The probes never inline the LUT write.** `wL` (two LUT searches + two upkeep loops, 532 B of bytecode) is over
  TurboFan's 460 B per-callee limit, so every LUT write in L1 / L1b paid a real call (biased AGAINST the LUT).
  Candidate method bodies (`confirm/bc-sizes.mjs`): `_lb16` today 61 B, the bfb body 98 B (2 B under Maglev's
  100 B single-inline limit), a T = 5 LUT search helper 153 B, the +1 upkeep loop 54 B.
- **The writer inventory is small.** An array container is entered at 5 sites (`_promoteSingle` large path,
  `_promoteSmallToArray`, `_demoteBitmapToArray`, runOptimize run -> array, `_rangePart` with an array target) and
  written in place at 2 (`add`, `delete`); every exit (to small, bitmap, run, single, full via addRange, clear) leaves a dead
  table and costs nothing. A torture invariant "stored LUT == LUT recomputed from the keys" covers all of them.
- **Prior art agrees.** Khuong-Morin: for small n, sorted order with a good (branchless) binary search is best;
  Eytzinger wins for larger STATIC arrays only. A RoaringSet container is dynamic and <= 8 KB (L1), so Eytzinger
  would need a rebuild per write: not a candidate. JS has no prefetch, so Algorithmica's prefetched Eytzinger has no
  analogue here (INTAKE-2026-11-08 section 1).

### 17.4 Not measured

- Run-container conversions: runOptimize run -> array (E4), and the `_addRun` / `_deleteRun` spills, which reach
  kind 2 through `_demoteBitmapToArray` (E3, up to 4,095 keys). Each build is the same build over the keys written
  (cost linear in n, as at b65 / b2048); not timed separately.
- The real engine. Every probe copies RoaringSet's code into a harness; the deciding A/B is the coder batch's, on
  LogLogN.js itself.

### 17.5 The set-op inline searches (L1e) and the rulings

The two binary searches outside `_lb16` (`_intersectArrayArray`, gallop + window search; `_intersectArrayRun`, over
run ends) were timed copied vs branchless in the window (`confirm/l1e-inter.mjs`, rule fixed before the run). QUIET, one run (`quiet-lock run --strict`, 03:07:35Z, load1 2.80 at the lock; exit 0; A/A drift 1 / 5 cells),
branchless window / branchy window: array x array 64 x 4,096 x1.33 [1.31..1.34], 512 x 4,096 x1.00, 4,096 x 4,096
x0.89 [0.89..0.90]; array x run 256 keys x 2,048 runs x1.15 [1.13..1.15] (that cell's A/A drifted, 1.073), 4,096 keys
x0.74 [0.73..0.74]; SLOW x2.04-x2.83 ok in every cell, every kernel copy 0 B/op, every runner TF start + end.
Rule: LEAVE for both functions (each has a cell slower beyond the A/A band). Log: `.handoff/research/layouts/confirm/logs/l1e-q-2026-11-08.{log,json}`.
The branchless window always walks the whole gallop window, where the branchy one can stop at an equal key.

Note 2026-12-31: the measurement above stands. Since section 30, `_intersectArrayArray` also hands arrays of close sizes to a
merge in its own method; its gallop path, which this section timed, is unchanged.

Rulings (maintainer, 2026-11-08; PROPOSAL section 7): adopt the branchless `_lb16` (a); ship the offset LUT (b) as a
second batch only if the real engine shows >= 1.10x over (a) on a mixed-size 4:1 stream, with T = 5 vs 6 decided
there (a tie or split ships T = 5); (a) alone is a patch (0.6.1), (a) + (b) a minor (0.7.0); leave the set-op
searches as shipped (a size-conditioned variant is an R2 question).

## 18. RoaringSet add + delete pair slowdown (spike S10, 2026-11-10) -- the search result feeding the move

Spike-first research, no shipped code changed. Record: `.handoff/research/roaring-pair/` (INTAKE-2026-11-09.md, PROGRESS.md, pair-lab.mjs, logs/). LEDGER #53. Every number below is one
CPU (Apple M4 Pro), V8 14.6, node 26.8.2; K = 11 interleaved rounds, C = 3 compilations per column, median [q1..q3], ratio new / old (branchless 013f97a9 / branchy baa2818d), 0 B/op, TurboFan at start and end,
oracle vs a sorted-array reference, A/A twin and must-fail SLOW control on every lane. REPORTED. Each rung ran twice: first P0 on a QUIET host and P1, P2, P2b PRELIMINARY (load1 2.95..4.05), then all four in one `quiet-lock run --strict` hold, 2026-11-10 00:21..00:24Z, exit 0, selftest 5 / 5, host QUIET at the lock (load1 2.86, baseline 2.21); load1 2.81 at the first PROV line and 3.19..3.78 at the later ones (the run itself included), one other node at 12.8% at one PROV pair; no kill-rule verdict changed (18.2b).

### 18.1 The question

Batch A's branchless `_lb16` reads 0.355..0.524 of the old body on `has`, but the pair `add(x)` + `delete(x)` of an absent key reads 1.089..1.224 SLOWER at 16..2,048 keys (+12 to +19 ns per pair; `.handoff/evidence/roaring-search/a-timing/`).

### 18.2 The ladder and the rulings fixed before each run

| rung | kernel | result | outcome |
|---|---|---|---|
| P0 | both bodies verbatim on a raw Uint16Array, no RoaringSet | 1.189 [1.186..1.196], 1.185 [1.161..1.209], 1.104 [1.100..1.114] at 16 / 128 / 2,048 (real set 1.211 / 1.180 / 1.089) | reproduced; H3 (integration) cannot stand |
| P1 | no writes: search(x) + search(x) vs search(x) + search(y) | repeated: 0.408 / 0.473 / 0.501; independent: 0.263 / 0.349 / 0.465 | H1 (repeat prediction) KILLED at 3 of 3 |
| P2 | P0 with the moves on a twin array the search never reads | twin: 1.191 / 1.215 / 1.154; control: 1.213 / 1.199 / 1.107 | H2 (aliasing) KILLED at 3 of 3 |
| P2b | the twin layout; moves positioned by `j` (`jfed`) or by a precomputed reference (`jfree`) | `jfed` 1.193 / 1.191 / 1.105 SLOWER; `jfree` 0.902 / 0.757 / 0.886 FASTER | H4 STANDS at 3 of 3; added by maintainer ruling after P2 |

Traced inlining (`--trace-turbo-inlining`, per column, three kernel shapes) is identical for both bodies, so no TurboFan decision explains the kernel results (LEDGER Law 3, #35).

### 18.2b The strict run (logs/strict-1.log; ratios new / old at 16 / 128 / 2,048 keys, first run -> strict)

| lane | first run | strict run |
|---|---|---|
| P0 `size` | 1.189 / 1.185 / 1.104 | 1.239 [1.217..1.258] / 1.147 [1.130..1.169] / 1.117 [1.101..1.124] |
| P1 `ind` | 0.263 / 0.349 / 0.465 | 0.265 / 0.348 / 0.450 |
| P1 `rep` | 0.408 / 0.473 / 0.501 | 0.411 / 0.465 / 0.493 |
| P2 `ctl` | 1.213 / 1.199 / 1.107 | 1.218 / 1.166 / 1.102 |
| P2 `twin` | 1.191 / 1.215 / 1.154 | 1.188 / 1.182 / 1.133 |
| P2b `jfed` | 1.193 / 1.191 / 1.105 | 1.186 / 1.166 / 1.118 |
| P2b `jfree` | 0.902 / 0.757 / 0.886 | 0.910 / 0.746 / 0.880 |

All 12 kill-rule verdicts match. One report-only word differs (`ctl:4095` WITHIN 1.047 -> SLOWER 1.057); none of the report-only lanes gates anything.

### 18.3 The mechanism

The new body's slowdown is the data flow from the search's result into the `copyWithin` arguments. In P2b `j` is still computed, returned and oracle-checked in both lanes. Take it off the move's arguments and new goes from SLOWER to FASTER at every size. The old column does not move between the two lanes
(50.24 / 51.04, 75.04 / 78.92, 167.24 / 166.76, 244.10 / 247.18 ns); the new column drops 14.3 to 38.0 ns per pair in the first run (60.35 -> 46.02, 89.29 -> 59.20, 184.67 -> 146.71, 266.01 -> 227.97) and 15.9 to 41.1 ns in the strict run. The old body's result comes out of predicted branches, and its move does not wait for it; the new body's result is data at the end of a chain of loads, and
its move does. Without writes the new body is 2 to 4x faster (P1), so this is the search's result being consumed, not the search itself.

### 18.4 Limits

- The rung names the data flow, not what sits below it (which queue or stage the move waits in). No microarchitectural counter was read.
- `jfree` is a diagnostic: a real operation has no precomputed position to take the move from.
- P3 (the real RoaringSet with a held `y`) was not run; its H3 clause could not fire after P0. The kernel's ratios match the real set's to within 0.03 on the rule sizes (P0).
- `end:m` (fixed key position) is confounded by the old body's fixed search path; `bnd:m` (bounded shift, random position) is the cleaner axis. Neither gated anything.
- H2's kill rules out aliasing with the searched array in this kernel; it does not touch effects that need only the writes to exist.
- Branch prediction and memory ordering do not transfer to another CPU by assumption.

### 18.5 Status

No fix is evaluated here. Ruling (maintainer, 2026-11-10): "Accept, do Batch B". The pair cost stands and is Batch B's baseline; B3 adds an inline loop to `add` / `delete`. Reopening it is a PROPOSAL with Q-ids and a maintainer handshake, inside `_lb16 <= 94` and `has` 452 B.

---

## 19. Hacker's Delight intake for StratifiedBitset and RoaringSet (2026-11-12) -- no change to Batch B

Source: Hacker's Delight (Warren, 2nd ed. 2012) via cp-algorithms "Bit manipulation" and the Go port
https://github.com/nikolaydubina/go-hackers-delight (MIT, one file per book section, active 2026-11; checked 2026-11-12). Teaching write-up:
`../../Learning/Bitwise.md` PART 15. Every formula named below was checked against a naive per-bit
oracle (2,000,000 random int32 + edge words, Node 26.8.2, 0 mismatches). Nothing here is timed, nothing
shipped changes, and none of it is a PROPOSAL.

- **StratifiedBitset: nothing to add.** Successor and predecessor are already `x & -x`, `clz32` and range
  masks. None of the book's rightmost-bit family adds an operation it needs.
- **RoaringSet already uses a book-style trick.** `runOptimize` counts runs in a bitmap container as
  `popcnt32(v & ~((v << 1) | (prev >>> 31)))` (LogLogN.js:3160, 4007): the "first bit of every run" formula,
  with a carry so that a run crossing a word boundary counts once. Bitwise.md 15.1 verifies the formula.
- **Carry-save array popcount: a WEAK lead (updated 2026-12-30: section 28).** The book's section 5-1 sums 8 or 16 words through carry-save
  adders and pays one popcount per group. The Go port's `CountOnesArrayGroup8` is a reference.
  - The only bulk counts are the set-op sizes (`_intersectBitmapBitmap`, `_intersectRunBitmap`, about
    LogLogN.js:3755-3805). The code marks them **Cold**.
  - `_intersectBitmapBitmap` is summary-driven: it visits only the words both summaries hold, not a dense
    2,048-word sweep. Carry-save groups need consecutive words, so the lead applies only to dense
    bitmap x bitmap pairs.
  - In JS there is no SIMD, so the gain may be small.
  - Probe only if a consumer times `intersectionSize` on dense containers. Kill rule before the run:
    >= 1.10x at 50% density with no loss beyond the A/A band at 6% density (a bitmap container's floor,
    > 4,096 of 65,536).
  - Note 2026-12-31: built, section 30. The first half of the rule is met (0.501 x the time at 33,000 keys, about 50%
    density). The second is not: 1.035 at 4,400 keys (about 7%; band 1.000 to 1.017). Built by the maintainer's ruling.
- **Out of scope here:** software PEXT / PDEP (book section 7-4) was the S2 question of the closed FusionTree
  spike (16.1, borderline at best).
- **The Go port's own benchmarks agree with Bitwise.md 12.10.** On its arm64 run, the plain or built-in
  version beat the book's trick for leading zeros and for division by small constants. A book trick is a
  candidate for a measurement, not a speedup.

---

## 20. Bitcoin Core bitset.h intake (2026-11-12) -- the value is its fuzz design, not its algorithms

Source: Bitcoin Core `src/util/bitset.h` (528 lines) and `src/test/fuzz/bitset.cpp` (318 lines), MIT, read from
bitcoin/bitcoin master on 2026-11-12. (The link offered was kerrigan-network/kerrigan, a Dash-derived coin: it has
NO bitset.h -- 404, and no match in its 4,875-file tree. The description fits Bitcoin Core's cluster-mempool
bitset.) Nothing here is timed; nothing shipped changes; none of it is a PROPOSAL.

**What the header is.** `IntBitSet<I>` (one machine word) and `MultiIntBitSet<I, N>` (N words). The `BitSet<N>`
alias picks one word when N fits, the same size rule as Learning/Bitwise.md PART 8. It provides:

- First = `countr_zero`, Last = `bit_width - 1`, Count (SWAR popcount), `Fill(n)` (low n bits);
- Set / Reset / `[]`;
- `| & - ^`;
- `IsSubsetOf` / `IsSupersetOf` / `Overlaps`;
- an iterator that stays in the word (`v &= v - 1`, then ctz).

The multi-word First / Last / Count / Overlaps are linear word scans with no summary. StratifiedBitset's pyramid,
lite-o1 BitSet's summary and FastBit1024's `_active` / `_full` are all ahead of it. **Nothing algorithmic to port**
into StratifiedBitset or RoaringSet.

**The fuzz design is the part to reuse.** In `bitset.cpp`:

- **A simulation test.** It keeps up to 4 live sets, each mirrored by a `std::bitset` reference. The fuzzer's input
  bytes pick the OPERATION SEQUENCE and the operands. The bit CONTENTS come from a fixed-seed RNG; the file's
  comment argues that the stored bits matter less than the sequence for finding edge cases.
- **A full compare after every operation.** `compare_fn` runs 14 times: iteration vs `[]` at every position,
  First / Last, Count, None / Any, subset / superset / overlap / equality.
- **The same size through different layouts, against the same reference.** 64 bits is tested as `IntBitSet<u64>`,
  `MultiIntBitSet<u64,1>`, `<u32,2>` and `<u16,4>`. Each layout must agree with the reference, and therefore
  with each other.

**Lead CIDF (cross-implementation differential fuzz) for the suite's bitsets.** Several of the suite's bitsets
answer overlapping questions:
- FastBit32 (32 bits), FastBit64, FastBit1024 (variable cap), lite-o1 BitSet, StratifiedBitset;
- RoaringSet for has / min / max / successor / predecessor / intersects.

The proposal is one seeded op-stream interpreter, one plain reference (a Uint8Array of bits), and every
implementation that supports an op runs the same stream. It should go further than Bitcoin's test in three
places:

1. **Sizes that are not whole words.** Bitcoin's sizes are all multiples of 16. The suite's capacities are
   arbitrary, so use 1, 31, 32, 33, 63, 64, 65, 1023, 1024, 1025 (a partly used last word, summary boundaries).
2. **Aliasing.** Bulk ops with the set itself as the argument (`a.and(a)`, `a.xor(a)`), plus bulk ops
   interleaved with single-bit ops, so a summary rebuilt by a bulk op is then exercised by `set` / `unset`.
3. **Replay.** The seed is printed on failure; a nightly lane runs fresh seeds (the LiteTLSF ROADMAP section 6
   pattern).

Compare every inspector after every op while N <= 256. Above that, compare a rotating subset each op and
everything every K ops.

Optional, not checked: coverage-guided fuzzing for JS (for example Jazzer.js) would need a devDependency in a
nightly lane only. That is a maintainer decision, given "node:test only".

**Small facts recorded:**
- **Popcount.** Bitcoin's 32-bit tail is two shift-adds (`v += v >> 8; v += v >> 16; & 0x3f`); the suite's is
  `Math.imul(v, 0x01010101) >>> 24`. Identical on 5e6 random words + edges. Which is faster in JS is unmeasured.
  Its comment claims SWAR beats `std::popcount` on non-SSE4 x86: a C claim.
- **The `Fill(0)` trap.** C guards `Fill(0)` because `~0 >> 32` is undefined. In JS, `~0 >>> (32 - 0)` is
  `>>> 32`, which is `>>> 0`: all ones, not 0. FastBit32 `rangeMask(start, end)` takes an inclusive range, so it
  can never be empty and never hits it. Any future `fill(n)` / `fillLow(n)` must guard n === 0.
- **A doc slip in the source.** The comments on `operator|=` and `operator&=` are swapped ("binary AND" on `|=`).
  An outside instance of the reviewer's doc-truth check.

## 21. RoaringSet LUT search inside has's TurboFan budget (spike R-LUT, 2026-11-18) -- one search body in has, not a smaller one

Question. Batch B (the T = 5 offset LUT per array container) stopped at its stop gate S1: has + `_lb16` + `_lbArr` = 435 +
91 + 150 = 676 B against the 640 B ceiling that LEDGER #52's arithmetic gives has's tree inside a mixed-kind caller
(766 - 126 of non-search inlinees). Is there a LUT search whose bytecode fits, and does it keep the LUT's has win over
Batch A's branchless `_lb16`? Records: `.handoff/research/roaring-lut/` (INTAKE-2026-11-18.md, PROGRESS.md, r1-sizes.mjs,
r2/R2.md, r3/R3.md, logs). Probe builds only; LogLogN.js was not edited. One CPU (Apple M4 Pro), Node v26.8.2, V8 14.6.

R1, sizes (DETERMINISTIC). Twelve candidates (the parked B1 + B2 file and eleven cut from it by anchored substitutions), each passing an
exhaustive correctness oracle (lo = 0..65535, 12 array shapes in the slab's last slot behind an out-of-bounds counter, two
stale fills) that killed four planted mutants. Shrinking `_lbArr` fails: literals for LUT_S / LUT_SH save 4 B (146), an
absolute slab index costs 6 B (156), and calling `_lb16` from `_lbArr` puts `_lb16` in has's tree twice (712). The guard
`if (w === 0)` is not dead: a 4,096-key array whose top buckets are empty reads one past `_lU16` in the last slot (mutant
noguard(D): 61,440 out-of-bounds reads per stale fill; the parked `_lbArr` without its guard: 141,314 oracle errors). Two designs fit:
- D3: has's small-container (k = 1) and array (k = 2) branches share ONE `_lb16` call. k = 1 searches [0, len) of `_sData`;
  k = 2 searches the LUT bucket of `_lU16` and returns false on an empty bucket. has 445 B, TREE 536 B (104 under the
  ceiling; A is 634). add / delete / successor / predecessor still call a 150 B branchless `_lbArr`, outside has's tree.
- CL: `_lbArr` as a linear scan of the bucket, 93 B, TREE 619 B.

R2, trace with the LUT built (B3 upkeep + B4 builds, probe-only; a differential vs frozen A over 794,705 ops and 91,407 LUT
chunk checks passed; three mutants killed per build). Trace (REPORTED, Law 14): the deciding bin printed NO-VERDICT (its `--fn`
named `_lbArr`, which frozen A lacks); read from its budget lines, has stays TurboFan-inlined into the mix caller, whose
charge is has + has's own charge: A 760 =
452 + 308, D3 662 = 445 + 217, CL 745 = 435 + 310 (ceiling 766). The `mix hi` probe reads 0.0447 B/op on all three, and
its `--no-turbo-inlining` control reads 16.04. REPORTED side effects: delete's tree under D3 drops `_topClear` (872 - 91 +
150 = 931 > 920); B3 grows add / delete by ~108 B; add skips `_promoteSingle` on budget in both builds (A does not inline it either).

R3, timing (one `quiet-lock run --strict`, QUIET, plus one PRELIMINARY run; K = 11, 3 compilations per column, A/A
0.979..1.013, SLOW control 2.46..3.17x, 0 B/op). Median A / X across the two runs:

| lane                  | D3          | CL          |
|-----------------------|-------------|-------------|
| has, 128..4,096 keys  | 1.284-1.474 | 1.057-1.343 |
| has, 4,096 keys       | 1.413-1.474 | 1.057-1.068 |
| has, small (k = 1)    | 0.998-1.002 | 0.990-1.006 |
| has, every kind mixed | 1.214-1.221 | 1.045-1.054 |
| add + delete pair     | 1.035-1.179 | 1.027-1.250 |

Reading. The budget is met by taking a search body out of has, not by shrinking one. D3 keeps the LUT's has win (the
2026-11-08 layouts probe read 1.10x / 1.32x on mixed read + write streams; this spike's mixed stream is has-only and
reads 1.21x). k = 1 is unchanged.
CL's linear scan fades at 4,096 keys (about 128 keys per bucket), as the INTAKE predicted. Both candidates read faster
than Batch A on add + delete; CL is faster there at 512 / 2,048 keys, which fits D3's dropped `_topClear`, though no run
isolates that link. These are research numbers from probe builds; Batch B's own A/B (PROPOSAL Q2's g >= 1.10 on the
mixed 4:1 stream) remains the shipping gate. PROPOSAL-roaring-search.md section 8 holds the Q-ids.

## 22. B' column -- a branchy `_lbArr` loop for add / delete (Batch B mode b, 2026-11-26) -- NOT FASTER

Question. Batch B's `add` / `delete` search the LUT bucket with the branchless `_lbArr` (LEDGER #53 names the cost of a branchless search feeding the move). Does the old branchy baa2818d loop over the bucket [b, b + w), used in `add` / `delete` only, read faster than B on the add + delete pair lanes (LiteBisect R-3, this site only)? REPORTED; B' never ships and is not in README / llms.txt / .d.ts / CHANGELOG (PLAN C-31).

Method. Mode b, two planned `quiet-lock run --strict` runs, harness ab.mjs 5e6cda3d, K = 11, C = 3 compilations per column, NQ = 262144, Node v26.8.2, one CPU (Apple M4 Pro). Builds: A d81415c / 013f97a9 (Batch A), B 0c946a9 / c435f38c (T = 5), B' = B5 + bprime-patch.json d2454463 (3 anchored substitutions: `_lbArrBr` = `_lbArr` through `if (w === 0) return b;`, then the baa2818d branchy loop; add / delete call it), composed 1c388df9. Columns A, B5, P5 (= B'), AA (twin of B5), SLOW (B5 + spin at the `_lbArr` header); lanes `pair:32 / 128 / 512 / 2048 / 4095 / mixed`; per lane the median of per-round medians [q1..q3]. FASTER iff every conclusive lane reads FASTER and >= 4 of 6 are conclusive, in BOTH runs. Run 4 2026-11-26 09:25Z (QUIET, load1 1.90, baseline 2.34; header also records another node at 10.8%), run 5 16:02Z (QUIET, load1 1.68, busy none); both exit 0 (`.handoff/evidence/roaring-search/mode-b/run4.log`, `run5.log`; run3 exit 76 NOISY measured nothing).

P5 / B5 per pair lane (ratio < 1 would mean B' faster), median [q1..q3] and the harness word, from the RESULT pair lines:

| lane | run 4 | run 5 |
|---|---|---|
| pair:32 | 1.023 [1.013..1.029] WITHIN | 1.030 [1.025..1.046] WITHIN |
| pair:128 | 1.041 [1.040..1.055] WITHIN | 1.057 [1.028..1.066] SLOWER |
| pair:512 | 1.057 [1.054..1.063] SLOWER | 1.062 [1.030..1.082] SLOWER |
| pair:2048 | 1.046 [1.041..1.074] WITHIN | 1.064 [1.055..1.080] SLOWER |
| pair:4095 | 1.032 [1.021..1.048] WITHIN | 1.027 [0.996..1.037] WITHIN |
| pair:mixed | 1.100 [1.080..1.108] SLOWER | 1.080 [1.061..1.121] SLOWER |

Controls, same lines: A/A 0.990..1.006 (run 4), 0.983..1.009 (run 5), all in band; SLOW 1.770..2.966 (run 4), 1.751..3.020 (run 5), all alive; B/op 0.0000 on every column. For reference B5 / A reads 0.868..1.086 (run 4) and 0.849..1.083 (run 5) (below 1 = B faster than A; pair:32 is the only lane above 1).

Verdict. Both logs end `RESULT B' NOT FASTER (6/6 conclusive, 0 FASTER; ...)`. Worst lane: pair:mixed, P5 / B5 1.100 (run 4) and 1.080 (run 5). Words are WITHIN or SLOWER on every lane in both runs, never FASTER. The A/B verdict is unaffected (Q2: g 1.191 [1.172..1.206] and 1.211 [1.194..1.218], both PASS; B' is outside it). Per the B-A1 ruling no PROPOSAL follows.

What this does not show. One CPU (Apple M4 Pro), one Node / V8, two runs; it answers R-3 for the `_lbArr` calls in add / delete only. It does not show that branchy loses on another CPU or at another site, and it is not a law about branchy vs branchless search; a branch-prediction finding does not transfer by assumption (LEDGER #53). The WITHIN words say the harness could not separate B' from B on those lanes, not that they are equal. Recorded in LEDGER #59.

## 23. Box-free bound guard -- the `_u` key guard boxes per class, per lifetime, per engine (research, 2026-12-09 / 10) -- E-c RULED; LANDED ba77fd9

Question (ROADMAP "# Box-free bound guard", LEDGER #69): which change to `x >= this._u` makes the key guard allocate
nothing at any tier for every accepted universe, at what hot-body byte cost.
Method: spike ladder R0..R4 (INTAKE `.handoff/research/boxfree/INTAKE-2026-12-10.md`) and the Q-BF-3 measurement: byte
counts in fresh children with a one-HeapNumber box control (16 B on node, 12 B on the pc engine) and Smi must-fail
controls (R0, R1, R3 / R4 (b), Q-BF-3), %IsSmi / source provenance (R2), parity checks vs a frozen HEAD copy with a MUT
must-fail control (R3 / R4 (a), Q-BF-3), bytecode lengths (R3, Q-BF-3) and timing (R3 / R4 (d)); tier read back against
a same-child dummy in R3 / R4 (b) and Q-BF-3 (R0: --trace-opt lines; R1 and R3 / R4 (d): the d6 REPORT's status codes).

Findings (byte, bytecode-length or parity-check counts and R2 source provenance; node v26.8.2 / V8 14.6, 32-bit Smi,
unless marked):
- Every `_u` KEY guard in all five classes (has / add / delete / successor / predecessor) boxes one HeapNumber per load
  per unoptimized call while an instance of that class with a non-Smi universe (a run-time `2 ** k`, or U >= 2^31) is
  alive; the effect ends when the last such instance is collected. The set-op / range `_u` loads were not measured.
- On a pointer-compressed engine (Electron 44.9.1 / V8 15.2, 31-bit Smi; measured on XFastTrie has / add / delete) the
  box is 12 B and starts at U = 2^30; that engine's unoptimized HEAD code also allocates elsewhere with a Smi universe,
  bytes that decay at a pinned tier (site not located).
- A `node --expose-gc` reproducer exists (no natives flag). torture and the X / Y perf files build non-Smi-universe
  instances (2^31, 2^31 + 1, 2^32); the bench's HeapNumber starts at Witness.mjs:503 and Subjects.mjs:234.
- Options, XFastTrie copies, parity PASS vs HEAD for all (a MUT control failed): canonicalize-at-store (E-a) still
  boxes with a U >= 2^31 instance; sign-flipped int32 bits (E-b2) are not Smis on a 31-bit-Smi engine; a typed-array
  bound (E-d) boxes on U 2^32 instances; an always-Smi pre-check (E-c: `x > this._lo && x >= this._u`, `_lo = min(U -
  1, 2^30 - 1)`) reads 0 at every tier for in-range keys below 2^30 on node (measured: key 5) and drops the guard's own
  box on the pc engine, for +10 bytecode bytes per guarded method.
- R4 (one --strict hold, QUIET host): the byte rows re-read identically (one cell differs: R3's one-window artefact, E-c
  Sparkplug big31 p32 add, 37.33 -> 32.00) (Maglev / TurboFan 0 everywhere); timing n 45 per cell (REPORTED): E-c add /
  has medians inside E0's IQR (+1.5% / +0.7%), a SLOW control 4.6x slower.
- All five classes (Q-BF-3 copies): +10 B per key-guard method, +20 at each two-load successor in the Q3B form (the
  planner input; RoaringSet.successor +27 in Q3A); RoaringSet#has 455 B keeps HAS_TREE 546 <= 640 and HAS_CHARGE 672 <=
  766; parity 0 of 20,191 vs a frozen HEAD copy.
- Not established: why the D6 tail never re-tiered XFastTrie.add; the pc engine's other allocation sites.

Decision: RULED 2026-12-10 (maintainer, every Q-BF recommended): E-c with the `_lo` cap 2^30 - 1, every `_u` key guard
of all five classes in one unit, a spawned natives gate per class in `npm test`, one JSDoc / ADR sentence with no
number, a patch release. `.handoff/PROPOSAL-boxfree-guard.md` section 0.
Landed in ba77fd9 (2026-12-26). The gate as built measures the interpreter, Sparkplug and Maglev; TurboFan is not
measured (ROADMAP "AS BUILT").
Evidence: `.handoff/research/boxfree/PROGRESS.md` (R0..R4, Q-BF-3) and its raw outputs; LEDGER #73.

---

## 24. Knuth TAOCP 4A intake for StratifiedBitset and RoaringSet (2026-12-14) -- one lead: bitmap -> runs by edges

Source: Knuth, The Art of Computer Programming, Volume 4A (Combinatorial Algorithms, Part 1), section 7.1.3 "Bitwise
tricks and techniques" and its answers, read by the lite-fastbit32 main session from the
maintainer's PDF. Read: pages 134-169, 186-197 (exercises) and 587-600 (answers); pages 170-185 read later the same
day by the lite-loglogn main session. NOT read: 7.1.4 (BDDs) / 7.2 on. Ideas only, restated; nothing is copied.
At the intake nothing here was a PROPOSAL and no source file changed; LEAD KN1 was implemented 2026-12-27 (below). KN1 is checked against a naive oracle (Probe below); the other
formulas were only read.

- **LEAD KN1: at the intake, `RoaringSet.runOptimize()` converted a bitmap to runs one BIT at a time.** In each word that
  was neither 0 nor all ones it tested all 32 positions (`for (let b = 0; b < 32; b++)`, LogLogN.js:3249 at 176e8de; :3254 at
  ba77fd9). The run COUNT just above it was already word-parallel
  (`popcnt32(v & ~((v << 1) | (prev >>> 31)))`).
  - Form: `e = v ^ ((v << 1) | carry)` has a 1 at each run start and at each first 0 after a run. Walk it with
    `e & -e` and `e &= e - 1`; starts and ends alternate, and `carry` (is a run open?) crosses the word boundary.
    The edge word is the book's: page 177 gives V = B xor (B << 1) for the edges within a bitmap row, and page 176 says
    contour filling is simpler and faster on edges than on pixels. Removing the lowest 1 is formula 36 (page 140). Ours:
    the carry across words and the walk that turns edges into (start, length - 1) pairs.
  - The all-zeros and all-ones word cases need no branch of their own: with `carry`, `e` is 0 or a single edge there.
  - Steps: one per run edge. The branch runs only at <= 2,047 runs, so at most 4,094 edges, against 32 tests per
    partly filled word (up to 65,536 per container).
  - Probe (2026-12-14, Node v26.8.2, 1 run, untimed, on COPIES of the loop, not the shipped method;
    `.handoff/research/knuth-kn1/kn1.mjs`, output `kn1-out.txt`, command `run.sh`): 1,020 seeded bitmaps of 1 .. 2,047
    runs, part of them with edges on word boundaries. The current loop and KN1 each match the naive oracle on all
    1,020; a mutant that drops `carry` fails on all 1,020.

    | runs | most bit tests, current loop | most steps, KN1 | B/call current | B/call KN1, `\| 0` | B/call KN1, Int32Array |
    |---|---|---|---|---|---|
    | 10 | 640 | 20 | 22,108 | 21,980 | about 0 |
    | 1,000 | 41,408 | 2,000 | 26,295 | 18,400 | 0 |
    | 2,047 | 57,824 | 4,094 | 30,272 | 20,192 | 0 |

    Steps are the maximum over 60 bitmaps per row. B/call is the interpreter only (Sparkplug, Maglev and TurboFan off),
    one bitmap per row, the mean of 60 calls. The last column is a variant (`kn1i`): the Int32Array view, plus 31 taken
    directly at e = -2^31 and `e ^= 1 << b` in place of `e &= e - 1`. The view alone was not measured.
  - Finding (2026-12-14): the loop of that date boxes in the interpreter (Sparkplug not measured): 16 B for each Uint32Array word read
    with bit 31 set, and (by reading, not isolated) 16 B more when the bit loop computes `v >>> 0` on such a word. The
    README allocation table ("0 B (cold; no new buffer ...)") and the method's "Allocates nothing" comment do not say
    so. Not measured on the shipped method, nor on its run-count loop, which reads the same words.
    (ba77fd9 corrected README.md and LogLogN.d.ts; the method's comment in LogLogN.js, above runOptimize, waits
    for the KN1 unit, G3-R1. It was corrected there, 2026-12-27.)
  - Traps: `| 0` after a Uint32Array load is NOT enough in the interpreter (the load boxes first; LEDGER #20's `| 0`
    fix does not cover this). Read through an Int32Array view of the same buffer, and avoid `-e` and `e - 1` at
    e = -2^31 (both leave the 32-bit Smi range). The 0 B column holds for 32-bit Smis only: a pointer-compressed engine
    (31-bit Smis, section 23) would still box words outside its range; not measured. The last run must close at 65,535.
  - It is COLD code, outside the hot bytecode pins. An engine change all the same: parity against a frozen copy, the
    runOptimize vectors, the LEDGER #47 second-call-changes-nothing gate, and a must-fail mutant that drops `carry`.
  - Kill rule, before any release-grade run (amended by the maintainer 2026-12-14: speed OR allocation). Always: every
    output identical; no loss beyond the A/A band at 10 and at 1,000 runs. Plus at least one of: median >= 1.10x
    faster at 1,000 runs; or 0 B/call for this loop in the interpreter on 32-bit Smis, where the current loop boxes.
    Otherwise record it here and close it. At the intake nothing was timed, and the shipped method was not measured.
  - **Implemented 2026-12-27 (KN1 unit).** The edge walk reads a new `Int32Array` alias of the slabs (`_lI32`, no
    buffer bytes: `byteLength` is unchanged; the typed-array object itself costs about 110 to 130 B of JS heap per
    set, REPORTED: +112 and +127 B in two runs, 2026-12-27, Node v26.8.2). Same output: 1,020 bitmaps against the
    0.7.1 build (188941d / f3b4d595) in four lanes, 0 differences (REPORTED, no gate: 2026-12-27, Node v26.8.2, host
    PRELIMINARY); 160 rows against a naive oracle (`test/RoaringRunEdges.test.js`, 3 must-fail mutants). Allocation,
    REPORTED (Node v26.8.2, V8 14.6, arm64, interpreter only, host PRELIMINARY, 4 windows of 16 calls): conversion
    loop per chunk 13,808 / 27,728 / 30,576 B before and 0 B after, at 10 / 1,000 / 2,047 runs. The whole method still
    boxes (for example 54,720 B for 4 chunks at 10 runs, 109,952 B before): the run-count loop above the walk is
    unchanged. Gate since 2026-12-28: `test/RoaringRunAlloc.test.js` pins the exact bytes of one whole interpreted
    call on three other one-chunk bitmaps (0 / 3,200 / 4,800 B, derived by hand), with two must-fail builds (no
    `_lI32` read, no -2^31 branch); it does not pin the figures above. The parity, allocation and time figures of this
    item were taken on build sha256 f3f99e7d... (a working-tree build, not on `main`), whose `runOptimize` code is
    identical to that of 1694a39 / c465eb08.
    Timing result: the kill rule is met on both counts, speed and allocation. REPORTED: 2026-12-27, Node v26.8.2,
    arm64, `quiet-lock run --strict`, host QUIET (load1 1.74, baseline 1.34), one run of 16 child processes, default
    V8 flags after 40 warm-up calls (tier not traced), the shipped method on 32 bitmap chunks per call. New / old time, median of the 16 per-child ratios: 0.929 at
    10 runs per chunk (A/A band 2.02%) and 0.345 at 1,000 (2.90x faster; A/A band 0.95%); 16 of 16 children faster at
    each. Control, the old build with 36 chunks: 1.120 and 1.128, slower in 16 of 16.
- **Pages 170-185: no second lead.** Prefix xor (page 177, exercise 36) turns edges back into a bitmap, but
  `_promoteRunToBitmap` already fills whole words. The branchless merge (page 181) could fit `_intersectArrayArray`,
  which is cold and already gallops: weak (section 17.5 left that search as it is; note 2026-12-31: a merge was built for
  close sizes, section 30). The rest is negaFibonacci codes,
  graphics, CRC, MMIX instructions with no JS counterpart, and exercises 1-18.
- **StratifiedBitset and vEBTree: nothing to add.** Page 164 only introduces van Emde Boas and defers it to Chapter 8,
  which is not in this volume. Successor and predecessor already use the page 140 formulas plus `clz32`.
- **Array-container search: no lead.** The byte-parallel compares (pages 152-153) would hold two 16-bit keys per 32-bit
  word here, and 2 lanes never won robustly (section 16, S1). `_lbArr`: LEDGER #55 (`has`), #59 (add / delete).
- **The carry-save popcount stays the WEAK lead of section 19** (updated 2026-12-30: section 28). Nothing in the pages read changes it.

## 25. Knuth / van Emde Boas letters, 1977 (2026-12-14) -- history for vEBTree, no change

Source: "The correspondence between Donald E. Knuth and Peter van Emde Boas on priority deques during the spring of
1977", on van Emde Boas's own page: https://staff.fnwi.uva.nl/p.vanemdeboas/knuthnote.pdf (11 pages: a five-page
classroom note and two letters). Read by the maintainer's Learning session, from OCR text. Not reviewed, not ruled.

- **Worth citing.** Its cover page says it is the first document with the top-down recursive form in use today. Docs
  candidate: one line in ADR 0009 or the README's vEBTree section.
- **The same layout idea as ADR 0009.** Section D of the note replaces the pointers with flat arrays and computes
  where each child starts. It uses three parallel arrays (size, least, greatest) and bit words at the bottom level.
- **The same cure for double recursion, in another form.** Knuth keeps a set of size 1 out of the sub-structures, so
  an insert into an empty one takes O(1). The sketch in 14.1 does it by not storing min in its cluster.
- **Space.** Knuth works out 242,937 bytes for a universe of 2^20. vEBTree uses 131,604 bytes there (ADR 0009). The
  layouts differ: his nodes also store a size, and his leaves hold 32 keys.
- **No lead.** Nothing in it lowers the word reads per operation, so the comparison with StratifiedBitset does not
  move.
- The letters also say the first published versions used pointers because the machine model of the time did not allow
  the arithmetic needed to compute addresses.

## 26. Knuth TAOCP Vol. 3 intake (2026-12-14) -- no lead for this package

Source: Knuth, The Art of Computer Programming, Volume 3 (Sorting and Searching), 2nd edition, from a scan read through
OCR. Read: the parts of 5.2.3, 6.2.1, 6.2.3 and 6.4 that bear on our members, with some of their answers. Ideas only,
restated. Nothing was run on this package, not ruled. The leads for lite-logn are in its own RESEARCH.md, section 20.

- **The XFastTrie level tables: nothing to take.** They are bucketized cuckoo tables. The word "cuckoo" was not found
  in the OCR text of section 6.4. Deletion without tombstones (Algorithm R, pages 533-534) is for linear probing only;
  a cuckoo delete just clears the slot.
- **Shortened keys (6.4, exercise 13): WEAK.** A hash that can be inverted lets a table store only the part of the key
  that the bucket number does not give. A level-L tag would need about L - log2(B_L) bits, so 16-bit tags would fit
  more levels than the plain prefix does (today every level has 4-byte tags). By estimate it saves at most 2 of the 13
  bytes per slot, and it needs an invertible mix per level and a second tag array. No consumer asks for it.
- **`_lb16` and `_lbArr`: nothing new.** They use two-way tests and no equality test inside the loop, the idea the book
  credits to Bottenbruch (page 422, exercise 23). Exercise 24 is the Eytzinger layout, already ruled out for dynamic
  containers (section 17).
- **Interpolation search (pages 419-420): no.** The book expects little gain until a table holds more than about 65,536
  keys. An array container holds at most 4,096.
- **A citation for vEBTree.** Page 152 lists stratified trees (van Emde Boas, Kaas and Zijlstra, Math. Systems Theory
  10, 1977, 99-127) among priority queues, with O(log log M) operations for keys in [0, M).

## 27. RoaringSet `rank` / `select` (spike R2 S0-S2, 2026-12-30) -- live counts are a WALL; a cold build passes; arrays need nothing

Spike-first research, no shipped code changed. Input: `.handoff/research/roaring-r2/INTAKE-2026-11-07.md` (prior art, checked) and INTAKE-r2-2026-12-30.md
(kill rules, fixed before the runs; one exception, the in-word table's comparator, changed after the preliminary run: 27.2). Record: PROGRESS.md, probes and logs in the same folder. PROPOSAL: `.handoff/PROPOSAL-roaring-r2.md`. LEDGER #85.
Engine: v0.7.2 (9f1acf6, LogLogN.js c6af4dea) and copies of it with count-checked patches. rank(x) = keys < x; select(k) = the k-th key, 0-based.
Read counts, bytes and the writer proof are DETERMINISTIC. ns and ratios are REPORTED: one CPU (Apple M4 Pro), Node v26.8.2, V8 14.6.202.34, K = 11
interleaved rounds, 3 compilations per column, median [q1..q3], oracle before timing, A/A twin, must-fail SLOW, 0 B/op with a planted-box control,
TurboFan checked at start and end. Runs: S1 and S2 PRELIMINARY 2026-12-29 23:30Z / 23:35Z (load1 2.9 to 3.6), then the deciding lanes once in one `quiet-lock run --strict` hold, 23:41:11 to 23:42:36Z, host QUIET (load1 2.24 at the lock, 2.79 at the end). Ranges below cover both runs unless marked.

### 27.1 S0, the floor: worst typed-array reads of one uncached call

| shape | rank | select |
|---|---|---|
| one array chunk, <= 4,096 keys | 17 | 5 |
| one small chunk, 64 keys | 11 | 5 |
| one bitmap chunk | 2,051 | 2,052 |
| one runs chunk, 2,047 runs | 2,073 | 2,052 (probe); the engine reads 2,053 |
| 65,536 live SINGLE chunks, direct | 67,585 | 67,586 |
| 65,024 live SINGLE chunks, paged | 132,098 | 132,082 |

- An array chunk is already fast: the offset LUT of 0.7.0 is a rank prefix. A set in one chunk with at most 4,096 keys, written only by add / delete, stays SINGLE, small or array and needs no counts. `addRange` /
  `runOptimize` can turn it into runs, which rank by a linear sum. lite-pick's caps go up to ~2^16, so only its caps <= 4,096 are covered.
- Starting from the nearer end halves the bitmap and runs rows (1,029 to 1,053) and costs rank 2 reads more on the short ones.

### 27.2 S1, inside one chunk

- Live counts per 1,024 bits: rank 98 / select 100 reads (cold prefix: 37 / 44). `_bmpSet` 171 -> 200 B, `_bmpClear` 183 -> 212 B, no inlining decision
  changes. A bitmap add + delete pair reads 1.123 [1.120..1.132] / 1.136 [1.103..1.152] at 8,192 keys and 1.136 [1.125..1.144] / 1.105 [1.101..1.119] at 32,768 (preliminary / strict). The limit was 1.10: WALL.
- In absolute terms that is 1.4 to 1.8 ns per pair, against ~760 ns for a scanned bitmap rank (PRELIMINARY) and ~43 ns for a counted one. The rule is relative
  to a very short op; a caller that ranks bitmaps often would still win. No such caller exists today.
- Runs have no cheap live column: an inserted run shifts every later sample. A cold build has no such problem (60 / 46 reads on 2,047 runs).
- In-word select. As a kernel the 256 x 8 table with a BRANCHLESS byte find is the fastest from 2 bits up: 1.9 ns, against 3.3 ns for a table-free
  branchless descent over the SWAR partial counts (`swar`), 4.5 to 10.5 ns for the clear-lowest loop, 9.2 to 15.4 ns for popcount halving (CRoaring / Java) and
  5.7 to 6.5 ns for the table with a branchy byte find (PRELIMINARY). At 1 bit the loop is the fastest (1.3 ns).
- In a whole bitmap select it reads 0.984 to 1.008 x `swar` at four cards (strict; the reading rule asked for < 0.95), and halving reads 1.197 to 1.267.
  Disclosure: the original comparator was popcount halving, and against it the table passed both lines (whole select 0.760 to 0.814,
  PRELIMINARY). After that run and before the strict one the comparator became `swar`, the best table-free kernel at 2 bits and up; against it the table fails.
  So 14.7's "the one LUT that pays is in-word select" holds for the kernel only.

### 27.3 S2, across chunks

| form | reads at 65,536 chunks (rank / select) | add / delete bytecode | pair, x base | inlining | verdict |
|---|---|---|---|---|---|
| base, uncached | 67,585 / 67,586 | 942 / 1,002 | 1 | | |
| cold prefix per 64 chunks + a flag | 68 / 79 | 947 / 1,007 | 0.97 to 1.03 | same | passes |
| the same + a dirty watermark | 68 / 79 | 958 / 1,018 | 0.97 to 1.04 | same | passes |
| live count pyramid (per 64 and 4,096 chunks) | 145 / 148 | 1,090 / 1,088 | 1.01 to 1.51, over 1.10 in 3 of 6 lanes | loses `_topSet` / `_topClear` | WALL |
| Fenwick over chunks | 18 / 18 | 1,090 / 1,088 | 1.15 to 2.13, over 1.10 in 6 of 6 | loses `_topSet` / `_topClear` | WALL |

- A cold build is not free. add(a) + delete(b) leaves `size` as it was, so no existing field shows staleness; failing closed needs one store in add and one in
  delete. Measured here for the first time: 5 B each, no inlining change, timing inside or next to the A/A band.
- A cold build reads every live chunk; an uncached query reads only up to its key. Break-even in worst-case reads (arithmetic from the counts): one
  bitmap, the 2nd query per build; 16 bitmaps at 2^20, the 17th (32,832 against 2,066 per query); 65,536 SINGLE at 2^32, the 4th (262,144 against
  67,585). A uniform query reads about half the worst case, so expect about twice these. With a write between every two queries a cold build loses.
- Space of the cold form: 128 B per large slab + 4 B per 64 chunks (36,992 B at default pools, U = 2^32). A prefix per chunk would be 262,144 B.

### 27.4 The writer proof, and three traps

- Every update site was removed alone; the check caught all of them: pyramid 16 / 16, Fenwick 16 / 16, bitmap counts 5 / 5, flag 5 / 5, watermark 5 / 5.
- Trap: at first the runOptimize mark could be removed without a red, in both cold forms (in a second version of the fuzz the clear mark too; that log
  was not kept). A stale mark is sticky, so only the FIRST write after a build can
  expose a missing one, and random ops almost never put a convertible chunk there. The fix is a matrix: 10 chunk shapes x 8 writers, each as the
  first write after a build.
- Trap: with the addRange mark missing, `select` does not answer wrong, it never returns. A shipped select needs a bounded walk besides the mark.
- Trap: a SLOW control of a fixed 80 ns cannot fail an op of 1,100 ns. 6 lanes of the first S1 run read SLOW 1.039 to 1.095 and were
  VOID for that; one of them (mix at 8,192 keys) also failed A/A at 0.935. Size the control per lane.

### 27.5 Not measured

- A pyramid whose update is merged into the `_card` writes; the walk from the nearer end (reads only); buildRank() in ns; 256- and 512-bit blocks; uneven bitmaps in
  time (reads were counted on one); Linux, other Node versions.

## 28. Carry-save popcount, second look (2026-12-30) -- LEAD CS1: `rank` counts consecutive words; nothing timed in this package

Source: the maintainer's Learning session measured carry-save counting (Harley-Seal, Hacker's Delight section 5-1) for lite-o1 `BitSet` and lite-fastbit32
`FastBit1024` on 2026-12-30; the lite-fastbit32 orchestrator then read this package's loops for the same shape. No source file changed, no probe ran on
RoaringSet, and the lead is not ruled (only the `rank` kill rule of 28.4 is). Update 2026-12-31: the intersection half is built
(section 30); the `rank` half stays a lead. The text of this section is as of 2026-12-30. Code read: LogLogN.js e324f78b (ac82526). Scripts and logs (gitignored, sibling checkout):
`../LiteFastBit32/.handoff/evidence/carry-save/`. This updates section 19, which was written before `rank` existed and rated the idea WEAK.

### 28.1 What was measured elsewhere (REPORTED; one host, Apple M4 Pro, Node v26.8.2)

- **lite-o1 `BitSet.intersectionSize`** (every word visited, AND + SWAR count; 50% density; 2 runs, median of 15 rounds; host QUIET at the start, load1 2.28;
  `bitset.mjs`, `bs.txt`). Shipped / carry-save: 0.8 at 8 words (slower), 1.3 to 1.5 at 32, 1.5 to 1.6 at 64, 1.9 at 256 to 2,048, 2.0 at 8,192. The shipped loop
  takes 1,922 / 1,908 ns at 2,048 words, carry-save 1,029 / 1,028 ns.
- **lite-fastbit32 `FastBit1024.intersectionSize`** (2 runs, host PRELIMINARY, load1 2.49; `fb/ab.mjs`, `fb/ab.txt`). A walk over the non-empty words, with a
  `(a & b) === -1` test on the two word summaries in front that sends the call to a carry-save body when all 32 words are non-empty in both: 49.9 / 50.2 -> 26.9 / 27.1 ns there (half the bits set), but 0.4 ns
  slower at 16 words. Not adopted there (its pre-fixed second limit failed).

### 28.2 Where RoaringSet has the shape (from reading the code)

| site | loop | fit |
|---|---|---|
| `_rankIn`, bitmap | words 0 .. (lo >>> 5) - 1, up to 2,047 CONSECUTIVE words, one `popcnt32` call each, empty or not | direct: no condition on the content |
| `_rangeScanN`, bitmap | words a >>> 5 .. b >>> 5, consecutive, masks on the two edge words only | direct for the middle words |
| `runOptimize`, bitmap run count | all 2,048 words, consecutive, one `popcnt32` of `v & ~((v << 1) \| (prev >>> 31))` each | direct: fixed length, but each word needs the one before it |
| `_rangeScanR`, bitmap | the same run-start count over all 2,048 words, with the span OR-ed in | direct, same note |
| `_intersectBitmapBitmap` | per summary word, a walk over the words non-empty in both (built 2026-12-31: section 30) | directly only where `(sumA & sumB) === -1`: that group is 32 consecutive words |
| `_intersectRunBitmap` | summary-driven middle words of a run | directly only where the run covers the whole group and its `sumB` word is -1; runs are often short |
| `_selBmp` | consecutive, but it must stop inside the word that holds the j-th bit | not direct: needs a count per group, then a scan of the last group |

- Section 19 said carry-save groups need consecutive words. They do not: any 8 words can be added. Feeding only the non-empty words is not measured.
  Section 19 also called the set-op sizes the only bulk counts; the two run-start counts existed then too.
- How often a summary word is full in both sets (arithmetic, not a run: independent random bits at density d, `(1 - (1 - d)^32)^64`): 0 to three decimals at
  6.25% (where add creates a bitmap; deletes can thin one to 2,048 keys, 3.1%, also 0), 0.11 at 10%, 0.47 at 13%, 0.70 at 15%, 0.95 at 20%, 0.99 at 25%. Clustered keys will differ.
- The test costs one compare per summary word (up to 64 per container pair), not one per call as in FastBit1024. Its cost at 6% is not measured.

### 28.3 What to expect, and what limits it

- `rank`: section 27.2 reads about 760 ns for a scanned bitmap rank (PRELIMINARY). The nearest measured loop counts
  one `Uint32Array` (`mine.mjs`, "whole ranges"; `run1.txt`, `run2.txt`; 2 runs, median of 13 rounds, random bits, host PRELIMINARY, load1 5.53 / 5.25):
  plain / carry-save 1.0 to 1.1 at 8 words, 1.4 to 1.5 at 32, 1.8 to 1.9 at 256, 1.7 at 2,048. So about 1.7x to 1.9x on long prefixes is EXPECTED, not
  measured here. Whether short prefixes need the plain loop is open: at 8 words BitSet lost (0.8) and this loop did not.
- It keeps no state, so it needs no store in `add` / `delete` and avoids the WALL of section 27. It does not replace a count: a counted bitmap rank reads
  about 43 ns (27.2). It does not touch the walk over live chunks, which is most of the reads at many chunks (27.1).
- It combines with starting from the nearer end (27.1), also untimed (27.5). Measure both, alone and together.
- All these sites are marked Cold, and no caller that ranks bitmaps often is known (27.2).
- Traps: read the slab through `_lI32`; `| 0` after a `Uint32Array` load is not enough (in unoptimized code the load of a
  word >= 2^31 boxes first: section 24, LEDGER #83); `popcnt32` as shipped leaves int32 for words with bit 31 set and bit 30
  clear, which deopts Maglev code on Node 24 (lite-fastbit32 LEDGER A12), so count deopts there too; the test oracle must reach the full-group path often (in the
  FastBit1024 run about 32 of 1,500 pairs did, expected, not counted).

### 28.4 Kill rules for a probe (fix them before the run)

- `intersectionSize`: the rule of section 19 stands. >= 1.10x at 50% density, no loss beyond the A/A band at 6% density.
- `rank` (RULED 2026-12-30, maintainer; the rule only, no probe is approved): >= 1.10x at 256, 1,024 and 2,047 words, no loss beyond the A/A band at 0, 1, 8, 16 and 32 words, 0 B/op with a planted-box control, and
  no changed inlining decision or bytecode in `add` / `delete` / `has`.
- NOT tested anywhere: x64, other Node versions, B/op and inlining of the carry-save body.

## 29. RoaringSet `forEach`, three forms (2026-12-30) -- the checked scan BUILT

Question: can `forEach` beat the `min()` / `successor()` loop, which searches the container again at
every key, and stay correct when the callback writes? Harnesses and logs:
`.handoff/research/roaring-foreach/`. Ruling and full text: `.handoff/PROPOSAL-roaring-foreach.md`.

### 29.1 Forms

- `succ`: the successor loop inside the class. 49 B of bytecode.
- `raw`: one scan per container kind, blind to what the callback writes. 67 + 477 B.
- `live`: the same scan, which after every callback checks that the container is still this chunk's
  and, for arrays and runs, that the key just visited is still in place, else restarts at key + 1.
  A bitmap reads its word again instead. 95 + 1,042 B.

### 29.2 Proof (DETERMINISTIC)

- 6,000 seeded scenarios (adds, deletes, ranges, clears, optimizes near the current key), visits
  compared with the successor loop on a twin set. `raw` was wrong in 5,492, with keys that were not
  in the set. `live`: 0 differences in 554,454 visits, plus directed cases for a metadata page and a
  slot that move to another chunk.
- `live` has 19 checks; with any one removed the proof fails (19 of 19). Four survived the first
  run, all the row check on a paged set; directed page cases were added.

### 29.3 Time (REPORTED)

Ratio to the caller's own loop, lower is faster. Apple M4 Pro, Node v26.8.2, K = 11, 3 compilations
per column, two runs on 2026-12-30: run 1 QUIET (19:16Z, load1 2.62 -> 3.89), run 2 PRELIMINARY
(19:22Z, load1 7.27 -> 2.08). "6 callbacks": V8 cannot inline any of them. The callback is one
addition.

| keys in | `live`, 1 callback | `live`, 6 callbacks | `succ`, 6 callbacks |
|---|---|---|---|
| one-key chunks (run 2) | 0.75 | 1.19 | 1.18 |
| small arrays | 0.09 | 0.35 to 0.36 | 1.06 to 1.10 |
| arrays (run 1) | 0.09 | 0.36 | 1.34 |
| bitmap, 1 key in 8 | 0.26 to 0.27 | 1.00 to 1.03 | 1.44 |
| bitmap, 1 key in 2 | 0.24 | 1.03 to 1.04 | 1.43 to 1.47 |
| runs | 0.14 | 0.58 | 1.17 to 1.20 |
| full chunk | 0.25 | 1.04 to 1.07 | 1.96 to 1.97 |
| all kinds mixed | 0.20 to 0.21 | 0.73 to 0.74 | 1.35 |
| mixed, paged | 0.26 to 0.27 | 0.75 to 0.76 | 1.31 to 1.34 |
| mixed, keys >= 2^31 | 0.13 | 0.52 to 0.53 | 1.14 to 1.18 |

- With six callbacks `live` is no faster than the caller's loop on bitmaps, a full chunk and one-key
  chunks (1.00 to 1.19 x). The kill rule (under 0.90 in at least half of the lanes with six
  callbacks, q3 < 1) passed: 6 of 10 in run 1 (3 of 7 by single kind), 5 of 9 valid lanes in run 2.

### 29.4 Limits

- Run 2 voided both array lanes (AA twin 0.795 and 1.054): the array rows are run 1 only (its
  one-callback AA read 1.0495, limit 1.05).
- The direct exit for one-key chunks came after run 1, so that row is run 2 only.
- In the fuzz a scenario writes in its first 401 callbacks only and is compared for at most 3,000
  visits; 325 scenarios write nothing. Timed callbacks never write: the cost of a restart is not
  measured.
- Not probed: a pointer-compressed engine.

### 29.5 Built

The `live` form is in the engine (unreleased, for 0.8.0): `forEach` 95 B, `_eachIn` 1,042 B (the
measured method text), plus `throwRFn` 31 B. The 163 existing functions keep their bytecode (V8
14.6). Tests: `test/RoaringForEach*.test.js`. Refused form: LEDGER #87.

## 30. Three counting set-op loops (2026-12-31) -- BUILT

Question: can the loops behind `intersectionSize` do less work per key in plain JS, with the same answers and no new field? The
ideas are scalar loops of CRoaring / jsroaring, rewritten here, plus the carry-save lead of section 28. Probe folder:
`.handoff/research/lemire-setops/`; build evidence: `.handoff/evidence/isx/`.

### 30.1 What was built

| pair | loop | bytecode, B (V8 14.6, `c2-hold.log`) |
|---|---|---|
| array x bitmap | adds the probed bit, no branch per key; `intersects` keeps the old loop | `_intersectArrayBitmap` 85 -> 140 |
| bitmap x bitmap | a 32-word group whose words are non-empty in both (summary words -1) is counted by `csAnd32`, a carry-save adder | `_intersectBitmapBitmap` 179 -> 237; `csAnd32` 470 (new) |
| array x array | longer side < 8 x the shorter: `_mergeArrayArray`, no branch on the key order in the per-key step, skips 4 keys at a time; else the gallop as before | `_intersectArrayArray` 302 -> 349; `_mergeArrayArray` 247 (new) |

`intersects` keeps its early exit and its old paths. `unionSize`, `differenceSize` and `symmetricDifferenceSize` use the same
pass through `intersectionSize`.

### 30.2 Tried and dropped

- The merge as a block inside `_intersectArrayArray`, used when the longer side was < 16 x the shorter. It lost on pairs that
  stayed on the gallop path or ran near the cut (size ratios 12x to 23x). Logs: `ls1-run4.log`, `ls1-run5.log`.
- The same merge in its own method, still cut at 16x: still lost at 23x (1.093, `ls1-run6p.log`). So the block's place in the gallop's
  function is not the cause; the cause is NOT known.
- The cut at 8x with the merge in its own method is the form built. It was chosen on a plain run (`ls1-run6p.log`, not `--strict`)
  that showed no loss on arrays (highest 1.011); the longer strict run of 30.4 does show small ones.
- A merge used only when the shorter side has >= 128 keys and the longer is < 8 x it lost at 128 and 256 keys in run 2
  (`ls1-run2.log`). Two other forms, a merge without the 4-key skip and a plain three-way merge, lost on skewed sizes and
  on blocks (`ls1-run3b.log`). Runs 1 and 2 repeated 64 pairs and misled: on fresh pairs (run 3b) the 4-key-skip merge wins at
  every equal size from 30 keys up (0.56 to 0.67) and loses only at 23x (1.091). Possible reason, not tested: the branch predictor learned the repeated pairs.

### 30.3 Proof (DETERMINISTIC)

Golden replay of 2,000 seeded pairs plus 1,200 array x array pairs, written by the engine before the change:
0 differences (`c2-golden-ALL.log`). Bytecode
parity: only the functions of 30.1 differ (`c2-hold.log`; `rank` and `select` changed after that, `d1-hold.log`). Gates: `test/RoaringSetOpsKernels.test.js`,
`test/RoaringSetOpsAlloc.test.js` (0 B in TurboFan code), and the torture set-op lanes.

### 30.4 Time (REPORTED), cost and limits

One `--strict` run of the final loops (LogLogN.js 51c2ef83; only comments and the version changed after it) against c6c2b287: 2026-12-31, Node v26.8.2, Apple M4 Pro, host QUIET,
load1 1.94 -> 1.57, 13 rounds, seed 606, 0 wrong counts (`final-timing--strict.log`, `run-606.json`). Numbers are time per chunk
pair, new / old; two more copies of the old engine give the noise band of a lane. One lane (3,500 x 60,000) was too noisy and is
left out.

| pair | new / old |
|---|---|
| array x array, equal sizes 6 / 30 / 65 / 130 / 250 / 500 / 1,000 / 3,500 | 0.913 / 0.613 / 0.579 / 0.554 / 0.540 / 0.525 / 0.530 / 0.511 |
| array x array, 3,000 keys in blocks of 16 | 0.580 |
| array x array, merge near the cut: 3,500 x 1,000 / 3,500 x 450 (7.8x) / 60 x 8 (7.5x) | 0.793 / 0.893 / 0.978 |
| array x array, gallop: 3,500 x 430 (8.1x) / x 400 (8.75x) / x 280 (12.5x) / x 235 (15x) / x 195 (18x) / x 150 (23x) | 0.904 / 1.029 / 1.021 / 1.056 / 1.082 / 1.035 |
| array x array, gallop, small sides: 60 x 5 / 60 x 7 (8.6x) / 200 x 20 / 1,000 x 65 | 1.004 / 0.985 / 0.966 / 1.017 |
| array x bitmap: 20 x 20,000 / 300 x 20,000 / 3,500 x 7,000 / 3,500 x 33,000 | 0.856 / 0.811 / 0.561 / 0.190 |
| bitmap x bitmap: 4,400 / 5,000 / 8,500 / 15,000 / 33,000 keys each | 1.035 / 1.021 / 0.851 / 0.539 / 0.501 |
| bitmap x bitmap: 60,000 x 5,000 / 33,000 keys in blocks of 256 | 0.962 / 1.050 |

- Known cost 1: 3,500 keys against 150 to 400 keep the galloping loop and got 2% to 8% slower (8% at 18x). The gallop's
  text is unchanged; the cause is NOT known.
- Known cost 2: two bitmaps with chunks of about 5,000 keys: 1.021 here, 1.043 to 1.120 in the earlier runs of 2026-12-31. Few or no
  summary words are full there. Blocks of 256 keys: 1.050.
- The maintainer accepted a cost of this size for the bitmap and the array loop before this run (2026-12-31).
- Not tested: x64, Node 24.
