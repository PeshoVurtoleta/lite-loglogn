# @zakkster/lite-loglogn

> Zero-GC, sub-logarithmic bounded-integer predecessor / successor structures that PROVE their bound. Five members ship. StratifiedBitset (0.2.0): an array-embedded 32-ary bit pyramid, O(log_32 U) successor / predecessor, O(U/w) space. XFastTrie (0.3.0): O(log log U) successor / predecessor over pointer-free cuckoo LevelTables, with honest O(w) updates and O(n*w) space at a fixed capacity. YFastTrie (0.4.0): the same O(log log U) queries in O(n) space, over an x-fast trie of O(n/w) representatives and bounded sorted buckets. vEBTree (0.5.0): a flattened van Emde Boas tree in one `Uint32Array`, worst-case O(log log U) for every operation and O(1) `min` / `max`, in O(U) space. RoaringSet (0.6.0): a compressed ordered set over a fixed universe up to 2^32 (Roaring-style containers in fixed, preallocated pools; an optional paged chunk table), strict successor / predecessor and counting set ops. 0 B/op on every hot method of all five members, in optimized code (keys below 2^30), and each bound gated by exact COUNTS.

[![npm version](https://img.shields.io/npm/v/@zakkster/lite-loglogn.svg?style=for-the-badge&color=latest)](https://www.npmjs.com/package/@zakkster/lite-loglogn)
[![sponsor](https://img.shields.io/badge/sponsor-PeshoVurtoleta-ea4aaa.svg?logo=github)](https://github.com/sponsors/PeshoVurtoleta)
![Zero-GC](https://img.shields.io/badge/Zero--GC-Engine-00C853?style=for-the-badge&logo=leaf&logoColor=white)
[![npm bundle size](https://img.shields.io/bundlephobia/minzip/@zakkster/lite-loglogn?style=for-the-badge)](https://bundlephobia.com/result?p=@zakkster/lite-loglogn)
[![npm downloads](https://img.shields.io/npm/dm/@zakkster/lite-loglogn?style=for-the-badge&color=blue)](https://www.npmjs.com/package/@zakkster/lite-loglogn)
[![npm total downloads](https://img.shields.io/npm/dt/@zakkster/lite-loglogn?style=for-the-badge&color=blue)](https://www.npmjs.com/package/@zakkster/lite-loglogn)
![Tree-Shakeable](https://img.shields.io/badge/tree--shakeable-yes-brightgreen)
![TypeScript](https://img.shields.io/badge/TypeScript-Types-informational)
![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)
[![license](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](./LICENSE)

## The bounded-integer successor structure the ecosystem was missing

Almost no JavaScript data-structure library ships the evidence that its Big-O claim survives contact with a real engine. `lite-loglogn` is a curated family of sub-logarithmic bounded-integer predecessor / successor structures; StratifiedBitset, XFastTrie, YFastTrie, vEBTree and RoaringSet are each zero-GC. The first member, `StratifiedBitset` (0.2.0), is an integer set over a fixed universe `[0, U)` (U up to 2^32) whose `successor` / `predecessor` read at most `2 * levels - 1` words, with `levels = max(1, ceil(log2(U) / 5))` (at most 7).

```bash
npm install @zakkster/lite-loglogn
```

```js
import { StratifiedBitset } from '@zakkster/lite-loglogn';

const set = new StratifiedBitset(1 << 20);   // universe [0, 2^20)
set.add(5).add(70).add(70).add(1000000);     // add is idempotent and chainable
console.log(set.size, set.levels);           // -> 3 4
console.log(set.has(70), set.has(71));       // -> true false
console.log(set.successor(5), set.successor(70), set.successor(1000000));
                                             // -> 70 1000000 undefined
console.log(set.predecessor(70), set.predecessor(5));  // -> 5 undefined
console.log(set.min(), set.max());           // -> 5 1000000
console.log(set.delete(70), set.delete(70)); // -> true false

const keys = [];
for (let k = set.min(); k !== undefined; k = set.successor(k)) keys.push(k);
console.log(keys.join(','));                 // -> 5,1000000

try { set.add(1 << 20); } catch (e) {        // a bad key never touches a word
  console.log(e instanceof RangeError, e.message);
}                                            // -> true [lite-loglogn] key must be an integer in [0, 1048576); got 1048576
console.log(set.has(-1), set.successor(NaN)); // -> false undefined
```

The second member, `XFastTrie` (0.3.0), is the strict O(log log U) query: a fixed-capacity x-fast trie, fast to query and slow to update, big in space (caveats below, stated up front).

```js
import { XFastTrie } from '@zakkster/lite-loglogn';

const t = new XFastTrie(2 ** 32, 4);         // universe [0, 2^32), at most 4 keys at once
t.add(5).add(70).add(70).add(4000000000);    // add is idempotent and chainable
console.log(t.size, t.bits, t.capacity);     // -> 3 32 4
console.log(t.successor(5), t.successor(70), t.successor(4000000000));
                                             // -> 70 4000000000 undefined
console.log(t.predecessor(70), t.predecessor(5));  // -> 5 undefined
console.log(t.min(), t.max());               // -> 5 4000000000
console.log(t.delete(70), t.delete(70));     // -> true false

t.add(1).add(2);                             // size is 4 = capacity: full
try { t.add(3); } catch (e) {                // a NEW key at capacity throws, nothing is written
  console.log(e instanceof RangeError, t.size);
}                                            // -> true 4
console.log(t.has(-1), t.successor(NaN));    // -> false undefined
```

The third member, `YFastTrie` (0.4.0), keeps the O(log log U) query and fixes the space: O(n) instead of O(n*w), with updates that cost O(log log U) probes plus at most 2w - 1 contiguous word moves (a bucket split / merge / borrow is amortized; caveats below, stated up front). The optional third argument is a uint32 seed that only moves the inner trie's hash layout (omitted or 0 = the defaults, never random).

```js
import { YFastTrie } from '@zakkster/lite-loglogn';

const y = new YFastTrie(2 ** 32, 1000);      // universe [0, 2^32), at most 1000 keys at once
y.add(5).add(70).add(70).add(4000000000);    // add is idempotent and chainable
console.log(y.size, y.bits, y.capacity);     // -> 3 32 1000
console.log(y.successor(5), y.successor(70), y.successor(4000000000));
                                             // -> 70 4000000000 undefined
console.log(y.predecessor(70), y.predecessor(5));  // -> 5 undefined
console.log(y.min(), y.max());               // -> 5 4000000000
console.log(y.delete(70), y.delete(70));     // -> true false

try { new YFastTrie(2 ** 32, 4, -1); } catch (e) {   // a bad seed fails closed
  console.log(e instanceof RangeError, e.message);
}                                            // -> true [lite-loglogn] YFastTrie seed must be a uint32 integer in [0, 2^32-1]; got -1
console.log(y.has(-1), y.successor(NaN));    // -> false undefined
```

The fourth member, `vEBTree` (0.5.0), is the worst-case O(log log U) structure: no hashing, no reseed, no amortized step, at the price of O(U) space (the whole universe is allocated up front; for a sparse large universe use `YFastTrie`). It takes only the universe (the `// ->` outputs below are from a real run).

```js
import { vEBTree } from '@zakkster/lite-loglogn';

const v = new vEBTree(2 ** 16);              // universe [0, 2^16): one Uint32Array, allocated up front
v.add(5).add(70).add(70).add(65535);         // add is idempotent and chainable
console.log(v.size, v.bits, v.byteLength);   // -> 3 16 8232
console.log(v.successor(5), v.successor(70), v.successor(65535));
                                             // -> 70 65535 undefined
console.log(v.predecessor(70), v.predecessor(5));  // -> 5 undefined
console.log(v.min(), v.max());               // -> 5 65535
console.log(v.delete(70), v.delete(70));     // -> true false

const keys = [];
for (let k = v.min(); k !== undefined; k = v.successor(k)) keys.push(k);
console.log(keys.join(','));                 // -> 5,65535

try { v.add(2 ** 16); } catch (e) {          // a bad key never touches a word
  console.log(e instanceof RangeError, e.message);
}                                            // -> true [lite-loglogn] key must be an integer in [0, 65536); got 65536
try { new vEBTree(1); } catch (e) {          // the universe is checked first
  console.log(e instanceof RangeError, e.message);
}                                            // -> true [lite-loglogn] vEBTree universe must be an integer in [2, 2^32]; got 1
console.log(v.has(-1), v.successor(NaN));    // -> false undefined
```

The fifth member, `RoaringSet` (0.6.0), is the compressed one: a fixed universe up to 2^32, held as 65,536-key chunks in the container kind that fits its keys, in pools that are preallocated once and never grow (so a pool can run out: that is a `RangeError` before any write, never a resize). Memory is set by the constructor arguments, not by the universe alone (the `// ->` outputs below are from a real run).

```js
import { RoaringSet } from '@zakkster/lite-loglogn';

const r = new RoaringSet(2 ** 32);           // universe [0, 2^32); default pools, direct chunk table
r.add(5).add(70).add(70).add(4000000000);    // add is idempotent and chainable
console.log(r.size, r.universe, r.paged);    // -> 3 4294967296 false
console.log(r.successor(5), r.successor(70), r.successor(4000000000));
                                             // -> 70 4000000000 undefined
console.log(r.predecessor(70), r.predecessor(5));  // -> 5 undefined
console.log(r.min(), r.max());               // -> 5 4000000000
console.log(r.delete(70), r.delete(70));     // -> true false

r.addRange(65536, 131072);                   // one whole chunk, held as FULL (0 B)
console.log(r.size, r.dump().chunks.map((c) => c.chunk + ':' + c.kind + ':' + c.count).join(' '));
                                             // -> 65538 0:single:1 1:full:65536 61035:single:1
const o = new RoaringSet(2 ** 32);
o.addRange(100000, 100010);                  // counting set ops, nothing is materialized
console.log(r.intersectionSize(o), r.unionSize(o), r.differenceSize(o), r.symmetricDifferenceSize(o), r.intersects(o));
                                             // -> 10 65538 65528 65528 true

try { r.add(2 ** 32); } catch (e) {          // a bad key never touches a word
  console.log(e instanceof RangeError, e.message);
}                                            // -> true [lite-loglogn] key must be an integer in [0, 4294967296); got 4294967296
try { new RoaringSet(0); } catch (e) {       // the universe is REQUIRED, in [1, 2^32]
  console.log(e instanceof RangeError, e.message);
}                                            // -> true [lite-loglogn] RoaringSet universe must be an integer in [1, 2^32]; got 0
console.log(r.has(-1), r.successor(NaN));    // -> false undefined
```

The family name ties it to the sibling series: [`@zakkster/lite-o1`](https://www.npmjs.com/package/@zakkster/lite-o1) is the constant, [`@zakkster/lite-logn`](https://www.npmjs.com/package/@zakkster/lite-logn) is the logarithm in `n`, and lite-loglogn is the double logarithm in `U`: the FAMILY bound is O(log log U). StratifiedBitset itself is O(log_32 U), not O(log log U); XFastTrie is the first strict O(log log U) member (queries only: its updates are O(w)); YFastTrie (0.4.0) keeps the O(log log U) query at O(n) space (updates are O(log log U) probes plus at most 2w - 1 word moves, restructuring amortized); vEBTree (0.5.0) is the worst-case member: O(log log U) for every operation, O(U) space; RoaringSet (0.6.0) is the compressed member: its queries are bounded by exact typed-array read counts (RoaringCount) rather than by an O(log log U) claim, and its space is set by the pools you declare.

---

## Table of contents

- [Why this exists](#why-this-exists)
- [What you get](#what-you-get)
- [Deep dive: the bit pyramid](#deep-dive-the-bit-pyramid)
- [Deep dive: the XFastTrie](#deep-dive-the-xfasttrie)
- [Deep dive: the YFastTrie](#deep-dive-the-yfasttrie)
- [Deep dive: the vEBTree](#deep-dive-the-vebtree)
- [Deep dive: the RoaringSet](#deep-dive-the-roaringset)
- [API reference](#api-reference)
  - [Getters](#getters)
  - [Constants](#constants)
  - [XFastTrie](#xfasttrie)
  - [YFastTrie](#yfasttrie)
  - [vEBTree](#vebtree)
  - [RoaringSet](#roaringset)
- [The roster](#the-roster)
- [Composability](#composability)
- [Zero-GC design notes](#zero-gc-design-notes)
- [Measured (reported)](#measured-reported)
- [Design decisions worth knowing](#design-decisions-worth-knowing)
- [Testing](#testing)
- [What this is not](#what-this-is-not)
- [Ecosystem](#ecosystem)
- [License](#license)

---

## Why this exists

A working programmer with millions of bounded integers -- timestamps, IDs, ports, quantized coordinates -- who needs "the next key above X" reaches for a sorted array (O(log n) binary search, O(n) insert) or a balanced BST (O(log n) everything, and a `new Node` per insert). Both pay the logarithm of the ELEMENT COUNT. When keys live in a bounded universe the problem has a sharper bound in the universe size `U`, not in `n`.

The honesty rules of this family:

- **The bound is in U, not n.** It is never "log log U beats log n" without "on a w-bit universe". Conflating log log U with log log n is the dishonesty this family refuses.
- **The BOUND is proven by COUNTS.** StratifiedBitset's cost is the exact number of `_bits` word reads / writes per op, gated deterministically in `npm test`. Timing is evidence on one host, labelled by tier below.
- **SPACE is a co-headline.** StratifiedBitset is O(U/w) (U = 2^32 is about 554 MB); XFastTrie is O(n*w), preallocated at its capacity (worst case 4,563,403,308 B at U = 2^32, capacity 2^24); YFastTrie is O(n), preallocated at its capacity too (formula in its deep dive); vEBTree is O(U), the whole universe allocated up front (8,232 B at U = 2^16, 539,500,592 B at U = 2^32; table in its deep dive); RoaringSet is fixed by its constructor arguments (pools never grow; the `byteLength` table is in its API reference). Stated with the same prominence as time.

## What you get

- **Zero runtime dependencies.** ESM only, ASCII-only source, one PascalCase main file (`LogLogN.js`), `sideEffects: false` (gated: lite-utils `import-audit` reads `VERDICT CLEAN`, `test/ImportAudit.test.js`). The shipped surface is exactly `StratifiedBitset`, `XFastTrie`, `YFastTrie`, `vEBTree`, `RoaringSet` and `VERSION`.
- **0 B/op on every hot method, in optimized code,** of all five members (StratifiedBitset, XFastTrie, YFastTrie, vEBTree and RoaringSet), including XFastTrie's cuckoo kicks and in-place reseeds, YFastTrie's bucket splits and merges, vEBTree's delete max refresh and RoaringSet's container conversions (DETERMINISTIC, gated by `npm run torture` for all five members, and by `npm run test:perf` for the first four: RoaringSet has no `test/perf` file; keys below 2^30, see the boxing note).
- **An exact, gated cost model** (word reads per op for StratifiedBitset, level-table touches per op for XFastTrie, touches plus bucket reads and word moves per op for YFastTrie, typed-array reads, writes and moves per op for RoaringSet, below) instead of a fitted line.
- **Strict ordered queries.** `successor(x)` is the smallest key > x, `predecessor(x)` the largest key < x; absent is `undefined`, never `-1` and never `null`.
- **Fail closed.** A bad key (not a number, non-integer, NaN, negative, >= U, null, string, Symbol, BigInt, boxed Number) touches no word: `has` / `delete` return `false`, `successor` / `predecessor` return `undefined`, `add` throws a `RangeError`. `-0` aliases key 0. All five members. RoaringSet's `add` and `addRange` (and, only for RoaringSet, `delete` of a PRESENT key) can also throw a `RangeError` on pool exhaustion, with the set unchanged: `[lite-loglogn] RoaringSet small/large container pool exhausted (capacity N); increase pool capacity at construction`.
- **Tree-shakeable named exports.**

## Deep dive: the bit pyramid

<details>
<summary>Levels, the level-0 peel, and the cost model</summary>

One flat `Uint32Array` holds the whole structure. Level 0 is the key bitmap (bit `x` set means key `x` is present). Level `L+1` has one bit per word of level `L`, set while that word is non-zero, so each level is 32x smaller than the one below. The number of levels is `Lc = max(1, ceil(log2(U) / 5))`: 4 at U = 2^16 and 2^20, 5 at 2^24, 6 at 2^28, 7 at 2^32.

`successor` climbs from level 0 until some word has a set bit above the position, then descends along the lowest set bit with `Math.clz32` word operations. `min` / `max` descend from the top.

**The level-0 peel.** `successor` / `predecessor` first test the level-0 word that holds `x+1` / `x-1` and return from it without touching level 1. No new field, same memory layout, same or lower exact counts than the previous body (gated against `test/vectors/tier-b1a.json`, DETERMINISTIC). On Node 26.8.2 / V8 14.6.202.34 the peel grows the bytecode: successor 264 -> 355 B, predecessor 232 -> 310 B (the peel's own delta; the later `| 0` reads made predecessor 313 B and max 121 -> 127 B; the box-free key guard, ADR 0011, then made successor 375 B and predecessor 323 B), and every hot body stays within 460 B (`--max-inlined-bytecode-size`), gated by `test/TierParity.test.js` (DETERMINISTIC for that V8).

**Cost model (DETERMINISTIC).** Exact `_bits` word reads (R) and writes (Wr), counted by a counting Proxy over the shipped instance's `_bits` in `test/Count.test.js`:

| Op | Reads / writes |
| --- | --- |
| `has(x)` | R = 1 |
| `add(x)` / `delete(x)`, key changes | R = Wr <= Lc (1 + the levels whose word changed emptiness) |
| `add(x)` / `delete(x)`, no change | R = 1, Wr = 0 |
| `successor(x)` / `predecessor(x)` | R <= 2 * Lc - 1 |
| `min()` / `max()` | R = Lc (R = 1 when empty) |

StratifiedBitset space is `byteLength = 4 x (total words of all levels)`. Pinned in `test/Space.test.js`:

| U | levels | byteLength |
| --- | --- | --- |
| 1 | 1 | 4 |
| 32 | 1 | 4 |
| 33 | 2 | 12 |
| 1,025 | 3 | 144 |
| 32,768 | 3 | 4,228 |
| 65,536 | 4 | 8,460 |
| 1,048,576 | 4 | 135,300 |
| 16,777,216 | 5 | 2,164,804 |
| 268,435,456 | 6 | 34,636,836 (formula only, never constructed in tests) |
| 4,294,967,296 | 7 | 554,189,332 (formula only; about 554 MB) |

</details>

## Deep dive: the XFastTrie

<details>
<summary>Layout, the cost model, and the three caveats</summary>

An x-fast trie keeps, for every prefix length L = 1..w (w = ceil(log2 U); level w holds the keys themselves), a hash table of the prefixes present, and the keys in a sorted doubly linked thread. A query binary-searches the w prefix lengths for the longest prefix of x that is present (about log2(w) table probes), then takes one hop along the thread. Each level table is an in-file bucketized cuckoo table (2 tables x B buckets x 4 slots, an occupancy byte, no tombstones, load <= 0.90, in-place reseed of up to 32 tries; design parity with `@zakkster/lite-o1` CuckooMap, no import; ADR 0007). Everything is preallocated in the constructor at a FIXED capacity.

**Cost model (DETERMINISTIC).** Cost is counted in level-table TOUCHES (1 touch = 1 probe = 4 descriptor reads and at most 8 occupancy reads), through a counting Proxy over every column of the shipped instance (`test/XftCount.test.js`). T = the binary-search steps over the w prefix lengths, T = log2(w) exactly for w = 2^j; m = the shorter common prefix length of x with its two thread neighbours (the update walk stops early at m):

| Op | Touches |
| --- | --- |
| `has(x)` | 1 |
| `successor(x)` / `predecessor(x)` | 1 (x present), 1 + T (x absent) |
| `min()` / `max()` | 0 (thread reads only) |
| `add(x)`, new key | 1 + T + (w - m) |
| `add(x)`, present or full | 1 |
| `delete(x)`, key present | w - m |
| `delete(x)`, key absent | 1 |
| any op, bad key | 0 |

Rows are exact when no kick or reseed fires (add only; kicks, reseeds and tries are counted in the instance and REPORTED). Gated values (DETERMINISTIC, `test/XftCount.test.js`, computed independently of the implementation): an ABSENT successor at w = 2, 4, 8, 16, 32 costs 2, 3, 4, 5, 6 touches (R^2 against log2(w) = 1.0000, against w = 0.8710); an add into an EMPTY trie (m = 0) costs 4, 7, 12, 21, 38 touches (it is linear in w: R^2 against w = 0.9983, against log2(w) = 0.8975).

**The three caveats, stated plainly.**

1. **FAST QUERY.** `successor` / `predecessor` of an absent key = 1 + T touches, T = log2(w): 6 touches at w = 32. This is the only strict O(log log U) bound in the package.
2. **O(w) UPDATE.** A new key writes up to w level tables: `add` = 1 + T + (w - m) touches, `delete` = w - m. Updates are O(w), not O(log log U), and an `add` is expected-O(w) (a cuckoo stall reseeds one level, up to 32 passes of O(capacity) each).
3. **O(n*w) SPACE, FIXED capacity.** Memory is preallocated from the capacity C you pass, not from the keys present:

   `byteLength = 13 TS + 12 (C + 1) + 16 (w + 1) + 16`, TS = the total level-table slots (13 bytes per slot, 12 per leaf, 16 per level descriptor, 16 scratch).

   Pinned in `test/XFastTrieSpace.test.js` (DETERMINISTIC):

| U | capacity C | byteLength |
| --- | --- | --- |
| 2 | 1 | 176 |
| 65,536 | 1,024 | 225,580 |
| 65,536 | 4,096 | 688,428 |
| 1,048,576 | 16,384 | 3,604,844 |
| 1,048,576 | 262,144 | 30,409,068 |
| 4,294,967,296 | 1 | 3,896 |
| 4,294,967,296 | 65,536 | 31,457,836 |
| 4,294,967,296 | 16,777,216 (2^24) | 4,563,403,308 (formula only, never allocated in tests; about 4.6 GB) |

   Measured by `node test/space-table.mjs` (REPORTED: deterministic bytes from the formula, 2026-10-22, Node v26.8.2; its self-check constructs 14 cells and compares them to `byteLength`). XFT / SB = XFastTrie bytes over StratifiedBitset bytes at the same U (StratifiedBitset is O(U/w), independent of n):

| U | n (= C unless capped) | XFastTrie | StratifiedBitset | XFT / SB |
| --- | --- | --- | --- | --- |
| 2^16 | 1,000 | 225,292 B | 8,460 B | 26.630 |
| 2^16 | 10,000 | 1,185,260 B | 8,460 B | 140.102 |
| 2^16 | 100,000 (C capped at 65,536) | 4,194,604 B | 8,460 B | 495.816 |
| 2^16 | 1,000,000 (C capped at 65,536) | 4,194,604 B | 8,460 B | 495.816 |
| 2^20 | 1,000 | 331,852 B | 135,300 B | 2.453 |
| 2^20 | 10,000 | 2,037,292 B | 135,300 B | 15.058 |
| 2^20 | 100,000 | 11,423,980 B | 135,300 B | 84.434 |
| 2^20 | 1,000,000 | 66,526,316 B | 135,300 B | 491.695 |
| 2^24 | 1,000 | 438,412 B | 2,164,804 B | 0.203 |
| 2^24 | 10,000 | 2,889,324 B | 2,164,804 B | 1.335 |
| 2^24 | 100,000 | 18,239,788 B | 2,164,804 B | 8.426 |
| 2^24 | 1,000,000 | 175,578,284 B | 2,164,804 B | 81.106 |
| 2^32 | 1,000 | 651,532 B | 554,189,332 B (not built) | 0.001 |
| 2^32 | 10,000 | 4,593,388 B | 554,189,332 B (not built) | 0.008 |
| 2^32 | 100,000 | 31,871,404 B | 554,189,332 B (not built) | 0.058 |
| 2^32 | 1,000,000 | 393,682,220 B | 554,189,332 B (not built) | 0.710 |

   Read it honestly: at a dense universe (U = 2^16 .. 2^20) the x-fast trie costs tens to hundreds of times StratifiedBitset's bytes; it pays off only for a SPARSE set in a huge universe (U = 2^32 with n up to about 10^6 here), and you pay for the capacity you declare, whether or not you fill it.

**Fixed capacity.** `new XFastTrie(universe, capacity)`: capacity is an integer in [1, min(U, 2^24)]. An `add` of a NEW key at `size === capacity` throws a `RangeError` and writes nothing; there is no growth and no hidden rehash beyond the labelled in-place reseed.

**Fixed seeds, hash-flood caveat.** The cuckoo hash seeds are fixed defaults per level (no per-instance randomness; since 0.4.0 an OPTIONAL caller seed, `new XFastTrie(universe, capacity, seed?)`, moves them deterministically: a uint32 integer, omitted / `undefined` / 0 = the defaults bit for bit, anything else a `RangeError`; it is never random by default and is not a defence against an attacker who knows it). The price: an adversary who controls the keys can craft keys that collide in every bucket pair, forcing kick chains and reseeds. CORRECTNESS holds; TIME suffers (each forced reseed is O(capacity) at one level, up to 32 tries). If 32 tries fail, the `add` is rolled back and throws a `RangeError` (the set is exactly as before); if even the rollback cannot re-place a level, the instance is POISONED: every hot method throws a `TypeError` on a valid key until `clear()`, which restores the CONSTRUCTED seeds (the defaults, or your seed) and revives it. Do not feed it untrusted keys without bounding the damage (see ADR 0007).

**Timing.** XFastTrie timing is REPORTED only; see [Measured](#measured-reported).

</details>

## Deep dive: the YFastTrie

<details>
<summary>Layout, the policy, the cost model, SPACE, and the claim wording</summary>

A y-fast trie keeps the keys in small sorted BUCKETS and an x-fast trie over only one REPRESENTATIVE (rep) per bucket, so the trie holds O(n/w) entries instead of O(n) and the space falls from O(n*w) to O(n). Here (ADR 0008) the inner trie is a plain `XFastTrie(U, Cr)` and the buckets are bounded sorted `Uint32Array` runs in ONE preallocated pool: no pointer, no allocation, no RNG (the structure is DETERMINISTIC). A query asks the inner trie for the bucket whose rep is the largest one <= x, binary-searches that bucket's run, and, if the answer lies past the end of the run, takes one hop along the inner leaf thread to the next bucket.

**The policy (ADR 0008).** w = ceil(log2 U), K = 2w (bucket capacity), h = ceil(w/2) (minimum size of a non-head bucket). Reps are SEPARATORS: bucket i holds the keys in [rep_i, rep_{i+1}); a rep is a split point and need not be a live key. The head rep 0 is permanent, its bucket holds 0..K keys and never merges; every other bucket holds h..K keys.

- **Split.** Adding a NEW key into a bucket of K keys: the new rep is the key at index w, the upper w keys move to the new bucket, x goes to whichever half it belongs to. The inner `add(rep)` runs BEFORE any copy, so a stall there leaves the set unchanged.
- **Underflow.** Deleting from a non-head bucket of s <= h keys: with s_L the size of the LEFT neighbour, if s_L + s - 1 <= K the bucket MERGES into its left neighbour and its rep is dropped; otherwise it BORROWS (t = s_L + s - 1, the new rep is the left bucket's key at index ceil(t/2)).
- **Inner capacity.** The inner trie holds at most Cr = min(2 + floor(C/h), U) reps.

**Cost model (DETERMINISTIC).** Counted through a Proxy over every column of the shipped instance (`_bk`, `_bn` and the inner trie's eight columns) in `test/YftCount.test.js`, with expected values from an independent policy model. lambda = inner level-table touches of one locate = 1 when x is a rep, else 1 + T (T = log2(w) for w = 2^j); beta = binary-search reads over a bucket of s keys, floor(log2(s+1)) <= beta <= ceil(log2(s+1)) (exact at s = 2^j - 1); lb = the lower-bound index the search finds; m, m' = the early-stop prefix lengths of the inner add / delete walk (ADR 0007):

| Op | Inner touches | Bucket search reads | Word moves |
| --- | --- | --- | --- |
| any op, bad key | 0 | 0 | 0 |
| `has(x)`, `add` present or full, `delete` absent | lambda | beta + [lb < s] | 0 |
| `successor(x)` / `predecessor(x)` | lambda | beta + at most 2 (+ the hop) | 0 |
| `min()` / `max()` | 0 | at most 1 (+ the hop) | 0 |
| `add(x)`, new key, no split | lambda | beta + [lb < s] | s - lb, plus 1 key write |
| `delete(x)`, present, no merge / borrow | lambda | beta + 1 | s - lb - 1 |
| `add(x)`, new key, SPLIT (s = K) | lambda + 1 + T + (w - m) | beta + [lb < s] + 1 | w + (w - lb'), plus 1 key write |
| `delete(x)`, present, MERGE (s <= h) | lambda + (w - m) | beta + 1 | s - 1 |
| `delete(x)`, present, BORROW (s <= h) | lambda + 1 + T + (w - m) + (w - m') | beta + 2 | (s_L - c) + (s - 1) = floor(t/2) <= 2w, c = ceil(t/2) |

Rows are WHOLE ops (s = x's bucket size before the op; t = s_L + s - 1): the split row replaces the plain add row, the merge / borrow rows replace the plain delete row. A split moves w words to the new bucket, then inserts x into the half it lands in (w - lb' more, lb' = x's index in that half; in all 2w - lb moves for a left-routed x, 3w - lb for a right-routed one, at most 2w, reached only by a left-routed x at lb = 0). A merge or borrow does not add to the plain delete shift, and a split or borrow also reads the new rep (one more `_bk` word; a borrow's other extra read is the equality read). Gated values (DETERMINISTIC, computed independently of the implementation): an ABSENT successor from a bucket of s = 2w - 1 keys costs touches + bucket reads = 4, 6, 8, 10, 12 at w = 2, 4, 8, 16, 32 (R^2 against log2(w) = 1.0000, against w = 0.8710); a plain update moves at most 2w - 1 words (the worst case is hit), a split / merge / borrow at most 2w (the split worst case is hit), an inner reseed makes at most 32 tries. Rows are exact when no inner kick or reseed fires (add only; at most 1% of a seeded random stream is kicked).

**The claim, worded exactly (ADR 0008).**

1. **Queries are O(log log U)**: one inner locate (lambda <= 1 + log2(w) touches) plus one binary search of a bucket of at most 2w keys.
2. **Updates are O(log log U) probes plus at most 2w - 1 contiguous word moves (O(w)).** The moves are a `copyWithin` over one bucket in the pool.
3. **A split / merge / borrow is AMORTIZED**, not worst-case: it moves at most 2w words and runs one inner add (split), one inner delete (merge) or both (borrow). A merge can be followed at once by one split of the merged bucket; a split or borrow leaves each bucket it touches Omega(w) updates away from its next restructure. The inner trie's own cuckoo insert keeps its XFastTrie bound (an add is expected-O(w) with an in-place reseed on a stall; the caveats above apply to it).

"O(log log U) update" with no qualifier is NOT claimed.

**SPACE (DETERMINISTIC formula, pinned from a test-owned model in `test/YFastTrieSpace.test.js`).** Preallocated from the capacity C:

`byteLength = 4 (Cr + 1) K + (Cr + 1) + 16 + XFastTrie(U, Cr).byteLength`, with Cr = min(2 + floor(C/h), U), K = 2w.

Measured by `node test/space-table.mjs` (REPORTED: deterministic bytes from the formulas, 2026-10-25, Node v26.8.2, untimed; its self-check constructs 14 XFastTrie and 16 YFastTrie cells and compares them to `byteLength`). Y / X = YFastTrie bytes over XFastTrie bytes, Y / SB over StratifiedBitset bytes, at the same U and the same C (n = C unless capped at min(U, 2^24)):

| U | n (= C unless capped) | XFastTrie | YFastTrie | Y / X | StratifiedBitset | Y / SB |
| --- | --- | --- | --- | --- | --- | --- |
| 2^16 | 1,000 | 225,292 B | 54,960 B | 0.244 | 8,460 B | 6.496 |
| 2^16 | 10,000 | 1,185,260 B | 389,969 B | 0.329 | 8,460 B | 46.096 |
| 2^16 | 100,000 (C capped at 65,536) | 4,194,604 B | 2,220,759 B | 0.529 | 8,460 B | 262.501 |
| 2^16 | 1,000,000 (C capped at 65,536) | 4,194,604 B | 2,220,759 B | 0.529 | 8,460 B | 262.501 |
| 2^20 | 1,000 | 331,852 B | 44,811 B | 0.135 | 135,300 B | 0.331 |
| 2^20 | 10,000 | 2,037,292 B | 493,375 B | 0.242 | 135,300 B | 3.647 |
| 2^20 | 100,000 | 11,423,980 B | 3,647,815 B | 0.319 | 135,300 B | 26.961 |
| 2^20 | 1,000,000 | 66,526,316 B | 27,524,503 B | 0.414 | 135,300 B | 203.433 |
| 2^24 | 1,000 | 438,412 B | 51,342 B | 0.117 | 2,164,804 B | 0.024 |
| 2^24 | 10,000 | 2,889,324 B | 398,116 B | 0.138 | 2,164,804 B | 0.184 |
| 2^24 | 100,000 | 18,239,788 B | 4,478,208 B | 0.246 | 2,164,804 B | 2.069 |
| 2^24 | 1,000,000 | 175,578,284 B | 34,123,672 B | 0.194 | 2,164,804 B | 15.763 |
| 2^32 | 1,000 | 651,532 B | 64,637 B | 0.099 | 554,189,332 B (not built) | 0.000 |
| 2^32 | 10,000 | 4,593,388 B | 502,292 B | 0.109 | 554,189,332 B (not built) | 0.001 |
| 2^32 | 100,000 | 31,871,404 B | 4,025,529 B | 0.126 | 554,189,332 B (not built) | 0.007 |
| 2^32 | 1,000,000 | 393,682,220 B | 47,484,715 B | 0.121 | 554,189,332 B (not built) | 0.086 |

Read it honestly: YFastTrie is smaller than XFastTrie at every cell (Y / X 0.099 to 0.529; the worst cell is U = 2^16 with C capped at 65,536, where the inner trie is nearly as large as the universe allows), but a dense universe still belongs to StratifiedBitset: Y / SB is 6.496 to 262.501 at U = 2^16 and 0.331 to 203.433 at U = 2^20 (YFastTrie is smaller only at n = 1,000 there), and it is smaller at U = 2^32 and at U = 2^24 for n up to 10,000. The O(n) bound is a statement about growth in C: in the `witness:yft` run below (w = 28, C = n + 1) YFastTrie costs 31.7 to 58.0 B per declared key (n = 1,000 .. 10,000,000), against XFastTrie's 251 to 545 B per key (n = 1,000 .. 1,000,000, same run).

**Failure modes (ADR 0008).**

- **Full.** `add` of a NEW key at `size === capacity` throws `RangeError` `[lite-loglogn] YFastTrie is full (capacity C); delete a key first -- capacity is fixed at construction`; the set is unchanged.
- **A split or borrow whose inner add stalls** (hash flood, ADR 0007) throws the inner XFastTrie `RangeError` (its text, not "YFastTrie") with the set UNCHANGED. So `add` AND `delete` (a delete may borrow) can throw on a valid key.
- **Poison.** If the inner rollback itself fails, an `Error` is thrown and the YFastTrie is POISONED with its inner trie: every hot method throws `TypeError` on a valid key (`min` / `max` always) until `clear()`, which revives both.
- **Bad keys** mirror XFastTrie exactly: `has` / `delete` return `false`, `successor` / `predecessor` return `undefined`, `add` throws; no column is read or written.

**Seed.** `new YFastTrie(universe, capacity, seed?)`: omitted, `undefined` or 0 = the default level seeds bit for bit; otherwise a uint32 integer or `RangeError` `[lite-loglogn] YFastTrie seed must be a uint32 integer in [0, 2^32-1]; got ...`. The seed is forwarded to the inner trie and only moves its hash layout (whether an inner add stalls depends on that layout); the buckets use no hash, and a successful answer never depends on the seed. `clear()` restores the CONSTRUCTED state, the caller's seed included.

**Timing.** YFastTrie timing is REPORTED only; see [Measured](#measured-reported).

</details>

## Deep dive: the vEBTree

<details>
<summary>Layout, depth, the trimmed root, SPACE, and the loss row</summary>

A van Emde Boas tree answers `has`, `add`, `delete`, `successor` and `predecessor` by recursing into ONE half-width subtree per level, so the depth is O(log w) = O(log log U) and every operation has a worst-case bound: no hashing, no reseed, no amortized split. Here (ADR 0009, `decisions/0009-veb-flattening.md`) the recursion is flattened: ONE `Uint32Array` (`_t`) holds the whole tree, the offset of every child is computed from a precomputed size table (`_g`, an `Int32Array(33)`), never stored, and the hot methods are seven self-contained loops (no recursion, no helper call, no closure). The recursion survives only in the test-only reference (`test/helpers/vebRef.mjs`) and in cold sizing code.

**Layout.** A node of width w (its keys have w bits):

- **Leaf, w <= 8.** A plain bitmap of ceil(2^w / 32) words (w <= 5: one word; w = 6 / 7 / 8: 2 / 4 / 8 words), key k = bit `k & 31` of word `k >>> 5`. No header, no summary.
- **Internal, w >= 9.** lo = (w > 24 ? 16 : 8), hi = w - lo. A two-word header `[min, max]`, then the summary (a node of width hi; a summary of width <= 8 is a leaf), then 2^hi clusters of width lo. Size in words: S(w) = 2 + S(hi) + 2^hi * S(lo), so a cluster is 8 words (lo = 8) or 2,058 words (lo = 16).
- **`min` is NOT stored in its cluster.** The header holds the node's smallest key outright and the cluster holds only the rest, so an `add` into an empty cluster is a single header write (then only the summary is entered) and a `delete` of a one-key node is a single header reset: one path per update, never two recursive calls.
- **EMPTY** is min > max, stored as `[0xFFFFFFFF, 0]`. Header keys are node-relative; only the ROOT header holds full 32-bit keys, and header slots are compared as uint32.
- **Depth** is ceil(log2(w / 8)): 0 for w <= 8, 1 for w = 9 .. 16, 2 for w = 17 .. 32 (depth <= 2 for every w <= 32, so the O(log log U) bound stands).
- **Trimmed root.** Only the root's cluster count is trimmed to ceil(U / 2^lo): U = 2^24 + 1 costs 2,115,708 B, not about 4.2 MB. Nothing changes at U = 2^w.

**SPACE (DETERMINISTIC; formula and the engine agree, gated in `test/VEBTree.test.js` and `test/DocSync.test.js`).** `byteLength = 4 x words` of `_t` (`_g`, `_p` and the object are not counted), the whole universe allocated up front whatever the keys present. SB = StratifiedBitset bytes at the same U (engine byteLength values), vEB / SB = the ratio:

| U | w | byteLength | StratifiedBitset (bytes) | vEB / SB |
| --- | --- | --- | --- | --- |
| 2 | 1 | 4 B | 4 | 1.000 |
| 257 | 9 | 76 B | 40 | 1.900 |
| 2^16 | 16 | 8,232 B | 8,460 | 0.973 |
| 2^20 | 20 | 131,604 B | 135,300 | 0.973 |
| 2^24 | 24 | 2,105,392 B | 2,164,804 | 0.973 |
| 2^24 + 1 | 25 | 2,115,708 B (trimmed root) | 2,164,820 | 0.977 |
| 2^28 | 28 | 33,718,804 B | 34,636,836 | 0.973 |
| 2^32 | 32 | 539,500,592 B (about 540 MB) | 554,189,332 | 0.973 |

Read it honestly: vEBTree is NOT a space win. It costs about 0.97 of StratifiedBitset's bytes for w = 13 .. 32 (exactly 1.000 at w = 11, 0.985 at w = 12), and a little MORE below that: at U = 2^9 and U = 2^10 it is 1.118 and 1.061 of StratifiedBitset (the leaf cutoff is a uniform 8, ADR 0009), and U = 257 (w = 9, two root clusters) is 1.9. The space is O(U), the same order as StratifiedBitset's O(U/w) times a constant; the structure is for its WORST-CASE operation bound, and for a sparse key set in a large universe the answer is `YFastTrie` (O(n) space, amortized restructuring).

**The expected loss row, published up front (ADR 0009).** vEBTree is expected to LOSE to StratifiedBitset on work per operation wherever StratifiedBitset answers from one word: a vEB node must read its header first, and (min not being stored in its cluster) every `has` / `add` / `delete` starts at the root. Per-op word counts are NOT written in this README (ADR 0004 Amendment 1: counts are gated, exactly, in `test/VebCount.test.js`; prose never carries them). The verdicts, by word reads against StratifiedBitset on the same keys, each tied to the test that gates it:

| Operation (VebCount row) | vs StratifiedBitset | Gating test title (`test/VebCount.test.js`) |
| --- | --- | --- |
| `min` / `max` on `{5, U-1}` | WIN | `A3 exact rows, all 3 columns == vebCost, ...` and `A3 StratifiedBitset side via the Count.test.js harness, ...` at w = 16, 20, 24, 28 |
| out-of-range `successor` / `predecessor` (`successor(0)` on `{U-1}`, `predecessor(U-1)` on `{0}`), answered from the header | WIN (expected, ADR 0009) | vEB side only: `A3 exact rows, all 3 columns == vebCost, ...` at w = 16, 20, 24, 28; the StratifiedBitset side of this row is not measured |
| `successor(0)` on `{0, 65535}` (far gap, through the summary) | LOSE at U = 2^16 | `A3 vEB vs SB loss row, U=2^16 (...)` |
| `successor(5)` on `{0, 5, 6, 65535}` (same-word neighbour) | LOSE at U = 2^16 | `A3 vEB vs SB loss row, U=2^16 (...)` |
| `has(5)` on `{0, 5, 6, U-1}` | LOSE at U = 2^16 | `A3 vEB vs SB loss row, U=2^16 (...)` |

(The `(...)` in the last title stands for the gated counts that the title carries; they are deliberately not repeated here. Every other VebCount test, including the seeded op stream over 12 universes, gates each operation's count exactly, on all three columns `_t`, `_g` and `_p`, against a model that is independent of the engine.) What the member is for is the worst case: no hashing, no reseeds, no amortized splits, so a single operation has no restructuring tail. Timing is REPORTED only, per family and with ranges, in the `npm run witness:veb` block below; it gates nothing. The honest sentence is: StratifiedBitset reads fewer words outside min / max and header-decided successor / predecessor; vEBTree is the textbook O(log log U) member.

</details>

## Deep dive: the RoaringSet

<details>
<summary>Chunks, container kinds, hysteresis, the pyramid, the two layouts, runOptimize cadence, and the min / successor loop</summary>

RoaringSet (ADR 0010, `decisions/0010-roaringset.md`) is a Roaring-style compressed set over a fixed universe `[0, U)`, 1 <= U <= 2^32. The key space is cut into 65,536-key chunks (chunk `c = key >>> 16`, C = ceil(U / 65536) chunks) and each LIVE chunk is held in the container kind that fits its keys. Everything lives in typed arrays sized at construction: the container pools never grow, so a conversion builds aside in a spare slab and swaps handles, and a full pool is a `RangeError` before any write.

**Container kinds (DETERMINISTIC: `dump()` reports these names; sizes are the engine's pool slots).**

| Kind (`dump()` name) | Holds | Storage |
| --- | --- | --- |
| SINGLE (`single`) | exactly 1 key | 0 B in the pools (the low 16 bits sit in the chunk row) |
| small array (`small`) | 2 .. 64 keys | one 128 B small slot |
| array (`array`) | up to 4,096 keys | one 8 KB large slot |
| bitmap (`bitmap`) | 2,049 .. 65,535 keys (created at the 4,097th; demotes when a delete leaves 2,048) | one 8 KB large slot plus a 66-word summary |
| runs (`runs`) | a run list too long for a small slot | one 8 KB large slot |
| small runs (`smallRuns`) | at most 32 runs | one 128 B small slot |
| FULL (`full`) | all 65,536 keys | 0 B in the pools |

A small slot costs 130 B (128 B of data plus a 2 B free-list entry); a large slot costs 8,522 B (8,192 slab + 264 summary + 66 LUT) plus 2 B of free list, and the large pool always carries one extra spare slab (the `maxLarge + 1` in the `byteLength` formula below).

**Hysteresis (module constants `DEMOTE_SMALL` = 32 and `DEMOTE_BITMAP` = 2048, not knobs).** A small array moves to a large slot at its 65th key and returns to a small slot only when a delete leaves <= 32 keys and a small slot is free. An array promotes to a bitmap at its 4,097th key and a bitmap demotes when a delete leaves 2,048. The bands do not overlap, so a count that oscillates around 64 / 65 or around 4,096 / 4,097 does not convert on every step (ADR 0010 V-e: the 64 / 65 case drops from 10,000 conversions per 10,000 ops to 1, measured on the R0 draft). An array container also carries a 66 B offset table (33 entries: the key counts at the edges of its 32 buckets of 2,048 keys), so `has` searches one 2,048-key window instead of the whole array. A conversion is O(container), not O(1): for example the 4,097th array add (its exact read, write and move counts are in `LogLogN.d.ts` and gated in `test/RoaringCount.test.js`).

**The bitmap summary.** A bitmap chunk carries a 66-word summary so `successor` / `predecessor` inside it read at most 6 words; without a summary the scan would be up to 2,048 words (EXPECTED: 65,536 / 32, not measured; ADR 0010 D-R2). The summary is written while the bitmap is built, one write per slab word, not by a later pass (V-f).

**Chunk headers and the top pyramid.** Every live chunk keeps a `[min, max]` header in its row, so `min()` and `max()` read 5 typed-array elements on every shape (6 when paged) and a cross-chunk `successor` / `predecessor` never opens a container it will not use. A three-level pyramid over the chunks (2,115 words) answers "next live chunk" / "previous live chunk" in at most 7 top words.

**Two chunk-table layouts (ADR 0010 Q-1).** The per-chunk metadata is either a DIRECT table (11 B per chunk) or a PAGED one (a directory plus pooled `2^pageBits`-row pages at 11 B per row, page 0 a shared zero page), chosen once at construction by one rule: the set is paged only when the paged metadata is STRICTLY smaller than 11 C, that is `11 (maxPages + 1) 2^pageBits + 2 ceil(C / 2^pageBits) + 4 maxPages + 2 < 11 C`. The default constructor (`maxPages` = all pages) is therefore direct at every U: with every page present, paging costs more bytes and 1 to 4 more reads. Paging pays only when `maxPages` is below the page count. The edge cases are rows of the `byteLength` table in the API reference: at 2^25 with (0, 1, 1) the paged metadata (5,642 B) is not below the direct 5,632 B, so the set is direct (31,138 B), while 2^26 with the same knobs is paged (31,152 B); and at 2^32 with pageBits 8, `maxPages` 254 is paged and 255 is direct. One class body serves both layouts (a row map `_mi(c)`: identity when direct, one directory read when paged), so the `paged` getter is the only visible difference.

**`runOptimize()` cadence (ADR 0010 P-3).** `add()` never re-encodes, so clustered data built key by key sits in arrays and bitmaps until `runOptimize()` re-encodes chunks by fixed rules (a full chunk becomes FULL; an array becomes runs when that is smaller; a bitmap becomes an array when it holds <= 4,096 keys and fewer keys than twice its runs, else runs when it has <= 2,047 runs; a run list of <= 32 runs goes to small runs when a small slot is free; a runs chunk moves to small runs, or to an array when that is smaller); a second call changes no chunk. For clustered ingestion: (1) prefer `addRange(lo, hi)` for each run of consecutive keys; it builds runs directly and ends each touched chunk in the kind `runOptimize` would pick at the post-call pool state, with one exception: when the small pool is empty as the first partial chunk is decided and the last partial chunk returns a small slot afterwards, the first chunk can end as a large-slot array (fewer keys than twice its runs) where small runs would fit, and `runOptimize()` keeps that array. (2) When adding key by key in ascending order, call `runOptimize()` at a chunk boundary (`key >>> 16` changes) once at least 4,096 keys were added since the last call. (3) With pools sized only to the post-optimize need, call it more often: the R0 staged build fell back to every 256 keys, then every key, when 4,096 did not fit (no per-shape cadence is claimed). Magnitude, from the R0 draft at U = 2^32 with 1e6 clustered keys (ADR 0010 D-R4; the draft's byteLength is 24 B above the shipped value): 32,862,360 B before `runOptimize`, 1,241,074 B after; a one-shot build then optimize needs the pre-optimize pools (peak 32.9 MB, ADR 0010 P-3).

**Iteration: `forEach` or the successor walk.** `forEach(fn)` calls `fn(key, set)` for every key in ascending order; there is no iterator. The loop `min()` then `successor` visits the same keys, can stop early or start at a key, and costs 0 B in optimized code for keys below 2^30:

```js
const keys = [];
for (let k = r.min(); k !== undefined; k = r.successor(k)) keys.push(k);
```

**Rank and select (linear, no cached counts).** `rank(x)` is the number of keys strictly below x, for an integer x in [0, universe], and `rank(universe) === size`. `select(k)` is the k-th smallest key, counting from 0, and `select(rank(x)) === x` for every key x. A bad argument returns `undefined`; neither method throws or writes, and neither adds a field or a byte (`byteLength` is unchanged). The set keeps no prefix counts: a call reads one count per live chunk below the key (two reads when paged), one pyramid word per 32 chunks (at most 2,048), then the key's own chunk. That last part is short on an array chunk (at most 17 reads) and up to about 2,075 reads on a bitmap or runs chunk. Most typed-array reads per call over the gated arguments (DETERMINISTIC, `test/RoaringRank.test.js`):

| Set | `rank` | `select` |
| --- | --- | --- |
| one array chunk | 17 | 5 |
| one bitmap chunk | 2,051 | 2,052 |
| one runs chunk of 2,047 runs | 2,073 | 2,053 |
| 65,536 live one-key chunks (direct) | 67,585 | 67,586 |
| 65,024 live one-key chunks (paged) | 132,098 | 132,082 |

Use them for an occasional percentile or k-th key, or on a set of a few array chunks. Do not call them repeatedly on big bitmaps or on a set with many chunks; to visit the keys in order, use `forEach` or the `successor` walk.

```js
const t = new RoaringSet(2 ** 32);
t.addRange(1000, 2000);
t.add(70000);
t.rank(1500);                        // 500   (keys below 1500)
t.select(500);                       // 1500
t.select(t.rank(70000));             // 70000
const p = 0.99;                      // a percentile, 0 <= p < 1
t.select(Math.floor(p * t.size));    // 1990  (the 99th-percentile key)
```

**Bytecode (DETERMINISTIC, pinned for V8 14.6 in `test/RoaringBytecode.test.js`).** `has` 455, `min` 56, `max` 56, `_lb16` 91 and `_lbArr` 150 B are within V8's 460 B inlining limit; `add` 942, `delete` 1002, `successor` 597 and `predecessor` 704 B are over it on any V8 (the bitmap scan helpers `_bmpNextGEQ` 363 and `_bmpPrevLEQ` 332 B). That is why a returned key >= 2^31 boxes (see the boxing note below).

</details>

## API reference

### StratifiedBitset

| Signature | Returns | Notes |
| --- | --- | --- |
| `new StratifiedBitset(universe)` | instance | `universe` an integer in [1, 2^32], else `RangeError` (`[lite-loglogn] universe must be an integer in [1, 2^32]; got ...`). Fixed universe, no resize. Allocates. |
| `has(x)` | `boolean` | Bad key -> `false`. |
| `add(x)` | `this` | Idempotent. Bad key -> `RangeError` (`[lite-loglogn] key must be an integer in [0, U); got ...`), no state touched. |
| `delete(x)` | `boolean` | `true` if `x` was present. Bad key -> `false`. |
| `successor(x)` | `number \| undefined` | Smallest key > x (strict). Bad key -> `undefined`. |
| `predecessor(x)` | `number \| undefined` | Largest key < x (strict). Bad key -> `undefined`. |
| `min()` | `number \| undefined` | `undefined` when empty. |
| `max()` | `number \| undefined` | `undefined` when empty. |
| `clear()` | `void` | Cold. Empties the set; `_bits` is reused. |
| `dump()` | `{ universe, size, words: Uint32Array[] }` | Cold, ALLOCATES. `words[L]` is a copy of level L (level 0 = key bits). |

There is no `forEach` and no iterator: iteration is the `successor` walk (see the quick-start).

### Getters

All cold.

| Getter | Meaning |
| --- | --- |
| `size` | Number of keys present. |
| `universe` | The constructor's `universe`. |
| `levels` | `max(1, ceil(log2(U) / 5))`. |
| `byteLength` | 4 x total words of the one `_bits` Uint32Array (the `_off` table and the object itself are not counted). |

### Constants

| Export | Type | Value | Meaning |
| --- | --- | --- | --- |
| `VERSION` | `string` | the package version string | One of the three version sites (package.json / `LogLogN.js` `VERSION` const / `llms.txt`), kept in lockstep, gated by `test/QaAudit.test.js` in `npm test`. |

### XFastTrie

| Signature | Returns | Notes |
| --- | --- | --- |
| `new XFastTrie(universe, capacity, seed?)` | instance | `universe` an integer in [2, 2^32] and `capacity` an integer in [1, min(universe, 2^24)], else `RangeError` (`[lite-loglogn] XFastTrie universe must be an integer in [2, 2^32]; got ...` / `... capacity must be an integer in [1, ...] (min(universe, 2^24)); got ...`). Optional `seed`: a uint32 integer in [0, 2^32-1]; omitted, `undefined` or 0 = the default level seeds bit for bit, else `RangeError` (`[lite-loglogn] XFastTrie seed must be a uint32 integer in [0, 2^32-1]; got ...`), validated after universe and capacity. Fixed universe and capacity, no resize. Allocates every column. |
| `has(x)` | `boolean` | Bad key -> `false`. |
| `add(x)` | `this` | Idempotent. Bad key -> `RangeError`; a NEW key at `size === capacity` -> `RangeError` (`[lite-loglogn] XFastTrie is full (capacity C); delete a key first -- capacity is fixed at construction`), no state touched. After 32 failed reseed tries the add is rolled back and throws a `RangeError`. |
| `delete(x)` | `boolean` | `true` if `x` was present. Bad key -> `false`. |
| `successor(x)` | `number \| undefined` | Smallest key > x (STRICT). Bad key -> `undefined`. |
| `predecessor(x)` | `number \| undefined` | Largest key < x (STRICT). Bad key -> `undefined`. |
| `min()` / `max()` | `number \| undefined` | `undefined` when empty. 0 touches. |
| `clear()` | `void` | Cold. Removes every key, restores the constructed seeds (the defaults, or those derived from the caller's seed, even after an in-place reseed), and REVIVES a poisoned instance. |
| `dump()` | `XFastTrieDump` | Cold, ALLOCATES. `{ universe, capacity, size, bits, keys: Uint32Array (ascending), levels: { capacity, prefix, min, max }[] }`; `levels[L - 1]` is prefix length L = 1..w, read from the level table itself. |

Getters (cold): `size`, `universe`, `capacity`, `bits` (w = ceil(log2 U), the number of trie levels), `byteLength` (13 TS + 12 (C + 1) + 16 (w + 1) + 16, every typed array the instance owns).

Limits and failure modes:

| Limit | Value |
| --- | --- |
| Universe U | integer, 2 .. 2^32 |
| Capacity C | integer, 1 .. min(U, 2^24) (the cap keeps every table index a small integer; worst `byteLength` 4,563,403,308 B at U = 2^32, C = 2^24) |
| Add of a new key when full | `RangeError`, no state change |
| Add that cannot place after 32 reseed tries | `RangeError`, the add is rolled back (logical restore) |
| Rollback that cannot re-place a level | POISONED: `Error` thrown, then every hot method throws `TypeError` on a valid key (`min` / `max` always) until `clear()`; a bad key is still rejected first (`false` / `undefined` / `RangeError`) |
| Bad key | not a number, non-integer, NaN, negative, >= U, null, string, Symbol, BigInt, boxed Number: touches nothing; `-0` aliases key 0 |

Reseed and kick counters live in the instance (cumulative; `clear()` keeps them, reviving a poisoned instance resets them to 0) and are REPORTED diagnostics the engine never reads; they are Int32 and wrap at 2^31. Poisoning stores `null` in one field, once, cold; optimized code that assumed an `Int32Array` there deopts.

### YFastTrie

| Signature | Returns | Notes |
| --- | --- | --- |
| `new YFastTrie(universe, capacity, seed?)` | instance | `universe` an integer in [2, 2^32] and `capacity` an integer in [1, min(universe, 2^24)], else `RangeError` (`[lite-loglogn] YFastTrie universe must be an integer in [2, 2^32]; got ...` / `... capacity must be an integer in [1, ...] (min(universe, 2^24)); got ...`). Optional `seed`: a uint32 integer; omitted, `undefined` or 0 = the default level seeds, else `RangeError` (`[lite-loglogn] YFastTrie seed must be a uint32 integer in [0, 2^32-1]; got ...`). Fixed universe and capacity, no resize. Allocates every column (and the inner XFastTrie) once. |
| `has(x)` | `boolean` | Bad key -> `false`. |
| `add(x)` | `this` | Idempotent. Bad key -> `RangeError`; a NEW key at `size === capacity` -> `RangeError` (`[lite-loglogn] YFastTrie is full (capacity C); delete a key first -- capacity is fixed at construction`); a split whose inner add stalls -> the inner `RangeError`. Each with no state changed. After a failed inner rollback: `Error`, POISONED until `clear()`. |
| `delete(x)` | `boolean` | `true` if `x` was present. Bad key -> `false`. A delete that borrows can throw the inner `RangeError` (set unchanged), or the poison `Error`. |
| `successor(x)` | `number \| undefined` | Smallest key > x (STRICT). Bad key -> `undefined`. |
| `predecessor(x)` | `number \| undefined` | Largest key < x (STRICT). Bad key -> `undefined`. |
| `min()` / `max()` | `number \| undefined` | `undefined` when empty. |
| `clear()` | `void` | Cold. Removes every key, restores the constructed state (rep 0 re-added, the inner trie's constructed seeds, the caller's seed included), and REVIVES a poisoned instance. |
| `dump()` | `YFastTrieDump` | Cold, ALLOCATES. `{ universe, capacity, size, bits, keys: Uint32Array (ascending), reps: Uint32Array (ascending; reps[0] is always 0), sizes: Uint8Array }`; `sizes[i]` = the keys in the bucket of `reps[i]`, i.e. in [reps[i], reps[i+1]). |

The same method surface as XFastTrie (no new method). Getters (cold): `size`, `universe`, `capacity`, `bits` (w = ceil(log2 U)), `byteLength` (`4 (Cr+1) K + (Cr+1) + 16 +` the inner trie's `byteLength`, every typed array owned).

Limits and failure modes:

| Limit | Value |
| --- | --- |
| Universe U | integer, 2 .. 2^32 |
| Capacity C | integer, 1 .. min(U, 2^24) |
| Add of a new key when full | `RangeError`, no state change |
| Split / borrow whose inner add cannot place after 32 reseed tries | the inner `RangeError`, the set is unchanged (`add` and `delete` can both throw) |
| Inner rollback that cannot re-place a level | POISONED: `Error` thrown, then every hot method throws `TypeError` on a valid key (`min` / `max` always) until `clear()`; a bad key is still rejected first |
| Bad key | not a number, non-integer, NaN, negative, >= U, null, string, Symbol, BigInt, boxed Number: touches nothing; `-0` aliases key 0 |

The split / merge / borrow counters live in the instance (cumulative; `clear()` keeps them; Int32, wrap at 2^31) and are REPORTED diagnostics the engine never reads; they are not part of the typed surface. The inner trie keeps its own kick / reseed counters.

### vEBTree

| Signature | Returns | Notes |
| --- | --- | --- |
| `new vEBTree(universe)` | instance | `universe` an integer in [2, 2^32], else `RangeError` (`[lite-loglogn] vEBTree universe must be an integer in [2, 2^32]; got ...`). Fixed universe, no resize, no capacity, no seed. Allocates the whole tree once (O(U) bytes, table below). |
| `has(x)` | `boolean` | Bad key -> `false`. |
| `add(x)` | `this` | Idempotent. Bad key -> `RangeError` (`[lite-loglogn] key must be an integer in [0, U); got ...`), no state touched. |
| `delete(x)` | `boolean` | `true` if `x` was present. Bad key -> `false`. |
| `successor(x)` | `number \| undefined` | Smallest key > x (STRICT). Bad key -> `undefined`. |
| `predecessor(x)` | `number \| undefined` | Largest key < x (STRICT). Bad key -> `undefined`. |
| `min()` / `max()` | `number \| undefined` | `undefined` when empty. O(1). |
| `clear()` | `void` | Cold. Empties the set and rewrites the constructed (EMPTY-header) layout in place. |

Worst-case O(log log U) for `has` / `add` / `delete` / `successor` / `predecessor`, O(1) for `min` / `max`; no hashing, no reseed, no amortized step. No `dump()`, no `capacity`, no `seed`, no `forEach` and no iterator: iteration is the `successor` walk (see the quick-start). Getters (cold): `size`, `universe`, `bits` (w = ceil(log2 U)), `byteLength` (4 x the words of the one `_t` Uint32Array; `_g`, `_p` and the object are not counted). All four are read-only. A returned key >= 2^31 (>= 2^30 on a pointer-compressed engine) may box as a HeapNumber when the call is not inlined (the boxing note below).

Limits and failure modes:

| Limit | Value |
| --- | --- |
| Universe U | integer, 2 .. 2^32 (a non-integer, NaN, a string, a value below 2 or above 2^32 is a `RangeError`) |
| Capacity | none: every key in [0, U) fits, nothing is ever full |
| Memory | O(U), allocated by the constructor; `byteLength` below (539,500,592 B at U = 2^32) |
| Bad key | not a number, non-integer, NaN, negative, >= U, null, string, Symbol, BigInt, boxed Number: touches nothing (`has` / `delete` -> `false`, `successor` / `predecessor` -> `undefined`, `add` -> `RangeError`); `-0` aliases key 0 |

`byteLength` (exact; the root's cluster count is trimmed to ceil(U / 2^lo), ADR 0009 L1):

| U | w | byteLength |
| --- | --- | --- |
| 2 | 1 | 4 B |
| 257 | 9 | 76 B |
| 2^16 | 16 | 8,232 B |
| 2^20 | 20 | 131,604 B |
| 2^24 | 24 | 2,105,392 B |
| 2^24 + 1 | 25 | 2,115,708 B (trimmed root) |
| 2^28 | 28 | 33,718,804 B |
| 2^32 | 32 | 539,500,592 B (about 540 MB) |

For a sparse key set in a large universe use `YFastTrie` (O(n) space) instead.

### RoaringSet

| Signature | Returns | Notes |
| --- | --- | --- |
| `new RoaringSet(universe, maxSmall?, maxLarge?, maxPages?, pageBits?)` | instance | Positional. `universe` REQUIRED, an integer in [1, 2^32]. `maxSmall` [0, 65535] (default 1024), `maxLarge` [1, 65534] (default 256), `pageBits` [1, 15] (default 8), `maxPages` [1, ceil(C / 2^pageBits)] (default = all pages), C = ceil(U / 65536). Every pool is preallocated once and never grows. |
| `has(x)` | `boolean` | Bad key -> `false`. |
| `add(x)` | `this` | Idempotent. Bad key -> `RangeError`; pool exhaustion -> `RangeError`; each with no state changed. |
| `addRange(lo, hi)` | `this` | Adds every key in [lo, hi), 0 <= lo <= hi <= U (integers); `lo === hi` adds nothing. Prechecks the slots and pages it needs, in the write order, and throws `RangeError` before any write if the pools cannot hold them (set unchanged); it counts only each chunk's final container, so under pool pressure it can succeed where the equivalent `add` loop would throw part-way, and a range can throw where its final state would fit; each touched chunk ends in the kind `runOptimize()` would pick at the post-call pool state, with one exception: when the small pool is empty as the first partial chunk is decided and the last partial chunk returns a small slot afterwards, the first chunk can end as a large-slot array (fewer keys than twice its runs) where small runs would fit, and `runOptimize()` keeps that array; a bad bound throws `RangeError` with nothing touched. In optimized code: Allocates nothing for bounds < 2^30; a bound >= 2^31 boxes at a non-inlined call site (as `has`). |
| `delete(x)` | `boolean` | `true` if `x` was present. Bad key -> `false`. Can throw `RangeError` on a PRESENT key when a pool is exhausted (set unchanged): deleting from a FULL chunk needs a slot, and splitting a small-runs run past 32 runs needs a large one. |
| `successor(x)` | `number \| undefined` | Smallest key > x (STRICT). Bad key -> `undefined`. |
| `predecessor(x)` | `number \| undefined` | Largest key < x (STRICT). Bad key -> `undefined`. |
| `min()` / `max()` | `number \| undefined` | `undefined` when empty. |
| `rank(x)` | `number \| undefined` | Number of keys < x. `x` is an integer in [0, U]; `rank(universe) === size`. A bad argument -> `undefined`; never throws, never writes. Linear: no counts are cached (costs: the RoaringSet deep dive). |
| `select(k)` | `number \| undefined` | The k-th smallest key, 0-based: `select(rank(x)) === x` for every key x. `k` outside [0, size) or not an integer -> `undefined`; never throws, never writes. Linear, as `rank`. |
| `forEach(fn)` | `void` | Calls `fn(key, set)` for every key in ascending order; what `fn` returns is ignored. `fn` may change the set: the walk visits exactly what the `min()` / `successor()` loop would. An error thrown by `fn` passes through. Not a function -> `TypeError` before the first call, also on an empty set. Hoist `fn`: a closure allocates once per call. |
| `runOptimize()` | `this` | Cold, O(live chunks). Re-encodes chunks by fixed rules (FULL; array vs runs by size; small runs when <= 32 runs and a small slot is free; a bitmap becomes an array when it holds <= 4,096 keys and fewer keys than twice its runs, else runs when it has fewer runs than one large slot holds, else it stays a bitmap). Idempotent: a second call changes no chunk. Never throws. No new buffer; unoptimized code may box HeapNumbers on bitmap words. `add` never re-encodes, so call it after clustered ingestion. |
| `intersects(other)` / `intersectionSize(other)` / `unionSize(other)` / `differenceSize(other)` / `symmetricDifferenceSize(other)` | `boolean` / `number` | Cold counting set ops over live chunks; nothing is materialized and neither set changes. `other` must be a `RoaringSet` of the same universe (either layout, any `pageBits`). |
| `clear()` | `void` | Cold. Removes every key and restores the constructed (empty) state. |
| `dump()` | `RoaringSetDump` | Cold, allocating. A fresh snapshot `{ universe, size, paged, chunks }`; each chunk `{ chunk, kind, count, runs }`, `kind` one of `'single' \| 'small' \| 'array' \| 'bitmap' \| 'runs' \| 'smallRuns' \| 'full'`. |

Getters (cold, read-only): `size`, `universe`, `paged` (true iff the chunk table is paged; fixed at construction), `byteLength` (every typed array the set owns; formula below). No iterator: use `forEach`, or the `min()` / `successor` walk to stop early or to start at a key. `rank` / `select` are linear, not indexed. A returned key >= 2^31 (>= 2^30 on a pointer-compressed engine) may box a HeapNumber when the call is not inlined; `rank`, `select` and the counting set ops can box more than once per call there (the rows and the boxing note in the Zero-GC section).

Each 65,536-key chunk is held in one of these kinds, chosen by its key count as `add` and `delete` move it (`add` never re-encodes; `runOptimize()` applies fixed rules): a SINGLE key (0 B), a small array (2..64 keys), an array (up to 4,096 keys), a bitmap, runs, small runs (<= 32 runs) or FULL (all 65,536 keys, 0 B). Promote / demote use hysteresis, so a count that oscillates around a boundary does not thrash.

Limits and failure modes:

| Limit | Value |
| --- | --- |
| Universe U | integer, 1 .. 2^32, REQUIRED (`new RoaringSet()` is a `RangeError`): `[lite-loglogn] RoaringSet universe must be an integer in [1, 2^32]; got ...` |
| Other knobs | `maxSmall`, `maxLarge`, `pageBits`: `[lite-loglogn] RoaringSet <knob> must be an integer in [lo, hi]; got ...`. `maxPages`: `[lite-loglogn] RoaringSet maxPages must be an integer in [1, N] for this universe and pageBits; got ...` |
| Container pools | fixed at construction, never grow. Exhaustion throws before any write: `[lite-loglogn] RoaringSet small/large container pool exhausted (capacity N); increase pool capacity at construction` (the pool name is `small/large` or `large`) |
| Page pool (paged only) | `[lite-loglogn] RoaringSet metadata page pool exhausted (maxPages N); increase maxPages at construction`; from `addRange`: `[lite-loglogn] RoaringSet addRange metadata page pool exhausted (needs N new page(s), F free of maxPages M); increase maxPages at construction` |
| Bad key | not a number, non-integer, NaN, negative, >= U, null, string, Symbol, BigInt, boxed Number: touches nothing (`has` / `delete` -> `false`, `successor` / `predecessor` -> `undefined`, `add` -> `RangeError` `[lite-loglogn] key must be an integer in [0, U); got ...`); `-0` aliases key 0 |
| Set op argument | not a `RoaringSet` -> `TypeError`; a different universe -> `RangeError` |
| Memory | fixed by the constructor arguments; `byteLength` below |

Layout. The chunk table is DIRECT (11 B per chunk) or PAGED (a directory plus pooled 2^pageBits-row pages at 11 B per row, page 0 a shared zero page), chosen once at construction. It is paged only when the paged table is STRICTLY smaller than the direct one: 11 (maxPages + 1) 2^pageBits + 2 ceil(C / 2^pageBits) + 4 maxPages + 2 < 11 C. The default constructor is direct at every U.

`byteLength` (exact; direct = 8,460 + 11 C + 130 maxSmall + 8,522 (maxLarge + 1) + 2 maxLarge; paged replaces 11 C by 11 (maxPages + 1) 2^pageBits + 2 ceil(C / 2^pageBits) + 4 maxPages + 2; DETERMINISTIC, gated against the engine in test/DocSync.test.js). Columns: U, then `maxSmall, maxLarge, maxPages, pageBits`:

| U | (maxSmall, maxLarge, maxPages, pageBits) | layout | byteLength |
| --- | --- | --- | --- |
| 2^16 | defaults (1024, 256, all, 8) | direct | 2,332,257 B |
| 2^25 | (0, 1, 1, 8) | direct | 31,138 B |
| 2^26 | (0, 1, 1, 8) | paged | 31,152 B |
| 184,942,592 | (0, 1, 10, 8) | direct (tie: 31,042 is not < 31,042) | 56,548 B |
| 2^32 | defaults (1024, 256, all, 8) | direct | 3,053,142 B |
| 2^32 | (0, 1, all, 8) | direct | 746,402 B |
| 2^32 | (0, 1, 1, 8) | paged | 31,656 B |
| 2^32 | (0, 1, 254, 8) | paged | 745,116 B |
| 2^32 | (0, 1, 255, 8) | direct (722,430 is not < 720,896) | 746,402 B |
| 2^32 | (0, 1, 1000, 6) | paged | 736,260 B |

The empty floor is a pool-sizing choice, not a layout one: at U = 2^32 the default pools alone are 2,323,786 B (DETERMINISTIC: the 2^32 default row minus 8,460 minus the direct table 11 C = 720,896). For clustered ingestion prefer `addRange` for each run of consecutive keys, or call `runOptimize()` at a chunk boundary. Timing for RoaringSet is REPORTED only: the one `npm run witness:roar` run is in the REPORTED witness:roar block below; this reference quotes none.

## The roster

One member per release, each landing append-only (`Parity` and `ParityPrefix` pin the bytes of StratifiedBitset, XFastTrie and YFastTrie, re-cut to the 0.8.0 development build, sha256 e324f78b..., so they no longer hold the 0.2.0 / 0.4.1 bytes; XFastTrie stays behavior-identical with the seed omitted). StratifiedBitset (0.2.0), XFastTrie (0.3.0), YFastTrie (0.4.0), vEBTree (0.5.0) and RoaringSet (0.6.0) are published.

| Member | Slot | Time (query) | Space | Shape |
| --- | --- | --- | --- | --- |
| **StratifiedBitset** | 0.2.0 (shipped) | O(log_32 U) successor / predecessor; min / max read Lc words (Lc = levels <= 7) | O(U/w) | array-embedded hierarchical bit tree |
| **XFastTrie** | 0.3.0 (shipped) | O(log log U) query (1 + log2(w) touches when absent); updates O(w) | O(n*w), preallocated at a fixed capacity | binary search over w pointer-free cuckoo LevelTables + a sorted leaf thread |
| **YFastTrie** | 0.4.0 (shipped) | O(log log U) query; updates O(log log U) probes + at most 2w-1 word moves, split / merge / borrow amortized | O(n), preallocated at a fixed capacity | x-fast trie over ~n/w representatives + bounded sorted buckets in one pool |
| **vEBTree** | 0.5.0 (shipped) | O(log log U) worst-case for every operation; min / max O(1) | O(U), the whole universe allocated up front | flattened van Emde Boas in one `Uint32Array` |
| **RoaringSet** | 0.6.0 (shipped) | queries bounded by exact typed-array read counts (gated in `test/RoaringCount.test.js`; `rank` / `select`, linear, in `test/RoaringRank.test.js`); min / max 5 reads (6 paged); a conversion is O(container) | fixed by the constructor arguments (pools never grow; `byteLength` table above) | 65,536-key chunks, each in the container kind that fits its keys (single / small array / array / bitmap / runs / small runs / full), a direct or paged chunk table |

Later tiers (SegmentedU for wider keys, EliasFano) are queued in [`ROADMAP.md`](./ROADMAP.md).

## Composability

A user-side pipeline, no sibling import required: a day of one-second slots, free for the first half of every hour; find the next free slot, book one, and walk what is left.

```js
import { StratifiedBitset } from '@zakkster/lite-loglogn';

const DAY = 86400;
const free = new StratifiedBitset(DAY);                    // levels = 4
for (let s = 0; s < DAY; s++) if (s % 3600 < 1800) free.add(s);

const nextFree = (t) => (free.has(t) ? t : free.successor(t)); // number | undefined
console.log(nextFree(1000), nextFree(1800), nextFree(86399));  // -> 1000 3600 undefined

free.delete(1799);                                         // book slot 1799
console.log(nextFree(1799), free.size);                    // -> 3600 43199

let count = 0;
for (let s = free.min(); s !== undefined; s = free.successor(s)) count++;
console.log(count, free.max(), free.predecessor(3600));    // -> 43199 84599 1798
```

Keys are integers in [0, U): map timestamps to slots (`Math.floor((ms - origin) / step)`) before the call, and treat `undefined` as "no such key".

## Zero-GC design notes

<details>
<summary>Allocation table, gated numbers, boxing note</summary>

| Op | Allocation |
| --- | --- |
| `has`, `add`, `delete`, `successor`, `predecessor`, `min`, `max` | 0 B (hot, optimized code) |
| `clear` | 0 B (cold; no new buffer) |
| `new StratifiedBitset(U)` | allocates the one `_bits` Uint32Array (`byteLength` above) |
| `dump()` | allocates (a copy of every level) |
| **XFastTrie** `has`, `add`, `delete`, `successor`, `predecessor`, `min`, `max` | 0 B (hot, optimized code), including cuckoo kicks and in-place reseeds (torture X0-X4) |
| **XFastTrie** `clear` | 0 B (cold; no new buffer; restores the constructed seeds); on a POISONED instance it allocates a fresh 16 B `_q`, counters 0 |
| `new XFastTrie(U, C, seed?)` | allocates every column once (`byteLength` above); nothing is ever replaced except `_q` (nulled by a poison, re-created by `clear()`) |
| **XFastTrie** `dump()` | allocates (the keys and one entry per level) |
| **YFastTrie** `has`, `add`, `delete`, `successor`, `predecessor`, `min`, `max` | 0 B (hot, optimized code) for keys < 2^30, including bucket splits, merges and borrows (torture Y0-Y2; Y1b allocation-gates the borrow path since 0.4.1, and YftCount still count-gates it; no Y lane fires an inner reseed: that path is count-gated in YftCount, not allocation-gated; the inner trie's kicks and reseeds are XFastTrie's, 0 B in X2). A rep or returned key >= 2^31 on Node (>= 2^30 on Chrome / Electron) may box as a HeapNumber when the call is not inlined (the boxing note below); the torture straddle step with keys >= 2^31 runs on the TRANSIENT lane only |
| **YFastTrie** `clear` | 0 B (cold; no new buffer; restores the constructed state and re-adds rep 0); on a POISONED instance it allocates a fresh 16 B inner `_q`, counters 0 |
| `new YFastTrie(U, C, seed?)` | allocates every column once (`_bk`, `_bn`, `_n` and the inner XFastTrie; `byteLength` above); nothing is ever replaced except the inner `_q` |
| **YFastTrie** `dump()` | allocates (the keys, the reps and the bucket sizes) |
| **vEBTree** `has`, `add`, `delete`, `successor`, `predecessor`, `min`, `max` | 0 B (hot, optimized code) for keys < 2^30, including delete's max refresh (torture V1-V5). A key >= 2^31 returned by `successor` / `predecessor` boxes a HeapNumber on V8 14.6 (Node v26.8.2): 16 B per call (torture control CV7); see the boxing note |
| **vEBTree** `clear` | 0 B (cold; no new buffer: `_t.fill(0)` and the EMPTY headers rewritten in place) |
| `new vEBTree(U)` | allocates `_t`, `_g` and `_p` once (`byteLength` counts `_t`); nothing is ever replaced |
| **RoaringSet** `has`, `add`, `delete`, `successor`, `predecessor`, `min`, `max` | 0 B (hot, optimized code) for keys < 2^30, including every container conversion (torture R lanes). A key >= 2^31 returned by `successor` / `predecessor` / `min` / `max` boxes a HeapNumber when the call is not inlined; `has` takes the key as an argument, so a non-inlined call site boxes it too (see the boxing note) |
| **RoaringSet** `rank`, `select` | 0 B in optimized code for arguments and results < 2^30 (cold, linear; `test/RoaringRankAlloc.test.js`); unoptimized code may box. Past 2^31 on Node (>= 2^30 pointer-compressed, not measured) the argument and the result may box, and the running count may box up to one HeapNumber per live chunk passed, not one per call. On all 2^32 keys: `select(2^32 - 1)` costs 32 B per call in TurboFan code (the argument box and the result box; gated, `test/RoaringRankAlloc.test.js`) but about 524 KB per call in Maglev code under natural tier-up (REPORTED, Node v26.8.2, 2026-12-31, `LEDGER.md` #89); `rank` reads at most 32 B in TurboFan and about 16 KB per call in Maglev (REPORTED, Node v26.8.2, 2026-12-31, `LEDGER.md` #89) |
| **RoaringSet** `forEach` | In optimized code allocates nothing itself; hoist `fn`. With `fn` not inlined: 0 B for keys < 2^30, all seven kinds, both layouts, when `fn` does not write, and on the restart path of a small array (`test/RoaringForEachAlloc.test.js`); a key >= 2^31 on Node costs 16 B per key when `fn` is not inlined (the must-fail control `control-high` of that test); on a pointer-compressed engine the limit is 2^30 (not measured) |
| **RoaringSet** `addRange` | In optimized code: Allocates nothing for bounds < 2^30; a bound >= 2^31 boxes at a non-inlined call site (as `has`) |
| **RoaringSet** `intersects`, `intersectionSize`, `unionSize`, `differenceSize`, `symmetricDifferenceSize` | 0 B in optimized code for counts < 2^30 (cold; torture set-op lanes and `test/RoaringSetOpsAlloc.test.js`); a count >= 2^31 on Node (>= 2^30 pointer-compressed) may box up to one HeapNumber per chunk both sets hold, not one per call (REPORTED, Node v26.8.2, 2026-12-31, `LEDGER.md` #89, two sets of all 2^32 keys: about 16 KB per call in Maglev, at most 16 B in TurboFan; not gated). For `differenceSize` and `symmetricDifferenceSize` the counts are the intersection and the result, so a small or zero difference of two huge sets can still box |
| **RoaringSet** `runOptimize` | cold; no new buffer (the spare slab is reused); unoptimized code may box HeapNumbers on bitmap words |
| **RoaringSet** `clear` | 0 B (cold; no new buffer; the spare slab is reused) |
| **RoaringSet** `dump()` | allocates (a fresh snapshot object per call) |
| `new RoaringSet(U, ...)` | allocates every typed array once (`byteLength` in the API reference); nothing is ever replaced, and no pool ever grows |

**Boxing note.** A returned key >= 2^31 (>= 2^30 on a pointer-compressed engine) may box as a HeapNumber when the call is not inlined. A later StratifiedBitset fix adds three `| 0` reads (predecessor descend, max top, max descend) so in optimized code a word with bit 31 set stays a Smi-range int32 instead of a HeapNumber. Unoptimized code (V8's interpreter and Sparkplug) can box whenever it reads a `Uint32Array` word >= 2^31, whatever the key: 16 B per call for `has(5)` on a StratifiedBitset holding {5, 31}, on an empty vEBTree, and for `has(31)` on a RoaringSet bitmap chunk; XFastTrie and YFastTrie read 0 in every state tried (in-range keys below 2^30; REPORTED: measured 2026-12-26, Node v26.8.2 / V8 14.6, 32-bit Smi, byte counts, no gate). vEBTree: on V8 14.6 (Node v26.8.2) successor / predecessor are never inlined (traced 2026-11-03 in Maglev and TurboFan, default flags, untimed: their bytecode, 850 / 838 B then and 860 / 848 B now, exceeds the 460 B TurboFan limit and the 100 B Maglev limit; every decision is "exceeds bytecode limit"), so a returned key >= 2^31 boxes a HeapNumber: 16 B per call (measured, torture control CV7: 1,048,584 B over 65,536 calls). This trace is scoped to that V8; other engines or versions are not claimed. The key 2^31 is STORED and queried at U = 2^31 + 1 with 0 B/op (torture V4: every argument and return stays below 2^30). YFastTrie adds one cold case: a representative >= 2^31 passed to the inner `add` / `delete` of a split, merge or borrow can box when that call is not inlined; the hot query and plain-update bodies stay 0 B in optimized code on keys < 2^30. RoaringSet's counting walks (`rank`, `select`, the counting set ops) differ: past 2^31 they can box more than once per call (their rows above). RoaringSet: `successor` (597 B of bytecode), `predecessor` (704 B), `add` (942 B) and `delete` (1002 B) are over the 460 B TurboFan inlining limit (pinned, V8 14.6, `test/RoaringBytecode.test.js`), so on keys in [2^31, 2^32) the returned key of `successor` / `predecessor` / `min` / `max` boxes: the torture control lanes read, per 65,536 calls, 2,097,144 / 2,097,144 / 1,048,568 / 1,048,568 B (successor / predecessor / min / max, about 32 / 32 / 16 / 16 B per call) on the direct layout and the same four values on the paged layout (REPORTED from the same verify run, its `hiExcess=` / `hiPaged=` fields; the gate is that each of these 8 controls must read > 0, not a value). `has` of a high key is 0 B from an inlined call site, and about 16 B per call from a non-inlined one (R0 measurement, ADR 0010, REPORTED). The torture steps that use keys >= 2^31 run on the transient lane only; the tracked-lane and bytecode figures are scoped to V8 14.6 (Node v26.8.2).

DETERMINISTIC numbers (2026-10-22, Node v26.8.2, every run of the named script):

- `npm run torture` (`node --expose-gc test/torture.mjs`): T0 runs 2,000,000 ops at U = 2^20 -> retained 0 B/op, transient 0.000 B/op, gc major 0 / minor 0; T1-T2 ok; T3's five must-fail controls (retain, box, growing, retained, gcKick) each flip (QUIET release verify run 2026-10-23, Node v26.8.2, 1 run; a count gate, not timing).
- vEBTree torture lanes V1-V5 (QUIET verify run 2026-11-03, load1 1.63 vs baseline 2.21, 12 cores, Darwin arm64, Node v26.8.2 / V8 14.6.202.34; V1 / V2 / V5 gave identical values in 3 logged runs and V3 / V4 / CV5-CV7 in 2; count gates, not timing; CV7 depends on a JIT inlining decision, so a non-flip at tf=UNCHECKED is INCONCLUSIVE, exit 2 NO-VERDICT): V1 2,000,000 mixed ops (add / has / delete / successor / predecessor / min / max) at U = 2^16 -> alloc 0 B/op, transient 0.000 B/op (limit 1024 B / 65536 ops), gc major 0 / minor 0, maxPauseMs 0.00; V2a 1,000,000 ops at U = 2^28 (depth 2, byteLength 33,718,804) -> alloc 0 B/op, and V2b (Worker) 200,000 ops, abGrowth 0; V3 (Worker) U = 2^25 + 3, delete-heavy, 3,493,888 ops with 1,746,944 deletes each refreshing a max (refreshes == deletes) -> alloc 0 B/op, transient 0.000 B/op; V4 U = 2^31 + 1 (byteLength 269,762,648), the key 2^31 stored (max 2147483648), every argument and return < 2^30 -> transient 0.000 B/op over 16 valid windows; V5 leak census (4096 create / drop cycles at U = 1024, 4096/4096 collected, size 0/0, 0 findings); the veb GATE segment: leak 0/0, alloc 0 B/op, transient 0.000 B/op, abGrowth 0. The nine must-fail controls CV1-CV9 each flip (CV7 bigSucc: a successor returning a key >= 2^31, nsExcess 1,048,584 B over 65,536 calls = 16 B per call, a boxed HeapNumber; CV9 v3WorkerBox: one box every 8th op on V3's step inside the V3 Worker). V3's Worker, its warm baseline ceiling and CV9 landed after that verify run: torture x3 on 2026-11-03, PRELIMINARY host, count gates, V3 alloc 0 B/op each time, 29 of 29 controls flip.
- XFastTrie torture lanes X0-X4 (QUIET verify run 2026-10-22, load1 1.32 vs baseline 2.21, 12 cores, Node v26.8.2, 1 run; the same counts hold on every run): X0a 2,000,000 ops at U = 2^20, C = 8192 and X0b 2,000,000 ops at U = 2^30, C = 8192 -> alloc 0 B/op, transient 0.000 B/op, gc major 0 / minor 0; X1 200,000 ops at U = 2^32, C = 8192 (byteLength 4,571,692, abGrowth 0, key 4294967295 returned); X2 reseed churn at U = 65536, C = 16, 50,000 cycles each: natural (kicks +2,000,000, reseedOps +50,000, tries +50,000) and forced (kicks +2,000,000, reseedOps +50,000, rebuilds +200,000) -> 0 B/op, abGrowth 0; X3 leak census (4096 create / drop cycles, 4096/4096 collected, 0 findings); X4's six must-fail controls (retain, box, a reallocating reseed, a dropped per-reseed snapshot, a retained set, xGcKick) each flip (QUIET release verify run 2026-10-23, Node v26.8.2, 1 run; a count gate, not timing).
- YFastTrie torture lanes Y0-Y4 (verify run 2026-10-25, Node v26.8.2, 1 run; load1 6.58 vs baseline 2.21 at its start, so a PRELIMINARY host, but these are COUNT gates, not timing): Y0a 2,000,000 ops at U = 2^20, C = 8192 and Y0b 2,000,000 ops at U = 2^30, C = 8192 -> alloc 0 B/op, transient 0.000 B/op, gc major 0 / minor 0 (with splits and merges firing inside the windows); Y1 split / merge storm at U = 65536, C = 664, 5,000 cycles (splits +200,000, merges +200,000, borrows +0) -> 0 B/op, abGrowth 0, and its transient twin Y1c (64 cycles per window, nsExcess 0); Y2 200,000 ops at U = 2^32, C = 8192 (byteLength 471,895, abGrowth 0, key 4294967295 returned) plus a straddle step with 32 keys >= 2^31 in the buckets, transient 0.000 B/op; Y3 leak census (4096 create / drop cycles, 4096/4096 collected, 0 findings); Y4's seven must-fail controls (retain, box, a reallocating split, a dropped per-split snapshot, a retained set, yGcKick, flatKeys) each flip (a count gate, not timing). Since 0.4.1 Y1b also allocation-gates borrows (torture, 2 runs, 2026-11-01, Node v26.8.2, load1 4.0-4.6 with other node processes busy, so a PRELIMINARY host, but these are COUNT gates): at U = 2^16 (w = 16, K = 32, h = 8), C = 43, one cycle is 43 adds + 43 deletes + clear() with a census of 1 split / 1 merge / 1 borrow per cycle -> `alloc=0 B/op over 5000 cycles (splits+5000 merges+5000 borrows+5000) window 1000 cycles splits+1000 merges+1000 borrows+1000 (census 1/1/1 per cycle) abGrowth=0 settled=true transient nsExcess=0 B / 256 cycles (limit 1024) ... badWindows=0 | ok`; Y4 gains two must-fail controls, CY8 AllocBorrow (56 B/op, flips the Y1b allocation gate) and CY9 noRefill (borrows +0, flips the borrows floor), so Y4 runs nine; Y0's split / merge coverage floor is checked per measureAllocs batch: every one of the 8 batches must contain at least 1 split AND at least 1 merge (the gated floor is 1 / 1, not the observed minimum); the cold replay of 2026-11-01 saw a minimum per batch of 12 / 12 at U = 2^20 and 3 / 3 at U = 2^30, an observation that gates nothing. No Y lane fires an inner reseed (XFastTrie's X2 covers kicks and reseeds). The torture lanes run 5 (T3) + 6 (X4) + 9 (Y4) + 9 (CV) = 29 must-fail controls in all for the first four members (18 in 0.4.0, with Y4 at seven); with RoaringSet's 19 (below) the total is 48.
- RoaringSet torture lanes R (the 0.6.0 verify run logged 2026-11-05 22:36 local, Node v26.8.2, 1 run, LogLogN.js 0bc05f40; the host was PRELIMINARY, load1 55.55 at its start vs baseline 2.21, but the lanes are COUNT gates; the eight hi.* box controls box only while the call is not inlined, a JIT decision the run does not check (`tf=UNCHECKED`), so a measured non-flip there (lane checks passing) prints INCONCLUSIVE and torture exits 2 (NO-VERDICT) unless something else FAILs: never a pass; an unmeasured one, and CR-box, stay FAIL; `test/torture.mjs` changed after this run in its verdict mapping only, the lanes are unchanged): `R RoaringSet lanes=93/93 churn=1/1 ctl=19/19 ... rangeExcess=-32/-32 B/65536 retention=2/2 ... leak=size 0/0 tf=UNCHECKED | ok`. The 93 gated lanes are 44 per layout (direct and paged, 88) plus 5 mixed-pair lanes, one Worker per (layout, family) job (18 jobs); each needs retained round 0 settled, transient excess < 1,024 B per 65,536 ops, gc major 0 and arrayBuffers growth 0. One paged page-churn lane (`churn.page`) sits outside the 93 (gc major 0 gated, its gc maxMs REPORTED). Retention is 4,096 create / drop cycles per layout (3 tracked per cycle). The 19 must-fail controls are CR-dupSrc, CR-box, CR-has, CR-conv, CR-abConv, CR-gcKick, CR-retain, CR-pageMap, CR-setops, CR-addRange, CR-rangeArr, and the four hi.successor / predecessor / min / max controls per layout; the per-lane TurboFan check is not run (`tf=UNCHECKED`, ni.* lanes REPORTED). RoaringSet has no `test/perf` file: `npm run test:perf` is unchanged at 72 tests. Since 0.8.0 (unreleased) setops and pair have 6 lanes each, 96 gated lanes in all: `roaring lanes=96/96 churn=1/1 ctl=19/19 ... rangeExcess=-32/-48 leak=size 0/0 tf=UNCHECKED | ok` (one `npm run torture` run, 2026-12-30 13:00 -> 13:03 local, Node v26.8.2, LogLogN.js 9fab1fb6, load1 2.23 -> 1.39, host QUIET at the start, load1 2.26 vs baseline 1.34).
- `npm run test:perf` also runs `test/perf/VEBTreePerf.test.mjs` (21 tests; allocation COUNTS only, never a timing threshold): 10 zero-alloc scenarios, every key, query and return below 2^30 (at U = 2^20: has, add+delete, successor, predecessor, min, max, successor-walk; at U = 2^16: add+delete; at U = 2^25 + 3: delete-heavy max-refresh churn where every delete removes the max; at U = 2^28: successor), and 3 must-fail teeth (a fresh-array loop must flip the scavenge lane only; GrowingVeb, whose `add` reallocates `_t`, must flip the grows counter and the arrayBuffers lane; SideBufferVeb, whose `add` grows ArrayBuffer memory off the tree, must flip the arrayBuffers lane only), each with an attribution test, plus a flag pin and its control and a coverage floor. The first test fails when vEBTree is not exported. PerfGate 15 + XFastTriePerf 17 + YFastTriePerf 19 + VEBTreePerf 21 = 72 tests in `npm run test:perf`.
- `npm run test:perf` also runs `test/perf/YFastTriePerf.test.mjs`: 9 zero-alloc scenarios (has, add+delete, split / merge churn, successor, predecessor, min, max, successor-walk at U = 2^20, successor at U = 2^32 (keys < 2^30)), each measured at N and k*N, the churn splitting and merging in both windows, and 3 must-fail teeth (a fresh-array loop must flip the scavenge lane only; GrowingYft, whose `_split` reallocates the `_bk` pool, must flip the grows counter and the arrayBuffers lane; SideBufferYft, whose `_split` grows ArrayBuffer memory off the columns, must flip the arrayBuffers lane only) = flag pin (2) + detector (1) + 9 scenarios + 3 teeth + attribution (3: the scavenge-only and arrayBuffers-only pins plus the GrowingYft grows + arrayBuffers pin) + coverage floor (1) = 19 tests; PerfGate 15 + XFastTriePerf 17 + YFastTriePerf 19 = 51/51 pass in the 2026-10-25 verify run (load1 6.58 at its start, PRELIMINARY host; these are allocation-count gates, Node v26.8.2, 1 run).
- `npm run test:perf` also runs `test/perf/XFastTriePerf.test.mjs`: 8 zero-alloc scenarios (has, add+delete, successor, predecessor, min, max, successor-walk at U = 2^20, successor at U = 2^32 (keys < 2^30)), and 3 must-fail teeth (a fresh-array loop, GrowingXft, SideBufferXft) = flag pin (2) + detector (1) + 8 scenarios + 3 teeth + attribution (1) + dual-lane (1) + coverage floor (1) = 17 tests; with PerfGate's 15, the 0.3.0 release verify run gave 32/32 pass (2026-10-23, quiet-lock QUIET, load1 2.84 at start vs baseline 2.21, Node v26.8.2, 1 run).
- `npm run test:perf` (`@zakkster/lite-perf-gate`), StratifiedBitset file `test/perf/PerfGate.test.mjs`: 7 zero-alloc scenarios (has, add+delete, successor, predecessor, min, max, successor-walk at U = 2^20) + 3 must-fail teeth + flag pin (2) + detector (1) + arrayBuffers attribution (1) + GATE key-set pin (1) = 15/15.

</details>

## Measured (reported)

The BOUND above is proven by the DETERMINISTIC counts. The numbers below are timing evidence on ONE host, not a law, and not in `npm run verify` (D8). There is no CI for this package: every timing claim is REPORTED only (a measurement with provenance that gates nothing), not a gated STATISTICAL claim.

Provenance for every row: 2026-10-22, MacBook-Pro (Apple M4 Pro, 12 cores), Node v26.8.2 / V8 14.6.202.34, darwin/arm64, shared host under quiet-lock, 1 run each.

### REPORTED: `npm run witness`, one run

Protocol (both lanes): K = 15 interleaved ABBA rounds; a "win" needs 13 of 15; one untimed re-warm block per round; a must-fail control; an A/A twin that must not declare a winner; a lite-adaptive DriftDetector over per-round probe timings (drift -> exit 2); load1 > 0.5 x cores -> exit 2. Exit 0 pass / 1 fail / 2 inconclusive (a HOST verdict).

FULL run 2026-10-22T02:00:07Z, load1 3.66 -> 3.71, wall 30.78 s, peak RSS 2.06 GB: EXIT 0 (pass).

n-sweep at w = 28 (U = 2^28), member `successor` vs a local `Uint32Array` binary search (the O(log n) foil): 15/0 wins at all nine n (1e3, 3e3, 1e4, 3e4, 1e5, 3e5, 1e6, 3e6, 1e7). Member medians 11.74-17.84 ns/op (no trend); binary search 32.22 ns/op (n = 1e3) -> 197.78 ns/op (n = 1e7). The member won at every tested n, so the crossover is at or below n = 1e3 (the smallest n tested); it is not a measured K.

U-sweep vs `NaiveFlatBitset` at n = 4096 (monotone verdict rule):

| w | member ns/op | NaiveFlatBitset ns/op | Verdict |
| --- | --- | --- | --- |
| 16 | 4.87 | 4.33 | none (member won 4/11) |
| 20 | 5.52 | 12.31 | win |
| 24 | 7.61 | 69.00 | win |
| 28 | 22.04 | 884.42 | win |

The w = 24 -> 28 jump coincides with level 0 growing to 32 MB (cache; an interpretation, not measured).

Controls: NaiveFlatBitset vs binary search at n = 1000, w = 28: 0/15 (must lose) ok. A/A member vs member at n = 4096, w = 20: 7/8, no winner, ok. Drift quiet over 225 probe rounds.

### REPORTED: `npm run witness:tier`, the level-0 peel

FULL run 2026-10-22T02:27:20Z, load1 4.79 (5-min 5.72), wall 0.39 s: EXIT 2 (PENDING, inconclusive). B = the live peel; A = the previous body (rev 00ba7e1) plus the same three `| 0` reads. ns/op medians:

| Scenario | B (peel) | A | Wins B/A | Verdict |
| --- | --- | --- | --- | --- |
| dense-succ (U 2^16, n 32768) | 3.63 | 4.10 | 15/0 | win (B 11.5% faster) |
| sparse-succ (U 2^20, n 4096) | 7.59 | 7.81 | 12/3 | none |
| dense-pred | 3.19 | 3.82 | 14/1 | win (B 16.5% faster) |
| sparse-pred | 6.70 | 6.68 | 8/7 | none |

No scenario lost. Control A x2 vs A: 0/15 ok. Drift quiet over 105 rounds. The exit 2 came from the dense-succ A/A (B vs its byte-identical twin): 1/14 at 3.64 vs 3.60, about a 1% difference on identical code, which K = 15 / need 13 resolves as a "winner". Sparse A/A 5/10 ok.

**Waiver, stated honestly:** the tier gate itself returned inconclusive; the peel ships by maintainer waiver (2026-10-22), on effect size (11.5% / 16.5% dense wins, about 10x the 1% A/A difference) and because no scenario lost. The follow-up is decided (ADR 0006 amendment): the XFastTrie A/B lane uses a 2% minimum-effect floor (`AB_EFFECT_FLOOR` in `test/helpers/abVerdict.mjs`); `tierVerdict` itself is unchanged.

### REPORTED: `npm run witness:xft` (XFastTrie), release run

The XFastTrie lane (`node test/witness.mjs --xft`; `--smoke` is a counts-only smoke) runs a U-sweep, an n-sweep, an update fit and latency, A/B-timing XFastTrie `successor` against StratifiedBitset (abVerdict: 2% effect floor on every "win" and A/A flag) and, as a REPORTED point verdict with no floor, against a local `Uint32Array` binary search (exit 0 pass / 1 fail / 2 inconclusive). Its timing numbers are REPORTED from one release run (below) and are not in `npm test`; the smoke gate (`test/XftWitness.test.js`) asserts counts and strings, never a timing value. Before round 1 the untimed probe tier-up runs in a GC window (gc.major 0, arrayBuffers growth 0 B, both zero tolerance); a violation prints FAIL and exits 1, also in smoke.

<!-- XFT-WITNESS-BEGIN -->
**One run, a measurement, not a law (REPORTED).** 2026-10-23 (log ISO 2026-10-22T23:27:09Z), Apple M4 Pro, 12 cores, Node v26.8.2 (V8 14.6.202.34-node.28), darwin/arm64, quiet-lock QUIET (load1 2.72 at start, 2.77 at end, baseline 2.21), 1 run, K 15, need 13, floor 0.02, 65536 queries per block, HEAD c930000, LogLogN.js sha256 ee895d54, wall 28.66 s, exit 0 (decision PASS). No CI runs this lane; ns/op medians, ratio = XFastTrie / comparator, so a ratio above 1 means XFastTrie is slower.

**What PASS means here.** XFastTrie LOSES every successor A/B scenario against StratifiedBitset (all 11 verdicts are `lose`, 0 wins / 15 losses of K 15 each). `decision PASS` (exit 0) does not say XFastTrie is faster. It says the run was valid: load1 at most 0.5 x cores, no drift, no A/A winner above the floor, and the double-work control lost as it must (so the verdict can fail). Per-scenario win/lose verdicts do not set the exit code.

n-sweep at w 28 (successor; "vs SB" is the A/B scenario, "vs u32" a REPORTED point verdict against a local `Uint32Array` binary search, its ratio being the XFastTrie median of the interleaved u32 pair over the u32 median, also `lose` 0 / 15 / 0 at every n):

| n | XFastTrie | StratifiedBitset | ratio vs SB | XFastTrie (u32 pair) | u32 binary search | ratio vs u32 |
| --- | --- | --- | --- | --- | --- | --- |
| 1000 | 102.25 | 23.63 | 4.3264 | 101.57 | 30.89 | 3.2882 |
| 3000 | 106.47 | 22.46 | 4.7413 | 105.98 | 37.64 | 2.8154 |
| 10000 | 119.52 | 21.25 | 5.6230 | 118.79 | 44.54 | 2.6674 |
| 30000 | 130.97 | 21.29 | 6.1506 | 122.62 | 51.19 | 2.3955 |
| 100000 | 156.37 | 21.24 | 7.3631 | 157.42 | 65.32 | 2.4099 |
| 300000 | 264.49 | 21.63 | 12.2259 | 251.53 | 78.31 | 3.2120 |
| 1000000 | 397.08 | 16.89 | 23.5067 | 400.47 | 93.94 | 4.2630 |

U-sweep at n 4096 (XFastTrie vs StratifiedBitset; every cell 0 / 15 / 0, `lose`):

| w | successor XFastTrie | successor SB | successor ratio | add+delete XFastTrie | add+delete SB | add+delete ratio |
| --- | --- | --- | --- | --- | --- | --- |
| 16 | 87.16 | 5.30 | 16.4483 | 326.63 | 3.32 | 98.2686 |
| 20 | 100.18 | 5.58 | 17.9664 | 462.00 | 4.42 | 104.5031 |
| 24 | 110.41 | 8.20 | 13.4708 | 597.84 | 7.41 | 80.7244 |
| 28 | 113.88 | 20.78 | 5.4801 | 709.44 | 19.38 | 36.6041 |

Fits (REPORTED timing; the O(w) update bound itself is proven by the exact touch counts in `test/XftCount.test.js`, DETERMINISTIC): successor vs log2(w) slope 34.08 ns/doubling, R^2 0.9755; successor vs w slope 2.2596 ns/bit, R^2 0.9454; add+delete vs w slope 32.1067 ns/bit, R^2 0.9979; add+delete vs log2(w) slope 476.58 ns/doubling, R^2 0.9976.

Controls: the A/B control (XFastTrie x2, double work, vs XFastTrie, n 4096 w 20) ratio 2.0050, 0 / 15 / 0, must lose and did. A/A (n 4096 w 20): successor 7 / 8 / 0 ratio 0.9947, add+delete 9 / 6 / 0 ratio 0.9912 (no winner above the floor). Drift: false over 375 probe rounds. COVERAGE: n-sweep 7 points, U-sweep 4 widths, ABBA runs 25 / 25, probe rounds 375, latency runs 22 / 22, A/B scenarios 11, pre-pass queries 1667825, gc window blocks 16 / 16.
<!-- XFT-WITNESS-END -->

### REPORTED: `npm run witness:yft` (YFastTrie), release run

The YFastTrie lane (`node test/witness.mjs --yft`) runs an n-sweep at w = 28 and a U-sweep at n 4096 A/B-timing YFastTrie `successor` against XFastTrie (abVerdict: 2% effect floor on every "win" and A/A flag; the only A/B pair), and REPORTS (no verdict) the add+delete lane, the foils (lite-logn SortedArray and Scapegoat, lite-o1 EliasFano and BitSet, a local `Uint32Array` binary search), per-op latency, and a TAIL run per width. `--yft --smoke` is a counts-only smoke gated by `test/YftWitness.test.js` in `npm test` (counts and strings only; five must-fail fakes, `test/fakes/yftw-*`: empty, exit 1, garbage, kill, NaN). The timed lane is not in `npm test`, and its exit code (0 pass / 1 fail / 2 inconclusive) is never a release gate. Before round 1 the untimed probe tier-up runs in a GC window (gc.major 0, arrayBuffers growth 0 B, zero tolerance).

**The tail.** For each w in 16, 20, 24, 28 the lane fills M = 4096 keys and drains them (8192 ops; keys from a fixed tail seed, 0x7A170000 + w), replays them once untimed in a GC window, then times every op on a second instance. The MAX single-op time is PRINTED with its attribution (kind: reseed > split > merge, which includes a borrow > plain) and is REPORTED only: NO timing verdict. The stated bound is the count-gated WORK bound (`test/YftCount.test.js`, DETERMINISTIC): a split / merge / borrow moves at most 2w words and an inner reseed makes at most 32 tries.

<!-- YFT-WITNESS-BEGIN -->
**One run, a measurement, not a law (REPORTED).** 2026-10-25, Apple M4 Pro, 12 cores, Node v26.8.2 (V8 14.6.202.34-node.28), darwin/arm64, quiet-lock QUIET (load1 2.63 at start, 2.98 at end, baseline 2.21), 1 run, K 15, need 13, floor 0.02, 65536 queries per block, HEAD 568cd25, LogLogN.js sha256 7ecfe459, wall 38.46 s, exit 0 (decision PASS). No CI runs this lane; ns/op medians, ratio = YFastTrie / comparator, so a ratio below 1 means YFastTrie is faster. The clock granularity is 41.00 ns (zero deltas 6.40% of 131072 pairs), so differences of a few ns/op are inside it.

n-sweep at w 28 (successor; "vs XFT" is the A/B scenario, wins / losses / ties of K 15; byteLength is the instance's, C = n + 1):

| n | YFastTrie | XFastTrie | ratio vs XFT | wins / losses / ties | byteLength YFT / XFT | YFT B per key |
| --- | --- | --- | --- | --- | --- | --- |
| 1000 | 94.48 | 103.21 | 0.9154 | 15 / 0 / 0 | 57,970 / 544,984 (0.1064) | 57.97 |
| 3000 | 107.02 | 109.96 | 0.9732 | 12 / 3 / 0 | 128,469 / 1,048,216 (0.1226) | 42.82 |
| 10000 | 112.20 | 122.05 | 0.9193 | 14 / 1 / 0 | 449,977 / 3,741,368 (0.1203) | 45.00 |
| 30000 | 125.93 | 128.07 | 0.9833 | 12 / 3 / 0 | 1,520,573 / 13,140,024 (0.1157) | 50.69 |
| 100000 | 147.27 | 160.88 | 0.9154 | 15 / 0 / 0 | 3,610,789 / 25,055,608 (0.1441) | 36.11 |
| 300000 | 166.11 | 275.94 | 0.6020 | 15 / 0 / 0 | 11,895,387 / 85,389,432 (0.1393) | 39.65 |
| 1000000 | 207.34 | 400.45 | 0.5178 | 15 / 0 / 0 | 40,784,747 / 284,630,264 (0.1433) | 40.78 |

For n above 1,000,000 XFastTrie is not built; the REPORTED comparator is a local `Uint32Array` binary search: n = 3,000,000 YFastTrie 336.45 vs 110.80 (ratio 3.0364, 0 / 15 / 0), n = 10,000,000 YFastTrie 499.93 vs 174.63 (ratio 2.8628, 0 / 15 / 0); byteLength YFastTrie 95,089,088 B and 319,233,120 B (31.70 and 31.92 B per key). YFastTrie is SLOWER than that binary search at every n: the foil successor medians at n = 1000 .. 10,000,000 are `Uint32Array` 28.50 .. 156.97, SortedArray 37.46 .. 226.93, EliasFano 99.70 .. 158.17 ns/op (Scapegoat 40.60 .. 214.40 up to n = 1,000,000; BitSet n/a, U > 2^25).

U-sweep at n 4096 (YFastTrie vs XFastTrie; successor A/B, add+delete REPORTED):

| w | successor YFT | successor XFT | successor ratio | wins / losses / ties | add+delete YFT | add+delete XFT | add+delete ratio | byteLength YFT / XFT |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 16 | 94.73 | 90.70 | 1.0444 | 0 / 15 / 0 | 230.73 | 331.84 | 0.6953 | 192,727 / 688,440 |
| 20 | 99.72 | 107.57 | 0.9270 | 15 / 0 / 0 | 241.52 | 457.96 | 0.5274 | 164,828 / 1,114,488 |
| 24 | 104.82 | 118.65 | 0.8834 | 15 / 0 / 0 | 252.73 | 585.56 | 0.4316 | 190,760 / 1,540,536 |
| 28 | 105.29 | 119.61 | 0.8803 | 15 / 0 / 0 | 260.28 | 725.69 | 0.3587 | 216,843 / 1,966,584 |

Reading the successor cells: YFastTrie wins 5 of the 7 n-sweep A/B cells outright (K 15, need 13), 2 (n = 3000, 30000) are no verdict (12 / 3 / 0), and at w = 16 it LOSES (ratio 1.0444, 0 / 15 / 0, the worst A/B successor cell). The A/A twin (YFastTrie vs itself, n 4096, w 20) read ratio 1.0112 on successor (6 / 9 / 0) and 1.0108 on add+delete (2 / 13 / 0), so a ratio within about 0.989 .. 1.012 is the noise of identical code; the 0.9732 and 0.9833 cells sit just outside it and did not reach need 13. The double-work control (YFastTrie x2 vs YFastTrie, n 4096, w 20) read ratio 2.0061, 0 / 15 / 0, and lost as it must.

Fits (REPORTED timing; the work bounds themselves are proven by the exact counts in `test/YftCount.test.js`, DETERMINISTIC; four widths only, so the two axes are not separable at this resolution): successor vs log2(w) slope 13.91 ns/doubling, R^2 0.9497; successor vs w slope 0.9199 ns/bit, R^2 0.9158; add+delete vs log2(w) slope 37.14 ns/doubling, R^2 0.9977; add+delete vs w slope 2.4964 ns/bit, R^2 0.9932.

Tail MAX (one run, REPORTED, no timing verdict; M = 4096, fill + drain = 8192 timed ops per width; max/p50 from the printed bars):

| w | MAX ns | op # / phase | kind | per-kind max: plain / split / merge | p50 / p99 | max / p50 | splits / merges / borrows | inner kicks / reseeds |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 16 | 5,917 | #2971 / fill | plain | 5,917 / 2,000 / 2,208 | 165.69 / 539.24 | 35.7 | 181 / 181 / 1 | 0 / 0 |
| 20 | 52,542 | #6102 / drain | merge | 18,833 / 11,292 / 52,542 | 252.18 / 871.46 | 208.4 | 146 / 146 / 0 | 0 / 0 |
| 24 | 12,416 | #6417 / drain | plain | 12,416 / 1,542 / 12,208 | 210.64 / 837.29 | 58.9 | 115 / 115 / 2 | 0 / 0 |
| 28 | 9,416 | #1429 / fill | plain | 9,416 / 4,709 / 2,583 | 165.69 / 742.61 | 56.8 | 105 / 105 / 2 | 0 / 0 |

The worst row is w = 20: a 52,542 ns merge, 208 times the p50. Three of the four MAX rows are tagged `plain` (no restructure, no reseed fired in the op), so no restructure or reseed is attributed to them (their cause is not measured); the one restructuring MAX (w = 20, merge) is also the largest. No reseed fired in any tail run (inner reseeds 0), so that attribution class is empty here. Latency (lite-sketch DDSketch, alpha 0.01, 65536 samples per point): successor p50 125.22 .. 584.15 ns, p99 165.69 .. 1,002.43 ns, add p50 125.22 .. 584.15 ns, p99 210.64 .. 1,300.09 ns; the 125.22 ns floor is the timer's quantisation. The per-op MAX over all sweep points ran from 9,625 ns (add, n = 3000) to 934,541 ns (add, n = 3,000,000, kind plain) and 828,625 ns (successor, n = 1,000,000): single-op outliers, not an O(1)-per-op figure.

Coverage: n-sweep 9 points (A/B 7), U-sweep 4 widths, ABBA runs 20 / 20, probe rounds 300, latency runs 26 / 26, foil medians 53 / 53, tail runs 4 / 4, A/B scenarios 11, pre-pass queries 4,586,587, gc window blocks 16 / 16, gc tail windows 4 / 4, retention 4 / 4 tail cycles (8 instances tracked, 8 collected). Drift: false over 300 probe rounds.
<!-- YFT-WITNESS-END -->

### REPORTED: `npm run witness:veb` (vEBTree), four QUIET runs

The vEBTree lane (`node test/witness.mjs --veb`) A/B-times vEBTree `successor` / `predecessor` / `min` / `max` and `add` + `delete` against StratifiedBitset on the same keys in 38 scenarios in four families (abVerdict: 2% effect floor on every "win" and A/A flag; K 15 interleaved ABBA rounds, need 13), and REPORTS (no verdict) per-op latency, fits against log2(w) and w, and a MAX single-op tail of vEBTree against YFastTrie. The families: C7 (w 16 .. 24, random and leaf-far keys; informs a future per-leaf-summary member), PAR (w 28 and 32), SH1 (w 16, 24 and 32, band keys; informs a future S-H1 StratifiedBitset variant member) and PRED (w 16 and 32). `--veb --smoke` is a counts-only smoke gated by `test/VebWitness.test.js` in `npm test` (counts and strings only). The timed lane is not in `npm test`; its exit code (0 pass / 1 fail / 2 inconclusive) is never a release gate, and no CI runs it.

<!-- VEB-WITNESS-BEGIN -->
**Four runs, a measurement, not a law (REPORTED).** 2 runs at 2026-11-03T03:20Z (the build before G3-B5, exit 2 PENDING: the per-round drift detector tripped) and 2 runs at 04:25Z (the G3-B5 build, exit 0 PASS). The timed bodies are byte-identical across the two builds; G3-B5 changed only the drift feed. Apple M4 Pro (12 cores), each run `quiet-lock run --strict`, QUIET (load1 at admission 2.23 / 2.42 / 2.91 / 2.84 vs baseline 2.21), Node v26.8.2 (V8 14.6), 4 runs, K 15 ABBA rounds, need 13, floor 0.02 (`AB_EFFECT_FLOOR`), D-host none (never a release gate; no host-free law is claimed). Each ratio is vEBTree ns/op over StratifiedBitset ns/op on the same keys, so a ratio below 1 means vEBTree is faster; it is quoted as the min-max range over the 4 runs. WIN / LOSE is written only where all 4 printed abVerdict verdicts agree; otherwise the cell is "mixed across runs".

**Reading.** StratifiedBitset reads fewer words outside min / max and header-decided successor / predecessor; vEBTree is the textbook O(log log U) member. The bound itself is proven by exact counts (`test/VebCount.test.js`, DETERMINISTIC), not by this table. Of the 38 cells, 32 have four agreeing verdicts and 6 are mixed across runs.

| Family | Cells (n; workload) | Ratio, min-max of 4 runs | Verdict |
| --- | --- | --- | --- |
| C7 successor, w 16 | 3 (random n 64, random n 4096, leaf-far n 64) | 1.94 .. 3.36 | LOSE |
| C7 add+delete, w 16 | 3 (same) | 3.51 .. 5.26 | LOSE |
| C7 successor, w 20 | 3 (random n 64, random n 4096, leaf-far n 1024) | 2.63 .. 4.63 | LOSE |
| C7 add+delete, w 20 | 3 (same) | 5.00 .. 6.65 | LOSE |
| C7 successor, w 24 | 3 (random n 64, random n 4096, leaf-far n 4096) | 2.56 .. 5.05 | LOSE |
| C7 add+delete, w 24 | 3 (same) | 4.32 .. 6.77 | LOSE |
| PAR add+delete, w 28 | 1 (random n 4096) | 2.71 .. 4.15 | LOSE |
| PAR add+delete, w 32 | 1 (random n 4096) | 1.89 .. 2.88 | LOSE |
| PAR successor, w 28 | n 64 | 0.87 .. 1.69 | mixed across runs |
| PAR successor, w 28 | n 4096 | 0.96 .. 1.69 | mixed across runs |
| PAR successor, w 32 | n 64 | 0.84 .. 1.55 | mixed across runs |
| PAR successor, w 32 | n 4096 | 0.70 .. 1.09 | mixed across runs |
| PRED predecessor, w 16 | random n 4096 | 1.90 .. 1.95 | LOSE |
| PRED predecessor, w 32 | random n 4096 | 0.77 .. 1.19 | mixed across runs |
| SH1 min, w 16 | band n 4096 | 0.37 .. 0.47 | WIN |
| SH1 max, w 16 | band n 4096 | 0.40 .. 0.47 | WIN |
| SH1 successor past max, w 16 | band n 4096 | 0.95 .. 0.99 | mixed across runs |
| SH1 predecessor below min, w 16 | band n 4096 | 1.14 .. 1.21 | LOSE |
| SH1 min, w 24 | band n 4096 | 0.29 .. 0.36 | WIN |
| SH1 max, w 24 | band n 4096 | 0.30 .. 0.42 | WIN |
| SH1 successor past max, w 24 | band n 4096 | 0.60 .. 0.65 | WIN |
| SH1 predecessor below min, w 24 | band n 4096 | 0.72 .. 0.76 | WIN |
| SH1 min, w 32 | band n 4096 | 0.21 .. 0.22 | WIN |
| SH1 max, w 32 | band n 4096 | 0.22 .. 0.27 | WIN |
| SH1 successor past max, w 32 | band n 4096 | 0.26 .. 0.46 | WIN |
| SH1 predecessor below min, w 32 | band n 4096 | 0.40 .. 0.69 | WIN |

The cells in the table add up to 38 (18 C7, 6 PAR, 2 PRED, 12 SH1). Every add+delete cell is a LOSE in all 4 runs; the PAR successor cells at w 28 and 32, the w 32 PRED predecessor cell and the w 16 SH1 successor past max cell are the six whose printed verdict changed from run to run.

**MAX tail (REPORTED, NO timing verdict).** vEBTree against YFastTrie on the same keys (a fixed tail seed per width), M 4096, fill + drain, w 16 .. 28; the MAX single-op time is a noisy statistic and moves a lot between runs. Ranges over the 4 runs, ns:

| w | vEBTree max | vEBTree p50 | YFastTrie max | YFastTrie p50 |
| --- | --- | --- | --- | --- |
| 16 | 875 .. 14,542 | 82.28 | 100,625 .. 150,583 | 415.78 .. 459.51 |
| 20 | 792 .. 63,041 | 82.28 .. 125.22 | 13,958 .. 28,667 | 290.07 .. 415.78 |
| 24 | 1,792 .. 33,291 | 125.22 .. 252.18 | 24,791 .. 97,208 | 415.78 .. 459.51 |
| 28 | 583 .. 12,208 | 125.22 .. 252.18 | 16,250 .. 203,959 | 415.78 .. 713.49 |

Over all four widths: vEBTree max 583-63,041 ns; YFastTrie max 13,958-203,959 ns. The 82.28 .. 125.22 ns p50 values are at the timer's quantisation. No fit or latency number from this lane is quoted here.
<!-- VEB-WITNESS-END -->

### REPORTED: `npm run witness:roar` (RoaringSet), one QUIET run

The RoaringSet lane (`node --expose-gc test/witness-roar.mjs`) A/B-times RoaringSet `has` / `add` / `delete` / `successor` / `predecessor` / `min` / `max` against StratifiedBitset on the same keys, K 15 interleaved rounds per cell, with an A/A control per cell (a second identical StratifiedBitset must read 0.9 .. 1.1, else the cell is INCONCLUSIVE and prints no number). Columns: RS-D is the direct layout at w 16 / 20 / 24 / 28 / 32, RS-P the paged layout at w 32, and mix-D / mix-P run both layouts through ONE shared call site at w 32. `--smoke` is the counts-only wiring gate in `npm test` (`test/RoarWitness.test.js`); the timed run is not in `npm test` and its exit code is never a release gate.

<!-- ROAR-WITNESS-BEGIN -->
**One run, a measurement, not a law (REPORTED, gates nothing).** 2026-11-06 (00:56Z), `quiet-lock run --strict`, host QUIET (load1 2.53 at start, 2.92 at end, baseline 2.21; no other busy `node` at start or end), Apple M4 Pro (12 cores), darwin/arm64, Node v26.8.2 / V8 14.6.202.34-node.28, LogLogN.js 0bc05f40, harness `test/witness-roar.mjs` f78b5048, 1 run, wall 78.61 s, exit 0. 147 cells (105 direct, 21 paged, 21 mixed), 144 conclusive; the 3 INCONCLUSIVE cells (A/A drift) are direct w 16 n 64 predecessor, direct w 28 n 4096 delete and direct w 28 n 65536 delete. The harness's x2 control (a column doing StratifiedBitset `successor` twice per query, w 16, n 4096) read x1.695 in its [1.6, 2.4] band, so the harness resolved a 2x step in this run. These ratios were measured on the 0.6.0-cycle engine (LogLogN.js 0bc05f40, 2026-11-06), before the 0.7.0 offset-LUT array search, and were not re-measured for 0.7.0.

Each number is the LOWER median, over the conclusive cells of that op and column, of the cell's median ratio RoaringSet ns/op over StratifiedBitset ns/op on the same keys: a ratio above 1 means RoaringSet was slower than StratifiedBitset in this run, below 1 faster. Cells per entry in brackets.

| Op | RS-D | RS-P | mix-D | mix-P |
| --- | --- | --- | --- | --- |
| has | x6.06 (15) | x2.12 (3) | x1.69 (3) | x2.12 (3) |
| add | x8.35 (15) | x4.01 (3) | x2.17 (3) | x3.27 (3) |
| delete | x8.17 (13) | x7.66 (3) | x1.77 (3) | x7.66 (3) |
| successor | x1.95 (15) | x1.04 (3) | x0.92 (3) | x1.00 (3) |
| predecessor | x1.46 (14) | x0.83 (3) | x0.75 (3) | x0.86 (3) |
| min | x0.64 (15) | x0.50 (3) | x0.42 (3) | x0.50 (3) |
| max | x0.62 (15) | x0.49 (3) | x0.40 (3) | x0.49 (3) |

The mixed-layout rows compare the shared call site with the monomorphic one at w 32 (3 of 3 cells each; mixed / mono, above 1 = the shared site was slower):

| Op | mixed / mono, direct | mixed / mono, paged |
| --- | --- | --- |
| has | 0.971 | 0.999 |
| add | 1.071 | 0.815 |
| delete | 1.086 | 1.000 |
| successor | 1.029 | 0.968 |
| predecessor | 1.063 | 1.033 |
| min | 0.856 | 1.005 |
| max | 0.841 | 0.996 |

**Reading.** In this run the worst group was `add` on the direct layout (x8.35, 15 cells), then `delete` on the direct layout (x8.17, 13 cells) and paged / mix-P (x7.66); RoaringSet was slower than StratifiedBitset on `has`, `add` and `delete` in every column, slower on direct `successor` (x1.95), level on paged (x1.04) and faster on `min` / `max` in every column and on `predecessor` in the paged and mixed columns (x1.46 on RS-D). RoaringSet is the compressed member (space is set by its pools), not a speed win over a flat bitset. The harness checks that every cell's K rounds ran inside one GC window with gc major 0 and arrayBuffers growth +0 B (147 of 147 windows). This is one run on one host; no ratio here is a gated claim.
<!-- ROAR-WITNESS-END -->

### REPORTED: fits, foils and latency (from the witness log, gates nothing)

- **Fits.** Measured against the U-sweep: vs log2(w) slope 18.92 ns/doubling, R^2 0.6589; vs w slope 1.3407 ns/bit, R^2 0.7293. The w axis fits better, as expected for an O(log_32 U) member whose level count `ceil(w/5)` is linear in w (ADR 0004 Amendment 1). StratifiedBitset does NOT claim a log2(w) line; "log2(w) must win" belongs to the strict O(log log U) members, proven there by COUNTS. No R^2 floor or slope band is gated.
- **Foils at n = 1e7, w = 28 (ns/op):** lite-logn SortedArray 273.71, Treap 927.84, SkipList 1166.44; lite-o1 EliasFano 173.21; lite-o1 BitSet n/a (U > 2^25).
- **Against lite-o1 BitSet at n = 4096, w = 16..24:** BitSet 4.28-4.82 ns/op vs the member 4.87-7.61 ns/op. BitSet is faster where it applies.
- **Latency** (lite-sketch DDSketch, alpha 0.01, 65536 samples per point): p50 125.22 ns at every n -- the timer's quantisation, not the op cost (about 12-18 ns/op); p99 210.64-290.07 ns; max 6,792-49,000 ns (single-op outliers; scheduler / GC of the harness, not attributed).

## Design decisions worth knowing

- **D1: `-0` aliases key 0.** One key, one bit.
- **D5: iteration is the successor walk.** No `forEach`, no iterator (except that RoaringSet also has `forEach`, since 0.8.0, unreleased).
- **D6: fixed universe, fail closed.** `add(x >= U)` throws, there is no resize; queries with a bad key return `false` / `undefined` and touch no word.
- **D9: strict successor / predecessor.** `successor(x)` is the smallest key > x, never >= x; use `has(x) ? x : successor(x)` for "at or after".
- **D10: the level-0 peel only.** A/B-gated (see the tier section above); a `_tier` dispatch and bulk ops were rejected.
- **Amendment 1 (ADR 0004): counts are the hard gate.** The bound is proven by exact word-read counts (D7, counting Proxy over the shipped `_bits`); timing fits are REPORTED, never gated.
- **D8: the witness is out of `verify`.** It is release-time, needs a quiet host, and has a HOST verdict (exit 2) that `verify` cannot express.
- **XFastTrie: fixed capacity, early-stop updates, poison-then-clear (ADR 0007).** `add` of a new key at `size === capacity` throws and writes nothing; the update walk stops at the shorter common prefix with the thread neighbours (`w - m` touches); a failed rollback poisons the instance until `clear()`; the cuckoo seeds are fixed, so adversarial keys can force kicks and reseeds (correctness holds, time suffers).
- **Plain x-fast, y-fast on top, not z-fast (ADR 0008).** Queries binary-search the prefix lengths over hash probes; the O(n)-space member is a y-fast trie (an x-fast trie over O(n/w) separator representatives plus bounded sorted buckets). A z-fast trie (fewer probes per update, more machinery) is decided against for now and stays future work.
- **YFastTrie: deterministic buckets, no RNG, claim worded exactly (ADR 0008).** Policy w = ceil(log2 U), K = 2w, h = ceil(w/2); split at K, merge or borrow at h; queries O(log log U); updates O(log log U) probes plus at most 2w - 1 contiguous word moves; split / merge / borrow amortized, never "expected". A split or borrow whose inner add stalls throws with the set unchanged.
- **vEBTree: flat, worst-case, published with its loss row (ADR 0009).** One `Uint32Array`, leaf cutoff w <= 8, a per-width split (lo = 8, or 16 above w = 24), a `[min, max]` header with min not stored in its cluster, a trimmed root; it is expected to LOSE to StratifiedBitset on work per operation wherever one word answers, and to WIN on `min` / `max`, and that verdict per operation is gated by `test/VebCount.test.js`, never written as counts in prose. Timing is REPORTED only (`npm run witness:veb`): StratifiedBitset reads fewer words outside min / max and header-decided successor / predecessor; vEBTree is the textbook O(log log U) member. Full record: [`decisions/0009-veb-flattening.md`](./decisions/0009-veb-flattening.md).
- **RoaringSet: fixed pools, one class, direct or paged chunk table (ADR 0010).** Chunks of 65,536 keys, each in the container kind that fits its keys (single / small array / array / bitmap / runs / small runs / full), promote / demote with hysteresis (DEMOTE_SMALL 32, DEMOTE_BITMAP 2048); every pool is preallocated and never grows, so `add` and `delete` can throw on pool exhaustion with the set unchanged (P-2); the layout is paged only when the paged metadata is strictly smaller than 11 C, so the default constructor is direct at every U (Q-1); `addRange` and `runOptimize` are the documented clustered-ingestion path, `add` never re-encodes (P-3); keys >= 2^31 box on a non-inlined return and are documented, not capped (P-1); no iterator, rank or select in 0.6.0 (Q-5). Timing is REPORTED only (`npm run witness:roar`). Full record: [`decisions/0010-roaringset.md`](./decisions/0010-roaringset.md).
- **Optional seed on both tries (ADR 0007 Amendment 1, ADR 0008).** `new XFastTrie(U, C, seed?)` / `new YFastTrie(U, C, seed?)`: a uint32 integer, omitted / `undefined` / 0 = the defaults bit for bit, `clear()` restores the constructed state including the seed, never random by default.
- **Key guard: an always-Smi pre-check (ADR 0011).** Every class keeps `_lo = min(U - 1, 2^30 - 1)` and the key guard reads `!(x <= this._lo) && !(x < this._u)`, so for an in-range key below 2^30 it never loads the universe field, which V8 may store as a HeapNumber. The StratifiedBitset and RoaringSet `successor` bound checks read `!(x < this._lo) && ..`. A missing or NaN `_lo` or `_u` fails closed (no public API makes such an instance). Cost: 10 bytes of bytecode per guarded method, 20 at the StratifiedBitset and RoaringSet `successor`. Full record: [`decisions/0011-boxfree-key-guard.md`](./decisions/0011-boxfree-key-guard.md).

See [`decisions/`](./decisions) for the full records.

## Testing

`node:test` only, zero runtime deps. `npm test`: 1681 tests, 1680 pass, 1 skipped (the opt-in DEEP small-scope run), 0 fail (DETERMINISTIC; one full parallel run, 2026-12-28, exit 0, Node v26.8.2, host PRELIMINARY, load1 2.65 at the start vs baseline 1.34, on the bytes of commit 16e5f83, the last one before the 0.7.2 version edit). `npm run verify` also runs `gates:bytecode` and `test:liteutils` (26 tests, 26 pass, 0 fail, 0 skipped; 2026-12-25, Node v26.8.2, 1 run, host PRELIMINARY, load1 2.69 -> 6.08). It covers, for StratifiedBitset, exact counts (Count), a seeded oracle fuzz (Oracle), sibling oracles (lite-o1 BitSet.nextSet for U <= 2^25, lite-o1 EliasFano.nextGEQ, lite-logn Scapegoat + SortedArray; 0 divergences, each with a must-fail control), FastBit32Cross, Space, TierParity, the witness / tier verdict functions on injected vectors, and the `QaAudit` block (VERSION trinity, frozen export surface, six-file pack, author spelling, ASCII, plus an XFastTrie coercion / boundary block). For XFastTrie: `XftVectors` (15 seeded streams replayed against a stored cut, cross-checked against StratifiedBitset, with a `>=` mutant control), `XftCount` (exact touches through a counting Proxy over all eight columns, with six must-fail mutant controls plus a hang control), `XFastTrie` / `XFastTrieBoundary` / `XFastTrieOracle` (behavior, boundary keys, seeded oracle fuzz), `XFastTrieSpace` (byteLength pins and the identity of every column), `XftBytecode` (every hot body <= 460 B), `Parity` (the StratifiedBitset region of the file is byte-pinned to the 0.8.0 development build, sha256 e324f78b..., re-cut from the 0.2.0 bytes), `AbVerdict` (the 2% effect floor), `XftWitness` (the `--xft --smoke` gate, counts and strings only), and `XftSeed` (the optional seed: validation, seed 0 == omitted, the `xft-seed.json` replay, `clear()` restoring the constructed seeds). For YFastTrie: `YftVectors` (seeded streams replayed against an independent policy model, size-band histograms), `YftCount` (exact touches, `_bk` / `_bn` reads and word moves through a counting Proxy over all ten columns, with seven must-fail mutant controls plus a hang control), `YFastTrieOracle` / `YFastTrieBoundary` (the policy invariants, the failure modes, bad keys, key 4294967295, 'YFastTrie is full', poison and revive, against sibling oracles), `YFastTrieSpace` (the byteLength formula from a test-owned model), `YftBytecode` (every hot body <= 460 B), `YftSmallScope` (exhaustive small-scope BFS at w = 4, U = 12..16: Set oracle + invariant walker, the oracle set compared on every dedup hit, split / merge / borrow / full-capacity floors, three must-fail mutants), `InliningTool` (the lite-utils inlining-budget-diff bin through `lu-pair` on canned fixture drivers, DETERMINISTIC part only, 11 tests), `LiteUtils` (the lite-utils 1.4.2 bin wiring, nine bins, 31 tests), `ImportAudit` (the `sideEffects: false` gate: lite-utils `import-audit` reads `LogLogN.js` `VERDICT CLEAN`, with static checks that `main` and every non-`types` `exports['.']` condition resolve to it, and must-fail controls through the same judge; 20 tests; a module that only writes to stdout at import audits CLEAN, so that is not caught), `LuPair` (the `lu-pair` verdict judge against fake bins, with must-fail rows, 17 tests), `AllocReport` (the `alloc-report` verdict judge for the `--zero` lane against a fake bin, 31 must-fail rows, plus 8 shape rows over the six `test/tools/alloc-*.mjs` drivers; 39 tests), and `YftWitness` (the `--yft --smoke` gate, counts and strings only, five must-fail fakes). For vEBTree: `VEBTree` (units and boundaries at several universes, the exact `byteLength` table, `clear()` against a fresh layout, a U = 2^31 + 12345 run against the reference, and the U = 2^32 empty-encoding assertion in its own Worker, with must-fail mutants), `VebRef` (the test-only recursive reference against a plain `Set` oracle and the research sketch, with must-fail reference mutants), `VebVectors` (the stored `veb-g1.json` stream replayed on the reference and on the engine, engine mutants run in Workers with a kill timer), `VebCount` (exact word reads and writes per operation through Proxies over `_t`, `_g` and `_p`, expected values from an independent model, the WIN / LOSE loss row against StratifiedBitset, a seeded op stream, six must-fail mutants), `VebSpace` (the `byteLength` table and the identity of the `_t` / `_g` / `_p` columns), `VebBytecode` (every hot body's bytecode size pinned on V8 14.6, and delete / successor / predecessor required over the 460 B inlining limit on any V8; fails closed on an unpinned V8; `add` <= 460 B on any V8, exactly 460 on V8 14.6, with a control: a vEBTree `add` padded with 40 harmless statements is over 460 and the row names `vEBTree add` alone), `VebFuzz` (a seeded differential fuzz of the engine against the reference, a `Set` oracle and the sketch, in Workers), `VebWitness` (the `--veb --smoke` gate, counts and strings only: the five startup CONTROL lines, the COVERAGE and RETENTION lines, every bad flag beside `--veb`, mutants of the witness, each exiting 1 with one named FAIL) and `ParityPrefix` (everything before the vEBTree marker, and the XFastTrie and YFastTrie regions, are byte-pinned to the same build, re-cut from the 0.4.1 bytes, with controls) and `DocSync` (the vEBTree sections of README and llms.txt carry the exact `byteLength` table, and the pre-implementation wording about vEBTree is gone; the `### RoaringSet` sections of README and llms.txt carry the ten engine-derived `byteLength` rows, the pre-shipping wording about RoaringSet is gone from every doc, and the package.json description and the d.ts block name RoaringSet; it checks README, llms.txt, GUIDE.md, LogLogN.d.ts and the package.json description). For RoaringSet: `RoaringSet` (black-box contract units: constructor texts, pool-exhaustion snapshots, `byteLength`), `RoaringVectors` (the stored R0-draft transcripts replayed on the engine), `RoaringFuzz` (a seeded differential fuzz against a `Set` model with white-box pool and header accounting, in Workers with a kill timer), `RoaringMutants` (single-anchor mutants of `LogLogN.js` run in Workers, each killed by the fuzz or a unit), `RoaringPagedSpace` (the `byteLength` closed form, the strict paged-vs-direct crossover and its tie rows), `RoaringDirectParity` (the direct layout replayed against the frozen G1 build, one hidden class), `RoaringPagedFuzz` and `RoaringPagedMutants` (the same fuzz and mutants on forced-paged builds and on the real module at 2^32), `RoaringSetOps` (the five counting set ops against a `Set` model, direct and paged pairs), `RoaringSetOpsKernels` (the three counting loops: hand-valued rows, engine mutants, reach builds), `RoaringSetOpsAlloc` (their allocation lanes in TurboFan code, with must-fail controls, and retention), `RoaringRange` (`addRange` against the add loop plus `runOptimize`, chunk edges, fail-closed pool and page prechecks), `RoaringCount` (exact typed-array reads, writes and moves per operation through a counting Proxy, against a literal ledger cut from the R0 drafts), `RoaringLb16` (the branchless lower bound `_lb16`: parity against a branchy oracle, the exact read count, a call-site census), `RoaringRunEdges` (the `runOptimize()` bitmap -> runs edge walk against a naive oracle, 160 rows, 3 must-fail mutants), `RoaringRunAlloc` (the exact bytes of one interpreted `runOptimize()` call on three one-chunk bitmaps, with two must-fail builds; interpreter and 32-bit Smis only), `RoaringLut` (the offset-table invariant `lut-inv` checked after a seeded fuzz and scripted rows at every table build site, five single-text mutants M1-M5, T = 5 and T = 6 builds, the `byteLength` closed form), `RoaringLutBoundary` (18 boundary rows against a test-owned `Set` model: cardinality 0 / 1 / 4,095 / 4,096, bucket edges, every table rebuild site, and a T = 6 replay of the 321 stored checkpoints), `RoaringBytecode` (the hot bodies' bytecode size pinned on V8 14.6; `has` / `min` / `max` <= 460 B and `add` / `delete` / `successor` / `predecessor` over it on any V8; fails closed on an unpinned V8) and `RoarWitness` (the `witness:roar` harness: the `--smoke` wiring gate, counts and strings only, and mutants of the harness). For `RoaringSet.rank` / `select` (0.8.0, unreleased): `RoaringRank` (answers and exact read pins), `RoaringRankMutants` (engine mutants) and `RoaringRankAlloc` (0 B per op in TurboFan code, `select` past 2^31, retention). Their 0 B claim is gated there, not by torture. For `RoaringSet.forEach` (0.8.0, unreleased): `RoaringForEach` (8 tests: read-only walks, writes from inside `fn`, 2,000 seeded scenarios, most with writes, against the successor loop, page moves, nested walks, a throwing and a non-function `fn`), `RoaringForEachMutants` (32 tests, 25 engine mutants) and `RoaringForEachAlloc` (12 tests: allocation per call and per key in TurboFan code, with must-fail controls, and retention). For all five members: `BoxFreeBcall` (the box-free key guard, 65 tests: one spawned child per build, class and tier reads the new-space bytes per call of `has` / `add` / `delete` / `successor` / `predecessor` in V8's interpreter, Sparkplug and Maglev, on a key below `_lo` and on x === `_lo`, while two instances whose universe V8 stores as a HeapNumber are alive. On this build every row reads 0.00 B/call except `successor` of StratifiedBitset and RoaringSet at x === `_lo` in the interpreter and Sparkplug, whose bound check loads `_u` there: the test requires exactly 16.00. The tier is checked against a dummy function in the same child, and the judge also requires exit code 0, one well-formed END line and a Smi `_lo`. Must-fail controls: the pre-guard build, a copy with all 26 guards (25 key guards and `rank`'s) changed to `!(x < this._lo)`, 6 broken-child controls and 24 canned transcripts for the judge. It measures two keys and one path per key and method: real inserts and removals, RoaringSet's container kinds and paged layout, x === 2^30 - 1 on U > 2^30 and reads of a `Uint32Array` word >= 2^31 are not measured; a box inside the private `fmix32`, or at Maglev in a helper, can be missed; a guard slipped to `!(x < this._lo)` shows in the interpreter and Sparkplug only; an engine without 32-bit Smis and 16 B boxes fails the test instead of being judged; TurboFan is not measured, and there the claim rests on the short-circuit: for a key below `_lo` neither the key guard nor `successor`'s own bound check loads `_u`). `BoxFreeParity` (23 tests: the same traces on this build and on a frozen pre-guard copy, sha256 8b8072bd..., 19,243 rows over the five classes, 0 differences; the `_lo` value on every constructed instance; one mutant that parity must catch and one that only the `_lo` check can see; StratifiedBitset at U >= 2^31 - 1 runs in `npm run test:big`; with `_lo` or `_u` deleted or NaN the key guards and the two `successor` bound checks still reject, with must-fail controls and a text census).

| Script | What it does |
| --- | --- |
| `npm test` | The suite above. |
| `npm run test:types` | `tsc` over the ambient `LogLogN.d.ts`. |
| `npm run torture` | `node --expose-gc test/torture.mjs`: lanes T0-T3 (StratifiedBitset), X0-X4 (XFastTrie, including kicks and reseeds), Y0a / Y0b / Y1 (+ Y1c) / Y1b / Y2 / Y3 / Y4 (YFastTrie, including splits, merges and borrows) and V1 / V2a / V2b / V3 (Worker) / V4 / V5 (vEBTree, including delete's max refresh and the key 2^31 at U = 2^31 + 1) and the RoaringSet R lanes (96 gated lanes over both layouts, one paged page-churn lane, 4,096-cycle retention per layout): 0 B/op, gc major 0 / minor 0; 5 + 6 + 9 + 9 + 19 = 48 must-fail controls (T3, X4, Y4, CV1-CV9, and the 19 RoaringSet controls listed in the Zero-GC notes). |
| `npm run test:perf` | `@zakkster/lite-perf-gate`: PerfGate (7 zero-alloc scenarios + 3 teeth, flag pin, detector, attribution, GATE key-set pin = 15) XFastTriePerf (8 scenarios, teeth, attribution = 17), YFastTriePerf (9 scenarios, 3 teeth, flag pin, detector, attribution, coverage floor = 19) and VEBTreePerf (10 scenarios, 3 teeth, flag pin, attribution, coverage floor = 21): 72 tests (allocation-count gates). |
| `npm run verify` | `npm test`, `test:types`, `torture`, `test:perf`, `gates:bytecode` and `test:liteutils` in sequence (no witness). |
| `npm run test:big` | Opt-in big-universe suite. |
| `npm run alloc:report` | REPORTED, STATISTICAL, never a gate, not part of `npm test` or `verify`: runs `allocation-diff --zero` (lite-utils devDependency) on a control driver and the five member drivers (`test/tools/alloc-*.mjs`), one marked 2^20-op window each, and prints `ROW <name> <word> <rc>` lines and `REPORT <COMPLETE\|FINDING\|NO-VERDICT\|FAIL>`. Run it as `node ~/.claude/hooks/quiet-lock.mjs run "loglogn alloc-report" -- npm run alloc:report`. Exit 0 = every member ZERO, 1 = a member NONZERO, 2 = NO-VERDICT (or a refused run), 3 = FAIL (precedence 3 > 2 > 1 > 0). A ZERO bounds the window at under 1 B/op (young-GC events against a 1 MiB semi-space), never zero bytes. The control `ctl` retains an allocation per op and must read NONZERO, else no member runs (NOT-RUN, exit 2); with lite-utils 1.4.2 the bin itself reads such a control NONZERO (`ROW ctl NONZERO 1`); the judge still accepts a one-GC edge flip with every young count >= 1 as `ROW ctl NONZERO-FLIP 2 young=...` for a bin that prints the 1.0.0 null-control line. The judge is gated deterministically by `test/AllocReport.test.js`. |
| `npm run inline-budget-diff` / `deopt-diff` / `ic-diff` | STATISTICAL, REPORTED, never a gate: `node test/tools/lu-pair.mjs <bin> --driver D --before LIB --after LIB --fn LIST [KEY=VALUE..]` over the lite-utils 1.4.2 devDependency bins (drivers `inl-sb` / `inl-xft` / `inl-yft` / `test/tools/inl-veb.mjs`; `--fn` is required). A VERDICT line is required: exit 0 SAME / 1 DIFF / 2 NO-VERDICT (never success). Real runs go under the host quiet lock. |
| `npm run gates:bytecode` | DETERMINISTIC second oracle for the bytecode pins, on Node v26.8.2 only: RoaringSet and vEBTree exact, XFastTrie and YFastTrie <= 460 B. Another Node reads NO-VERDICT and fails `verify`. Part of `verify`. |
| `npm run test:liteutils` | Eight lite-utils bin self-tests (`alloc-per-op` is left out: it prints no `self-test: <n> check(s) ok` line) plus the gate rows (`test/gates/LiteUtilsSelfTest.test.mjs`, `test/gates/BytecodeGate.test.mjs`). Part of `verify`, not of `npm test`. |
| `npm run witness` | REPORTED, release-time, quiet host. |
| `npm run witness:w32` | Opt-in w = 32 witness (about 554 MB). |
| `npm run witness:tier` | REPORTED, the peel A/B. |
| `npm run witness:xft` | REPORTED, the XFastTrie lane (`node test/witness.mjs --xft`; release-time, quiet host, 2% effect floor). |
| `npm run witness:yft` | REPORTED, the YFastTrie lane (`node test/witness.mjs --yft`; release-time, quiet host, 2% effect floor; YFastTrie vs XFastTrie successor A/B, foils and the tail MAX REPORTED; `--yft --smoke` is the counts-only gate in `npm test`). |
| `npm run witness:veb` | REPORTED, the vEBTree lane (`node test/witness.mjs --veb`; release-time, quiet host, 2% effect floor; vEBTree vs StratifiedBitset A/B in 38 scenarios, latency, fits and the tail MAX REPORTED; `--veb --smoke` is the counts-only gate in `npm test`). |
| `npm run witness:roar` | REPORTED, the RoaringSet lane (`node --expose-gc test/witness-roar.mjs`; release-time, quiet host; RoaringSet direct, paged and mixed-layout columns against StratifiedBitset, ratios REPORTED; `--smoke` is the counts-only gate in `npm test`, `--json FILE` also writes every cell). |

Witness exit codes: 0 pass, 1 fail, 2 inconclusive (host noise, drift, or an A/A winner).

## What this is not

- **Not lite-o1's BitSet.** For U <= 2^25 and successor-only, [`@zakkster/lite-o1`](https://www.npmjs.com/package/@zakkster/lite-o1) BitSet (fixed 3 levels, O(1) in U) is the better pick, and measured faster (above). StratifiedBitset owns `predecessor` / `max`, U up to 2^32, labelled O(log_32 U), and returns `undefined` for absent (lite-o1 BitSet returns -1).
- **Not a bounded-integer priority queue.** Use lite-o1's `BucketQueue` (Dial, O(1)).
- **Not a general comparator ordered map.** Non-integer or comparator keys belong in `@zakkster/lite-logn` (O(log n)).
- **Not an approximate-membership library.** Bloom / cuckoo / binary-fuse filters live in [`@zakkster/lite-filter`](https://www.npmjs.com/package/@zakkster/lite-filter); lite-loglogn is exact and has no use of it.
- **Not a grow-on-demand collection.** The universe is fixed at construction, and the capacity of XFastTrie and YFastTrie too (vEBTree has no capacity: its whole universe is allocated up front): they never grow and never rehash beyond the labelled in-place reseed.
- **Not a compact structure.** XFastTrie is O(n*w) space, preallocated at the capacity you declare (up to about 4.6 GB at U = 2^32, capacity 2^24), and its updates cost O(w) touches. For O(n) space the answer is YFastTrie (0.4.0; its updates cost O(log log U) probes plus at most 2w - 1 word moves, amortized restructuring); for a dense universe StratifiedBitset is far smaller (tables above). vEBTree is O(U) space: about as large as StratifiedBitset, never sub-linear in U.
- **Not hash-flood resistant.** XFastTrie's cuckoo seeds are fixed by default (and YFastTrie's inner trie shares them); adversarial keys can force kicks and reseeds, and a caller seed is no defence against an attacker who knows it (ADR 0007).
- **Not a growable, iterable or indexed-rank set (RoaringSet).** Every pool is fixed at construction and never grows (exhaustion is a `RangeError`, including a `delete` of a present key in two cases); there is no iterator (use `forEach`, or `min()` and the `successor` walk); `rank` / `select` are linear walks, with no cached counts; the set operations only COUNT (`intersects`, `intersectionSize`, `unionSize`, `differenceSize`, `symmetricDifferenceSize`), they never materialize a set; and it is not CRoaring's serialization format (no import / export of Roaring bytes).
- **Not a worst-case O(log log U) update.** YFastTrie's updates carry up to 2w - 1 contiguous word moves, and a split / merge / borrow is amortized; vEBTree (0.5.0) is the worst-case member, at O(U) space.

## Ecosystem

Part of the `@zakkster/*` LiteLibrariesSuite of zero-GC, single-file ESM micro-libraries.

- [`@zakkster/lite-o1`](https://www.npmjs.com/package/@zakkster/lite-o1) -- the O(1) sibling (BitSet, BucketQueue, EliasFano).
- [`@zakkster/lite-logn`](https://www.npmjs.com/package/@zakkster/lite-logn) -- the O(log n) sibling (SortedArray, Treap, SkipList).
- [`@zakkster/lite-filter`](https://www.npmjs.com/package/@zakkster/lite-filter) -- approximate / probabilistic membership.
- [`@zakkster/lite-fastbit32`](https://www.npmjs.com/package/@zakkster/lite-fastbit32) -- the `clz32` / word-bit primitives.

## License

MIT (c) Zahary Shinikchiev <shinikchiev@yahoo.com>
