/**
 * @zakkster/lite-loglogn -- offset LUT (`_lLut`) gates, Batch B rung B-B2 (PLAN-roaring-search B5 + B6, design D3).
 * DETERMINISTIC tier: no timing assertion.
 *
 *  - closed form: byteLength(2^32, 1024, 256) = old 3,036,180 + 2 x (2^T + 1) x (maxL + 1) with T = 5 -> 3,053,142
 *    (the SPEC number; the old value is the A-4 closed form of RoaringMutants).
 *  - scripted rows (helpers/roaringLut.mjs LUT_ROWS): every E-site that builds the LUT (E1 _promoteSingle, E2
 *    _promoteSmallToArray, E3 _demoteBitmapToArray by delete and by runOptimize, E4 runOptimize run -> array, E5
 *    _rangePart incl. k0 = 2 -> k1 = 2) and the in-place W1 / W2 updates, on SHARED instances whose freed slots held
 *    other arrays (a skipped build leaves a stale, different row), each followed by checkLut + answer checks.
 *  - mutants: ONE text substitution each on this package's LogLogN.js (in memory, a data: URL; never the live
 *    file), anchor count exactly 1. M1 W1 `+ 1` dropped, M2 E3 build skipped, M3 LUT_SH `16 -` -> `15 -` must each
 *    die with a `lut-inv` reason (from the fuzz checkSet; the rows are extra E-site coverage); M4 byteLength term dropped dies by
 *    the closed form; M5 empty-bucket guard `if (w === 0) return b;` removed dies by the stale-slab-tail row.
 *    LEDGER #26 control law: anchor count != 1, SyntaxError, crash, TIMEOUT, ok !== true, or a kill under ANOTHER
 *    reason = the control FAILS (never-ran = FAIL). The unmutated run must report 0 `lut-inv`.
 *
 * LOGLOGN_LUT_MODULE=<path> points every row at another build (the revert check against the frozen Batch A build:
 * must exit non-0 with `lut-inv`).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { startRoaringJob } from './_roaring-fuzz-worker.mjs';
import { checkLut, runLutRows } from './helpers/roaringLut.mjs';

const ENV = process.env.LOGLOGN_LUT_MODULE;
const MOD_URL = ENV ? pathToFileURL(ENV).href : new URL('../LogLogN.js', import.meta.url).href;
const SRC = readFileSync(ENV ? ENV : new URL('../LogLogN.js', import.meta.url), 'utf8');
const HELPER = new URL('./helpers/roaringLut.mjs', import.meta.url).href;
const MS = 240000;
const FUZZ = { kind: 'fuzz', seeds: 2, ops: 1500, base: 0 };
const isFloor = (t) => /coverage floor/.test(t);

const count = (s, a) => s.split(a).length - 1;
const dataUrl = (src) => 'data:text/javascript;base64,' + Buffer.from(src, 'utf8').toString('base64');

/** The scripted rows in a Worker (a hang is a kill; never rejects). job = { src } | { url }. */
function startLutRows(job, label) {
    return new Promise((resolve) => {
        const code = 'const { workerData: w, parentPort: p } = require("node:worker_threads");' +
            '(async () => { try { const h = await import(w.helper); const m = await import(w.url);' +
            ' p.postMessage({ ok: true, ...h.runLutRows(m.RoaringSet) }); }' +
            ' catch (e) { p.postMessage({ ok: false, message: String(e && e.stack || e) }); } })();';
        let result = null, done = false;
        const w = new Worker(code, { eval: true, workerData: { helper: HELPER, url: job.src !== undefined ? dataUrl(job.src) : job.url } });
        const finish = (error) => { if (done) return; done = true; clearTimeout(t); resolve({ result, error }); };
        const t = setTimeout(() => { w.terminate(); finish('TIMEOUT > ' + MS + ' ms: ' + label); }, MS);
        w.on('message', (m) => { result = m; });
        w.on('error', (e) => finish(label + ' worker error: ' + (e && e.message ? e.message : String(e))));
        w.on('exit', (c) => finish(c === 0 ? null : label + ' worker exit code ' + c));
    });
}

/** Both oracles on a module: the fuzz job (its checkSet runs checkLut first) and the scripted rows. */
function runBoth(job, label) {
    const f = startRoaringJob({ ...FUZZ, ...job }, 'fuzz ' + label, MS);
    const s = startLutRows(job, 'rows ' + label);
    return Promise.all([f, s]).then(([fz, sc]) => {
        const hard = [];
        if (fz.error !== null) hard.push('fuzz error: ' + fz.error);
        else if (fz.result === null || fz.result.ok !== true) hard.push('fuzz threw: ' + String(fz.result && fz.result.message).split('\n')[0]);
        if (sc.error !== null) hard.push('rows error: ' + sc.error);
        else if (sc.result === null || sc.result.ok !== true) hard.push('rows threw: ' + String(sc.result && sc.result.message).split('\n')[0]);
        const fuzzFails = hard.length || fz.result === null ? [] : fz.result.failures.filter((t) => !isFloor(t));
        const rowFails = sc.result && sc.result.ok === true ? sc.result.failures : [];
        return { hard, fuzzFails, rowFails };
    });
}

function mutate(from, to, id) {
    const n = count(SRC, from);
    assert.equal(n, 1, id + ': anchor count must be exactly 1 (got ' + n + '); the control FAILS, never passes');
    return SRC.replace(from, () => to);
}

const W_LINE = 'u = slot * LUT_S + (lo >>> LUT_SH) + 1, e = slot * LUT_S + LUT_N; u <= e; u++) lLut[u]++;';
const MUTANTS = [
    ['M1', 'W1 inline loop starts at the bucket, not bucket + 1', W_LINE, W_LINE.replace(' + 1, e', ', e'), 'lut'],
    ['M2', 'E3 _demoteBitmapToArray build skipped', '        this._lutBuild(dst, out);\n        this._slot[m] = dst;', '        this._slot[m] = dst;', 'lut'],
    ['M3', 'LUT_SH derivation 16 - T -> 15 - T', 'const LUT_SH = 16 - LUT_T;', 'const LUT_SH = 15 - LUT_T;', 'lut'],
    ['M4', 'byteLength drops the _lLut term', 'this._pFree.byteLength + this._lLut.byteLength;', 'this._pFree.byteLength;', 'bytes'],
    ['M5', 'empty-bucket guard of _lbArr removed', '        if (w === 0) return b;\n        const arr = this._lU16;', '        const arr = this._lU16;', 'stale'],
];

// ---- closed form --------------------------------------------------------------------------------------------------
test('RoaringLut closed form: byteLength(2^32, 1024, 256) = 3,036,180 + 2 x (2^T + 1) x (maxL + 1) = 3,053,142', async () => {
    const { RoaringSet } = await import(MOD_URL);
    const rs = new RoaringSet(2 ** 32);
    assert.equal(rs.byteLength, 3053142);                                          // SPEC: 3,036,180 + 66 x 257 at T = 5
    assert.equal(rs._maxL, 256);
    // generalized from the row's own maxL and T (T from the column length only, as checkLut does)
    for (const [U, mS, mL] of [[65536, 1024, 256], [2 ** 32, 1024, 256], [200001, 7, 5], [2 ** 20, 0, 1]]) {
        const old = new RoaringSet(U, mS, mL);
        const S = old._lLut.length / (mL + 1);
        assert.ok(S === 33 || S === 65, 'row length ' + S + ' = 2^T + 1, T in {5, 6}');
        assert.equal(old._lLut.byteLength, 2 * S * (mL + 1));
    }
    assert.equal(new RoaringSet(65536).byteLength, 2315295 + 2 * 33 * 257, 'A-4 default row + the LUT term');
    assert.equal(checkLut(rs), null, 'an empty set has a clean LUT');
});

test('RoaringLut checkLut is fail-closed (synthetic corruptions)', async () => {
    const { RoaringSet } = await import(MOD_URL);
    const rs = new RoaringSet(1 << 18, 0, 3);
    rs.add(5); rs.add(40000); rs.add(65535);                                       // chunk 0: kind 2 (maxSmall 0)
    assert.equal(checkLut(rs), null);
    const col = rs._lLut, s = rs._slot[rs._mi(0)];
    const S = col.length / (rs._maxL + 1);
    for (const u of [0, 1, 2, S - 2, S - 1]) {                                    // every entry is checked, u = 0..2^T
        col[s * S + u] ^= 1;
        assert.match(checkLut(rs) || '', /^lut-inv/, 'entry ' + u);
        col[s * S + u] ^= 1;
    }
    assert.equal(checkLut(rs), null);
    const keep = rs._lLut;
    rs._lLut = undefined; assert.match(checkLut(rs) || '', /^lut-inv/, 'column absent');
    rs._lLut = new Uint32Array(keep.length); assert.match(checkLut(rs) || '', /^lut-inv/, 'not a Uint16Array');
    rs._lLut = keep.subarray(0, keep.length - 1); assert.match(checkLut(rs) || '', /^lut-inv/, 'wrong length');
    rs._lLut = new Uint16Array((rs._maxL + 1) * 40); assert.match(checkLut(rs) || '', /^lut-inv/, 'row length 40 is neither 33 nor 65');
    rs._lLut = keep;
    assert.equal(checkLut(rs), null);
    const dead = (rs._slot[rs._mi(0)] + 1) % (rs._maxL + 1);                      // a slot no chunk uses: not checked
    col[dead * S + 3] = 999;
    assert.equal(checkLut(rs), null, 'dead slots are unobservable and not checked');
});

// ---- scripted E / W rows on the module under test ----------------------------------------------------------------------
test('RoaringLut scripted rows (E1 E2 E3 x2 E4 E5 W1 W2, slot reuse): checkLut + answers, every transition seen', async () => {
    const mod = await import(MOD_URL);
    const r = runLutRows(mod.RoaringSet);
    console.log('# RoaringLut rows: ' + r.trans.length + ' transitions seen');
    assert.deepEqual(r.failures, []);
    const seen = new Set(r.trans.map((t) => t.split(' ').slice(-1)[0]));
    for (const need of ['7>2:E1', '1>2:E2', '3>2:E3', '3>2:E3runOpt', '4>2:E4', '7>2:E5', '2>2:E5k2', '1>2:E5']) assert.ok(seen.has(need), 'transition ' + need);
});

// ---- mutants (LEDGER #26 control law) ---------------------------------------------------------------------------------
test('RoaringLut unmutated control: fuzz + scripted rows report 0 lut-inv and 0 failures', async () => {
    const r = await runBoth(ENV ? { url: MOD_URL } : { src: SRC }, 'control');
    console.log('# RoaringLut control: hard ' + JSON.stringify(r.hard) + ', fuzz FAIL rows ' + r.fuzzFails.length + ', row failures ' + r.rowFails.length);
    assert.deepEqual(r.hard, []);
    const lut = [...r.fuzzFails, ...r.rowFails].filter((t) => /lut-inv/.test(t));
    assert.deepEqual(lut, [], '0 lut-inv on the unmutated text');
    assert.deepEqual(r.fuzzFails, []);
    assert.deepEqual(r.rowFails, []);
});

for (const [id, what, from, to, mode] of MUTANTS) {
    test('RoaringLut mutant ' + id + ' (' + what + '): killed under its own reason', async () => {
        const src = mutate(from, to, id);                                          // anchor count exactly 1, else FAIL
        if (mode === 'bytes') {
            const { RoaringSet } = await import(dataUrl(src));
            const got = new RoaringSet(2 ** 32).byteLength;
            const base = new (await import(dataUrl(SRC))).RoaringSet(2 ** 32).byteLength;   // the unmutated text, T-independent
            console.log('# RoaringLut ' + id + ': byteLength ' + got + ' vs unmutated ' + base + ' -> ' + (got !== base ? 'KILLED' : 'SURVIVED'));
            assert.notEqual(got, base, id + ' survived the closed form');
            return;
        }
        const r = await runBoth({ src }, id);
        const all = [...r.fuzzFails, ...r.rowFails];
        const lut = all.filter((t) => /lut-inv/.test(t));
        console.log('# RoaringLut ' + id + ': hard ' + JSON.stringify(r.hard) + ', fuzz FAIL ' + r.fuzzFails.length + ', row FAIL ' + r.rowFails.length +
            ', lut-inv ' + lut.length + '; first: ' + (all[0] || 'none').slice(0, 150));
        assert.deepEqual(r.hard, [], id + ': crash / SyntaxError / TIMEOUT / ok !== true = control FAIL');
        if (mode === 'lut') {
            assert.ok(r.fuzzFails.some((t) => /lut-inv/.test(t)), id + ' must die with a lut-inv row from the fuzz checkSet; got: ' + (r.fuzzFails[0] || 'survived'));
        } else {
            assert.ok(r.rowFails.some((t) => /^W1 add above max over a stale slab tail/.test(t)),
                id + ' must die in the stale-slab-tail row; got: ' + (all[0] || 'survived'));
        }
    });
}

// T = 6 standing lane: the same text with LUT_T = 6 (anchor count exactly 1) must report 0 lut-inv and 0 failures
test('RoaringLut T = 6 unmutated control: 0 lut-inv from the fuzz checkSet and the rows', async () => {
    const src = mutate('const LUT_T = 5;', 'const LUT_T = 6;', 'T6');
    const { RoaringSet } = await import(dataUrl(src));
    assert.equal(new RoaringSet(1 << 18, 0, 3)._lLut.length, 4 * 65, 'T = 6: (maxL + 1) x (2^6 + 1)');
    const r = await runBoth({ src }, 'T6');
    console.log('# RoaringLut T6 control: hard ' + JSON.stringify(r.hard) + ', fuzz FAIL ' + r.fuzzFails.length + ', row failures ' + r.rowFails.length);
    assert.deepEqual(r.hard, []);
    assert.deepEqual(r.fuzzFails, []);
    assert.deepEqual(r.rowFails, []);
});
