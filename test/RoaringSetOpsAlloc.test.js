/**
 * @zakkster/lite-loglogn -- RoaringSet intersection counts: the array x bitmap loop (A), the bitmap x bitmap
 * full-group kernel csAnd32 (B) and the array x array merge (C) allocate 0 B per op in TurboFan code and retain
 * nothing (PLAN-isx assertion 5 and C-8; DETERMINISTIC tier: bytes and counts, no timing assertion).
 *
 * The child test/helpers/setOpsAllocChild.mjs reads; this file judges. A window's bytes are the paired-read
 * windowGrowth of benchmark/Dimensions.mjs (imported). Window 0 is dropped, >= 4 of the other 8 must be valid,
 * excess = min(lane windows) - min(empty-lane windows) and must be < 1,024 B. Every body of a lane must carry
 * TurboFan bit 32 before and after the windows; anything missing is "no verdict", which is a FAIL.
 *
 * The semi-space is pinned to 64 MB (min and max): an unpinned window that scavenges wraps the used size and a
 * real allocation can read under the limit (LEDGER #88).
 *
 * The A, B and C parts are separate blocks; each can be deleted without the others. A's 0 B lanes are also green on
 * the loop with one branch per key, and C's on the galloping merge alone: they are regression pins. B's lanes need
 * csAnd32 (without it the child exits non-zero, so no verdict).
 *
 * Controls, by hand: HOLD[1] = n + 0.5 boxes one 16 B HeapNumber per op: 16 x 4,096 = 65,536 B and
 * 16 x 16,384 = 262,144 B (+-16 B), on an array x array pair, so none of A, B, C is needed. A lane with one of
 * its bodies kept out of the optimizer is "no verdict", and the lane's own check fails on it.
 * Retention: 1,024 cycles of two new sets and one count; nothing of the 2,048 tracked sets may remain.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { windowGrowth } from '../benchmark/Dimensions.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CHILD = 'test/helpers/setOpsAllocChild.mjs';
const CHILD_MS = 180000;
const FLAGS = ['--expose-gc', '--allow-natives-syntax', '--no-concurrent-recompilation',
    '--min-semi-space-size=64', '--max-semi-space-size=64'];
const TF_BIT = 32;
const LIMIT = 1024;
const OPS = [4096, 16384];
const PATH_BODIES = ['step', 'intersectionSize', 'isRoaringSet', '_chunkIntersectionSize', '_mi'];

function spawnChild(mode) {
    const env = { ...process.env };
    delete env.NODE_OPTIONS;
    delete env.NODE_V8_COVERAGE;
    const r = spawnSync(process.execPath, [...FLAGS, CHILD, mode], {
        cwd: ROOT, env, encoding: 'utf8', timeout: CHILD_MS, killSignal: 'SIGKILL', maxBuffer: 1 << 24,
    });
    return {
        timedOut: r.error !== undefined && r.error.code === 'ETIMEDOUT',
        signal: r.signal, status: r.status, stdout: r.stdout || '', stderr: r.stderr || '',
    };
}

/** The JSON of the one line with this tag, or null. */
function lineOf(run, tag) {
    const lines = run.stdout.split('\n').filter((l) => l.startsWith(tag + ' '));
    return lines.length === 1 ? JSON.parse(lines[0].slice(tag.length + 1)) : null;
}

/** The growth of windows 1..8: { grown, min, valid }; a quad that is not four integers is not valid. */
function read(quads) {
    const grown = [];
    for (let w = 1; w < 9; w++) {
        const q = Array.isArray(quads) ? quads[w] : undefined;
        grown.push(Array.isArray(q) && q.length === 4 && q.every(Number.isInteger) ? windowGrowth(q[0], q[1], q[2], q[3]) : NaN);
    }
    const ok = grown.filter((g) => g === g);
    return { grown, min: ok.length ? Math.min(...ok) : NaN, valid: ok.length };
}

/** { problems, excess: [bytes per ops] } for one child run. */
function judge(run, bodies) {
    const excess = [];
    if (run.timedOut) return { problems: ['no verdict: timeout'], excess };
    if (run.signal !== null || run.status !== 0) return { problems: ['no verdict: exit ' + run.status + ' ' + run.signal], excess };
    const r = lineOf(run, 'REPORT');
    if (r === null) return { problems: ['no verdict: no REPORT line'], excess };
    const problems = [];
    const [sTf, sMg, sIn] = Array.isArray(r.self) ? r.self : [];
    if (!(Number.isInteger(sTf) && Number.isInteger(sMg) && Number.isInteger(sIn) &&
        (sTf & TF_BIT) !== 0 && (sMg & TF_BIT) === 0 && (sIn & TF_BIT) === 0)) {
        problems.push('no verdict: bit 32 self-check ' + JSON.stringify(r.self));
    }
    for (const when of ['before', 'after']) {
        for (const name of bodies) {
            const st = r[when] ? r[when][name] : undefined;
            if (!Number.isInteger(st)) problems.push('no verdict: no status ' + when + ' ' + name);
            else if ((st & TF_BIT) === 0) problems.push('no verdict: not TurboFan ' + when + ' ' + name + ' status ' + st);
        }
    }
    for (const ops of OPS) {
        const p = Array.isArray(r.points) ? r.points.find((q) => q.ops === ops) : undefined;
        const base = read(p && p.base);
        const lane = read(p && p.run);
        if (base.valid < 4 || lane.valid < 4) {
            problems.push('no verdict: ops ' + ops + ' valid windows empty ' + base.valid + ' lane ' + lane.valid);
            continue;
        }
        const e = lane.min - base.min;
        excess.push(e);
        if (!(e < LIMIT)) problems.push('excess ' + e + ' B at ' + ops + ' ops');
    }
    return { problems, excess };
}

/** Every raw reading, printed on a failing assertion too (LEDGER #84). */
function raw(run) {
    const r = lineOf(run, 'REPORT');
    if (r === null) return 'stdout: ' + run.stdout.slice(-3000) + '\nstderr: ' + run.stderr.slice(-3000);
    const lines = ['mode ' + r.mode + ' v8 ' + r.v8 + ' status before ' + JSON.stringify(r.before) + ' after ' + JSON.stringify(r.after)];
    for (const p of r.points) {
        const b = read(p.base);
        const l = read(p.run);
        lines.push('ops ' + p.ops + ' empty grown [' + b.grown + '] lane grown [' + l.grown + '] excess ' + (l.min - b.min));
        lines.push('ops ' + p.ops + ' quads empty ' + JSON.stringify(p.base) + ' lane ' + JSON.stringify(p.run));
    }
    return lines.join('\n');
}

const brief = (run) => raw(run).split('\n').filter((l) => !l.includes(' quads ')).join(' | ');

/** The one check of a lane: a verdict, 0 B, and a run of what the lane's name says. Returns the diagnostic. */
function checkLane(run, lane, paged) {
    const j = judge(run, lane.bodies);
    assert.deepStrictEqual(j.problems, [], j.problems.join('\n') + '\n' + raw(run));
    assert.equal(j.excess.length, 2);
    const r = lineOf(run, 'REPORT');
    assert.deepStrictEqual(r.paged, [paged, paged], 'layout');
    assert.deepStrictEqual(r.kindsA, lane.kindsA, 'container kinds of A');
    assert.deepStrictEqual(r.kindsB, lane.kindsB, 'container kinds of B');
    assert.equal(r.count, lane.count, 'intersection count');
    assert.equal(r.reversed, lane.count, 'intersection count, the sets swapped');
    assert.equal(r.full, lane.full, 'summary words full in both sets');
    assert.equal(r.bad, 0, 'an op answered differently in the lane');
}

function laneTest(what, lane) {
    for (const paged of [false, true]) {
        const mode = lane.name + (paged ? '-paged' : '-direct');
        test(what + ' ' + mode + ': 0 B per op at 4,096 and 16,384 ops, every body in TurboFan', (t) => {
            const run = spawnChild(mode);
            t.diagnostic(brief(run));
            checkLane(run, lane, paged);
        });
    }
}

/** A body kept out of the optimizer is "no verdict" before and after, and the lane's own check is red on it. */
function neverTest(what, body, lane) {
    test(what + ' must-fail: ' + body + ' kept out of the optimizer is "no verdict", so a FAIL', (t) => {
        const run = spawnChild('never:' + body);
        const j = judge(run, lane.bodies);
        t.diagnostic(j.problems.join(' | ') + ' || ' + brief(run));
        const why = j.problems.join('\n') + '\n' + raw(run);
        for (const when of ['before', 'after']) {
            assert.ok(j.problems.some((p) => p.startsWith('no verdict: not TurboFan ' + when + ' ' + body + ' status ')), why);
        }
        assert.throws(() => checkLane(run, lane, false), /no verdict: not TurboFan/);
    });
}

function retentionTest(what, mode, kinds) {
    test(what + ' retention: 1,024 cycles of two sets and one intersection count leave nothing retained', (t) => {
        const run = spawnChild(mode);
        const why = 'status ' + run.status + '\n' + run.stdout + run.stderr;
        assert.equal(run.status, 0, why);
        const r = lineOf(run, 'RET');
        assert.notEqual(r, null, why);
        t.diagnostic(JSON.stringify(r));
        assert.equal(r.tracked, 2048, why);
        assert.equal(r.answers, 1024, why);
        assert.deepStrictEqual(r.kinds, [kinds], why);
        assert.equal(r.size, 0, why);
        assert.equal(r.findings, 0, why);
        assert.equal(r.errors, 0, why);
        assert.equal(r.heldTracked, 2048, why);
        assert.equal(r.heldLength, 2048, why);
        assert.ok(r.heldSize >= 1, 'held control reads ' + r.heldSize);
    });
}

// ---------------------------------------------------------------- A: array x bitmap

// chunk 0: 64 keys 1024i + 31, all on bit 31 -> 64. chunk 1: keys 16i + 15, on bit 31 for odd i -> 2,048.
// chunk 2 (array on the right): 992i + (odd ? 31 : 30), i = 0..64 -> the 32 odd i. 64 + 2,048 + 32 = 2,144.
const AB = {
    name: 'ab', bodies: [...PATH_BODIES, '_intersectArrayBitmap'],
    kindsA: ['small', 'array', 'bitmap'], kindsB: ['bitmap', 'bitmap', 'array'], count: 2144, full: null,
};
laneTest('A', AB);
neverTest('A', '_intersectArrayBitmap', AB);
retentionTest('A', 'retention-ab', 'array x bitmap');

// ---------------------------------------------------------------- B: bitmap x bitmap

// chunk 0: one shared bit per shared word; groups 0..31 hold all 32 words (32 full, 1,024), groups 32..63 lack one
// word each (32 x 31 = 992) -> 2,016. chunk 1: keys 1..65,535 x 0..65,534 -> 65,534, 64 full groups.
// Sum 67,550; full groups 32 + 64 = 96.
const BB = {
    name: 'bb', bodies: [...PATH_BODIES, '_intersectBitmapBitmap', 'csAnd32', 'popcnt32'],
    kindsA: ['bitmap', 'bitmap'], kindsB: ['bitmap', 'bitmap'], count: 67550, full: 96,
};
laneTest('B', BB);
neverTest('B', 'csAnd32', BB);
retentionTest('B', 'retention-bb', 'bitmap x bitmap');

// ---------------------------------------------------------------- C: array x array, the merge path

// chunk 0: 2i x 3i, i = 0..299 -> the multiples of 6 up to 594: 100 (slot x slot, 300 x 300). chunk 1: 28i, i = 0..63
// x 0..399 -> i = 0..14: 15 (small x slot, 64 x 400, 400 < 8 x 64). 100 + 15 = 115.
const AA = {
    name: 'aa', bodies: [...PATH_BODIES, '_intersectArrayArray', '_mergeArrayArray'],
    kindsA: ['array', 'small'], kindsB: ['array', 'array'], count: 115, full: null,
};
laneTest('C', AA);
neverTest('C', '_intersectArrayArray', AA);
neverTest('C', '_mergeArrayArray', AA);
retentionTest('C', 'retention-aa', 'array x array');

// ---------------------------------------------------------------- the control and the judge

// 64 keys 1024i + 31 = 16 (64i + 1) + 15, all among the 4,096 keys 16i + 15 -> 64
const CONTROL = {
    name: 'control', bodies: [...PATH_BODIES, '_intersectArrayArray'],
    kindsA: ['small'], kindsB: ['array'], count: 64, full: null,
};

test('must-fail control-box: a boxed count fails the same judge and reads 16 B per op', (t) => {
    const run = spawnChild('control-box');
    const j = judge(run, CONTROL.bodies);
    t.diagnostic(brief(run));
    const why = j.problems.join('\n') + '\n' + raw(run);
    assert.equal(j.excess.length, 2, why);
    assert.ok(Math.abs(j.excess[0] - 65536) <= 16, 'want 65536 got ' + j.excess[0] + '\n' + why);
    assert.ok(Math.abs(j.excess[1] - 262144) <= 16, 'want 262144 got ' + j.excess[1] + '\n' + why);
    assert.deepStrictEqual(j.problems, ['excess ' + j.excess[0] + ' B at 4096 ops', 'excess ' + j.excess[1] + ' B at 16384 ops'], why);
    const r = lineOf(run, 'REPORT');
    assert.deepStrictEqual([r.kindsA, r.kindsB, r.count], [CONTROL.kindsA, CONTROL.kindsB, CONTROL.count]);
    assert.throws(() => checkLane(run, CONTROL, false), /excess/);
});

test('judge on hand-written output: timeout, a missing line, a missing status and missing reads are FAIL', () => {
    const run = (report, more = {}) => ({
        timedOut: false, signal: null, status: 0, stderr: '',
        stdout: report === null ? '' : 'REPORT ' + JSON.stringify(report) + '\n', ...more,
    });
    assert.deepStrictEqual(judge(run(null, { timedOut: true }), ['step']).problems, ['no verdict: timeout']);
    assert.deepStrictEqual(judge(run(null, { status: 3 }), ['step']).problems, ['no verdict: exit 3 null']);
    assert.deepStrictEqual(judge(run(null), ['step']).problems, ['no verdict: no REPORT line']);
    const got = judge(run({ self: [33, 1, 1], before: {}, after: { step: null }, points: [{ ops: 4096, base: [[null, 0, 0, 0]] }] }), ['step']);
    assert.deepStrictEqual(got.problems, [
        'no verdict: no status before step', 'no verdict: no status after step',
        'no verdict: ops 4096 valid windows empty 0 lane 0', 'no verdict: ops 16384 valid windows empty 0 lane 0',
    ]);
    assert.deepStrictEqual(got.excess, []);
});
