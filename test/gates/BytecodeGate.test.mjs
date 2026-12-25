/**
 * @zakkster/lite-loglogn -- test/tools/bytecode-gate.mjs: the gate passes on the live build and FAILs its controls.
 * Part of `npm run test:liteutils` (verify), NOT npm test. Pins are v26.8.2's: on another node the gate is
 * NO-VERDICT (exit 2) and these rows FAIL (no skip branch). Every expected number below is cited to the
 * test/*Bytecode.test.js text or the plan (PLAN-liteutils.md A2), never cut from a run:
 *   LIVE    gate exits 0, 4 `VERDICT WITHIN` lines (A2).
 *   PADDED  RoaringSet#has padded at RoaringBytecode.test.js's PAD_FROM anchor (once in LogLogN.js): exit 1 naming has.
 *   PADDED-LBRUN / PADDED-MI (audit 2026-12-07 T5)  30 `void this._u;` lines at the top of RoaringSet#_lbRun / #_mi
 *           (RoaringBytecode.test.js's LBRUN_FROM / MI_FROM anchors, once each): exit 1, and EVERY problem line names
 *           that function (length > its pin, the pin being the test file's text), no other.
 *   STRAY   bc-roar workload + one vEBTree#has call: `has: 2 match(es)` and a FAIL (EXPECTED count is 1).
 *   OFFPIN  judgeMember on the live roar stdout with expected has=456 FAILs (pin 455 is the file text's, B-A10;
 *           re-cut from 445 / 446 at 8b8072bd for the box-free guard, PLAN-boxfree-guard TASK 3 / C-7).
 *   NODEV   --node-version v26.8.1 exits 2.   EMPTY  judgeMember('', 0, ...) is not a pass.
 *   TEXT    EXPECTED deepEquals the pins / NAMES / BUDGET / INNER parsed from the TEXT of the four test files;
 *           control: the same parser on text with one pin edited gives a table that is NOT equal.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { EXPECTED, fnsOf, judgeMember, resolveBin } from '../tools/bytecode-gate.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const GATE = join(ROOT, 'test', 'tools', 'bytecode-gate.mjs');
const LIB = join(ROOT, 'LogLogN.js');
const T = { timeout: 600000 };
const tmps = [];
const mk = (p) => { const d = mkdtempSync(join(tmpdir(), p)); tmps.push(d); return d; };
process.on('exit', () => { for (const d of tmps) rmSync(d, { recursive: true, force: true }); });

function run(cmd, args, env) {
    return new Promise((done) => {
        let so = '';
        let se = '';
        const c = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], env: env || process.env });
        c.stdout.setEncoding('utf8');
        c.stderr.setEncoding('utf8');
        c.stdout.on('data', (s) => { so += s; });
        c.stderr.on('data', (s) => { se += s; });
        c.on('error', () => done({ so, se, rc: -1 }));
        c.on('close', (rc) => done({ so, se, rc }));
    });
}
const gate = (args) => run(process.execPath, [GATE, ...args]);
const text = (f) => readFileSync(join(ROOT, 'test', f), 'utf8');

// --- PADDED: the anchor is RoaringBytecode.test.js's own PAD_FROM, required to occur exactly once in LogLogN.js
const RB = text('RoaringBytecode.test.js');
const pf = /^const PAD_FROM = '(.*)';$/m.exec(RB);
const PAD_FROM = pf === null ? '' : pf[1].replace(/\\n/g, '\n');
const SRC = readFileSync(LIB, 'utf8');
const anchorHits = PAD_FROM === '' ? 0 : SRC.split(PAD_FROM).length - 1;
let PAD_LIB = '';
if (anchorHits === 1) {
    const d = mk('lln-gt-pad-');
    PAD_LIB = join(d, 'LogLogN.js');
    writeFileSync(PAD_LIB, SRC.replace(PAD_FROM, () => '        void this._u;\n'.repeat(40) + PAD_FROM));
}

// --- PADDED-LBRUN / PADDED-MI: the anchors are RoaringBytecode.test.js's LBRUN_FROM / MI_FROM (the header lines of
// RoaringSet#_lbRun / #_mi), each required to occur exactly once in LogLogN.js; 30 lines as its LBRUNPAD / MIPAD
function padAt(constName, tag) {
    const m = new RegExp('^const ' + constName + " = '(.*)';$", 'm').exec(RB);
    const from = m === null ? '' : m[1].replace(/\\n/g, '\n');
    const hits = from === '' ? 0 : SRC.split(from).length - 1;
    if (hits !== 1) return { hits, lib: '' };
    const lib = join(mk(tag), 'LogLogN.js');
    writeFileSync(lib, SRC.replace(from, () => from + '        void this._u;\n'.repeat(30)));
    return { hits, lib };
}
const LBRUN = padAt('LBRUN_FROM', 'lln-gt-lbrun-');
const MI = padAt('MI_FROM', 'lln-gt-mi-');

// --- STRAY: bc-roar.mjs + one vEBTree#has call, staged (inl-stage) and run through bytecode-budget directly
async function strayRun() {
    const d = mk('lln-gt-stray-');
    const drv = join(d, 'stray-roar.mjs');
    writeFileSync(drv, readFileSync(join(ROOT, 'test', 'tools', 'bc-roar.mjs'), 'utf8') +
        '\nconst { vEBTree } = await import(pathToFileURL(LIB).href);\n' +
        'if (new vEBTree(65536).has(3) !== false) throw new Error("stray: has");\n');
    const st = spawnSync(process.execPath, [join(ROOT, 'test', 'tools', 'inl-stage.mjs'), drv, LIB, join(d, 'stage')], { encoding: 'utf8' });
    if (st.status !== 0) return { so: '', rc: -1, se: 'stage: ' + st.stderr };
    const rb = resolveBin();
    const max = fnsOf(EXPECTED.roar).map((f) => f.fn + '=' + f.max).join(',');
    const env = Object.assign({}, process.env);
    delete env.NODE_OPTIONS;
    return run(rb.bin, ['--node', process.execPath, '--max', max, '--node-version', 'v26.8.2',
        '--out', join(d, 'out'), st.stdout.trim()], env);
}

// start the independent jobs now; tests await them. The live run is the heaviest (4 members in parallel).
const LIVE = gate([]);
const PADDED = PAD_LIB === '' ? null : gate(['--lib', PAD_LIB, '--member', 'roar']);
const PADDED_LBRUN = LBRUN.lib === '' ? null : gate(['--lib', LBRUN.lib, '--member', 'roar']);
const PADDED_MI = MI.lib === '' ? null : gate(['--lib', MI.lib, '--member', 'roar']);
const STRAY = strayRun();
const NODEV = gate(['--node-version', 'v26.8.1', '--member', 'roar']);
const NARROW = gate(['--member', 'roar']);

test('LIVE: the gate exits 0 with 4 VERDICT WITHIN lines', T, async () => {
    const r = await LIVE;
    assert.equal(r.rc, 0, r.so + r.se);
    assert.equal(r.so.split('\n').filter((l) => l === 'VERDICT WITHIN').length, 4);
});

test('PADDED: a padded RoaringSet#has exits 1 naming has', T, async () => {
    assert.equal(anchorHits, 1, 'PAD_FROM must occur exactly once in LogLogN.js (found ' + anchorHits + ')');
    const r = await PADDED;
    assert.equal(r.rc, 1, r.so + r.se);
    assert.match(r.so, /PROBLEM has: /);
});

/** A padded `fn` ends the gate with exit 1, a length over its pin, and no problem line naming another function. */
async function paddedNames(job, pad, fn) {
    assert.equal(pad.hits, 1, 'the ' + fn + ' anchor must occur exactly once in LogLogN.js (found ' + pad.hits + ')');
    const r = await job;
    assert.equal(r.rc, 1, r.so + r.se);
    assert.match(r.so, /^GATE roar FAIL /m);
    const pin = EXPECTED.roar.pins[fn];
    assert.ok(Number.isInteger(pin), 'EXPECTED.roar.pins has no ' + fn);
    const m = new RegExp('^  PROBLEM ' + fn + ': length (\\d+) != pin ' + pin + '$', 'm').exec(r.so);
    assert.ok(m !== null, 'no "' + fn + ': length N != pin ' + pin + '" problem:\n' + r.so);
    assert.ok(Number(m[1]) > pin, 'the padded ' + fn + ' (' + m[1] + ') must exceed its pin ' + pin);
    const problems = r.so.split('\n').filter((l) => l.startsWith('  PROBLEM '));
    assert.deepEqual(problems.filter((l) => !l.startsWith('  PROBLEM ' + fn + ': ')), [], 'a problem names another function');
}

test('PADDED-LBRUN: a padded RoaringSet#_lbRun exits 1 naming _lbRun alone (audit T5)', T, async () => {
    await paddedNames(PADDED_LBRUN, LBRUN, '_lbRun');
});

test('PADDED-MI: a padded RoaringSet#_mi exits 1 naming _mi alone (audit T5)', T, async () => {
    await paddedNames(PADDED_MI, MI, '_mi');
});

test('STRAY: a second same-name compile (vEBTree#has) shows `has: 2 match(es)` and FAILs', T, async () => {
    const r = await STRAY;
    assert.match(r.so, /^ {2}has: 2 match\(es\): /m, r.so + r.se);
    const j = judgeMember(r.so, r.rc, EXPECTED.roar);
    assert.equal(j.code, 1, JSON.stringify(j.problems));
    assert.ok(j.problems.some((p) => p.startsWith('has: 2 match(es), EXPECTED 1')), JSON.stringify(j.problems));
});

test('OFFPIN: judgeMember on the live roar stdout passes at has=455 and FAILs at has=456', T, async () => {
    const r = await LIVE;
    const m = /^== roar .*$([\s\S]*?)^GATE roar /m.exec(r.so);
    assert.ok(m !== null, 'no roar section in the live gate output');
    const ok = judgeMember(m[1], 0, EXPECTED.roar);
    assert.equal(ok.code, 0, JSON.stringify(ok.problems));
    const off = structuredClone(EXPECTED.roar);
    off.pins.has = 456;
    const j = judgeMember(m[1], 0, off);
    assert.equal(j.code, 1);
    assert.ok(j.problems.some((p) => p.startsWith('has: ')), JSON.stringify(j.problems));
});

test('NODEV: --node-version v26.8.1 exits 2', T, async () => {
    const r = await NODEV;
    assert.equal(r.rc, 2, r.so + r.se);
    assert.match(r.so, /^GATE roar NO-VERDICT /m);
    assert.match(r.so, /the maxima are for v26\.8\.1/);
});

test('NARROW: a --member run exits 2 even when every member is WITHIN (never the gate PASS)', T, async () => {
    const r = await NARROW;
    assert.equal(r.rc, 2, r.so + r.se);
    assert.match(r.so, /^GATE roar PASS$/m);
    assert.match(r.so, /^NO-VERDICT: a --member \/ --lib run is never the gate PASS/m);
});

test('EMPTY: judgeMember with empty stdout is not a pass', () => {
    for (const k of Object.keys(EXPECTED)) {
        const j = judgeMember('', 0, EXPECTED[k]);
        assert.notEqual(j.code, 0, k);
        assert.equal(j.code, 3, k);
    }
});

// --- TEXT: EXPECTED vs the pins parsed from the SOURCE TEXT of the four test files
function strList(s) { return [...s.matchAll(/'([^']+)'/g)].map((m) => m[1]); }
function pinsOf(src, file) {
    const m = /'14\.6': \{([^}]*)\}/.exec(src);
    assert.ok(m !== null, file + ': no PINS 14.6 row');
    const pins = {};
    for (const p of m[1].matchAll(/([A-Za-z_$][\w$]*): (\d+)/g)) pins[p[1]] = Number(p[2]);
    return pins;
}
function namesOf(src, file) {
    const m = /const NAMES = \[([^\]]*)\];/.exec(src);
    assert.ok(m !== null, file + ': no NAMES');
    return strList(m[1]);
}
function budgetOf(src, file) {
    const m = /^const BUDGET = (\d+);$/m.exec(src);
    assert.ok(m !== null, file + ': no BUDGET');
    return Number(m[1]);
}
function tableFrom(t) {   // t = { roar, veb, xft, yft } source texts
    const inner = /const INNER = \[([^\]]*)\];/.exec(t.yft);
    assert.ok(inner !== null, 'YftBytecode: no INNER');
    const counts = {};
    for (const n of strList(inner[1])) counts[n] = 2;   // one Y header + the inner XFastTrie's
    return {
        roar: { pins: pinsOf(t.roar, 'Roaring') },
        veb: { pins: pinsOf(t.veb, 'Veb') },
        xft: { names: namesOf(t.xft, 'Xft'), budget: budgetOf(t.xft, 'Xft') },
        yft: { names: namesOf(t.yft, 'Yft'), budget: budgetOf(t.yft, 'Yft'), counts },
    };
}
const picked = (E) => ({
    roar: { pins: E.roar.pins },
    veb: { pins: E.veb.pins },
    xft: { names: E.xft.names, budget: E.xft.budget },
    yft: { names: E.yft.names, budget: E.yft.budget, counts: E.yft.counts },
});
const TEXTS = { roar: RB, veb: text('VebBytecode.test.js'), xft: text('XftBytecode.test.js'), yft: text('YftBytecode.test.js') };

test('TEXT: EXPECTED deepEquals the pins / NAMES / BUDGET / INNER parsed from the four test files', () => {
    // counts of roar / veb / xft are {} (default 1) in EXPECTED; the parsed tables carry none, so compare picked()
    const got = tableFrom(TEXTS);
    const want = JSON.parse(JSON.stringify(picked(EXPECTED)));
    want.xft = { names: want.xft.names, budget: want.xft.budget };
    assert.deepEqual(got, want);
    assert.deepEqual(EXPECTED.xft.counts, {});
    assert.deepEqual(EXPECTED.roar.counts, {});
    assert.deepEqual(EXPECTED.veb.counts, {});
});

test('TEXT control: the same parser on text with one pin edited is NOT equal to EXPECTED', () => {
    assert.ok(TEXTS.roar.includes('has: 455,'), 'roar pin text anchor');
    const edited = Object.assign({}, TEXTS, { roar: TEXTS.roar.replace('has: 455,', 'has: 456,') });
    assert.notDeepEqual(tableFrom(edited), JSON.parse(JSON.stringify(picked(EXPECTED))));
});
