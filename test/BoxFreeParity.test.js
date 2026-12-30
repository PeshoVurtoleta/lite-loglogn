// Box-free bound guard G1 (B4b, PLAN-boxfree-guard.md CURRENT C-10 (2), C-11, C-12, C-19): the !isBig rows, live vs the
// frozen fixture test/fixtures/LogLogN-8b8072bd.js (sha-checked by loadFixture(), which THROWS on a mismatch).
// Law 2: every expected number below is typed from .handoff/evidence/boxfree-impl/parity-rows.txt
// (sha256 08e803a4c7c98a89700e19448752fd878982e59df891c66d5bf7f30316886b71, TASK 0e), never computed from the helper
// or from the live build. The expected TRACE comes from the fixture, never from the build under test.
// Law 1: every must-fail row names its ONE offender and matches it with an end-of-token rule (#72).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, readdirSync, statSync, copyFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import v8 from 'node:v8';
import vm from 'node:vm';
import { loadFixture, CLASSES, US, ULABEL, isBig, trace, make } from './helpers/boxfreeTrace.mjs';

// ---- typed constants (parity-rows.txt, sha256 08e803a4c7c98a89...86b71) ----
const N_TEST = 19243;
const S_TEST = 3;
const SKIPPED = ['XFastTrie 1', 'YFastTrie 1', 'vEBTree 1'];
const PER_CLASS_TEST = { StratifiedBitset: 3224, XFastTrie: 3949, YFastTrie: 3949, vEBTree: 3949, RoaringSet: 4172 };
// Constructed !isBig cells: 5 classes x 17 universes = 85, minus 4 SB big (2^31-1, 2^31, 2^31+1, 2^32), minus 3 skips = 78.
const FIELD_CELLS = 78;
const FIXTURE_SHA_LIT = '8b8072bd901d29e9de4e2b1f022721962227000eb62982d36f93265ab7510914';
const CAP = 1073741823;

const HERE = new URL('./', import.meta.url);
const LIVE_URL = new URL('../LogLogN.js', import.meta.url);
const liveText = readFileSync(LIVE_URL, 'utf8');
const LIVE = await import(LIVE_URL.href);
const FIX = await loadFixture();

// ---- MUT / MUTCAP: exact replacement, count asserted BEFORE import ----
const MUT_FROM = '? (universe - 1) | 0 :';
const MUT_TO = '? universe | 0 :';
const CAP_FROM = ': 1073741823;';
const CAP_TO = ': 1073741822;';
function countOf(text, s) { let n = 0, i = 0; while ((i = text.indexOf(s, i)) !== -1) { n++; i += s.length; } return n; }
function mutate(from, to) {
    const n = countOf(liveText, from);
    if (n !== 5) return { n, mod: null };
    const text = liveText.split(from).join(to);
    return { n, mod: import('data:text/javascript;base64,' + Buffer.from(text).toString('base64')) };
}
const mutA = mutate(MUT_FROM, MUT_TO);
const mutB = mutate(CAP_FROM, CAP_TO);
const MUT = mutA.mod ? await mutA.mod : null;
const MUTCAP = mutB.mod ? await mutB.mod : null;

// ---- end-of-token row matcher (#72): 'p1 add n:1' must not swallow 'p1 add n:1073741822' ----
const rowToken = (u) => 'p1 add n:' + u + ' ';
const rowMatches = (row, u) => typeof row === 'string' && row.startsWith(rowToken(u));
const findRow = (rows, u) => { for (let i = 0; i < rows.length; i++) if (rowMatches(rows[i], u)) return rows[i]; return undefined; };

// ---- one pass: per (class, U) cell build fixture / live / MUTCAP traces (+ MUT at its five cells), compare, keep only
// verdict lines and counters, drop every trace and instance before the next cell ----
// Max RSS of the largest process in the node --test tree, `/usr/bin/time -l`, PRELIMINARY host (reviewer r1, 2026-12-10): 2,511,781,888 B with
// the runtime gc below, 5,301,993,472 B without it.
let gcFn = null;
try { v8.setFlagsFromString('--expose-gc'); gcFn = vm.runInNewContext('gc'); } catch (e) { gcFn = null; }
const dropAll = () => { if (gcFn) gcFn(); };
const tr = (C, cls, U, ci) => { const t = trace(C, cls, U, ci); dropAll(); return t; };
const want = (U) => Math.min(U - 1, CAP);
const loOf = (C, cls, U) => { let r; try { r = make(C, cls, U)._lo; } catch (e) { r = 'CTORTHROW'; } dropAll(); return r; };
const MUT_CELLS = ['StratifiedBitset 1', 'RoaringSet 1', 'XFastTrie 2', 'YFastTrie 2', 'vEBTree 2']; // smallest constructible U
const newAcc = () => ({ rows: 0, diffs: 0, skips: 0, first: '', perClass: {}, skipped: [], bad: [], checked: 0 });
function cellCompare(acc, cls, U, ui, w, g) {
    if (w.length === 1 && g.length === 1 && w[0] === g[0] && w[0].startsWith('ctor e ')) { acc.skips++; acc.skipped.push(cls + ' ' + U); }
    const n = Math.max(w.length, g.length);
    acc.rows += n; acc.perClass[cls] += n;
    for (let i = 0; i < n; i++) if (w[i] !== g[i]) { acc.diffs++; if (acc.first === '') acc.first = cls + ' U ' + ULABEL(U, ui) + ' row ' + i + ' [' + w[i] + '] got [' + g[i] + ']'; }
}
function cellField(acc, B, cls, U) {
    const lo = loOf(B[cls], cls, U);
    if (lo === 'CTORTHROW') return;
    acc.checked++;
    if (lo !== want(U)) acc.bad.push(cls + ' U=' + U + ' _lo ' + String(lo) + ' want ' + want(U));
}
// (gc: optional memory relief only, set up above; npm test has no --expose-gc and correctness never depends on it)
function runAll() {
    const live = newAcc(), cap = MUTCAP ? newAcc() : null, mut = MUT ? newAcc() : null, mutRows = [];
    for (let ci = 0; ci < CLASSES.length; ci++) {
        const cls = CLASSES[ci];
        live.perClass[cls] = 0; if (cap) cap.perClass[cls] = 0;
        for (let ui = 0; ui < US.length; ui++) {
            const U = US[ui];
            if (isBig(cls, U)) continue;
            let w = tr(FIX[cls], cls, U, ci);
            cellCompare(live, cls, U, ui, w, tr(LIVE[cls], cls, U, ci));
            cellField(live, LIVE, cls, U);
            if (cap) { cellCompare(cap, cls, U, ui, w, tr(MUTCAP[cls], cls, U, ci)); cellField(cap, MUTCAP, cls, U); }
            if (mut) cellField(mut, MUT, cls, U);
            if (MUT_CELLS.includes(cls + ' ' + U)) {
                mutRows.push({ cls, u: U, w: findRow(w, U), g: MUT ? findRow(tr(MUT[cls], cls, U, ci), U) : undefined });
            }
            w = null;
            dropAll();
        }
    }
    return { live, cap, mut, mutRows };
}
const RES = runAll();
const liveParity = RES.live, liveField = RES.live, capParity = RES.cap, capField = RES.cap, mutField = RES.mut, mutRows = RES.mutRows;

test('matcher self-test: end-of-token row names (#72)', () => {
    assert.equal(rowMatches('p1 add n:1 e RangeError: x', 1), true);
    assert.equal(rowMatches('p1 add n:1073741822 v THIS', 1), false, 'near-miss swallowed by a prefix read');
    assert.equal(rowMatches('p1 add n:2 v THIS', 2), true);
    assert.equal(rowMatches('p1 add n:20 v THIS', 2), false);
    assert.equal(findRow(['p1 add n:1073741822 v THIS', 'p1 add n:1 e RangeError: y'], 1), 'p1 add n:1 e RangeError: y');
    assert.equal(findRow(['p1 add n:1073741822 v THIS'], 1), undefined);
});

test('parity: live vs fixture, 0 diffs, rows === N_TEST, skips === S_TEST', () => {
    assert.equal(liveParity.diffs, 0, 'parity diffs; first ' + liveParity.first);
    assert.equal(liveParity.rows, N_TEST);
    assert.equal(liveParity.skips, S_TEST);
    assert.deepEqual(liveParity.skipped.slice().sort(), SKIPPED.slice().sort());
    assert.deepEqual(liveParity.perClass, PER_CLASS_TEST);
});

test('field check: _lo === Math.min(U - 1, 1073741823) on every constructed live instance', () => {
    assert.equal(liveField.checked, FIELD_CELLS, 'coverage floor');
    assert.equal(liveField.bad.length, 0, 'offenders: ' + liveField.bad.slice(0, 3).join(' | '));
});

test('MUT: replacement count is exactly 5', () => {
    assert.equal(mutA.n, 5, 'MUT count ' + mutA.n + ' != 5');
});

test('MUT: field check names the five offenders, exact lines', () => {
    assert.ok(mutField, 'MUT build missing (count != 5)');
    const set = new Set(mutField.bad);
    for (const line of ['StratifiedBitset U=1 _lo 1 want 0', 'RoaringSet U=1 _lo 1 want 0',
        'XFastTrie U=2 _lo 2 want 1', 'YFastTrie U=2 _lo 2 want 1', 'vEBTree U=2 _lo 2 want 1']) {
        assert.ok(set.has(line), 'missing offender [' + line + ']');
    }
});

test('MUT: parity row p1 add n:<u> -- fixture gives e RangeError, MUT differs', () => {
    assert.ok(MUT, 'MUT build missing (count != 5)');
    assert.equal(mutRows.length, 5);
    for (const { cls, u, w, g } of mutRows) {
        assert.ok(w !== undefined && w.startsWith(rowToken(u) + 'e RangeError'), cls + ' fixture row [' + w + ']');
        assert.ok(g !== undefined, cls + ' MUT row missing');
        assert.notEqual(g, w, cls + ' U=' + u + ' MUT row equals fixture row');
    }
});

test('MUTCAP: replacement count is exactly 5', () => {
    assert.equal(mutB.n, 5, 'MUTCAP count ' + mutB.n + ' != 5');
});

test('MUTCAP: parity passes with 0 diffs (cap is unobservable in traces)', () => {
    assert.ok(capParity, 'MUTCAP build missing (count != 5)');
    assert.equal(capParity.diffs, 0, 'first ' + capParity.first);
    assert.equal(capParity.rows, N_TEST);
});

test('MUTCAP: field check fails naming StratifiedBitset U=1073741825 _lo 1073741822 want 1073741823', () => {
    assert.ok(capField, 'MUTCAP build missing (count != 5)');
    assert.ok(new Set(capField.bad).has('StratifiedBitset U=1073741825 _lo 1073741822 want 1073741823'),
        'offenders: ' + capField.bad.slice(0, 3).join(' | '));
});

// ---- Law 1 control: a one-byte-flipped fixture is rejected, naming the got sha ----
function stage(flip) {
    const dir = mkdtempSync(join(tmpdir(), 'bfp-'));
    mkdirSync(join(dir, 'helpers')); mkdirSync(join(dir, 'fixtures'));
    copyFileSync(fileURLToPath(new URL('helpers/boxfreeTrace.mjs', HERE)), join(dir, 'helpers', 'boxfreeTrace.mjs'));
    const bytes = readFileSync(fileURLToPath(new URL('fixtures/LogLogN-8b8072bd.js', HERE)));
    if (flip) bytes[Math.floor(bytes.length / 2)] ^= 1;
    writeFileSync(join(dir, 'fixtures', 'LogLogN-8b8072bd.js'), bytes);
    return { dir, sha: createHash('sha256').update(bytes).digest('hex') };
}
test('Law 1 control: loadFixture rejects a flipped fixture with the got sha; the unflipped copy loads', async () => {
    const bad = stage(true), ok = stage(false);
    try {
        assert.equal(ok.sha, FIXTURE_SHA_LIT, 'staged unflipped copy is not the pinned fixture');
        assert.notEqual(bad.sha, FIXTURE_SHA_LIT);
        const hBad = await import(new URL('file://' + join(bad.dir, 'helpers', 'boxfreeTrace.mjs')).href);
        await assert.rejects(hBad.loadFixture(), (e) => {
            assert.ok(e.message.includes('fixture sha mismatch'), e.message);
            assert.ok(e.message.includes('is ' + bad.sha + ','), 'got sha not named: ' + e.message);
            assert.ok(e.message.includes('expected ' + FIXTURE_SHA_LIT), e.message);
            return true;
        });
        const hOk = await import(new URL('file://' + join(ok.dir, 'helpers', 'boxfreeTrace.mjs')).href);
        const M = await hOk.loadFixture();
        assert.equal(typeof M.StratifiedBitset, 'function');
    } finally { rmSync(bad.dir, { recursive: true, force: true }); rmSync(ok.dir, { recursive: true, force: true }); }
});

// ---- grep: no reader imports the fixture except through loadFixture() ----
// Keyed on the BASENAME, not on one path spelling (review b4b r2 blocker 1): join(.., 'fixtures', basename), path.resolve,
// template literals and a bare basename are all caught. The only way past is a basename split across literals on purpose
// (the trick used right here), which no grep can catch.
const NEEDLE = 'LogLogN-' + '8b8072bd';
function walk(dir, out) {
    let names; try { names = readdirSync(dir); } catch (e) { return out; }
    for (const n of names) {
        if (n === 'node_modules' || n === '.git') continue;
        const p = join(dir, n);
        let st; try { st = statSync(p); } catch (e) { continue; }
        if (st.isDirectory()) walk(p, out); else if (/\.(m?js|cjs|[mc]?ts|jsx|tsx|html)$/.test(n)) out.push(p);
    }
    return out;
}
// A hit is ANY line holding a quoted literal that names the fixture path (import, export-from, new URL, require, ...).
// The allowlist is exact (file, line-text) pairs, each asserted to occur exactly once, so an exemption dies with its line.
const QUOTED_RE = new RegExp('[\'"`][^\'"`\\n]*' + NEEDLE);
function directImports(roots, allow) {
    const hits = [], used = allow.map(() => 0);
    for (const f of roots.flatMap((r) => walk(r, []))) {
        readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
            if (!QUOTED_RE.test(line)) return;
            const k = allow.findIndex((a) => a.file === f && a.text === line.trim());
            if (k >= 0) used[k]++; else hits.push(f + ':' + (i + 1));
        });
    }
    return { hits, used };
}
const HELPER_LINE = "const FIXTURE_URL = new URL('../fixtures/" + NEEDLE + ".js', import.meta.url);";
const HELPER_THROW = "if (got !== FIXTURE_SHA) throw new Error('fixture sha mismatch: " + NEEDLE + ".js is ' + got + ', expected ' + FIXTURE_SHA);";
const STAGE_LINE = "const bytes = readFileSync(fileURLToPath(new URL('fixtures/" + NEEDLE + ".js', HERE)));";
const STAGE_WRITE = "writeFileSync(join(dir, 'fixtures', '" + NEEDLE + ".js'), bytes);";
test('grep: no quoted fixture path outside four exact allowlisted lines (test/, benchmark/, demo/)', () => {
    const P = fileURLToPath(new URL('../', import.meta.url));
    const allow = [
        { file: fileURLToPath(new URL('helpers/boxfreeTrace.mjs', HERE)), text: HELPER_LINE },
        { file: fileURLToPath(import.meta.url), text: STAGE_LINE },
        { file: fileURLToPath(new URL('helpers/boxfreeTrace.mjs', HERE)), text: HELPER_THROW },
        { file: fileURLToPath(import.meta.url), text: STAGE_WRITE },
    ];
    const r = directImports([join(P, 'test'), join(P, 'benchmark'), join(P, 'demo')], allow);
    assert.deepEqual(r.hits, []);
    assert.deepEqual(r.used, [1, 1, 1, 1], 'each allowlisted line must occur exactly once (a stale exemption fails)');
});
test('grep control: planted forms are caught, comment/loadFixture use are not, an allowlist entry dies with its line', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bfg-'));
    const Q = "'../fixtures/" + NEEDLE + ".js'";
    try {
        writeFileSync(join(dir, 'bad.mjs'), "import * as F from " + Q + ";\n");
        writeFileSync(join(dir, 'bad2.mjs'), "const F = await import(" + Q + ");\n");
        writeFileSync(join(dir, 'multi.mjs'), "import {\n  StratifiedBitset,\n} from " + Q + ";\n");
        writeFileSync(join(dir, 'reexp.mjs'), "export * from " + Q + ";\n");
        writeFileSync(join(dir, 'url.mjs'), "const u = new URL(" + Q + ", import.meta.url);\nconst F = await import(u.href);\n");
        writeFileSync(join(dir, 'req.mjs'), "const r = createRequire(import.meta.url);\nconst F = r(" + Q + ");\n");
        writeFileSync(join(dir, 'join.mjs'), "const F = await import(pathToFileURL(join(HERE, 'fixtures', '" + NEEDLE + ".js')).href);\n");
        writeFileSync(join(dir, 'resolve.mjs'), "const p = path.resolve(here, 'fixtures', '" + NEEDLE + ".js');\n");
        writeFileSync(join(dir, 'tmpl.mjs'), "const p = `${d}/fixtures/" + NEEDLE + ".js`;\n");
        writeFileSync(join(dir, 'base.mjs'), "const b = readFileSync('" + NEEDLE + ".js');\n");
        writeFileSync(join(dir, 'ok.mjs'), "// see fixtures/" + NEEDLE + ".js\nimport { loadFixture } from './helpers/boxfreeTrace.mjs';\nconst F = await loadFixture();\n");
        const one = directImports([dir], []);
        assert.deepEqual(one.hits.sort(), [
            join(dir, 'bad.mjs') + ':1', join(dir, 'bad2.mjs') + ':1', join(dir, 'multi.mjs') + ':3',
            join(dir, 'reexp.mjs') + ':1', join(dir, 'req.mjs') + ':2', join(dir, 'url.mjs') + ':1',
            join(dir, 'join.mjs') + ':1', join(dir, 'resolve.mjs') + ':1', join(dir, 'tmpl.mjs') + ':1', join(dir, 'base.mjs') + ':1'].sort());
        // an exact allowlist entry exempts only its own line; a different text in the same file is still a hit
        const allow = [{ file: join(dir, 'bad.mjs'), text: "import * as F from " + Q + ";" }];
        const two = directImports([dir], allow);
        assert.deepEqual(two.used, [1]);
        assert.equal(two.hits.includes(join(dir, 'bad.mjs') + ':1'), false);
        const stale = directImports([dir], [{ file: join(dir, 'bad.mjs'), text: "import * as G from " + Q + ";" }]);
        assert.deepEqual(stale.used, [0], 'a stale entry must show used 0');
        assert.equal(stale.hits.includes(join(dir, 'bad.mjs') + ':1'), true);
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ---- gate (d) (PLAN-kn1 task 6 + A3, PLAN-bf84 task 5): every key guard and both successor bound checks
// (StratifiedBitset, RoaringSet) fail closed with EITHER field they compare against missing or NaN: a key >= _u is
// refused and the bound check still stops at _u - 1. Two halves, each closed on its own: `!(x <= this._lo)` and
// `!(x < this._u)`.
// `_lo` cells: key 1000 is physically PRESENT and _u is lowered to it, so an open check answers from the structure,
// in every method. `_u` cells: the key guard never loads _u for a key <= _lo, so _lo is set to 999 (key 1000 stays
// present) and then _u is broken.
// In the two bound classes the bound check also closes successor(1000) behind an open key guard (x >= _u implies
// x + 1 >= _u; with _u broken, `!(x + 1 < this._u)` is true for every x): alone, that guard's old form is an
// equivalent mutant, so its controls reopen the class's bound check with it.
// rank() carries the same guard text (the 26th and last hit). Its contract differs (rank(_u) === size), no control
// reopens it, and its place is asserted.
const guardForm = (oldLo, oldU) => '(' + (oldLo ? 'x > this._lo' : '!(x <= this._lo)') + ' && ' + (oldU ? 'x >= this._u' : '!(x < this._u)') + ')';
const boundForm = (v, oldLo, oldU) => (oldLo ? 'x >= this._lo' : '!(x < this._lo)') + ' && ' + (oldU ? v + ' >= this._u' : '!(' + v + ' < this._u)');
const GUARD_NEW = guardForm(false, false);
const GUARDS = 25;
const BOUND_CLASSES = ['StratifiedBitset', 'RoaringSet']; // the bound check order in the text
const BOUND_VARS = ['i', 'x + 1'];                        // the value each one compares, same order
const LO_METHODS = ['has', 'add', 'delete', 'successor', 'predecessor']; // the guard order inside every class
const HALVES = ['_lo', '_u'];
const BREAKS = [['deleted', (t, f) => { delete t[f]; }], ['NaN', (t, f) => { t[f] = NaN; }]];
const LO_CLOSED = { has: 'false size 3', add: 'RangeError size 3', delete: 'false size 3', successor: 'undefined size 3', predecessor: 'undefined size 3' };
const LO_OPEN = { has: 'true size 3', add: 'THIS size 3', delete: 'true size 2', successor: '1001 size 3', predecessor: '5 size 3' };
const ROWS_D = []; // per half: 25 key rows (key 1000) + 2 bound rows (successor(999)); x 2 breaks = 108 cells
for (const half of HALVES) {
    for (const cls of CLASSES) for (const m of LO_METHODS) ROWS_D.push({ half, cls, m, key: 1000, open: LO_OPEN[m] });
    for (const cls of BOUND_CLASSES) ROWS_D.push({ half, cls, m: 'successor', key: 999, open: '1000 size 3' });
}
function loMake(C, cls, half, brk) {
    const t = make(C, cls, 1024);
    t.add(5); t.add(1000); t.add(1001);
    t._u = 1000;
    if (half === '_u') t._lo = 999;
    brk(t, half);
    return t;
}
function loCell(C, r, brk) {
    const t = loMake(C, r.cls, r.half, brk);
    let got;
    try { const v = t[r.m](r.key); got = v === t ? 'THIS' : String(v); } catch (e) { got = e instanceof RangeError ? 'RangeError' : 'threw ' + String(e); }
    return got + ' size ' + t.size;
}
const loName = (r, b, got) => r.cls + ' ' + r.m + '(' + r.key + ') ' + r.half + ' ' + b + ': ' + got;
function loRed(B) {
    const red = [];
    let cells = 0;
    for (const r of ROWS_D) for (const [b, brk] of BREAKS) {
        cells++;
        const got = loCell(B[r.cls], r, brk);
        if (got !== LO_CLOSED[r.m]) red.push(loName(r, b, got));
    }
    return { cells, red };
}
/** The red lines of the rows `pick(r)` names, each with its typed open reading, in ROWS_D order. */
const loOpen = (pick) => ROWS_D.filter(pick).flatMap((r) => BREAKS.map(([b]) => loName(r, b, r.open)));
const isBound = (r) => r.key === 999;
const isShadowed = (r) => r.key === 1000 && r.m === 'successor' && BOUND_CLASSES.includes(r.cls);
// [closed guards, closed `i` bound, closed `x + 1` bound, old _u guards, old _u `i` bound, old _u `x + 1` bound,
//  old _lo guards, old _lo bounds]
const loCensus = (text) => [GUARD_NEW, '!(i < this._u)', '!(x + 1 < this._u)', 'x >= this._u', 'i >= this._u', 'x + 1 >= this._u',
    'x > this._lo', 'x >= this._lo'].map((s) => countOf(text, s));
const CENSUS_LIVE = [GUARDS + 1, 1, 1, 0, 0, 0, 0, 0];
const putBack = (text, from, to, pick) => text.split(from).reduce((a, part, i) => a + (pick(i - 1) ? to : from) + part);
/**
 * The live text with key guards `g(i)` (i = 0..24, the place in the text; never rank's) and bound checks `b(j)`
 * (j = the place in BOUND_CLASSES) put back to an old form; [oldLo, oldU] says which half or halves.
 */
function reopen(g, b, oldLo = true, oldU = true) {
    let text = putBack(liveText, GUARD_NEW, guardForm(oldLo, oldU), (i) => i < GUARDS && g(i));
    BOUND_VARS.forEach((v, j) => {
        if (b(j)) text = text.replace(boundForm(v, false, false), () => boundForm(v, oldLo, oldU));
    });
    return text;
}
const ALL = () => true, NONE = () => false;
const loadText = (text) => import('data:text/javascript;base64,' + Buffer.from(text).toString('base64'));

test('gate (d): _lo or _u deleted or NaN -- 100 key guard cells + 8 successor bound cells fail closed, every key present', () => {
    const { cells, red } = loRed(LIVE);
    assert.equal(cells, 108, 'coverage floor');
    assert.deepEqual(red, []);
});

test('gate (d) positive row: _lo or _u deleted or NaN, a key < _u is still answered', () => {
    for (const cls of CLASSES) for (const half of HALVES) for (const [b, brk] of BREAKS) {
        const t = loMake(LIVE[cls], cls, half, brk);
        assert.equal(t.has(5), true, cls + ' has(5), ' + half + ' ' + b);
        assert.equal(t.predecessor(999), 5, cls + ' predecessor(999), ' + half + ' ' + b);
    }
});

test('gate (d) census: 26 closed guards (25 key + rank), 1 + 1 closed bound checks, no old half left', () => {
    assert.deepEqual(loCensus(liveText), CENSUS_LIVE);
    for (const [j, v] of BOUND_VARS.entries()) assert.equal(countOf(liveText, boundForm(v, false, false)), 1, 'bound check ' + BOUND_CLASSES[j]);
    assert.deepEqual(loCensus(reopen((i) => i === 0, NONE)), [GUARDS, 1, 1, 1, 0, 0, 1, 0], 'control: one old guard is counted');
    assert.deepEqual(loCensus(reopen(NONE, (j) => j === 0)), [GUARDS + 1, 0, 1, 0, 1, 0, 0, 1], 'control: one old bound check is counted');
});

test('gate (d): the 26th closed guard is the one in rank(x), and reopening every key guard leaves it', () => {
    let at = -1;
    for (let i = 0; i <= GUARDS; i++) at = liveText.indexOf(GUARD_NEW, at + 1);
    assert.ok(at > 0, 'no 26th hit');
    assert.equal(liveText.indexOf(GUARD_NEW, at + 1), -1, 'a 27th hit');
    const head = liveText.lastIndexOf('\n    rank(x) {', at);
    assert.ok(head > 0 && !liveText.slice(head, at).includes('\n    }\n'), 'hit 26 is not inside rank(x) {');
    const text = reopen(ALL, ALL);
    assert.equal(countOf(text, GUARD_NEW), 1);
    assert.ok(text.indexOf(GUARD_NEW) > text.lastIndexOf('\n    rank(x) {'), 'the surviving closed guard is rank\'s');
});

test('gate (d) control: guards and bound checks all old -- the 108 cells are red, each with its own open reading', async () => {
    const text = reopen(ALL, ALL);
    assert.deepEqual(loCensus(text), [1, 0, 0, GUARDS, 1, 1, GUARDS, 2]);
    const { cells, red } = loRed(await loadText(text));
    assert.equal(cells, 108);
    assert.deepEqual(red, loOpen(ALL));
});

test('gate (d) control: the _u half old everywhere (the code before BF-84) -- exactly the 54 _u cells are red', async () => {
    const text = reopen(ALL, ALL, false, true);
    assert.deepEqual(loCensus(text), [1, 0, 0, GUARDS, 1, 1, 0, 0]);
    const { red } = loRed(await loadText(text));
    assert.equal(red.length, 54);
    assert.deepEqual(red, loOpen((r) => r.half === '_u'));
});

test('gate (d) control: the _lo half old everywhere -- exactly the 54 _lo cells are red', async () => {
    const text = reopen(ALL, ALL, true, false);
    assert.deepEqual(loCensus(text), [1, 1, 1, 0, 0, 0, GUARDS, 2]);
    const { red } = loRed(await loadText(text));
    assert.equal(red.length, 54);
    assert.deepEqual(red, loOpen((r) => r.half === '_lo'));
});

test('gate (d) control: 25 old guards, new bound checks -- 92 red: all key cells but successor(1000) of the two bound classes', async () => {
    const text = reopen(ALL, NONE);
    assert.deepEqual(loCensus(text), [1, 1, 1, GUARDS, 0, 0, GUARDS, 0]);
    const { red } = loRed(await loadText(text));
    assert.equal(red.length, 92);
    assert.deepEqual(red, loOpen((r) => !isBound(r) && !isShadowed(r)));
});

test('gate (d) control: the two old bound checks, new guards -- exactly the 8 successor(999) cells are red', async () => {
    const text = reopen(NONE, ALL);
    assert.deepEqual(loCensus(text), [GUARDS + 1, 0, 0, 0, 1, 1, 0, 2]);
    const { red } = loRed(await loadText(text));
    const want = [];
    for (const half of HALVES) for (const cls of BOUND_CLASSES) for (const b of ['deleted', 'NaN']) want.push(cls + ' successor(999) ' + half + ' ' + b + ': 1000 size 3');
    assert.deepEqual(red, want);
});

test('gate (d) control: each single old guard reddens the 4 cells of its own (class, method), 25 distinct pairs', async () => {
    const pairs = new Set();
    for (let i = 0; i < GUARDS; i++) {
        const cls = CLASSES[Math.floor(i / LO_METHODS.length)], m = LO_METHODS[i % LO_METHODS.length];
        const own = (r) => r.cls === cls && r.m === m;
        const text = reopen((j) => j === i, NONE);
        assert.deepEqual(loCensus(text), [GUARDS, 1, 1, 1, 0, 0, 1, 0]);
        const { red } = loRed(await loadText(text));
        assert.deepEqual(red, loOpen((r) => own(r) && !isBound(r) && !isShadowed(r)), 'guard ' + i);
        if (m === 'successor' && BOUND_CLASSES.includes(cls)) {
            assert.equal(red.length, 0, 'guard ' + i + ' is shadowed by its bound check');
            // with its own bound check old as well, its 4 key cells and the 4 bound cells are red
            const both = loRed(await loadText(reopen((j) => j === i, (j) => j === BOUND_CLASSES.indexOf(cls))));
            assert.equal(both.red.length, 8, 'guard ' + i + ' + bound check');
            assert.deepEqual(both.red, loOpen(own), 'guard ' + i + ' + bound check');
        } else assert.equal(red.length, 4, 'guard ' + i);
        pairs.add(cls + ' ' + m);
        dropAll();
    }
    assert.equal(pairs.size, GUARDS);
});

// A30 nit: report this file's own peak RSS and wall time (REPORTED, gates nothing).
test('diagnostic: peak RSS and wall time of this file', (t) => {
    t.diagnostic('maxRSS ' + process.resourceUsage().maxRSS + ' KiB, wall ' + Math.round(performance.now()) + ' ms since process start');
});
