# 0011 -- Box-free key guard: an always-Smi pre-check before the universe field

- Status: ACCEPTED (ruled 2026-12-10, Q-BF-1 .. Q-BF-7 all (a); released in 0.7.1)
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
  `!(x <= this._lo) && !(x < this._u)` (form of 2026-12-30; see the Addenda).
- The StratifiedBitset and RoaringSet `successor` bound checks, which are not key guards, get
  `!(x < this._lo) &&` in front.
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
  HeapNumber universe alive: 16 B/call, 32 before the guard; 0 with none alive). Gated since the
  gate fix of 2026-12-26: `test/BoxFreeBcall.test.js` requires exactly 16.00 on those rows with such a
  universe alive; the 0 with none alive is held by one control, on StratifiedBitset in
  the interpreter.
- By the set operations and `addRange`: out of scope, no gate. The pre-release audit took two single
  readings (2026-12-26, unoptimized, REPORTED): `intersectionSize` 48 B with HeapNumber universes alive,
  16 B without; a no-op `addRange` 16 B with, 0 without. Real sizes are not measured.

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
- Byte pins: both parity vectors were re-cut to sha256 79cbbcd1.... The released 0.7.1 file is sha256
  f3b4d595...: only the VERSION string differs, and the region bytes are the same. Four region pins:
  StratifiedBitset dbdfe7bf... (`parity.json`); the pre-vEB prefix ea149e31..., XFastTrie 67284d04...
  and YFastTrie fcc9988d... (`parity-prefix.json`).
- Allocation: `test/BoxFreeBcall.test.js` (65 tests, spawned children), with two same-class HeapNumber
  universes alive (Node v26.8.2, V8 14.6, arm64, no pointer compression, 2026-12-26, host PRELIMINARY).
  Each child measures two keys per method, one below `_lo` and x === `_lo` (U - 1; `add` on a second
  small instance that holds only that key). On this build all 75 rows below `_lo` read 0.00 B/call (5 classes x 5
  methods x interpreter, Sparkplug, Maglev). At x === `_lo` 71 read 0.00 and 4 read 16.00 (`successor`
  of StratifiedBitset and RoaringSet, interpreter and Sparkplug), pinned at exactly 16.00.
- The judge also requires exit code 0, exactly one well-formed END line (each with a must-fail
  transcript) and a Smi `_lo`.
- Slip control: a copy of `LogLogN.js` with all 26 guards `!(x < this._lo)` (25 key guards and `rank`'s)
  must fail 5 named rows per class in the interpreter. In place of `LogLogN.js` it fails 15 of the 65
  tests; the gate before the fix passed the 25-guard copy of that time 51 / 51.
- Revert: with the pre-guard build in place of `LogLogN.js`, 21 of the 65 tests fail, with 244 named
  problems (15 `head` tests, 5 slip controls, 1 control on this build).

## Limits of the gate

- L1: a box inside the module-private `fmix32` can be missed.
- L2: at Maglev the helpers are not pinned, so a helper that boxes only until V8 optimizes it can be
  missed there.
- L3: two keys per method (one below `_lo`, one at `_lo`), one path each. Not measured: real inserts
  and removals; RoaringSet's array, bitmap, run (large or small slot) and FULL chunks; its paged layout.
- L4: x === 2^30 - 1 on U > 2^30 is not measured; only the `_lo` value is checked.
- L5: no measured call reads a `Uint32Array` word >= 2^31 (the states hold some, for example
  StratifiedBitset's level-1 word 0), so the rows say nothing about such words.
- L6: TurboFan is not measured. There "at any tier" rests on the short-circuit: for a key below `_lo`
  neither the key guard nor `successor`'s own bound check loads `_u`. A guard slipped to `!(x < this._lo)`
  shows at interpreter and Sparkplug only, not at Maglev.
- L7: an engine without 32-bit Smis and 16 B boxes is red, not judged.

## Supersedes (figures only; the older records are unchanged)

- ADR 0006: StratifiedBitset `successor` 355 B and `predecessor` 313 B are now 375 B and 323 B.
- ADR 0009: vEBTree `successor` / `predecessor` 850 / 838 B are now 860 / 848 B. The L6 pins (prefix
  cut at 25a7ad1, `parity.json` untouched) are replaced by the re-cut vectors above.
- ADR 0010: see its Addendum 2026-12-25.

## Addendum 2026-12-27 -- fail-closed guard form (KN1 unit)

History above is unchanged, except the current-form sentences in Decision, in L6 and in the slip control.
This Addendum supersedes the byte pins named below.

- The 25 key guards read `!(x <= this._lo) && x >= this._u`. The StratifiedBitset and RoaringSet
  `successor` bound checks read `!(x < this._lo) && ..` (ruled by the maintainer 2026-12-27). Same answers.
- Why: with `_lo` missing or NaN the old form skipped the range check (LEDGER #79). In 0.7.1 (188941d / f3b4d595)
  with `_lo` deleted, `add(U)` was accepted for U < 2^32 only (at 2^32 the uint32 check still rejects it), and
  `successor(U - 1)` answered 1048576 on a StratifiedBitset(2^20) holding {7} and 0 on a RoaringSet(2^32) holding {0}
  (holding {5}: 5); an empty set answered `undefined`. Now they fail closed. No public API makes such an instance.
- All 25 bytecode sizes are unchanged (V8 14.6; REPORTED, measured 2026-12-27; exact pins in `npm test`
  hold 10 of the 25); vEBTree `add` stays 460 B.
- Gates: `test/BoxFreeParity.test.js` holds the broken-`_lo` cells and a text census. In StratifiedBitset
  and RoaringSet the bound check also covers `successor(x >= U)`, so the census, not a behavior row,
  holds those two key guards.
- Byte pins: both parity vectors were re-cut to sha256 c465eb08..., the build after 0.7.1. Four region
  pins: StratifiedBitset 73a8d7e7... (`parity.json`); the pre-vEB prefix 361ca0d7..., XFastTrie
  867b3d26... and YFastTrie 148f40e4... (`parity-prefix.json`).

## Addendum 2026-12-28 -- released in 0.7.2

The guard form of the Addendum 2026-12-27 is released in 0.7.2. The released file is sha256 c6af4dea...:
only the VERSION string differs from c465eb08..., and the four region pins above are unchanged.

## Addendum 2026-12-30 -- `_u` half closed

Released in 0.8.0 (Addendum 2026-12-31). History above is unchanged, except the current-form sentences in Decision and in the
slip control. This Addendum supersedes the byte pins named above.

- The 25 key guards read `!(x <= this._lo) && !(x < this._u)`. The StratifiedBitset and RoaringSet
  `successor` bound checks read `!(i < this._u)` / `!(x + 1 < this._u)` behind their `_lo` test. Same answers.
- Why: with `_u` missing or NaN, `x >= this._u` was false for every x, so a key above `_lo` passed the guard
  (LEDGER #82). Now it is refused. The key guard does not load `_u` for a key <= `_lo`. No public API
  makes such an instance.
- All function bytecode sizes are unchanged (V8 14.6; REPORTED, measured 2026-12-30).
- Gate: `test/BoxFreeParity.test.js` holds 108 broken-field cells, 54 for `_lo` and 54 for `_u`, and the text
  census. In StratifiedBitset and RoaringSet the census, not a behavior row, still holds the two `successor`
  key guards.
- Byte pins: both parity vectors were re-cut to sha256 e324f78b.... Four region pins: StratifiedBitset
  0f1e29e5... (`parity.json`); the pre-vEB prefix a3788fb0..., XFastTrie 03803cc4... and YFastTrie
  56fc6f77... (`parity-prefix.json`).

## Addendum 2026-12-31 -- `_u` half released in 0.8.0

The guard form of the Addendum 2026-12-30 is released in 0.8.0. The released file is sha256 7f0ba238...:
it differs from e324f78b... in the RoaringSet section and in the VERSION string, and the four region pins above are unchanged.
