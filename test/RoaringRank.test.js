/**
 * @zakkster/lite-loglogn -- RoaringSet rank / select (0.8.0 unit 1, PLAN-roaring-rank-select A-1..A-6, A-11 of PLAN-bf84, A-12 of PLAN-xsz;
 * DETERMINISTIC tier, no timing assertion). The oracle, the shapes and the read pins live in
 * test/_roaring-rank-worker.mjs (header); each lane runs in its own Worker under a kill timer, so a hang, a
 * worker error or a missing result fails its test.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANES, startRankJob } from './_roaring-rank-worker.mjs';

const HANG_MS = 120000;
const T = { timeout: HANG_MS + 10000 };

const jobs = new Map();
const job = (lane) => {
    if (!jobs.has(lane)) jobs.set(lane, startRankJob(null, [lane], HANG_MS));
    return jobs.get(lane);
};
const clean = (r) => {
    assert.deepEqual(r.fails, [], r.fails.join('\n'));
    assert.equal(r.kill, null);
};

test('A-1: exhaustive rank / select at U = 65,536, one chunk of each kind', T, async () => {
    const r = await job('A-1');
    clean(r);
    // 9 shapes x 65,537 ranks, plus 3 checks per key
    assert.ok(r.stats['A-1'].checks >= 9 * 65537 + 3 * 65536, 'coverage: ' + r.stats['A-1'].checks);
});

test('A-2: direct and paged at U = 2^32, all seven kinds, 20,000 seeded ops checked every 100', T, async () => {
    const r = await job('A-2');
    clean(r);
    for (const layout of ['direct', 'paged']) {
        const s = r.stats['A-2'][layout];
        assert.equal(s.checkpoints, 200, layout);
        assert.ok(s.add >= 10000, layout + ' add ' + s.add);
        assert.ok(s.delete >= 5000, layout + ' delete ' + s.delete);
        assert.ok(s.deleted >= 2000, layout + ' deletes that removed a key ' + s.deleted);
        assert.ok(s.addRange >= 1700, layout + ' addRange ' + s.addRange);
        assert.ok(s.runOptimize >= 800, layout + ' runOptimize ' + s.runOptimize);
        assert.ok(s.checks >= 20000, layout + ' checks ' + s.checks);
        assert.deepEqual(s.kinds, ['array', 'bitmap', 'full', 'runs', 'single', 'small', 'smallRuns'], layout);
    }
});

test('A-3: universes 1 .. 2^32, empty and full', T, async () => {
    const r = await job('A-3');
    clean(r);
    assert.ok(r.stats['A-3'].checks >= 1000, 'coverage: ' + r.stats['A-3'].checks);
});

test('A-4: a bad argument returns undefined and never throws; -0 acts as 0', T, async () => {
    const r = await job('A-4');
    clean(r);
    assert.ok(r.stats['A-4'].checks >= 4 * 31, 'coverage: ' + r.stats['A-4'].checks);
});

test('A-6 / A-5: exact typed-array reads per shape; nothing written', T, async () => {
    const r = await job('A-6');
    clean(r);
    // 9 one-chunk + 4 many-chunk + all keys + 3 random-key shapes
    assert.equal(r.stats['A-6'].shapes, 17);
});

// Regression pins, A-11 and A-12: the engine already answers these; their mutant rows (three A-11, two A-12) are
// the must-fail controls of the two lanes.
test('A-11: rank / select after a throwing write, a page return and clear() twice equal the model', T, async () => {
    const r = await job('A-11');
    clean(r);
    const s = r.stats['A-11'];
    // add(4C) and addRange over a full page pool, add(C+10) with no small pool, add(C+1000) with no large slot
    assert.equal(s.throws, 4);
    assert.equal(s.pageReturns, 1);
    // direct and paged, twice each
    assert.equal(s.clears, 4);
    // a check of a set of n keys is 1 size + 24 ranks + n + 1 selects = 26 + n: the page scenario 3 x 30 + 27, the two
    // other throws 29 + 290, clear 2 x (129 + 2 x 26 + 129)
    assert.equal(s.checks, 1056);
});

test('A-12: rank with _lo and / or _u deleted or NaN answers only the range the other bound still covers', T, async () => {
    const r = await job('A-12');
    clean(r);
    // 3 field sets x 2 breaks x (9 x at U = 100,003 + 12 x at U = 2^32)
    assert.equal(r.stats['A-12'].checks, 126);
});

test('every lane of the worker ran in this file', () => {
    assert.deepEqual([...jobs.keys()], LANES);
});
