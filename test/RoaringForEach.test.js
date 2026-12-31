/**
 * @zakkster/lite-loglogn -- RoaringSet forEach behaviour (0.8.0, PLAN-rfe task 7; DETERMINISTIC tier, no timing
 * assertion).
 *
 * One test per lane of _roaring-foreach-worker.mjs, each in its own Worker under a 60 s kill timer. The expected
 * visits are typed tables, the list of keys the builder added, or the min() / successor() loop on a twin set.
 * R: every kind, direct and paged, chunk 0 and 65535, a mixed set per layout, and two bitmaps. T: typed writes from
 * inside fn.
 * W: 2,000 seeded writing scenarios. P: a metadata page and slot that move to another chunk. S: single-key chunks.
 * N: nested walks. X: fn throws. G: a non-function argument.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANES, startForEachJob } from './_roaring-foreach-worker.mjs';

const TITLES = {
    R: 'read-only walks of 31 sets: every key in ascending order, fn(key, set), returns ignored, state unchanged',
    T: 'writes from inside fn: the typed visit table',
    W: '2,000 seeded writing scenarios visit what the successor loop visits',
    P: 'a metadata page and slot reused by another chunk: the successor loop visits',
    S: 'single-key chunks replaced under the walk',
    N: 'nested walks, also with a delete from the inner one',
    X: 'an error from fn passes through; the set is unchanged and usable',
    G: 'a non-function throws TypeError before the first call, also on an empty set',
};

assert.deepEqual(Object.keys(TITLES), LANES);
for (const [lane, title] of Object.entries(TITLES)) {
    test('forEach lane ' + lane + ': ' + title, async () => {
        const r = await startForEachJob(null, [lane]);
        assert.deepEqual(r.fails, [], r.fails.slice(0, 20).join('\n'));
        assert.equal(r.kill, null);
    });
}
