/**
 * @zakkster/lite-loglogn -- RoaringSet rank / select: 0 B per op in TurboFan code and no retention
 * (PLAN-roaring-rank-select A-8, A-10; DETERMINISTIC tier: bytes and counts, no timing assertion).
 *
 * The child test/helpers/rankAllocChild.mjs reads; this file judges. A window's bytes are the paired-read
 * windowGrowth of benchmark/Dimensions.mjs (imported). Window 0 is dropped, >= 4 of the other 8 must be valid,
 * excess = min(lane windows) - min(empty-lane windows) and must be < 1,024 B. Every body of a lane must carry
 * TurboFan bit 32 before and after the windows; anything missing is "no verdict", which is a FAIL.
 * The A-8 lanes keep keys and results below 2^30.
 *
 * Results >= 2^31 (PLAN-isx G-21 D-1): one lane, select(2^32 - 1) on a set of all 2^32 keys, in the child
 * test/helpers/rankBigAllocChild.mjs under natural tier-up (nothing forced or prevented), select verified in
 * TurboFan before and after. Limit 64 B per call; nominal 32 (the argument and the result, one 16 B HeapNumber
 * each). Must-fail control: the same text with the old line `let r = k;` boxes the count once per chunk while it
 * stays >= 2^31: by hand 32,767 boxes x 16 B = 524,272 B per call, plus the 32 B of the lane (the argument and the
 * result). rank and the set operations past 2^31 are not asserted.
 *
 * Controls: HOLD[1] = s.rank(x) + 0.5 boxes one 16 B HeapNumber per op, so by hand 16 x 4,096 = 65,536 B and
 * 16 x 16,384 = 262,144 B (+-16 B). Three lanes with optimization prevented must end as "no verdict".
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { windowGrowth } from '../benchmark/Dimensions.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CHILD = 'test/helpers/rankAllocChild.mjs';
const CHILD_MS = 180000;
// semi-space pinned: a window that scavenges wraps, so a real allocation could read under LIMIT
const FLAGS = ['--expose-gc', '--allow-natives-syntax', '--no-concurrent-recompilation',
    '--min-semi-space-size=64', '--max-semi-space-size=64'];
const TF_BIT = 32;
const LIMIT = 1024;
const OPS = [4096, 16384];
const RANK_BODIES = ['step', 'rank', '_rankIn', '_mi', '_lb16', '_lbArr', '_lbRun', 'popcnt32'];
const SELECT_BODIES = ['step', 'select', '_selIn', '_selBmp', '_mi'];
const BIG_CHILD = 'test/helpers/rankBigAllocChild.mjs';
const BIG_LIMIT = 64; // B per call
const BIG_OPS = [8, 32];
const KINDS = ['array', 'bitmap', 'full', 'runs', 'single', 'small', 'smallRuns'];

function spawnChild(mode, child = CHILD) {
    const env = { ...process.env };
    delete env.NODE_OPTIONS;
    delete env.NODE_V8_COVERAGE;
    const r = spawnSync(process.execPath, [...FLAGS, child, mode], {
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

const LANES = [
    ['rank-direct', RANK_BODIES, false], ['rank-paged', RANK_BODIES, true],
    ['select-direct', SELECT_BODIES, false], ['select-paged', SELECT_BODIES, true],
];

for (const [mode, bodies, paged] of LANES) {
    test('A-8 ' + mode + ': 0 B per op at 4,096 and 16,384 ops, every body in TurboFan', (t) => {
        const run = spawnChild(mode);
        const j = judge(run, bodies);
        const r = lineOf(run, 'REPORT');
        t.diagnostic(raw(run).split('\n').filter((l) => !l.includes(' quads ')).join(' | '));
        assert.deepStrictEqual(j.problems, [], j.problems.join('\n') + '\n' + raw(run));
        assert.equal(r.paged, paged, 'layout');
        assert.deepStrictEqual(r.kinds, KINDS, 'arguments reach all seven kinds');
        assert.ok(r.size < 1 << 30, 'results stay below 2^30');
        assert.equal(j.excess.length, 2);
    });
}

test('A-8 must-fail: a boxed rank result fails the same judge and reads 16 B per op', (t) => {
    const run = spawnChild('control-rank');
    const j = judge(run, RANK_BODIES);
    t.diagnostic(raw(run).split('\n').filter((l) => !l.includes(' quads ')).join(' | '));
    const why = j.problems.join('\n') + '\n' + raw(run);
    assert.equal(j.excess.length, 2, why);
    assert.ok(Math.abs(j.excess[0] - 65536) <= 16, 'want 65536 got ' + j.excess[0] + '\n' + why);
    assert.ok(Math.abs(j.excess[1] - 262144) <= 16, 'want 262144 got ' + j.excess[1] + '\n' + why);
    assert.deepStrictEqual(j.problems, ['excess ' + j.excess[0] + ' B at 4096 ops', 'excess ' + j.excess[1] + ' B at 16384 ops'], why);
});

for (const body of ['step', '_rankIn', 'popcnt32']) {
    test('A-8 must-fail: ' + body + ' kept out of the optimizer is "no verdict", so a FAIL', (t) => {
        const run = spawnChild('never:' + body);
        const j = judge(run, RANK_BODIES);
        t.diagnostic(j.problems.join(' | '));
        const why = j.problems.join('\n') + '\n' + raw(run);
        for (const when of ['before', 'after']) {
            assert.ok(j.problems.some((p) => p.startsWith('no verdict: not TurboFan ' + when + ' ' + body + ' status ')), why);
        }
    });
}

test('A-8 judge on hand-written output: timeout, a missing line, a missing status and missing reads are FAIL', () => {
    const run = (report, more = {}) => ({
        timedOut: false, signal: null, status: 0, stderr: '',
        stdout: report === null ? '' : 'REPORT ' + JSON.stringify(report) + '\n', ...more,
    });
    assert.deepStrictEqual(judge(run(null, { timedOut: true }), ['step']).problems, ['no verdict: timeout']);
    assert.deepStrictEqual(judge(run(null), ['step']).problems, ['no verdict: no REPORT line']);
    const got = judge(run({ self: [33, 1, 1], before: {}, after: { step: null }, points: [{ ops: 4096, base: [[null, 0, 0, 0]] }] }), ['step']);
    assert.deepStrictEqual(got.problems, [
        'no verdict: no status before step', 'no verdict: no status after step',
        'no verdict: ops 4096 valid windows empty 0 lane 0', 'no verdict: ops 16384 valid windows empty 0 lane 0',
    ]);
    assert.deepStrictEqual(got.excess, []);
});

/** { problems, perCall: [bytes per call at each ops], r } for one big-select child run. */
function judgeBig(run) {
    const perCall = [];
    if (run.timedOut) return { problems: ['no verdict: timeout'], perCall, r: null };
    if (run.signal !== null || run.status !== 0) {
        return { problems: ['no verdict: exit ' + run.status + ' ' + run.signal + '\n' + run.stderr.slice(-2000)], perCall, r: null };
    }
    const r = lineOf(run, 'REPORT');
    if (r === null) return { problems: ['no verdict: no REPORT line'], perCall, r };
    const problems = [];
    const [sTf, sMg, sIn] = Array.isArray(r.self) ? r.self : [];
    if (!(Number.isInteger(sTf) && Number.isInteger(sMg) && Number.isInteger(sIn) &&
        (sTf & TF_BIT) !== 0 && (sMg & TF_BIT) === 0 && (sIn & TF_BIT) === 0)) {
        problems.push('no verdict: bit 32 self-check ' + JSON.stringify(r.self));
    }
    for (const when of ['before', 'after']) {
        const st = r[when] ? r[when].select : undefined;
        if (!Number.isInteger(st)) problems.push('no verdict: no status ' + when + ' select');
        else if ((st & TF_BIT) === 0) problems.push('no verdict: not TurboFan ' + when + ' select status ' + st);
    }
    // by hand: every key 0 .. 2^32 - 1 is in the set
    if (r.size !== 4294967296) problems.push('size ' + r.size + ' want 4294967296');
    if (r.answer !== 4294967295) problems.push('select(2^32 - 1) ' + r.answer + ' want 4294967295');
    for (const ops of BIG_OPS) {
        const p = Array.isArray(r.points) ? r.points.find((q) => q.ops === ops) : undefined;
        const base = read(p && p.base);
        const lane = read(p && p.run);
        if (base.valid < 4 || lane.valid < 4) {
            problems.push('no verdict: ops ' + ops + ' valid windows empty ' + base.valid + ' lane ' + lane.valid);
            continue;
        }
        perCall.push((lane.min - base.min) / ops);
    }
    return { problems, perCall, r };
}

const bigNote = (j) => (j.r === null ? '' : 'v8 ' + j.r.v8 + ' status before ' + JSON.stringify(j.r.before) +
    ' after ' + JSON.stringify(j.r.after) + ' extra rounds ' + j.r.rounds + ' | ') +
    'B per call at ' + BIG_OPS.join(' / ') + ' ops: ' + j.perCall.join(' / ');

test('D-1: select(2^32 - 1) on all 2^32 keys, TurboFan by natural tier-up: <= 64 B per call', (t) => {
    const run = spawnChild('big-select', BIG_CHILD);
    const j = judgeBig(run);
    t.diagnostic(bigNote(j));
    const why = bigNote(j) + '\n' + j.problems.join('\n') + '\n' + run.stdout.slice(-3000);
    assert.deepStrictEqual(j.problems, [], why);
    assert.equal(j.perCall.length, 2, why);
    for (const b of j.perCall) assert.ok(b <= BIG_LIMIT, 'allocates ' + b + ' B per call, limit ' + BIG_LIMIT + '\n' + why);
});

test('D-1 must-fail: with the old line `let r = k;` the same harness reads far above the limit', (t) => {
    const run = spawnChild('control-big-select', BIG_CHILD);
    const j = judgeBig(run);
    t.diagnostic(bigNote(j));
    const why = bigNote(j) + '\n' + j.problems.join('\n') + '\n' + run.stdout.slice(-3000);
    assert.deepStrictEqual(j.problems, [], why);
    assert.equal(j.perCall.length, 2, why);
    // 8,192 B = 128 x the limit; nominal 524,304 B (heading comment)
    for (const b of j.perCall) {
        assert.ok(b >= 8192, 'CONTROL READS LOW: the old line `let r = k;` reads ' + b + ' B per call (nominal 524,304). ' +
            'This V8 does not box the count in that build, so the D-1 lane above has no proven teeth here; its ' +
            'green is not evidence. Re-measure on this Node version.\n' + why);
    }
});

test('A-10: 1,024 cycles of construct / 70 adds / rank / select leave nothing retained', (t) => {
    const run = spawnChild('retention');
    const why = 'status ' + run.status + '\n' + run.stdout + run.stderr;
    assert.equal(run.status, 0, why);
    const r = lineOf(run, 'RET');
    assert.notEqual(r, null, why);
    t.diagnostic(JSON.stringify(r));
    assert.equal(r.tracked, 1024, why);
    assert.equal(r.answers, 1024, why);
    assert.equal(r.size, 0, why);
    assert.equal(r.findings, 0, why);
    assert.equal(r.errors, 0, why);
    assert.equal(r.heldTracked, 1024, why);
    assert.equal(r.heldLength, 1024, why);
    assert.ok(r.heldSize >= 1, 'held control reads ' + r.heldSize);
});
