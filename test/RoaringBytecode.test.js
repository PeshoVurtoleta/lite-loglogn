/**
 * @zakkster/lite-loglogn -- RoaringSet BYTECODE SIZE gate (plan G4 tasks 5-6,
 * assertion A-4; SPEC C-1 / C-6 / C-9; DETERMINISTIC), in the shape of
 * VebBytecode.test.js.
 *
 * RoaringSet's hot methods (has add delete successor predecessor min max), its
 * two bitmap scan helpers (_bmpNextGEQ _bmpPrevLEQ), the container searches
 * _lb16 and _lbArr (the offset-LUT array search, PLAN roaring-search B-A10) and
 * the two non-search bodies has calls, _mi and _lbRun (audit 2026-12-07 T5), are
 * measured with V8
 * `Bytecode length`: one child per name, `node --print-bytecode
 * --print-bytecode-filter=<name>` on a driver that imports ../LogLogN.js and
 * exercises ONLY RoaringSet, on a DIRECT instance (U = 2^24) and a PAGED one
 * (U = 2^32, maxPages 16, pageBits 8). Both layouts run the same class body (the
 * layout is per-instance data, `_mi(c)`), so there is no per-layout name. Every
 * chunk kind is built (single, small array, large array, bitmap, large runs,
 * small runs, full) and queried, and bitmap mins / maxes are deleted (the
 * re-derive callers of the helpers). Each printed header is attributed by its
 * first source position to the RoaringSet region (`// --- RoaringSet (0.6.0)` to
 * EOF; it must be the LAST banner, else the region is null and every name fails
 * closed); EXACTLY ONE header per name must lie there and none outside it.
 *
 * Policy:
 * - SIZE pins (exact lengths) are keyed to V8 major.minor 14.6 (cut once,
 *   2026-11-05, node v26.8.2, V8 14.6.202.34-node.28, after the P-5 shrink,
 *   evidence .handoff/evidence/roaring-g4-u5.md). On any other V8 the pin test
 *   FAILS CLOSED (no pin = unverified: re-measure and add a row), never skips.
 * - _lb16 <= Maglev's single-function inlining limit, parsed from the default of
 *   --max-maglev-inlined-bytecode-size in `node --v8-options` on ANY V8 (no parse
 *   = FAIL). Its 91 B pin is the sign-shift branchless body (PLAN roaring-search
 *   addendum A-A1), measured against that ruling's figure, never read back from a
 *   run here.
 * - _lb16 <= 94 B on ANY V8 (A-6, derivation at LB16_CEILING): a bytecode-size
 *   gate, the deterministic proxy for the caller's cumulative inlining budget. It
 *   is not a JIT-decision gate (LEDGER Law 14): no test here reads what V8 inlined.
 * - HAS_TREE <= 640 B on ANY V8 (B-A10, derivation at HAS_TREE_CEILING): has plus
 *   the body called at EACH of has's search call sites (per inlined site, ruling
 *   Q-B10-2), the sites counted in the text of RoaringSet#has (`this._lb16(` and
 *   `this._lbArr(`). Bytes only, like A-6.
 * - HAS_CHARGE <= 766 B on ANY V8 (audit 2026-12-07 T5, derivation at
 *   HAS_CHARGE_BUDGET): has plus EVERY body its text calls, per call site, each one
 *   measured here; a call whose body is not measured fails closed. It is the budget
 *   HAS_TREE's 640 is cut from, stated whole, so no body has inlines is outside a
 *   gate: _mi and _lbRun (the 126 B HAS_TREE subtracts) are also pinned. Bytes only.
 * - On ANY V8: has / min / max / _lbArr <= 460 B (BUDGET, the Node default
 *   --max-inlined-bytecode-size); add / delete / successor / predecessor > 460 B
 *   (documented over the inlining limit, ADR 0010 P-5 and the .d.ts boxing note:
 *   this check backs that claim, it is not a defect of the engine).
 *
 * Must-fail controls (each its own test; mutated copies are written to an
 * mkdtemp dir, every anchor matched exactly once or the control fails):
 * - PADDED: RoaringSet#has padded with 40 `void this._u;` is found once, in the
 *   region, with a size != and > its pin.
 * - BOTH: a driver that also calls vEBTree#has prints a `has` header outside the
 *   RoaringSet region, which the parser rejects.
 * - DEADEXIT: `if (i >= 2048) return -1;` re-inserted into _bmpNextGEQ (the exit
 *   the P-5 shrink removed) makes it larger than its pin.
 * - CTXREF: a cold `toString() { return RoaringSet.name; }` (a class-body
 *   reference to RoaringSet, forbidden by C-6) moves the add / delete pins.
 * - GUARD: `if (len === 0) return 0;` inserted at the top of _lb16 exceeds both its
 *   pin and the 94 B ceiling: the guard R-4 rejects, its diagnostic the measured cost.
 *   On the 91 B body it reads exactly the Maglev limit, so it no longer proves that row.
 * - LBPAD: _lb16 padded past 100 B exceeds the pin, the 94 B ceiling and the Maglev limit.
 * - TREEPAD: _lb16 padded with 30 `void this._u;` fails HAS_TREE naming _lb16 (and
 *   its pin, the 94 B ceiling and the Maglev limit); padded has + _lb16 <= 640
 *   inside the control is itself a FAIL ("TREEPAD too weak").
 * - TREEPAD-ARR (must PASS): the same 30 lines in _lbArr leave HAS_TREE unchanged
 *   (has calls no _lbArr), while the retired sum has + _lb16 + _lbArr exceeds 640.
 * - LBRUNPAD / MIPAD (audit T5; one test each): the same 30 lines at the top of
 *   _lbRun / of _mi flip that body's pin (size != and > pin), change no other
 *   charged body, and put HAS_CHARGE over 766 -- while HAS_TREE stays green and
 *   unchanged (it cannot see them: the hole the audit found). A padded charge
 *   <= 766 inside the control is itself a FAIL ("too weak").
 * - parser unit rows (good / missing / doubled / no length / no position /
 *   wrong name / outside region / NaN budget / a banner after the marker / the
 *   Maglev limit line / HAS_TREE and HAS_CHARGE site counting, fail closed).
 *
 * Children run at most CAP at a time; each has its own SIGKILL timeout, which
 * starts when it is spawned (queueing does not consume it).
 */

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const T = { timeout: 300000 };
const CHILD_MS = 120000;
const CAP = 6;
const BUDGET = 460;
const SRC_PATH = fileURLToPath(new URL('../LogLogN.js', import.meta.url));
const SRC_URL = pathToFileURL(SRC_PATH).href;
const SRC = readFileSync(SRC_PATH, 'utf8');
const NAMES = ['has', 'add', 'delete', 'successor', 'predecessor', 'min', 'max', '_bmpNextGEQ', '_bmpPrevLEQ', '_lb16', '_lbArr',
    '_mi', '_lbRun'];
const WITHIN = ['has', 'min', 'max', '_lbArr'];
const OVER = ['add', 'delete', 'successor', 'predecessor'];
const R_MARKER = '\n// --- RoaringSet (0.6.0)';
const HEAD = '[generated bytecode for function: ';
// Pins by V8 major.minor, cut once from this file's own driver after the P-5 shrink (evidence roaring-g4-u5.md);
// _lb16 is the 91 B sign-shift branchless body ruled in PLAN-roaring-search A-A1 (evidence roaring-search/a-fix.md).
// has / add / delete / successor / predecessor / _lbArr re-cut for the offset LUT, design D3 (PLAN-roaring-search
// B-A10 pins; measured at B-B1 step 4, evidence roaring-search/b-b1-d3/B-B1.md, re-measured at B-B3a).
// _mi / _lbRun cut 2026-12-07 from this file's own driver on the c435f38c engine (audit T5, evidence audit-070/unit-t.md).
// has / add / delete / successor / predecessor re-cut 2026-12-11 for the box-free key guard (PLAN-boxfree-guard TASK 3:
// the q3 Q3B column, +10 B each, +20 B at successor; was 445 / 932 / 992 / 577 / 694 at 8b8072bd).
const PINS = {
    '14.6': {
        has: 455, add: 942, delete: 1002, successor: 597, predecessor: 704, min: 56, max: 56,
        _bmpNextGEQ: 363, _bmpPrevLEQ: 332, _lb16: 91, _lbArr: 150,
        _mi: 47, _lbRun: 79,
    },
};
const PAD_FROM = '        if (k === 7) return slot === lo;\n';
const PAD_TO = '        void this._u;\n'.repeat(40) + PAD_FROM;
const DEAD_FROM = '        let i = wIdx + 1;\n';
const DEAD_TO = DEAD_FROM + '        if (i >= 2048) return -1;\n';
const CTX_FROM = '    get paged() { return this._pSh !== 0; }\n';
const CTX_TO = CTX_FROM + '    toString() { return RoaringSet.name; }\n';
const GUARD_FROM = '    _lb16(arr, base, len, lo) {\n';
const GUARD_TO = GUARD_FROM + '        if (len === 0) return 0;\n';
const LBPAD_TO = GUARD_FROM + '        void this._u;\n'.repeat(4);
// A-6 ceiling. RoaringSet#has charged its caller's cumulative TurboFan budget 700 B on v0.6.0, with _lb16 at
// 61 B and 2 call sites of it inlined into has, so a body of B bytes charges 700 + 2 x (B - 61). That total,
// x 1.2 (V8's reserve), must stay <= 920 (--max-inlined-bytecode-size-cumulative): 700 + 2 x (B - 61) <= 766,
// 766 = 920 / 1.2 rounded down, so B <= 94. A 98 B body charged 774 and `has` stopped inlining into a
// mixed-kind caller (evidence roaring-search/review-r1.md). The gate is on bytes only (LEDGER Law 14).
const LB16_CEILING = 94;
// B-A10 HAS_TREE ceiling. Of has's 700 B charge on v0.6.0, 452 was has and 2 x 61 its two _lb16 sites, so 126 B are
// the non-search inlinees, _mi and _lbRun. That term is PINNED since audit 2026-12-07 T5 (the _mi and _lbRun rows of
// PINS, controls MIPAD / LBRUNPAD); it is no longer assumed from their texts being frozen A's. has + the search bodies
// it inlines must then stay <= 766 - 126 = 640, each body counted once PER CALL SITE in has's text (ruling Q-B10-2).
const HAS_TREE_CEILING = 640;
const SEARCHES = ['_lb16', '_lbArr'];
// T5 HAS_CHARGE budget: the 766 above (920 / 1.2 rounded down, as at LB16_CEILING) on the WHOLE charge: has + every
// body its text calls, per call site. Design (one row beside the two pins, not an `_mi + _lbRun == 126` equality): it
// states the budget itself and assumes no size for any callee, so it holds on any V8 and across a pin re-cut, and a
// callee added to has is charged or fails closed. HAS_TREE stays as the B-A10 row. Bytes only (LEDGER Law 14).
const HAS_CHARGE_BUDGET = 766;
const CALL_RE = /([A-Za-z_$][\w$.]*)\(/g;
// A call form CALL_RE cannot key -- `f (x)`, `f?.(x)`, `o['f'](x)`, `f()(x)`, a tagged template -- fails closed.
const ODD_CALL_RE = /\?\.\s*\(|[\])]\s*\(|`|\b(?!(?:if|for|while|switch|return|catch|typeof|void|await|yield|in|of|case|delete|throw|do|else)\b)[A-Za-z_$][\w$]*\s+\(/;
// has and the bodies its text calls today: what the LBRUNPAD / MIPAD controls measure in their padded copies.
const CHARGED = ['has', '_mi', '_lb16', '_lbRun'];
const HAS_HEAD = '\n    has(x) {\n';
const TREEPAD_LINES = '        void this._u;\n'.repeat(30);
const ARR_FROM = '    _lbArr(s, lo) {\n';
const LBRUN_FROM = '    _lbRun(u16, base, nRuns, lo) {\n';
const MI_FROM = '    _mi(c) {\n';
const MAGLEV_LINE = /^[ \t]*--max-maglev-inlined-bytecode-size \(.*\)\n[ \t]*type: int[ \t]+default: --max-maglev-inlined-bytecode-size=(\d+)[ \t]*$/m;
const DONE = /^roaring-bytecode-driver done layouts=DP acc=(\d+)$/m;

// The child workload. argv[1] = module URL; argv[2] = 'roar' (RoaringSet only) or 'both' (also vEBTree#has).
const DRIVER = `
const { RoaringSet, vEBTree } = await import(process.argv[1]);
let acc = 0;
let layouts = '';
const sets = [new RoaringSet(16777216, 256, 16), new RoaringSet(4294967296, 256, 16, 16, 8)];
for (let si = 0; si < 2; si++) {
    const s = sets[si];
    layouts += s.paged ? 'P' : 'D';
    const cb = si === 0 ? 3 : 300;
    const B = (c) => (cb + c) * 65536;
    s.add(B(0) + 5);
    for (let i = 0; i < 40; i++) s.add(B(1) + i * 97);
    for (let i = 0; i < 3000; i++) s.add(B(2) + i * 20);
    for (let i = 0; i < 6000; i++) s.add(B(3) + 7 + i * 10);
    for (let r = 0; r < 100; r++) s.addRange(B(4) + r * 600, B(4) + r * 600 + 300);
    for (let r = 0; r < 10; r++) s.addRange(B(5) + r * 1000, B(5) + r * 1000 + 3);
    s.addRange(B(6), B(7));
    for (let i = 0; i < 3000; i++) {
        const x = B(i % 8) + ((i * 7919) & 0xFFFF);
        acc += s.has(x) ? 1 : 0;
        acc += s.successor(x) ?? 0;
        acc += s.predecessor(x) ?? 0;
        acc += s.min() + s.max();
    }
    for (let i = 0; i < 40; i++) {
        s.delete(B(3) + 7 + i * 10);
        s.delete(B(3) + 7 + (5999 - i) * 10);
        acc += s.successor(B(3)) + s.predecessor(B(4) - 1);
    }
    for (let i = 0; i < 1500; i++) s.delete(B(2) + i * 40);
    acc += s.size;
}
if (process.argv[2] === 'both') {
    const v = new vEBTree(1024);
    v.add(3);
    acc += v.has(3) ? 1 : 0;
}
process.stdout.write('roaring-bytecode-driver done layouts=' + layouts + ' acc=' + (acc >>> 0) + '\\n');
`;

// --- helpers (pure; unit-tested below) ------------------------------------------

/** [start, EOF) for the marker; null if the marker is missing / doubled or ANY banner follows it (fail closed). */
function regionOf(text, marker) {
    const a = text.indexOf(marker);
    if (a < 0 || text.indexOf(marker, a + 1) >= 0) return null;
    if (text.indexOf('\n// --- ', a + 1) >= 0) return null;
    return [a, text.length];
}

/** Every header as { name, len, pos }; null if ANY header lacks a length or a position. */
function parseHeaders(text) {
    const blocks = text.split(HEAD);
    const out = [];
    for (let i = 1; i < blocks.length; i++) {
        const h = /^(\S*) [^\]\n]*\]\s*\nBytecode length: (\d+)\n/.exec(blocks[i]);
        const p = /^\s*(\d+) S> /m.exec(blocks[i]);
        if (h === null || p === null) return null;
        out.push({ name: h[1], len: Number(h[2]), pos: Number(p[1]) });
    }
    return out;
}

/** Length of the ONE header named `name`, inside region r; else NaN. */
function rLength(heads, name, r) {
    if (heads === null || r === null || heads.length !== 1) return NaN;
    const h = heads[0];
    if (h.name !== name || !Number.isInteger(h.len) || !Number.isInteger(h.pos)) return NaN;
    return h.pos >= r[0] && h.pos < r[1] ? h.len : NaN;
}

/** Names whose length is not a finite number <= budget (fail closed). */
function overBudget(lengths, budget) {
    const over = [];
    for (const name of Object.keys(lengths)) {
        const n = lengths[name];
        if (!Number.isFinite(budget) || !Number.isFinite(n) || !(n <= budget)) over.push(name);
    }
    return over;
}

/** Names whose length is not a finite number > budget (fail closed). */
function notOver(lengths, budget) {
    const bad = [];
    for (const name of Object.keys(lengths)) {
        const n = lengths[name];
        if (!Number.isFinite(budget) || !Number.isFinite(n) || !(n > budget)) bad.push(name);
    }
    return bad;
}

/** Names whose length differs from the pin (a missing / NaN length differs). */
function pinMismatch(lengths, pin) {
    const bad = [];
    for (const name of Object.keys(pin)) if (lengths[name] !== pin[name]) bad.push(name);
    return bad;
}

/** The default of --max-maglev-inlined-bytecode-size in a `node --v8-options` dump; NaN if absent (fail closed). */
function maglevLimit(text) {
    const m = MAGLEV_LINE.exec(text);
    return m === null ? NaN : Number(m[1]);
}

/**
 * RoaringSet#has's text: from the first HAS_HEAD after `export class RoaringSet ` to the next `\n    }\n` (four
 * other classes have their own has(x)); null if the class or its has is missing, or has lies past the next class.
 */
function hasSliceOf(text) {
    const c = text.indexOf('\nexport class RoaringSet ');
    if (c < 0 || text.indexOf('\nexport class RoaringSet ', c + 1) >= 0) return null;
    const i = text.indexOf(HAS_HEAD, c);
    const nc = text.indexOf('\nexport class ', c + 1);
    if (i < 0 || (nc >= 0 && nc < i)) return null;
    const j = text.indexOf('\n    }\n', i + 1);
    return j < 0 ? null : text.slice(i, j + 7);
}

/**
 * HAS_TREE of a source text: { tree, sites, over } where tree = has + sum over SEARCHES of len x (call sites in has's
 * text), sites = { name: count }, over = [] when tree <= ceiling, else the search names with a site in has (or
 * ['has'] when it has none); tree NaN when has's slice or any needed length is missing (fail closed).
 */
function hasTree(lengths, text, ceiling) {
    const slice = hasSliceOf(text);
    const sites = {};
    let tree = slice === null || !Number.isInteger(lengths.has) ? NaN : lengths.has;
    for (const name of SEARCHES) {
        const n = slice === null ? NaN : slice.split('this.' + name + '(').length - 1;
        sites[name] = n;
        if (n !== 0) tree += Number.isInteger(lengths[name]) ? lengths[name] * n : NaN;
    }
    if (Number.isFinite(ceiling) && tree <= ceiling) return { tree, sites, over: [] };
    const named = SEARCHES.filter((s) => sites[s] !== 0);
    return { tree, sites, over: named.length === 0 ? ['has'] : named };
}

/**
 * HAS_CHARGE of a source text: { charge, sites, over } where charge = has + sum over EVERY call in has's body (a name
 * directly followed by `(`, keyed as written: `this._mi`) of len x (its call sites), sites = { call: count }. Only a
 * `this.` call of a measured name has a length; any other call reads NaN. over = [] when charge <= budget, else the
 * calls with no length, or every call when all have one (['has'] when has calls nothing); charge NaN when has's slice
 * or any length is missing (fail closed).
 */
function hasCharge(lengths, text, budget) {
    const slice = hasSliceOf(text);
    const sites = {};
    let charge = slice === null || !Number.isInteger(lengths.has) ? NaN : lengths.has;
    if (slice !== null) for (const m of slice.slice(HAS_HEAD.length).matchAll(CALL_RE)) sites[m[1]] = (sites[m[1]] || 0) + 1;
    if (slice !== null && ODD_CALL_RE.test(slice.slice(HAS_HEAD.length))) sites['<unkeyed call form>'] = 1;
    const calls = Object.keys(sites);
    const lenOf = (call) => (call.startsWith('this.') && Number.isInteger(lengths[call.slice(5)]) ? lengths[call.slice(5)] : NaN);
    for (const call of calls) charge += lenOf(call) * sites[call];
    if (Number.isFinite(budget) && charge <= budget) return { charge, sites, over: [] };
    const blind = calls.filter((call) => Number.isNaN(lenOf(call)));
    return { charge, sites, over: blind.length !== 0 ? blind : calls.length === 0 ? ['has'] : calls };
}

/** The text with `from` replaced by `to`, or null unless `from` occurs exactly once. */
function mutate(text, from, to) {
    if (text.split(from).length - 1 !== 1) return null;
    return text.replace(from, () => to);
}

let running = 0;
const queue = [];
function runChild(args) {
    return new Promise((resolve) => {
        const go = () => {
            running++;
            execFile(process.execPath, args, {
                encoding: 'utf8', timeout: CHILD_MS, killSignal: 'SIGKILL', maxBuffer: 1 << 26,
            }, (err, stdout, stderr) => {
                running--;
                const next = queue.shift();
                if (next !== undefined) next();
                resolve({
                    error: err ? String(err.message) + (err.signal ? ' signal ' + err.signal : '') +
                        ' | stderr: ' + String(stderr).slice(0, 2048) : null,
                    stdout,
                });
            }).stdin.end();
        };
        if (running < CAP) go();
        else queue.push(go);
    });
}

function bytecodeChild(name, url, mode) {
    return runChild(['--print-bytecode', '--print-bytecode-filter=' + name, '--input-type=module',
        '-e', DRIVER, url, mode]);
}

// --- mutated copies (mkdtemp) + all children start now -----------------------------

const TMP = mkdtempSync(join(tmpdir(), 'roaring-bytecode-'));
function copyOf(tag, text) {
    if (text === null) return null;
    const p = join(TMP, 'LogLogN.' + tag + '.js');
    writeFileSync(p, text);
    return pathToFileURL(p).href;
}
const PADDED = mutate(SRC, PAD_FROM, PAD_TO);
const DEADEXIT = mutate(SRC, DEAD_FROM, DEAD_TO);
const CTXREF = mutate(SRC, CTX_FROM, CTX_TO);
const GUARD = mutate(SRC, GUARD_FROM, GUARD_TO);
const PAD_URL = copyOf('padded', PADDED);
const DEAD_URL = copyOf('deadexit', DEADEXIT);
const CTX_URL = copyOf('ctxref', CTXREF);
const GUARD_URL = copyOf('guard', GUARD);
const LBPAD = mutate(SRC, GUARD_FROM, LBPAD_TO);
const LBPAD_URL = copyOf('lbpad', LBPAD);
const TREEPAD = mutate(SRC, GUARD_FROM, GUARD_FROM + TREEPAD_LINES);
const TREEPAD_URL = copyOf('treepad', TREEPAD);
const TREEPAD_ARR = mutate(SRC, ARR_FROM, ARR_FROM + TREEPAD_LINES);
const TREEPAD_ARR_URL = copyOf('treepad-arr', TREEPAD_ARR);
const LBRUNPAD = mutate(SRC, LBRUN_FROM, LBRUN_FROM + TREEPAD_LINES);
const LBRUNPAD_URL = copyOf('lbrunpad', LBRUNPAD);
const MIPAD = mutate(SRC, MI_FROM, MI_FROM + TREEPAD_LINES);
const MIPAD_URL = copyOf('mipad', MIPAD);

const BC = new Map();
for (const name of NAMES) BC.set(name, bytecodeChild(name, SRC_URL, 'roar'));
const PAD_JOB = PAD_URL === null ? null : bytecodeChild('has', PAD_URL, 'roar');
const BOTH_JOB = bytecodeChild('has', SRC_URL, 'both');
const DEAD_JOB = DEAD_URL === null ? null : bytecodeChild('_bmpNextGEQ', DEAD_URL, 'roar');
const CTX_JOBS = CTX_URL === null ? null :
    { add: bytecodeChild('add', CTX_URL, 'roar'), delete: bytecodeChild('delete', CTX_URL, 'roar') };
const GUARD_JOB = GUARD_URL === null ? null : bytecodeChild('_lb16', GUARD_URL, 'roar');
const LBPAD_JOB = LBPAD_URL === null ? null : bytecodeChild('_lb16', LBPAD_URL, 'roar');
const TREEPAD_JOBS = TREEPAD_URL === null ? null :
    { has: bytecodeChild('has', TREEPAD_URL, 'roar'), _lb16: bytecodeChild('_lb16', TREEPAD_URL, 'roar') };
const TREEPAD_ARR_JOBS = TREEPAD_ARR_URL === null ? null : {
    has: bytecodeChild('has', TREEPAD_ARR_URL, 'roar'), _lb16: bytecodeChild('_lb16', TREEPAD_ARR_URL, 'roar'),
    _lbArr: bytecodeChild('_lbArr', TREEPAD_ARR_URL, 'roar'),
};
function chargedJobs(url) {
    if (url === null) return null;
    const jobs = {};
    for (const name of CHARGED) jobs[name] = bytecodeChild(name, url, 'roar');
    return jobs;
}
const LBRUNPAD_JOBS = chargedJobs(LBRUNPAD_URL);
const MIPAD_JOBS = chargedJobs(MIPAD_URL);
const V8_OPTS = runChild(['--v8-options']);
const ALL = [...BC.values(), PAD_JOB, BOTH_JOB, DEAD_JOB, GUARD_JOB, LBPAD_JOB, V8_OPTS, ...(CTX_JOBS === null ? [] : [CTX_JOBS.add, CTX_JOBS.delete]),
    ...(TREEPAD_JOBS === null ? [] : Object.values(TREEPAD_JOBS)), ...(TREEPAD_ARR_JOBS === null ? [] : Object.values(TREEPAD_ARR_JOBS)),
    ...(LBRUNPAD_JOBS === null ? [] : Object.values(LBRUNPAD_JOBS)), ...(MIPAD_JOBS === null ? [] : Object.values(MIPAD_JOBS))];
const V8_KEY = process.versions.v8.split('.').slice(0, 2).join('.');

after(async () => {
    await Promise.allSettled(ALL.filter((j) => j !== null));
    rmSync(TMP, { recursive: true, force: true });
});

async function childOut(job, label) {
    assert.ok(job !== null, label + ': no job (anchor not matched exactly once)');
    const r = await job;
    assert.equal(r.error, null, label + ' child: ' + r.error);
    assert.ok(DONE.exec(r.stdout) !== null, label + ': driver did not reach its done marker (layouts DP)');
    return r.stdout;
}

/** The one in-region length of `name` from a child's output (asserts, fail closed). */
async function lengthOf(job, name, text, label) {
    const r = regionOf(text, R_MARKER);
    assert.ok(r !== null, label + ': RoaringSet marker missing / doubled, or not the last banner');
    const heads = parseHeaders(await childOut(job, label));
    assert.ok(heads !== null, label + ': a bytecode header without a length or a position');
    const n = rLength(heads, name, r);
    assert.ok(Number.isInteger(n) && n > 0, label + ': not exactly one ' + name + ' header inside the RoaringSet ' +
        'region [' + r[0] + ', ' + r[1] + '): ' + JSON.stringify(heads));
    return n;
}

async function measure() {
    const lengths = {};
    for (const name of NAMES) lengths[name] = await lengthOf(BC.get(name), name, SRC, name);
    assert.equal(Object.keys(lengths).length, NAMES.length, 'coverage floor: all 13 names measured');
    return lengths;
}
const MEASURED = measure();
MEASURED.catch(() => {});

/** Maglev's single-function inlining limit from this node's `--v8-options` (asserts: no parse = FAIL). */
async function maglevLimitOf() {
    const r = await V8_OPTS;
    assert.equal(r.error, null, '--v8-options child: ' + r.error);
    const limit = maglevLimit(r.stdout);
    assert.ok(Number.isInteger(limit) && limit > 0, 'could not parse --max-maglev-inlined-bytecode-size from --v8-options');
    return limit;
}

function pick(lengths, names) {
    const o = {};
    for (const n of names) o[n] = lengths[n];
    return o;
}

// --- gate ------------------------------------------------------------------------

test('G4-5 each RoaringSet hot method / helper has exactly one header, in the RoaringSet region', T, async (t) => {
    const lengths = await MEASURED;
    t.diagnostic('V8 ' + process.versions.v8 + ' ' + JSON.stringify(lengths));
});

test('G4-5 has / min / max / _lbArr are <= 460 B on any V8 (inlinable)', T, async () => {
    const lengths = await MEASURED;
    assert.deepEqual(overBudget(pick(lengths, WITHIN), BUDGET), [], 'over the 460 B budget: ' + JSON.stringify(lengths));
});

test('G4-5 add / delete / successor / predecessor are > 460 B on any V8 (documented over the limit)', T, async () => {
    const lengths = await MEASURED;
    assert.deepEqual(notOver(pick(lengths, OVER), BUDGET), [], 'documented over 460 B, now within: ' +
        JSON.stringify(lengths) + ' (update ADR 0010 P-5 / the .d.ts boxing note, then this list)');
});

test('G4-5 exact size pins for this V8 major.minor (fail closed if unpinned)', T, async () => {
    const pin = PINS[V8_KEY];
    assert.ok(pin !== undefined, 'no size pins for V8 ' + process.versions.v8 +
        ' (key ' + V8_KEY + '): re-measure and add a PINS row');
    assert.deepEqual(Object.keys(pin).sort(), [...NAMES].sort(), 'the pin row covers exactly the 13 names');
    const lengths = await MEASURED;
    assert.deepEqual(pinMismatch(lengths, pin), [], 'size differs from pin ' + JSON.stringify(pin) +
        ': ' + JSON.stringify(lengths));
});

test('A-4 _lb16 is within the Maglev inlining limit parsed from --v8-options (no parse = FAIL)', T, async (t) => {
    const lengths = await MEASURED;
    const limit = await maglevLimitOf();
    t.diagnostic('_lb16=' + lengths._lb16 + ' maglev limit=' + limit + ' (V8 ' + process.versions.v8 + ')');
    if (V8_KEY === '14.6') assert.equal(limit, 100, 'the V8 14.6 default of --max-maglev-inlined-bytecode-size');
    assert.deepEqual(overBudget({ _lb16: lengths._lb16 }, limit), [], '_lb16 ' + lengths._lb16 + ' over the Maglev limit ' + limit);
});

test('A-6 _lb16 is within the 94 B ceiling that keeps has inlinable into its caller (bytes, not a JIT decision)', T, async (t) => {
    assert.equal(61 + Math.floor((Math.floor(920 / 1.2) - 700) / 2), LB16_CEILING, 'the ceiling is its derivation');
    const lengths = await MEASURED;
    t.diagnostic('_lb16=' + lengths._lb16 + ' ceiling=' + LB16_CEILING);
    assert.deepEqual(overBudget({ _lb16: lengths._lb16 }, LB16_CEILING), [], '_lb16 ' + lengths._lb16 + ' over the ceiling ' + LB16_CEILING);
});

test('B-A10 HAS_TREE: has + the search body at each of its call sites <= 640 B (bytes, per inlined site)', T, async (t) => {
    assert.equal(766 - (700 - 452 - 2 * 61), 640);
    assert.equal(HAS_TREE_CEILING, 640, 'the ceiling is its derivation');
    const lengths = await MEASURED;
    const h = hasTree(lengths, SRC, HAS_TREE_CEILING);
    t.diagnostic('HAS_TREE=' + h.tree + ' sites=' + JSON.stringify(h.sites) + ' has=' + lengths.has +
        ' _lb16=' + lengths._lb16 + ' _lbArr=' + lengths._lbArr + ' ceiling=' + HAS_TREE_CEILING);
    assert.deepEqual(h.over, [], 'HAS_TREE ' + h.tree + ' over ' + HAS_TREE_CEILING + ': ' + JSON.stringify(h.sites));
});

test('T5 HAS_CHARGE: has + every body its text calls, at each call site <= 766 B on any V8 (bytes, the whole budget)', T, async (t) => {
    assert.equal(Math.floor(920 / 1.2), HAS_CHARGE_BUDGET, 'the budget is its derivation');
    const lengths = await MEASURED;
    const h = hasCharge(lengths, SRC, HAS_CHARGE_BUDGET);
    t.diagnostic('HAS_CHARGE=' + h.charge + ' sites=' + JSON.stringify(h.sites) + ' ' + JSON.stringify(pick(lengths, CHARGED)) +
        ' budget=' + HAS_CHARGE_BUDGET);
    assert.deepEqual(h.over, [], 'HAS_CHARGE ' + h.charge + ' over ' + HAS_CHARGE_BUDGET + ': ' + JSON.stringify(h.sites) +
        ' ' + JSON.stringify(lengths));
});

// --- must-fail controls ----------------------------------------------------------

test('G4-5 control PADDED: a padded RoaringSet#has flips the pin (size > pin), found in the region', T, async (t) => {
    assert.ok(PADDED !== null, 'pad anchor must occur exactly once in LogLogN.js');
    const n = await lengthOf(PAD_JOB, 'has', PADDED, 'padded has');
    t.diagnostic('padded has=' + n + ' (pin ' + PINS['14.6'].has + ')');
    assert.ok(n > PINS['14.6'].has, 'padded has ' + n + ' must exceed the pin');
    assert.deepEqual(pinMismatch({ has: n }, { has: PINS['14.6'].has }), ['has'], 'the pin must flip');
});

test('G4-5 control BOTH: also calling vEBTree#has puts a header outside the RoaringSet region', T, async () => {
    const r = regionOf(SRC, R_MARKER);
    assert.ok(r !== null);
    const heads = parseHeaders(await childOut(BOTH_JOB, 'both'));
    assert.ok(heads !== null);
    assert.equal(heads.length, 2, 'both drivers must compile two has bodies');
    const outside = heads.filter((h) => !(h.pos >= r[0] && h.pos < r[1]));
    assert.equal(outside.length, 1, 'vEBTree#has must sit outside the RoaringSet region');
    assert.ok(Number.isNaN(rLength(heads, 'has', r)), 'a header outside the region must not parse');
});

test('G4-5 control DEADEXIT: the removed -1 exit re-inserted in _bmpNextGEQ flips its pin (size > pin)', T, async (t) => {
    assert.ok(DEADEXIT !== null, 'DEADEXIT anchor must occur exactly once in LogLogN.js');
    const n = await lengthOf(DEAD_JOB, '_bmpNextGEQ', DEADEXIT, 'deadexit _bmpNextGEQ');
    t.diagnostic('deadexit _bmpNextGEQ=' + n + ' (pin ' + PINS['14.6']._bmpNextGEQ + ')');
    assert.ok(n > PINS['14.6']._bmpNextGEQ, '_bmpNextGEQ ' + n + ' must exceed the pin');
    assert.deepEqual(pinMismatch({ _bmpNextGEQ: n }, { _bmpNextGEQ: PINS['14.6']._bmpNextGEQ }), ['_bmpNextGEQ']);
});

test('G4-5 control CTXREF: a cold class-body reference to RoaringSet moves the add / delete pins (C-6)', T, async (t) => {
    assert.ok(CTXREF !== null, 'CTXREF anchor must occur exactly once in LogLogN.js');
    const lengths = {
        add: await lengthOf(CTX_JOBS.add, 'add', CTXREF, 'ctxref add'),
        delete: await lengthOf(CTX_JOBS.delete, 'delete', CTXREF, 'ctxref delete'),
    };
    t.diagnostic('ctxref ' + JSON.stringify(lengths));
    const pin = { add: PINS['14.6'].add, delete: PINS['14.6'].delete };
    assert.deepEqual(pinMismatch(lengths, pin), ['add', 'delete'], 'both pins must flip');
    assert.ok(lengths.add > pin.add && lengths.delete > pin.delete, 'the context read grows both bodies');
});

test('A-4 control GUARD: a len === 0 guard in _lb16 exceeds both its pin and the 94 B ceiling (R-4)', T, async (t) => {
    assert.ok(GUARD !== null, 'GUARD anchor must occur exactly once in LogLogN.js');
    const n = await lengthOf(GUARD_JOB, '_lb16', GUARD, 'guard _lb16');
    const pin = PINS['14.6']._lb16;
    t.diagnostic('guard _lb16=' + n + ' (pin ' + pin + ', ceiling ' + LB16_CEILING + ', guard cost ' + (n - pin) + ' B)');
    assert.ok(n > pin, 'guard _lb16 ' + n + ' must exceed the pin ' + pin);
    assert.deepEqual(pinMismatch({ _lb16: n }, { _lb16: pin }), ['_lb16'], 'the pin must flip');
    assert.deepEqual(overBudget({ _lb16: n }, LB16_CEILING), ['_lb16'], 'the 94 B ceiling must flip');
});

test('A-6 control LBPAD: a padded _lb16 fails the pin, the 94 B ceiling and the Maglev limit', T, async (t) => {
    assert.ok(LBPAD !== null, 'LBPAD anchor must occur exactly once in LogLogN.js');
    const n = await lengthOf(LBPAD_JOB, '_lb16', LBPAD, 'lbpad _lb16');
    const limit = await maglevLimitOf();
    const pin = PINS['14.6']._lb16;
    t.diagnostic('padded _lb16=' + n + ' (pin ' + pin + ', ceiling ' + LB16_CEILING + ', maglev limit ' + limit + ')');
    assert.ok(n > LB16_CEILING && n > limit, 'padded _lb16 ' + n + ' must exceed the ceiling and the limit');
    assert.deepEqual(pinMismatch({ _lb16: n }, { _lb16: pin }), ['_lb16'], 'the pin must flip');
    assert.deepEqual(overBudget({ _lb16: n }, LB16_CEILING), ['_lb16'], 'the 94 B ceiling must flip');
    assert.deepEqual(overBudget({ _lb16: n }, limit), ['_lb16'], 'the Maglev limit gate must flip');
});

test('B-A10 control TREEPAD: _lb16 padded with 30 lines fails HAS_TREE naming _lb16, its pin, 94 B and Maglev', T, async (t) => {
    assert.ok(TREEPAD !== null, 'TREEPAD anchor must occur exactly once in LogLogN.js');
    const lengths = {
        has: await lengthOf(TREEPAD_JOBS.has, 'has', TREEPAD, 'treepad has'),
        _lb16: await lengthOf(TREEPAD_JOBS._lb16, '_lb16', TREEPAD, 'treepad _lb16'),
    };
    const limit = await maglevLimitOf();
    const h = hasTree(lengths, TREEPAD, HAS_TREE_CEILING);
    t.diagnostic('treepad ' + JSON.stringify(lengths) + ' HAS_TREE=' + h.tree + ' sites=' + JSON.stringify(h.sites));
    assert.ok(lengths.has + lengths._lb16 > HAS_TREE_CEILING, 'TREEPAD too weak: padded has + _lb16 = ' +
        (lengths.has + lengths._lb16) + ' <= ' + HAS_TREE_CEILING);
    assert.deepEqual(h.over, ['_lb16'], 'HAS_TREE must fail naming _lb16: ' + JSON.stringify(h));
    assert.deepEqual(pinMismatch({ _lb16: lengths._lb16 }, { _lb16: PINS['14.6']._lb16 }), ['_lb16'], 'the pin must flip');
    assert.deepEqual(overBudget({ _lb16: lengths._lb16 }, LB16_CEILING), ['_lb16'], 'the 94 B ceiling must flip');
    assert.deepEqual(overBudget({ _lb16: lengths._lb16 }, limit), ['_lb16'], 'the Maglev limit gate must flip');
});

test('B-A10 control TREEPAD-ARR (must PASS): _lbArr padded with 30 lines leaves HAS_TREE unchanged', T, async (t) => {
    assert.ok(TREEPAD_ARR !== null, 'TREEPAD-ARR anchor must occur exactly once in LogLogN.js');
    const lengths = {
        has: await lengthOf(TREEPAD_ARR_JOBS.has, 'has', TREEPAD_ARR, 'treepad-arr has'),
        _lb16: await lengthOf(TREEPAD_ARR_JOBS._lb16, '_lb16', TREEPAD_ARR, 'treepad-arr _lb16'),
        _lbArr: await lengthOf(TREEPAD_ARR_JOBS._lbArr, '_lbArr', TREEPAD_ARR, 'treepad-arr _lbArr'),
    };
    const live = hasTree(await MEASURED, SRC, HAS_TREE_CEILING);
    const h = hasTree(lengths, TREEPAD_ARR, HAS_TREE_CEILING);
    const oldSum = lengths.has + lengths._lb16 + lengths._lbArr;
    t.diagnostic('treepad-arr ' + JSON.stringify(lengths) + ' HAS_TREE=' + h.tree + ' (live ' + live.tree +
        ') retired sum has + _lb16 + _lbArr = ' + oldSum);
    assert.ok(lengths._lbArr > PINS['14.6']._lbArr, 'the padding must reach _lbArr (' + lengths._lbArr + ')');
    assert.ok(oldSum > HAS_TREE_CEILING, 'the retired sum must fail here (' + oldSum + '), else this twin has no teeth');
    assert.deepEqual(h.over, [], 'HAS_TREE must pass: ' + JSON.stringify(h));
    assert.equal(h.tree, live.tree, 'HAS_TREE unchanged by an _lbArr pad');
});

/** LBRUNPAD / MIPAD body: `name` padded in `text` flips its pin alone and HAS_CHARGE, and HAS_TREE cannot see it. */
async function padControl(t, tag, name, text, jobs) {
    assert.ok(text !== null, tag + ' anchor must occur exactly once in LogLogN.js');
    const lengths = {};
    for (const n of CHARGED) lengths[n] = await lengthOf(jobs[n], n, text, tag + ' ' + n);
    const live = await MEASURED;
    const pin = PINS['14.6'][name];
    const c = hasCharge(lengths, text, HAS_CHARGE_BUDGET);
    const h = hasTree(lengths, text, HAS_TREE_CEILING);
    t.diagnostic(tag + ' ' + JSON.stringify(lengths) + ' (pin ' + name + ' ' + pin + ') HAS_CHARGE=' + c.charge +
        ' sites=' + JSON.stringify(c.sites) + ' HAS_TREE=' + h.tree);
    assert.ok(c.charge > HAS_CHARGE_BUDGET, tag + ' too weak: padded HAS_CHARGE = ' + c.charge + ' <= ' + HAS_CHARGE_BUDGET);
    assert.ok(lengths[name] > pin, 'padded ' + name + ' ' + lengths[name] + ' must exceed the pin ' + pin);
    assert.deepEqual(pinMismatch({ [name]: lengths[name] }, { [name]: pin }), [name], 'the pin must flip');
    assert.deepEqual(CHARGED.filter((n) => lengths[n] !== live[n]), [name], 'the pad must change ' + name + ' alone: ' +
        JSON.stringify(pick(live, CHARGED)));
    assert.ok(c.over.includes('this.' + name), 'HAS_CHARGE must fail with ' + name + ' among its calls: ' + JSON.stringify(c));
    assert.deepEqual(h.over, [], 'HAS_TREE cannot see a ' + name + ' pad (the audit T5 hole): ' + JSON.stringify(h));
    assert.equal(h.tree, hasTree(live, SRC, HAS_TREE_CEILING).tree, 'HAS_TREE unchanged by a ' + name + ' pad');
}

test('T5 control LBRUNPAD: _lbRun padded with 30 lines fails its pin and HAS_CHARGE; HAS_TREE cannot see it', T, async (t) => {
    await padControl(t, 'lbrunpad', '_lbRun', LBRUNPAD, LBRUNPAD_JOBS);
});

test('T5 control MIPAD: _mi padded with 30 lines fails its pin and HAS_CHARGE; HAS_TREE cannot see it', T, async (t) => {
    await padControl(t, 'mipad', '_mi', MIPAD, MIPAD_JOBS);
});

test('G4-5 control: parser, pin, budget and region fail closed', T, () => {
    const row = (name, len, pos) => HEAD + name + ' (0x1 <SharedFunctionInfo ' + name + '>)]\n' +
        'Bytecode length: ' + len + '\nParameter count 2\n  ' + pos + ' S> 0x1 @    0 : 0b 03             Ldar a0\n';
    const R = [1000, 2000];
    assert.deepEqual(parseHeaders(row('has', 452, 1500)), [{ name: 'has', len: 452, pos: 1500 }]);
    assert.equal(rLength(parseHeaders(row('has', 452, 1500)), 'has', R), 452, 'good');
    assert.equal(rLength(parseHeaders(row('_bmpNextGEQ', 363, 1000)), '_bmpNextGEQ', R), 363, 'at region start');
    assert.deepEqual(parseHeaders(''), []);
    assert.ok(Number.isNaN(rLength(parseHeaders(''), 'has', R)), 'missing header');
    assert.ok(Number.isNaN(rLength(parseHeaders(row('has', 1, 1500) + row('has', 2, 1600)), 'has', R)), 'doubled');
    const noLen = row('has', 120, 1500).replace('Bytecode length: 120\n', '');
    assert.equal(parseHeaders(noLen), null, 'header with no size');
    assert.equal(parseHeaders(row('has', 1, 1500) + noLen), null, 'one unparseable header poisons the parse');
    assert.equal(parseHeaders(row('has', 120, 1500).replace(' S> ', ' E> ')), null, 'no position');
    assert.equal(parseHeaders(row('has', 'NaN', 1500)), null, 'non-numeric size');
    assert.ok(Number.isNaN(rLength(parseHeaders(row('has', 120, 1500)), 'add', R)), 'wrong name');
    assert.ok(Number.isNaN(rLength(parseHeaders(row('has', 120, 500)), 'has', R)), 'below region');
    assert.ok(Number.isNaN(rLength(parseHeaders(row('has', 120, 2000)), 'has', R)), 'position at region end');
    assert.ok(Number.isNaN(rLength(parseHeaders(row('has', 120, 1500)), 'has', null)), 'null region');
    assert.ok(Number.isNaN(rLength(null, 'has', R)), 'null parse');
    assert.deepEqual(overBudget({ has: 460, add: 461, min: NaN }, BUDGET), ['add', 'min']);
    assert.deepEqual(overBudget({ has: 1 }, NaN), ['has']);
    assert.deepEqual(notOver({ add: 461, delete: 460, successor: NaN }, BUDGET), ['delete', 'successor']);
    assert.deepEqual(notOver({ add: 900 }, NaN), ['add']);
    assert.deepEqual(pinMismatch({ has: 453 }, { has: 452 }), ['has']);
    assert.deepEqual(pinMismatch({}, { has: 452 }), ['has'], 'missing length differs from pin');
    assert.deepEqual(pinMismatch({ has: NaN }, { has: 452 }), ['has']);
    assert.deepEqual(pinMismatch({ has: 452 }, { has: 452 }), []);
    assert.equal(mutate('a b a', 'a', 'c'), null, 'doubled anchor');
    assert.equal(mutate('b', 'a', 'c'), null, 'missing anchor');
    assert.equal(mutate('a$&b', '$&', 'x'), 'axb', 'replacement taken literally');
    const flag = (name, v) => '  ' + name + ' (some help text)\n        type: int  default: ' + name + '=' + v + '\n';
    const MAX = '--max-maglev-inlined-bytecode-size';
    assert.equal(maglevLimit(flag(MAX, 100)), 100, 'good');
    assert.equal(maglevLimit(flag(MAX + '-cumulative', 920) + flag(MAX, 100) + flag(MAX + '-small', 27)), 100, 'among its siblings');
    assert.ok(Number.isNaN(maglevLimit(flag(MAX + '-cumulative', 920))), 'only a sibling flag');
    assert.ok(Number.isNaN(maglevLimit('')), 'no line');
    assert.ok(Number.isNaN(maglevLimit(flag(MAX, 'x'))), 'non-numeric default');
    assert.equal(regionOf('x', R_MARKER), null);
    assert.equal(regionOf(R_MARKER + R_MARKER, R_MARKER), null);
    assert.deepEqual(regionOf('a' + R_MARKER + ' b', R_MARKER), [1, 1 + R_MARKER.length + 2], 'marker -> EOF');
    assert.equal(regionOf('a' + R_MARKER + ' b\n// --- Next (0.7.0)\nc', R_MARKER), null,
        'a banner after the RoaringSet marker fails closed');
    // HAS_TREE: has's slice is RoaringSet's (not another class's has), sites are counted per call, fail closed
    const cls = (name, body) => '\nexport class ' + name + ' {\n    has(x) {\n' + body + '\n    }\n}\n';
    const one = cls('vEBTree', 'return this._lbArr(x) + this._lbArr(x);') + cls('RoaringSet', 'return this._lb16(a, b, w, x);');
    assert.equal(hasSliceOf(one), '\n    has(x) {\nreturn this._lb16(a, b, w, x);\n    }\n', 'the RoaringSet has, not vEBTree\'s');
    const L = { has: 445, _lb16: 91, _lbArr: 150 };
    assert.deepEqual(hasTree(L, one, 640), { tree: 536, sites: { _lb16: 1, _lbArr: 0 }, over: [] }, 'one _lb16 site');
    const two = cls('RoaringSet', 'return this._lb16(a, b, w, x) + this._lb16(a, b, w, x);');
    assert.deepEqual(hasTree(L, two, 640), { tree: 627, sites: { _lb16: 2, _lbArr: 0 }, over: [] }, 'per site');
    assert.deepEqual(hasTree({ has: 460, _lb16: 91, _lbArr: 150 }, two, 640).over, ['_lb16'], 'second site over');
    const arr = cls('RoaringSet', 'return this._lb16(a, b, w, x) + this._lbArr(s, x);');
    assert.deepEqual(hasTree(L, arr, 640).over, ['_lb16', '_lbArr'], 'an _lbArr site in has is counted');
    assert.deepEqual(hasTree({ has: 641, _lb16: 91, _lbArr: 150 }, cls('RoaringSet', 'return 1;'), 640).over, ['has'],
        'no search site, has alone over');
    assert.ok(Number.isNaN(hasTree({ has: 445, _lbArr: 150 }, one, 640).tree), 'missing _lb16 length');
    assert.deepEqual(hasTree({ has: 445, _lbArr: 150 }, one, 640).over, ['_lb16']);
    assert.ok(Number.isNaN(hasTree(L, cls('vEBTree', 'return 1;'), 640).tree), 'no RoaringSet class');
    assert.deepEqual(hasTree(L, cls('vEBTree', 'return 1;'), 640).over, ['_lb16', '_lbArr'], 'no slice: every search named');
    assert.deepEqual(hasTree(L, one, NaN).over, ['_lb16'], 'NaN ceiling');
    assert.equal(hasSliceOf(cls('RoaringSet', 'return 1;') + cls('RoaringSet', 'return 2;')), null, 'doubled class');
    assert.equal(hasSliceOf('\nexport class RoaringSet {\n    add(x) {}\n}\nexport class X {\n    has(x) {\n    }\n'), null,
        'has past the next class');
    // HAS_CHARGE: every call in has's body is charged per site; an unmeasured or non-`this.` call fails closed
    const C = { has: 445, _mi: 47, _lb16: 91, _lbRun: 79 };
    const body = cls('RoaringSet', 'const m = this._mi(c);\nif (k) return this._lb16(a, b, w, x);\nreturn this._lbRun(u, b, n, x);');
    assert.deepEqual(hasCharge(C, body, 766), { charge: 662, sites: { 'this._mi': 1, 'this._lb16': 1, 'this._lbRun': 1 }, over: [] },
        'has + one site of each');
    assert.deepEqual(hasCharge(C, body, 661).over, ['this._mi', 'this._lb16', 'this._lbRun'], 'over: every call named');
    assert.deepEqual(hasCharge({ has: 445, _mi: 47, _lb16: 91, _lbRun: 199 }, body, 766),
        { charge: 782, sites: { 'this._mi': 1, 'this._lb16': 1, 'this._lbRun': 1 }, over: ['this._mi', 'this._lb16', 'this._lbRun'] },
        'a 120 B pad in one callee is over');
    assert.equal(hasCharge(C, two, 766).charge, 445 + 2 * 91, 'per site');
    assert.equal(hasCharge(C, cls('vEBTree', 'return this._lbRun(x);') + cls('RoaringSet', 'return 1;'), 766).charge, 445,
        'only the RoaringSet has is read');
    assert.deepEqual(hasCharge({ has: 767 }, cls('RoaringSet', 'return 1;'), 766).over, ['has'], 'no call, has alone over');
    const blind = hasCharge({ has: 445, _mi: 47 }, body, 766);
    assert.ok(Number.isNaN(blind.charge), 'a callee without a measured length');
    assert.deepEqual(blind.over, ['this._lb16', 'this._lbRun'], 'the unmeasured callees are named');
    const free = hasCharge({ has: 1, add: 1, clz32: 1 }, cls('RoaringSet', 'return add(x) + Math.clz32(x) + this._u;'), 766);
    assert.ok(Number.isNaN(free.charge), 'a call that is not a this. method has no length');
    assert.deepEqual(free.over, ['add', 'Math.clz32'], 'even when a measured method bears its name');
    assert.ok(Number.isNaN(hasCharge({ _mi: 47 }, body, 766).charge), 'missing has length');
    assert.ok(Number.isNaN(hasCharge(C, cls('vEBTree', 'return 1;'), 766).charge), 'no RoaringSet class');
    assert.deepEqual(hasCharge(C, cls('vEBTree', 'return 1;'), 766).over, ['has'], 'no slice: has named');
    assert.deepEqual(hasCharge(C, body, NaN).over, ['this._mi', 'this._lb16', 'this._lbRun'], 'NaN budget');
    for (const odd of ['this._mi (c)', 'this._mi?.(c)', "this['_mi'](c)", 'this._mi\n(c)', 'f()(c)', 'this._mi`c`']) {
        const o = hasCharge(C, cls('RoaringSet', 'return ' + odd + ';'), 766);
        assert.ok(Number.isNaN(o.charge) && o.over.includes('<unkeyed call form>'), 'an unkeyed call form fails closed: ' + odd);
    }
});
