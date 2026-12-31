/**
 * @zakkster/lite-loglogn -- RoaringSet rank / select mutant suite (PLAN-roaring-rank-select A-7; DETERMINISTIC
 * tier, no timing assertion).
 *
 * Every mutant is one substitution on the TEXT of ../LogLogN.js (anchor found exactly once), loaded as a data:
 * URL in a Worker under a kill timer. A row mutant must be killed by its named FAIL row (a kill by another row
 * only, by a syntax or load error, or by the timer is a test failure). A `hang` mutant must be killed by the
 * timer and by nothing else: the Worker says 'armed' just before the one select call and never answers. The
 * UNMUTATED text goes through every one of the same paths and must come back clean.
 *
 * Lanes A-1..A-4, A-6, A-11 and A-12 are those of _roaring-rank-worker.mjs. Two paths the worker does not have live here (this file
 * is its own Worker when workerData.rankMutJob is set): `corrupt` (_size / _u / _card overwritten) and `dense` (a
 * bitmap chunk with full bytes, which no worker lane holds, so `& 15` -> `& 7` in the SWAR select survives them).
 *
 * Kill timers: 30 s for row mutants. Hang jobs use HANG_MS = 10 s: the clean text on the same path ends in
 * well under 1 s (the measured wall is printed as a diagnostic).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { startRankJob } from './_roaring-rank-worker.mjs';

const ROW_MS = 30000;
const HANG_MS = 10000;
const POOL = 4;

// ---------------------------------------------------------------- the worker side: corrupt, dense, hang

const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));

// One chunk each, maxLarge = 1 (two slabs, 0 and 1): the array sits in slot 0, the bitmap in slot 1, the LAST slab.
const SHAPES = {
    small: { keys: seq(10, (i) => i * 100 + 3), kind: 'small' },
    array: { keys: seq(4096, (i) => i * 16 + 1), kind: 'array' },
    bitmap: { keys: seq(32768, (i) => i * 2 + 1), kind: 'bitmap' },
    runs: { ranges: seq(2047, (i) => [i * 32, i * 32 + 9]), kind: 'runs' },
    smallRuns: { ranges: seq(32, (i) => [i * 2000, i * 2000 + 900]), kind: 'smallRuns' },
};

function buildShape(RS, name) {
    const sh = SHAPES[name];
    const s = new RS(65536, 1, 1);
    const keys = [];
    for (const [a, b] of sh.ranges || []) {
        s.addRange(a, b);
        for (let x = a; x < b; x++) keys.push(x);
    }
    for (const x of sh.keys || []) { s.add(x); keys.push(x); }
    if (sh.ranges) s.runOptimize();
    const kind = s.dump().chunks.map((c) => c.kind).join(',');
    if (kind !== sh.kind) throw new Error('shape ' + name + ' got kind ' + kind);
    return { s, keys };
}

/** Every own field of s as one string: typed arrays by their bytes, numbers and the rest by value. */
function stateOf(s) {
    return Object.keys(s).map((key) => {
        const v = s[key];
        if (ArrayBuffer.isView(v)) return key + ':' + Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('latin1');
        return key + ':' + typeof v + ' ' + String(v);
    }).join('|');
}

/**
 * Corrupted _size / _u / _card on the engine RS: FAIL rows 'C size=<v> select', 'C size=<v> rank', 'C _u=<v> rank',
 * 'C card <how> select'. rank(universe) (PLAN-isx G-21 D-2) hands _size back only if it is a number in
 * [0, universe], else undefined, and writes nothing in either case.
 */
function corrupt(RS) {
    const fails = [];
    const seen = new Set();
    let checks = 0;
    const row = (id, detail) => {
        if (seen.has(id)) return;
        seen.add(id);
        fails.push('FAIL ' + id + ' ' + detail);
    };
    for (const name of Object.keys(SHAPES)) {
        const exact = name === 'bitmap' || name === 'runs';
        const { s, keys } = buildShape(RS, name);
        const n = keys.length;
        const size0 = s._size;
        const card0 = s._card[0];
        const ks = [0, 1, n >>> 1, n - 6, n - 5, n - 1, n, n + 1, n + 4, n + 5, n + 100, 5000, 40000, 65535, 4294967295]
            .filter((k) => k >= 0);
        // _size: the chunks are intact, so a k past the real keys finds no chunk; NaN / undefined pass no k
        for (const [label, v] of [['size+5', n + 5], ['NaN', NaN], ['undefined', undefined], ['2^33', 8589934592]]) {
            s._size = v;
            const shut = !(v > 0);
            for (const k of ks) {
                const got = s.select(k);
                const want = shut || k >= n ? undefined : keys[k];
                if (got !== want) row('C size=' + label + ' select', 'shape=' + name + ' select(' + k + ') got ' + got + ' want ' + want);
                checks++;
            }
            s._size = size0;
        }
        // _size: rank(universe). Expected by hand: universe = 65,536, so a number outside [0, 65536] or a
        // non-number is undefined; 0 and 65,536 are the two ends and come back as they are; so does the true size.
        for (const [label, v, want] of [
            ['NaN', NaN, undefined], ['null', null, undefined], ['undefined', undefined, undefined],
            ['string', '5', undefined], ['-1', -1, undefined], ['U+1', 65537, undefined], ['2^33', 8589934592, undefined],
            ['0', 0, 0], ['U', 65536, 65536], ['true', size0, n],
        ]) {
            s._size = v;
            const was = stateOf(s);
            const got = s.rank(65536);
            if (got !== want) row('C size=' + label + ' rank', 'shape=' + name + ' rank(65536) got ' + got + ' want ' + want);
            if (!Object.is(s._size, v) || stateOf(s) !== was) row('C size=' + label + ' rank', 'shape=' + name + ' rank(65536) wrote the set');
            checks++;
            s._size = size0;
        }
        // _u: rank's guard fails closed; no x past _lo passes a NaN / undefined universe
        for (const v of [NaN, undefined]) {
            s._u = v;
            for (const x of [65536, 65537, 4294967295]) {
                const got = s.rank(x);
                if (got !== undefined) row('C _u=' + v + ' rank', 'shape=' + name + ' rank(' + x + ') got ' + got + ' want undefined');
                checks++;
            }
        }
        s._u = 65536;
        // _card: termination always; a positional key below the lowered / real count; past the real keys
        // undefined for bitmap and runs (array and small keys are unspecified there)
        for (const [how, card, size] of [
            ['raised', card0 + 5, n + 10], ['raised-max', 65535, 65536],
            ['lowered', card0 - 5, n], ['lowered-size-raised', card0 - 5, n + 10],
        ]) {
            s._card[0] = card;
            s._size = size;
            const good = Math.min(n, s._card[0] + 1);
            for (const k of ks) {
                const got = s.select(k);
                checks++;
                if (k < good && got !== keys[k]) row('C card ' + how + ' select', 'shape=' + name + ' select(' + k + ') got ' + got + ' want ' + keys[k]);
                if (k >= n && (exact || k >= size) && got !== undefined) {
                    row('C card ' + how + ' select', 'shape=' + name + ' select(' + k + ') past the keys got ' + got + ' want undefined');
                }
            }
            s._card[0] = card0;
            s._size = size0;
        }
    }
    return { fails, checks };
}

/** A bitmap chunk whose bytes are full but for every 1,000th bit: select(k) for every k. */
function dense(RS) {
    const s = new RS(65536, 1, 1);
    const keys = [];
    for (let x = 0; x < 65536; x++) if (x % 1000 !== 0) { s.add(x); keys.push(x); }
    const kind = s.dump().chunks.map((c) => c.kind).join(',');
    if (kind !== 'bitmap') throw new Error('dense got kind ' + kind);
    const fails = [];
    let checks = 0;
    for (let k = 0; k < keys.length; k++) {
        const got = s.select(k);
        checks++;
        if (got !== keys[k] && fails.length === 0) fails.push('FAIL B-dense select select(' + k + ') got ' + got + ' want ' + keys[k]);
    }
    return { fails, checks };
}

/** The one call of a hang path. Each needs exactly the loop bound its mutant removes. */
const HANGS = {
    // _size past the real keys: only the p bound ends the chunk walk
    chunk: { shape: 'small', set: (s, n) => { s._size = n + 5; return n; } },
    // j = 65,535 minus the real runs is past the slab's last u16: only the run bound ends the walk
    runs: { shape: 'runs', set: (s) => { s._card[0] = 65535; s._size = 65536; return 65535; } },
    // j past the set bits of the last slab: only the word bound ends the walk
    bitmap: { shape: 'bitmap', set: (s) => { s._card[0] = 65535; s._size = 65536; return 65535; } },
};

if (!isMainThread && workerData !== null && typeof workerData === 'object' && typeof workerData.rankMutJob === 'string') {
    const { rankMutJob, src } = workerData;
    const { RoaringSet } = await import(src);
    parentPort.postMessage({ at: 'loaded' });
    if (rankMutJob === 'corrupt') parentPort.postMessage({ at: 'done', ...corrupt(RoaringSet) });
    else if (rankMutJob === 'dense') parentPort.postMessage({ at: 'done', ...dense(RoaringSet) });
    else {
        const h = HANGS[rankMutJob];
        const { s, keys } = buildShape(RoaringSet, h.shape);
        const k = h.set(s, keys.length);
        parentPort.postMessage({ at: 'armed' });
        const got = s.select(k);
        parentPort.postMessage({ at: 'done', fails: got === undefined ? [] : ['FAIL H ' + rankMutJob + ' got ' + got], checks: 1 });
    }
}

// ---------------------------------------------------------------- the main side

/** Never rejects: { kill: null | 'row' | 'hang' | 'error', fails, checks, armed, ms }. */
function startOwnJob(job, src, ms) {
    return new Promise((resolve) => {
        const t0 = Date.now();
        let armed = false;
        let settled = false;
        let timer = null;
        let w = null;
        const finish = (kill, fails, checks) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (w !== null) w.terminate().catch(() => {});
            resolve({ kill, fails, checks, armed, ms: Date.now() - t0 });
        };
        try {
            w = new Worker(new URL(import.meta.url), { workerData: { rankMutJob: job, src } });
        } catch (e) {
            finish('error', ['worker did not start: ' + e.message], 0);
            return;
        }
        timer = setTimeout(() => finish('hang', [], 0), ms);
        w.on('message', (m) => {
            if (m.at === 'armed') armed = true;
            if (m.at === 'done') finish(m.fails.length > 0 ? 'row' : null, m.fails, m.checks);
        });
        w.on('error', (e) => finish('error', ['worker error: ' + String(e && e.stack)], 0));
        w.on('exit', (code) => finish('error', ['worker exit ' + code + ' with no result'], 0));
    });
}

if (isMainThread) {
    const SRC = readFileSync(new URL('../LogLogN.js', import.meta.url), 'utf8');
    const urlOf = (text) => 'data:text/javascript;base64,' + Buffer.from(text, 'utf8').toString('base64');
    const CLEAN = urlOf(SRC);
    const count = (a) => SRC.split(a).length - 1;

    // the return of rank's refused-x line
    const RANK_U = "return x === this._u && typeof s === 'number' && s >= 0 && s <= x ? s : undefined;";

    // [id, anchor, replacement, path (a worker lane, 'corrupt' or 'dense'), killing row]
    const ROWS = [
        ['rank card without + 1', 'n += card[this._mi((p << 5) | (31 - Math.clz32(v & -v)))] + 1;',
            'n += card[this._mi((p << 5) | (31 - Math.clz32(v & -v)))];', 'A-2', 'A-2 direct static rank'],
        ['chunk mask ~(-2 <<', 'v &= ~(-1 << (c & 31));', 'v &= ~(-2 << (c & 31));', 'A-1', 'A-1 array-4096 rank'],
        ['bitmap tail ~(-2 <<', 'u32[b + w] & ~(-1 << h)', 'u32[b + w] & ~(-2 << h)', 'A-1', 'A-1 bitmap-32768 rank'],
        ['slot <= lo', 'return slot < lo ? 1 : 0;', 'return slot <= lo ? 1 : 0;', 'A-1', 'A-1 SINGLE rank'],
        ['i <= w', 'for (let i = 0; i < w; i++) n += popcnt32', 'for (let i = 0; i <= w; i++) n += popcnt32',
            'A-1', 'A-1 bitmap-32768 rank'],
        ['lo - s + 1', 'if (s < lo) n += lo - s;', 'if (s < lo) n += lo - s + 1;', 'A-1', 'A-1 runs-2047 rank'],
        ['rank(U) undefined', RANK_U, 'return undefined;',
            'A-3', 'A-3 U=65536 empty rank(U)'],
        ['!(x < this._u) -> false', '(!(x <= this._lo) && !(x < this._u))) {',
            '(!(x <= this._lo) && false)) {', 'A-4', 'A-4 U=100003 3 keys rank U+1'],
        ['r <= n', 'if (r < n) {', 'if (r <= n) {', 'A-2', 'A-2 direct static select'],
        ['>>> 0 dropped', 'return lo < 0 ? undefined : ((c << 16) | lo) >>> 0;',
            'return lo < 0 ? undefined : ((c << 16) | lo);', 'A-3', 'A-3 U=4294967296 full select'],
        ['swar & 15 -> & 7', 't = (c >>> s) & 15;', 't = (c >>> s) & 7;', 'dense', 'B-dense select'],
        ['k >= _size', '!(k < this._size)) return undefined;', 'k >= this._size) return undefined;',
            'corrupt', 'C size=NaN select'],
        ['write on a refused x', '? s : undefined;', '? s : void (this._size++);', 'A-4', 'A-4 U=1 {0} rank NaN state'],
        ['rank x >= _u', '(!(x <= this._lo) && !(x < this._u))) {',
            '(!(x <= this._lo) && x >= this._u)) {', 'corrupt', 'C _u=NaN rank'],
        ['write on a valid rank', 'const pc = c >>> 5;', 'const pc = c >>> 5; this._cMax[0]++;', 'A-6', 'A-5 SINGLE writes'],
        ['page return keeps the directory entry', 'this._dir[d] = 0;\n        this._pageZero(pg);',
            'this._pageZero(pg);', 'A-11', 'A-11 page return rank'],
        ['clear keeps the top pyramid', 'this._top.fill(0);\n        if (this._pSh !== 0) {',
            'if (this._pSh !== 0) {', 'A-11', 'A-11 clear rank'],
        ['top bit set before the page is acquired', 'if (this._pSh !== 0) m = this._pageAcquire(c);\n        this._kind[m] = 7;',
            'this._topSet(c);\n        if (this._pSh !== 0) m = this._pageAcquire(c);\n        this._kind[m] = 7;',
            'A-11', 'A-11 thrown add rank'],
        ['rank x > _lo', '(!(x <= this._lo) && !(x < this._u))) {',
            '(x > this._lo && !(x < this._u))) {', 'A-12', 'A-12 _lo rank'],
        // D-2: what rank(universe) asks of _size. Each killer is a corrupt value that the named part refuses.
        ['rank(U) typeof check dropped', "typeof s === 'number' && ", '', 'corrupt', 'C size=null rank'],
        ['rank(U) s >= 0 dropped', 's >= 0 && ', '', 'corrupt', 'C size=-1 rank'],
        ['rank(U) s <= x dropped', ' && s <= x ? s', ' ? s', 'corrupt', 'C size=U+1 rank'],
        ['rank(U) _size check dropped', RANK_U, 'return x === this._u ? s : undefined;', 'corrupt', 'C size=NaN rank'],
        ['rank _lo half dropped', '(!(x <= this._lo) && !(x < this._u))) {',
            '(!(x < this._u))) {', 'A-12', 'A-12 _u rank'],
    ];
    // [id, anchor, replacement, hang path]
    const HANG_ROWS = [
        ['chunk walk unbounded', 'for (let p = 0; p < 2048; p++) {', 'for (let p = 0; ; p++) {', 'chunk'],
        ['run walk unbounded', 'for (let i = 0; i < nr; i++) {', 'for (let i = 0; ; i++) {', 'runs'],
        ['word walk unbounded', 'const base = slot << 11;\n        for (let i = 0; i < 2048; i++) {',
            'const base = slot << 11;\n        for (let i = 0; ; i++) {', 'bitmap'],
    ];
    const PATHS = [...new Set(ROWS.map((r) => r[3]))];

    // at most POOL row jobs at once; hang jobs have their own lane each (they only spin until the timer)
    const queue = [];
    const later = (make) => new Promise((res) => queue.push(() => make().then((r) => { res(r); return r; })));
    const rowJob = (path, src) => later(() => (path.startsWith('A-')
        ? startRankJob(src, [path], ROW_MS)
        : startOwnJob(path, src, ROW_MS)));
    const clean = new Map(PATHS.map((p) => [p, rowJob(p, CLEAN)]));
    const rows = ROWS.map((r) => (count(r[1]) === 1 ? rowJob(r[3], urlOf(SRC.replace(r[1], () => r[2]))) : null));
    let next = 0;
    const lane = async () => { while (next < queue.length) await queue[next++](); };
    for (let i = 0; i < POOL; i++) lane();

    const hangClean = HANG_ROWS.map((r) => startOwnJob(r[3], CLEAN, HANG_MS));
    const hangs = HANG_ROWS.map((r) => (count(r[1]) === 1
        ? startOwnJob(r[3], urlOf(SRC.replace(r[1], () => r[2])), HANG_MS)
        : null));

    test('every anchor occurs exactly once in ../LogLogN.js; 24 row mutants and 3 hang mutants, ids unique', () => {
        const all = [...ROWS, ...HANG_ROWS];
        assert.deepEqual(all.filter((r) => count(r[1]) !== 1).map((r) => r[0] + ' count ' + count(r[1])), []);
        assert.deepEqual(all.filter((r) => r[1] === r[2]).map((r) => r[0]), []);
        assert.equal(new Set(all.map((r) => r[0])).size, all.length);
        assert.equal(ROWS.length, 24);
        assert.equal(HANG_ROWS.length, 3);
    });

    for (const path of PATHS) {
        test('control ' + path + ': the unmutated text comes back clean', async () => {
            const r = await clean.get(path);
            assert.deepEqual(r.fails, [], r.fails.join('\n'));
            assert.equal(r.kill, null);
            // corrupt: 5 shapes x ((4 _size + 4 _card values) x the k list, at least 10 k each,
            // + 2 _u values x 3 x + 10 _size values at rank(universe)) >= 480; dense: 65,536 - 66 keys
            if (path === 'corrupt') assert.ok(r.checks >= 480, 'checks ' + r.checks);
            if (path === 'dense') assert.equal(r.checks, 65470);
        });
    }

    ROWS.forEach((row, i) => {
        test('mutant ' + row[0] + ': killed by ' + row[4], async (t) => {
            assert.notEqual(rows[i], null, 'anchor count ' + count(row[1]));
            const r = await rows[i];
            const named = r.fails.filter((f) => f.startsWith('FAIL ' + row[4] + ' '));
            t.diagnostic(named[0] || 'no named row');
            assert.equal(r.kill, 'row', 'kill ' + r.kill + '\n' + r.fails.slice(0, 20).join('\n'));
            assert.ok(named.length > 0, 'not killed by ' + row[4] + '; rows:\n' + r.fails.slice(0, 20).join('\n'));
            assert.deepEqual(r.fails.filter((f) => f.startsWith('FAIL job:')), []);
        });
    });

    HANG_ROWS.forEach((row, i) => {
        test('hang mutant ' + row[0] + ': killed by the ' + HANG_MS / 1000 + ' s timer only; clean text returns undefined',
            async (t) => {
                const c = await hangClean[i];
                t.diagnostic('clean wall ' + c.ms + ' ms (worker start, load, build, select); timer ' + HANG_MS + ' ms');
                assert.deepEqual(c.fails, [], c.fails.join('\n'));
                assert.equal(c.kill, null, 'clean run of the hang path: ' + c.kill);
                assert.notEqual(hangs[i], null, 'anchor count ' + count(row[1]));
                const r = await hangs[i];
                assert.equal(r.armed, true, 'the mutant never reached its select call: ' + r.kill + ' ' + r.fails.join('\n'));
                assert.equal(r.kill, 'hang', r.fails.join('\n'));
                assert.deepEqual(r.fails, []);
            });
    });
}
