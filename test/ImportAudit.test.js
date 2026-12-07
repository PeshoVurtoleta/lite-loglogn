/**
 * @zakkster/lite-loglogn -- the `sideEffects: false` gate: importing LogLogN.js leaves nothing behind.
 * Tier: DETERMINISTIC (no timing, no threshold; a timeout or NO-VERDICT on the LIVE row is a FAIL, never a skip).
 * Engine: the installed @zakkster/lite-utils 1.4.2 `import-audit` bin, run with `--node process.execPath --runs 2
 * --timeout 60`. Contract (lite-utils llms.txt "Rules for a caller", "### import-audit"; measured 2026-12-07 in
 * .handoff/evidence/liteutils-1.4.2/after/measure.txt section 0e, 3/3 runs): exit 0 `VERDICT CLEAN`, exit 1
 * `VERDICT DIRTY` plus `  <kind> <what> x<n>` record lines (kinds G H E L M P), exit 2 `VERDICT NO-VERDICT`; a refusal
 * prints `import-audit: <why>` and `VERDICT NO-VERDICT` on STDERR only; a run-time NO-VERDICT (e.g. the module throws at
 * import) is exit 2 with `VERDICT NO-VERDICT` on STDOUT and none on stderr. Node majors 24, 26, 27 only.
 * Not covered: a module that only writes to stdout at import (console.log) audits CLEAN -- stdout writes are not an
 * import-audit record kind (measured 2026-12-07, review r1); this gate does not catch them.
 * One pure function judge(rc, signal, out, err) -> { word, records, problems } is used by every REAL row and every
 * CANNED row; a row passes only when problems is empty AND its own expectation holds.
 * Rows: 20 = 5 REAL + 5 STATIC + 10 CANNED.
 *   REAL (5, spawnSync of the bin; cwd = the scratch dir so no stray file lands in the package; the audited path is
 *     always absolute):
 *     LIVE   realpath(LogLogN.js) -> exit 0, stdout VERDICT lines exactly ['VERDICT CLEAN'], none on stderr, 0 records.
 *     TWIN   scratch `export const x = 1;` -> CLEAN (so a control's DIRTY is its one added line, not the scratch place).
 *     CTL-G  TWIN + `globalThis.__lln_ia_ctl = 1;` -> exit 1 DIRTY, a `G ` record naming __lln_ia_ctl, no `H `.
 *            Proves the gate can fail on a leaked global; deleting that one line makes this row FAIL.
 *     CTL-H  TWIN + an unref'd long timer -> exit 1 DIRTY, an `H ` record, no `G ` (a leaked handle is seen too).
 *     REFUSAL a missing path -> exit 2, empty stdout, stderr line 1 `import-audit: MODULE not found ...`, and
 *            `VERDICT NO-VERDICT` on stderr only.
 *   STATIC (5): LIVE target = package.json main AND every non-types condition of exports['.'] (node, import,
 *     default) AND sideEffects === false; the bin resolves
 *     inside node_modules/@zakkster/lite-utils/ + its control (an absent name and `esbuild` fail the same checker);
 *     Node major in {24, 26, 27} (FAILS outside, no skip) + its control (22, 25, 28, NaN fail the same checker).
 *   CANNED (10, judge only, each one condition away from the genuine text): genuine passes; empty stdout rc 0; two
 *     VERDICT lines; word / exit mismatch; stdout NO-VERDICT is not CLEAN; stderr-only VERDICT; stdout + stderr
 *     VERDICT; unknown or inexact word; CLEAN with a record / DIRTY with none; a signal or a null status.
 * The scratch modules live in ONE mkdtemp (`lln-ia-` prefix, os.tmpdir()), removed in after() and on process exit.
 * LogLogN.js is never imported into this process: the audit is the bin's own fresh node.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { accessSync, constants, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PKG_DIR = join(ROOT, 'node_modules', '@zakkster', 'lite-utils');
const BIN_DIR = join(ROOT, 'node_modules', '.bin');
const WORDS = ['CLEAN', 'DIRTY', 'NO-VERDICT'];
const EXIT_OF = { 'CLEAN': 0, 'DIRTY': 1, 'NO-VERDICT': 2 };
const MAJORS = [24, 26, 27];
const RECORD = /^ {2}([GHELMP]) (.+) x(\d+)$/;

// scratch dir first (rows and the LIVE path below read it)
const DIR = mkdtempSync(join(tmpdir(), 'lln-ia-'));
const cleanup = () => { try { rmSync(DIR, { recursive: true, force: true }); } catch (e) { /* gone already */ } };
process.on('exit', cleanup);
after(cleanup);

const TWIN_SRC = 'export const x = 1;\n';
const CTL_G_LINE = 'globalThis.__lln_ia_ctl = 1;\n';
const CTL_H_LINE = 'setTimeout(() => {}, 1000000000).unref();\n';
const TWIN = join(DIR, 'clean.mjs');
const CTL_G = join(DIR, 'g.mjs');
const CTL_H = join(DIR, 'h.mjs');
const MISSING = join(DIR, 'no-such-module.mjs');
writeFileSync(TWIN, TWIN_SRC);
writeFileSync(CTL_G, TWIN_SRC + CTL_G_LINE);
writeFileSync(CTL_H, TWIN_SRC + CTL_H_LINE);
const LIVE_MODULE = realpathSync(join(ROOT, 'LogLogN.js'));

// ---- the judge: pure; the shape of lu-pair.mjs' judge, for import-audit's three words ----
function verdictLines(text) {
    const out = [];
    const lines = String(text).split('\n');
    for (let i = 0; i < lines.length; i++) if (lines[i].startsWith('VERDICT')) out.push(lines[i]);
    return out;
}
function judge(rc, signal, out, err) {
    const problems = [];
    const records = [];
    let word = null;
    if (signal !== null && signal !== undefined) problems.push('killed by signal ' + signal);
    if (!Number.isInteger(rc)) problems.push('no integer exit status: ' + rc);
    const outV = verdictLines(out);
    const errV = verdictLines(err);
    const outLines = String(out).split('\n');
    for (let i = 0; i < outLines.length; i++) {
        const m = RECORD.exec(outLines[i]);
        if (m !== null) records.push({ kind: m[1], text: m[2], n: Number(m[3]) });
    }
    if (rc === 2) {
        // exit 2 has two genuine shapes: a REFUSAL (no VERDICT on stdout, `VERDICT NO-VERDICT` on stderr) and a
        // run-time NO-VERDICT (`VERDICT NO-VERDICT` on stdout, none on stderr). One line over both streams, never two.
        const all = outV.concat(errV);
        if (all.length !== 1) problems.push('exit 2 needs exactly one VERDICT line over both streams: ' + JSON.stringify(all));
        else if (all[0] !== 'VERDICT NO-VERDICT') problems.push('exit 2 VERDICT is not NO-VERDICT: ' + all[0]);
        else word = 'NO-VERDICT';
    } else {
        if (outV.length !== 1) problems.push('stdout needs exactly one VERDICT line, got ' + JSON.stringify(outV));
        if (errV.length !== 0) problems.push('VERDICT line on stderr: ' + JSON.stringify(errV));
        if (outV.length === 1) {
            const w = outV[0].slice('VERDICT '.length);
            if (outV[0].slice(0, 8) !== 'VERDICT ' || WORDS.indexOf(w) < 0) problems.push('unknown VERDICT word: ' + outV[0]);
            else if (w === 'NO-VERDICT') problems.push('stdout NO-VERDICT at exit ' + rc + ' (NO-VERDICT is exit 2)');
            else if (EXIT_OF[w] !== rc) problems.push('word ' + w + ' does not match exit ' + rc);
            else word = w;
        }
    }
    if (word === 'CLEAN' && records.length !== 0) problems.push('CLEAN with ' + records.length + ' record line(s)');
    if (word === 'DIRTY' && records.length === 0) problems.push('DIRTY with no record line');
    return { word, records, problems };
}

function audit(modulePath) {
    const bin = join(BIN_DIR, 'import-audit');
    const r = spawnSync(bin, ['--node', process.execPath, '--runs', '2', '--timeout', '60', modulePath],
        { encoding: 'utf8', timeout: 240000, cwd: DIR });
    const rc = r.status;
    const out = r.stdout === null || r.stdout === undefined ? '' : r.stdout;
    const err = r.stderr === null || r.stderr === undefined ? '' : r.stderr;
    const j = judge(rc, r.signal, out, err);
    if (r.error) j.problems.push('spawn error: ' + r.error.message);
    return { rc, out, err, j };
}
const why = (a) => 'rc ' + a.rc + '; problems ' + JSON.stringify(a.j.problems) +
    '; stderr line 1: ' + JSON.stringify(a.err.split('\n')[0]) + '; stdout: ' + JSON.stringify(a.out);

// ---- STATIC checkers (functions returning a problem list, so controls run through the same code) ----
function checkBin(name) {
    const p = [];
    const link = join(BIN_DIR, name);
    let real = null;
    try { accessSync(link, constants.X_OK); real = realpathSync(link); } catch (e) { p.push('bin ' + name + ' absent or not executable'); }
    let pkg = null;
    try { pkg = realpathSync(PKG_DIR); } catch (e) { p.push('lite-utils is not installed at ' + PKG_DIR); }
    if (real !== null && pkg !== null && !real.startsWith(pkg + sep)) p.push('bin ' + name + ' resolves outside lite-utils: ' + real);
    return p;
}
// -> list of problems; [] = `ex` (an exports['.'] object) has an import condition and every non-types condition is `live`
function checkConds(ex, live) {
    const p = [];
    const conds = ex !== null && typeof ex === 'object' ? Object.keys(ex).filter((k) => k !== 'types') : [];
    if (!conds.includes('import')) p.push('exports["."] has no import condition');
    for (const k of conds) {
        let real = null;
        try { real = realpathSync(join(ROOT, ex[k])); } catch (e) { /* not a path, or absent: a problem below */ }
        if (real !== live) p.push('exports["."].' + k + ' is not the audited file');
    }
    return p;
}
function checkNodeMajor(v) {
    return MAJORS.indexOf(v) >= 0 ? [] : ['node major ' + v + ' is not one of ' + MAJORS.join(', ') + ' (import-audit refuses it)'];
}

// ---- REAL rows ----
test('LIVE: importing LogLogN.js is CLEAN (sideEffects: false holds)', () => {
    const a = audit(LIVE_MODULE);
    assert.deepEqual(a.j.problems, [], 'judge: ' + why(a));
    assert.equal(a.rc, 0, why(a));
    assert.deepEqual(verdictLines(a.out), ['VERDICT CLEAN'], why(a));
    assert.deepEqual(verdictLines(a.err), [], why(a));
    assert.equal(a.j.records.length, 0, why(a));
});

test('TWIN: the scratch clean module is CLEAN (the controls differ by one line only)', () => {
    const a = audit(TWIN);
    assert.deepEqual(a.j.problems, [], why(a));
    assert.equal(a.rc, 0, why(a));
    assert.equal(a.j.word, 'CLEAN', why(a));
    assert.equal(a.j.records.length, 0, why(a));
});

test('CTL-G: the same twin plus one global write is DIRTY with a G record naming __lln_ia_ctl', () => {
    const a = audit(CTL_G);
    assert.deepEqual(a.j.problems, [], why(a));
    assert.equal(a.rc, 1, why(a));
    assert.equal(a.j.word, 'DIRTY', why(a));
    assert.ok(a.j.records.some((r) => r.kind === 'G' && r.text.includes('__lln_ia_ctl')), 'no G record naming __lln_ia_ctl: ' + why(a));
    assert.ok(!a.j.records.some((r) => r.kind === 'H'), 'unexpected H record: ' + why(a));
});

test('CTL-H: the same twin plus an unref\'d timer is DIRTY with an H record', () => {
    const a = audit(CTL_H);
    assert.deepEqual(a.j.problems, [], why(a));
    assert.equal(a.rc, 1, why(a));
    assert.equal(a.j.word, 'DIRTY', why(a));
    assert.ok(a.j.records.some((r) => r.kind === 'H'), 'no H record: ' + why(a));
    assert.ok(!a.j.records.some((r) => r.kind === 'G'), 'unexpected G record: ' + why(a));
});

test('REFUSAL: a missing path exits 2, nothing on stdout, NO-VERDICT on stderr only', () => {
    const a = audit(MISSING);
    assert.deepEqual(a.j.problems, [], why(a));
    assert.equal(a.rc, 2, why(a));
    assert.equal(a.out, '', why(a));
    assert.equal(a.j.word, 'NO-VERDICT', why(a));
    assert.ok(a.err.split('\n')[0].startsWith('import-audit: MODULE not found (or not a readable file): '), why(a));
});

// ---- STATIC rows ----
test('STATIC: the audited LogLogN.js is package.json main and every non-types exports["."] condition; sideEffects is false', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.sideEffects, false, 'package.json sideEffects must be the boolean false');
    assert.equal(realpathSync(join(ROOT, pkg.main)), LIVE_MODULE, 'main is not the audited file');
    // controls first (typed literals, one entry away from genuine): a wrong node / import / default entry and a
    // missing import fail the same checker; `types` is the one exemption
    const ok = { types: './LogLogN.d.ts', node: './LogLogN.js', import: './LogLogN.js', default: './LogLogN.js' };
    assert.deepEqual(checkConds(ok, LIVE_MODULE), []);
    assert.deepEqual(checkConds({ ...ok, types: './package.json' }, LIVE_MODULE), []);
    for (const k of ['node', 'import', 'default']) {
        assert.deepEqual(checkConds({ ...ok, [k]: './package.json' }, LIVE_MODULE), ['exports["."].' + k + ' is not the audited file']);
    }
    assert.deepEqual(checkConds({ node: './LogLogN.js' }, LIVE_MODULE), ['exports["."] has no import condition']);
    assert.deepEqual(checkConds(pkg.exports['.'], LIVE_MODULE), []);
});

test('STATIC: the import-audit bin resolves inside node_modules/@zakkster/lite-utils', () => {
    assert.deepEqual(checkBin('import-audit'), []);
});

test('STATIC control: an absent bin name and a bin outside lite-utils fail the same checker', () => {
    assert.notDeepEqual(checkBin('no-such-audit'), [], 'an absent name must fail');
    const esb = checkBin('esbuild');
    assert.notDeepEqual(esb, [], 'esbuild is not a lite-utils bin');
});

test('STATIC: the running Node major is 24, 26 or 27 (no skip)', () => {
    assert.deepEqual(checkNodeMajor(Number(process.versions.node.split('.')[0])), []);
});

test('STATIC control: majors 22, 25, 28 and NaN fail the same checker; 24, 26, 27 pass', () => {
    for (const v of [22, 25, 28, NaN]) assert.notDeepEqual(checkNodeMajor(v), [], 'major ' + v + ' must fail');
    for (const v of MAJORS) assert.deepEqual(checkNodeMajor(v), [], 'major ' + v + ' must pass');
});

// ---- CANNED rows: judge only ----
const HEAD = 'import-audit  node v26.8.2\n\n  baseline snapshot: globals=143\n\n';
const CLEAN_OUT = HEAD + '  CLEAN -- no G / H / E / L / M / P record\n\nVERDICT CLEAN\n';
const DIRTY_OUT = HEAD + '  DIRTY -- the import leaves behind:\n  G added __lln_ia_ctl x1\n\nVERDICT DIRTY\n';
const REFUSAL_ERR = 'import-audit: MODULE not found (or not a readable file): /x\nVERDICT NO-VERDICT\n';

test('CANNED 1: the genuine CLEAN, DIRTY and refusal texts pass the judge', () => {
    const c = judge(0, null, CLEAN_OUT, '');
    assert.deepEqual(c.problems, []); assert.equal(c.word, 'CLEAN'); assert.equal(c.records.length, 0);
    const d = judge(1, null, DIRTY_OUT, '');
    assert.deepEqual(d.problems, []); assert.equal(d.word, 'DIRTY');
    assert.deepEqual(d.records, [{ kind: 'G', text: 'added __lln_ia_ctl', n: 1 }]);
    const r = judge(2, null, '', REFUSAL_ERR);
    assert.deepEqual(r.problems, []); assert.equal(r.word, 'NO-VERDICT');
});

test('CANNED 2: empty stdout at exit 0 is a problem', () => {
    assert.notDeepEqual(judge(0, null, '', '').problems, []);
});

test('CANNED 3: two VERDICT lines on stdout is a problem', () => {
    assert.notDeepEqual(judge(0, null, CLEAN_OUT + 'VERDICT CLEAN\n', '').problems, []);
});

test('CANNED 4: a word that does not match the exit is a problem (CLEAN at 1, DIRTY at 0, CLEAN at 2 on either stream)', () => {
    assert.notDeepEqual(judge(1, null, CLEAN_OUT, '').problems, []);
    assert.notDeepEqual(judge(0, null, DIRTY_OUT, '').problems, []);
    assert.notDeepEqual(judge(2, null, CLEAN_OUT, '').problems, []);
    assert.notDeepEqual(judge(2, null, '', 'VERDICT CLEAN\n').problems, []);
});

test('CANNED 5: a NO-VERDICT on stdout is not CLEAN: a problem at exit 0, the word NO-VERDICT at exit 2', () => {
    assert.notDeepEqual(judge(0, null, 'VERDICT NO-VERDICT\n', '').problems, []);
    const n = judge(2, null, HEAD + '  NO-VERDICT -- fd-3 check failed in run 1: missing or duplicate R ok (0)\n\nVERDICT NO-VERDICT\n', '');
    assert.deepEqual(n.problems, []); assert.equal(n.word, 'NO-VERDICT'); assert.notEqual(n.word, 'CLEAN');
});

test('CANNED 6: a VERDICT on stderr only (stdout empty) at exit 0 is a problem', () => {
    assert.notDeepEqual(judge(0, null, '', 'VERDICT CLEAN\n').problems, []);
});

test('CANNED 7: a VERDICT on stdout and another on stderr is a problem', () => {
    assert.notDeepEqual(judge(0, null, CLEAN_OUT, 'VERDICT CLEAN\n').problems, []);
    assert.notDeepEqual(judge(2, null, 'VERDICT NO-VERDICT\n', REFUSAL_ERR).problems, []);
});

test('CANNED 8: an unknown or inexact word is a problem', () => {
    for (const w of ['VERDICT clean', 'VERDICT CLEAN ', 'VERDICT PASS', 'VERDICT', 'VERDICTCLEAN']) {
        assert.notDeepEqual(judge(0, null, HEAD + w + '\n', '').problems, [], w);
    }
});

test('CANNED 9: CLEAN with a record line, and DIRTY with none, are problems', () => {
    assert.notDeepEqual(judge(0, null, '  G added foo x1\nVERDICT CLEAN\n', '').problems, []);
    assert.notDeepEqual(judge(1, null, 'VERDICT DIRTY\n', '').problems, []);
});

test('CANNED 10: a signal, or a null exit status, is a problem even beside a genuine text', () => {
    assert.notDeepEqual(judge(0, 'SIGTERM', CLEAN_OUT, '').problems, []);
    assert.notDeepEqual(judge(null, null, CLEAN_OUT, '').problems, []);
    assert.notDeepEqual(judge(null, 'SIGKILL', '', '').problems, []);
});
