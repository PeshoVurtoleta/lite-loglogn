# 0011 -- Box-free key guard: an always-Smi pre-check before the universe field

- Status: ACCEPTED (ruled 2026-12-10, Q-BF-1 .. Q-BF-7 all (a); next patch release)
- Severity: S2 (no API or answer change; it fixes the guard form of all five members and the gate that holds it)
- Date: 2026-12-25
- Session: Box-free key guard, units G1 (engine), G2 (B/call gate), G3 (docs)
- Source: `.handoff/PROPOSAL-boxfree-guard.md` (rulings in section 0), `.handoff/PLAN-boxfree-guard.md`,
  `.handoff/PLAN-boxfree-g2.md`, `.handoff/PLAN-boxfree-g3.md`

## Context

Every key guard compared the key with the universe field `_u`. Once a same-class instance whose
universe V8 stores as a HeapNumber was alive, unoptimized code allocated one HeapNumber per `_u`
load, on every instance of the class, including one whose own universe is a small integer.

Measured on the pre-guard build (sha256 8b8072bd..., Node v26.8.2, V8 14.6, no pointer compression,
interpreter and Sparkplug): 16.00 B/call for `has` / `add` / `delete` / `successor` / `predecessor`,
and 32.00 at the StratifiedBitset and RoaringSet `successor`, which load `_u` twice. On a
31-bit-Smi engine the box is 12 B and the trigger starts at U = 2^30 (measured on XFastTrie only:
Electron 44.9.1, V8 15.2, 2026-12-09 / 10; RESEARCH.md section 23, LEDGER #73).

## Decision

Each constructor keeps an always-Smi copy of the bound, and `_u` stays for the getter and the cold paths:

    this._lo = universe <= 1073741824 ? (universe - 1) | 0 : 1073741823;

- The 25 key guards (`has`, `add`, `delete`, `successor`, `predecessor` of the five classes) read
  `x > this._lo && x >= this._u`.
- The StratifiedBitset and RoaringSet `successor` bound checks, which are not key guards, get
  `x >= this._lo &&` in front.
- The cap is 2^30 - 1 because it is a Smi on every engine. 2^31 - 1 was refused (Q-BF-2): on a
  31-bit-Smi engine `_lo` would be a HeapNumber for U > 2^30.

The claim, and no wider (Q-BF-6, reworded 2026-12-26 after the pre-release audit):

the key guard loads no non-Smi field for in-range keys below 2^30; unoptimized code may still allocate elsewhere

Elsewhere, on Node: unoptimized code boxes a `Uint32Array` word >= 2^31 when it reads one: 16 B per box, 16 or
32 B per call in the measured cells, with no HeapNumber universe alive (measured 2026-12-26, Node v26.8.2, interpreter and Sparkplug; no gate).

## Where `_u` is still loaded

- For keys above `_lo`: out-of-range keys, and keys in [2^30, U). On Node a key >= 2^31 is itself a
  HeapNumber.
- At x === `_lo`, by the StratifiedBitset and RoaringSet `successor` bound check, though not by the
  key guard (measured 2026-12-26, Node v26.8.2, interpreter and Sparkplug, a
  HeapNumber universe alive: 16 B/call, 32 before the guard; 0 with none alive; no gate).
- By the set operations and `addRange`: out of scope, not measured.

## Alternatives refused

- **E-a, canonicalize `_u` at the store.** 16 B/call remains with a 2^31 or 2^32 universe alive: such
  a universe is never a Smi.
- **E-b1, unsigned compare with a sign branch.** Not built; byte cost and 31-bit-Smi reading unmeasured.
- **E-b2, `U - 1` as sign-flipped int32 bits.** 0 B on Node for in-range keys below 2^31, but worse
  than the old build on the 31-bit-Smi engine; +13 / +13 / +14 bytes of bytecode on `has` / `add` / `delete`.
- **E-d, `U - 1` in a Uint32Array slot.** A U = 2^32 instance boxes on its own loads; slower in a
  PRELIMINARY timing; +5 / +5 / +6 bytes.
- **No engine change** (keep one universe per process): leaves every reading order-dependent.

## Bytes

Bytecode, V8 14.6, pre-guard -> guarded. Every guarded method costs +10 B; the two `successor`s with a
second check cost +20 B.

| class            | has        | add        | delete       | successor  | predecessor |
| ---------------- | ---------- | ---------- | ------------ | ---------- | ----------- |
| StratifiedBitset | 68 -> 78   | 197 -> 207 | 194 -> 204   | 355 -> 375 | 313 -> 323  |
| XFastTrie        | 67 -> 77   | 420 -> 430 | 363 -> 373   | 119 -> 129 | 119 -> 129  |
| YFastTrie        | 120 -> 130 | 296 -> 306 | 211 -> 221   | 181 -> 191 | 182 -> 192  |
| vEBTree          | 218 -> 228 | 450 -> 460 | 1285 -> 1295 | 850 -> 860 | 838 -> 848  |
| RoaringSet       | 445 -> 455 | 932 -> 942 | 992 -> 1002  | 577 -> 597 | 694 -> 704  |

- RoaringSet `has`: HAS_TREE 546 <= 640, HAS_CHARGE 672 <= 766.
- vEBTree `add` is at the 460 B inlining cap with 0 B of headroom. `test/VebBytecode.test.js` gates
  `add` <= 460 with a padded must-fail control.

## Time (REPORTED)

XFastTrie copies, 2026-12-09, Node v26.8.2, host QUIET, n 45 per cell: median `add` +1.5%, `has`
+0.7%, both inside the old build's interquartile range. The `add` gap is above the A/A gap, so a small
cost is plausible and not resolved at this n. No other class or method was timed.

## Proof

- Parity: `test/BoxFreeParity.test.js` replays the same traces on this build and on the frozen
  pre-guard copy (`test/fixtures/LogLogN-8b8072bd.js`), 19,243 rows, 0 differences, and checks the
  `_lo` value on every constructed instance. The StratifiedBitset rows at U >= 2^31 - 1 (948) are in
  `npm run test:big`.
- Byte pins: both parity vectors were re-cut to sha256 79cbbcd1.... Four region pins:
  StratifiedBitset dbdfe7bf... (`parity.json`); the pre-vEB prefix ea149e31..., XFastTrie 67284d04...
  and YFastTrie fcc9988d... (`parity-prefix.json`).
- Allocation: `test/BoxFreeBcall.test.js` (51 tests, spawned children) reads 0.00 B/call on all 75 rows
  (5 classes x 5 methods x interpreter, Sparkplug, Maglev), with two same-class HeapNumber universes
  alive (Node v26.8.2, 2026-12-25).
- Revert: with the pre-guard build in place of `LogLogN.js`, 15 of the 51 tests fail, with 80 named
  problems.

## Limits of the gate

- L1: a box inside the module-private `fmix32` can be missed.
- L2: at Maglev the helpers are not pinned, so a helper that boxes only until V8 optimizes it can be
  missed there.
- L3: one key and one path per method. Real inserts, real removals and RoaringSet's container kinds
  are not measured.
- TurboFan is not measured. There "at any tier" rests on the short-circuit: for a key below `_lo`
  neither the key guard nor `successor`'s own bound check loads `_u`.

## Supersedes (figures only; the older records are unchanged)

- ADR 0006: StratifiedBitset `successor` 355 B and `predecessor` 313 B are now 375 B and 323 B.
- ADR 0009: vEBTree `successor` / `predecessor` 850 / 838 B are now 860 / 848 B. The L6 pins (prefix
  cut at 25a7ad1, `parity.json` untouched) are replaced by the re-cut vectors above.
- ADR 0010: see its Addendum 2026-12-25.
