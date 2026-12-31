/**
 * @zakkster/lite-loglogn -- RoaringSet forEach: 0 B per call and per key in TurboFan code, and no retention
 * (PLAN-rfe task 8; DETERMINISTIC tier: bytes and counts, no timing assertion).
 *
 * The child test/helpers/forEachAllocChild.mjs reads; this file judges. A window's bytes are the paired-read
 * windowGrowth of benchmark/Dimensions.mjs (imported). Window 0 is dropped, >= 4 of the other 8 must be valid,
 * excess = min(lane windows) - min(empty-lane windows) and must be < 1,024 B. Every body of a lane must carry
 * TurboFan bit 32 before and after the windows; anything missing is "no verdict", which is a FAIL.
 * Keys >= 2^31 are read by control-high only.
 *
 * The semi-space is pinned to 64 MB (min and max): in an unpinned window that scavenges, the used size wraps, and
 * windowGrowth sees it only when the last read is below the first. So a real allocation (1 or 4 MB) can read under
 * 1,024 B. The largest window here, control-high, is about 9.7 MB.
 *
 * Controls, by hand, one 16 B HeapNumber per boxed value (+-16 B):
 *   calls: one box per forEach call: 16 x 4,096 = 65,536 B and 16 x 16,384 = 262,144 B.
 *   keys: a box at (k & 255) === 0 in the FULL chunk: 65,536 / 256 = 256 boxes per walk = 4,096 B per walk;
 *         2 walks = 8,192 B, 8 walks = 32,768 B.
 *   high: the keys set at chunks >= 32,768: one box per key while fn is not inlined into _eachIn, 0 when it is:
 *         75,597 x 16 = 1,209,552 B per walk; 2 walks = 2,419,104 B, 8 walks = 9,676,416 B.
 * Two lanes with optimization prevented must end as "no verdict".
 * Retention: 1,024 cycles of a new set and a new closure, then 1,024 new closures over one set that stays alive;
 * nothing of the 3,072 tracked objects may remain. A second pass that holds them must still see them.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { windowGrowth } from '../benchmark/Dimensions.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CHILD = 'test/helpers/forEachAllocChild.mjs';
const CHILD_MS = 180000;
const FLAGS = ['--expose-gc', '--allow-natives-syntax', '--no-concurrent-recompilation',
    '--min-semi-space-size=64', '--max-semi-space-size=64'];
const TF_BIT = 32;
const LIMIT = 1024;
const WALKS = [2, 8];
const CALLS = [4096, 16384];
const WALK_BODIES = ['step', 'fn', 'forEach', '_eachIn', '_nextChunk', '_mi', '_lbRun'];
const RESTART_BODIES = ['step', 'fn', 'forEach', '_eachIn', '_nextChunk', '_mi', '_lb16', 'has', 'add', 'delete'];
const ALL_KINDS = ['array', 'bitmap', 'full', 'runs', 'single', 'small', 'small', 'small', 'smallRuns'];
const SHORT_KINDS = ['single', 'small', 'smallRuns'];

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
function judge(run, bodies, opsList) {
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
            const st = r[when] && Object.hasOwn(r[when], name) ? r[when][name] : undefined;
            if (!Number.isInteger(st)) problems.push('no verdict: no status ' + when + ' ' + name);
            else if ((st & TF_BIT) === 0) problems.push('no verdict: not TurboFan ' + when + ' ' + name + ' status ' + st);
        }
    }
    for (const ops of opsList) {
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

// mode, bodies, ops, paged, size, kinds, _eachIn calls of one walk (restart lane only, from a separate process)
const LANES = [
    ['keys-direct', WALK_BODIES, WALKS, false, 75597, ALL_KINDS, null],
    ['keys-paged', WALK_BODIES, WALKS, true, 75597, ALL_KINDS, null],
    ['calls-direct', WALK_BODIES, CALLS, false, 15, SHORT_KINDS, null],
    ['calls-paged', WALK_BODIES, CALLS, true, 15, SHORT_KINDS, null],
    ['restart-direct', RESTART_BODIES, CALLS, false, 8, ['small'], 9],
];

for (const [mode, bodies, ops, paged, size, kinds, restarts] of LANES) {
    test('forEach ' + mode + ': 0 B at ' + ops.join(' and ') + ' calls, every body in TurboFan', (t) => {
        if (restarts !== null) {
            // before measuring, and not in the measuring process: the walk really restarts after every key
            const count = spawnChild('restart-count');
            const why = 'status ' + count.status + '\n' + count.stdout + count.stderr;
            assert.equal(count.status, 0, why);
            assert.deepStrictEqual(lineOf(count, 'COUNT'), { calls: restarts, size }, why);
        }
        const run = spawnChild(mode);
        const j = judge(run, bodies, ops);
        const r = lineOf(run, 'REPORT');
        t.diagnostic(brief(run));
        assert.deepStrictEqual(j.problems, [], j.problems.join('\n') + '\n' + raw(run));
        assert.equal(r.paged, paged, 'layout');
        assert.equal(r.size, size, 'keys');
        assert.deepStrictEqual(r.kinds, kinds, 'container kinds');
        assert.equal(j.excess.length, 2);
    });
}

const CONTROLS = [
    ['control-calls', 'one box per call', CALLS, 65536, 262144],
    ['control-keys', 'one box per 256 keys of the FULL chunk', WALKS, 8192, 32768],
    ['control-high', 'every key >= 2^31, one box per key while fn is not inlined', WALKS, 2419104, 9676416],
];

for (const [mode, what, ops, first, second] of CONTROLS) {
    test('forEach must-fail ' + mode + ': ' + what + ' fails the same judge with the exact bytes', (t) => {
        const run = spawnChild(mode);
        const j = judge(run, WALK_BODIES, ops);
        t.diagnostic(brief(run));
        const why = j.problems.join('\n') + '\n' + raw(run);
        assert.equal(j.excess.length, 2, why);
        assert.ok(Math.abs(j.excess[0] - first) <= 16, 'want ' + first + ' got ' + j.excess[0] + '\n' + why);
        assert.ok(Math.abs(j.excess[1] - second) <= 16, 'want ' + second + ' got ' + j.excess[1] + '\n' + why);
        assert.deepStrictEqual(j.problems,
            ['excess ' + j.excess[0] + ' B at ' + ops[0] + ' ops', 'excess ' + j.excess[1] + ' B at ' + ops[1] + ' ops'], why);
    });
}

for (const body of ['_eachIn', 'forEach']) {
    test('forEach must-fail: ' + body + ' kept out of the optimizer is "no verdict", so a FAIL', (t) => {
        const run = spawnChild('never:' + body);
        const j = judge(run, WALK_BODIES, WALKS);
        t.diagnostic(j.problems.join(' | '));
        const why = j.problems.join('\n') + '\n' + raw(run);
        for (const when of ['before', 'after']) {
            assert.ok(j.problems.some((p) => p.startsWith('no verdict: not TurboFan ' + when + ' ' + body + ' status ')), why);
        }
    });
}

test('forEach judge on hand-written output: timeout, a missing line, a missing status and missing reads are FAIL', () => {
    const run = (report, more = {}) => ({
        timedOut: false, signal: null, status: 0, stderr: '',
        stdout: report === null ? '' : 'REPORT ' + JSON.stringify(report) + '\n', ...more,
    });
    assert.deepStrictEqual(judge(run(null, { timedOut: true }), ['step'], WALKS).problems, ['no verdict: timeout']);
    assert.deepStrictEqual(judge(run(null, { status: 3 }), ['step'], WALKS).problems, ['no verdict: exit 3 null']);
    assert.deepStrictEqual(judge(run(null), ['step'], WALKS).problems, ['no verdict: no REPORT line']);
    const got = judge(run({ self: [33, 1, 1], before: {}, after: { step: null }, points: [{ ops: 2, base: [[null, 0, 0, 0]] }] }),
        ['step', 'constructor'], WALKS);
    assert.deepStrictEqual(got.problems, [
        'no verdict: no status before step', 'no verdict: no status before constructor',
        'no verdict: no status after step', 'no verdict: no status after constructor',
        'no verdict: ops 2 valid windows empty 0 lane 0', 'no verdict: ops 8 valid windows empty 0 lane 0',
    ]);
    assert.deepStrictEqual(got.excess, []);
});

test('forEach retention: 1,024 cycles of construct / 70 adds / forEach, then 1,024 closures over one live set, leave nothing retained', (t) => {
    const run = spawnChild('retention');
    const why = 'status ' + run.status + '\n' + run.stdout + run.stderr;
    assert.equal(run.status, 0, why);
    const r = lineOf(run, 'RET');
    assert.notEqual(r, null, why);
    t.diagnostic(JSON.stringify(r));
    assert.equal(r.tracked, 3072, why);
    assert.equal(r.answers, 2048, why);
    assert.equal(r.liveSize, 70, why);
    assert.equal(r.size, 0, why);
    assert.equal(r.findings, 0, why);
    assert.equal(r.errors, 0, why);
    assert.equal(r.heldTracked, 3072, why);
    assert.equal(r.heldLength, 3072, why);
    assert.ok(r.heldSize >= 1, 'held control reads ' + r.heldSize);
});
