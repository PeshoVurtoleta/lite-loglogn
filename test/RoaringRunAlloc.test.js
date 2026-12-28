// RoaringSet#runOptimize(): exact new_space bytes of one call in the interpreter (PLAN-audit-fix.md unit 1).
//
// Proves: on a 32-bit-Smi V8, one interpreted call on a set with one bitmap chunk allocates exactly
// 16 x (B31 + S31) bytes on three word patterns: by the source, the run-count loop's boxes, so none is left for the
// bitmap -> runs edge walk. Two in-memory builds, each without one of the walk's two box guards (signed slab view,
// e === -2^31 branch), must read their own exact excess.
// Does not prove: a 0 B call (the count loop still boxes); which loop a box is in (one moved between the loops reads
// the same); any other tier, container kind or chunk count; the bitmap -> array path; a paged table; a
// 31-bit-Smi engine (Chrome, Electron). Any other engine, tier or status numbering is RED, never a pass or a skip.
// Not read, only inferred from the flags and the dummy: the tier of the module-private popcnt32.
//
// Derivation, by hand (Smi = int32, one HeapNumber = 16 B); per bitmap word:
//   B31 = words with bit 31 set: the count loop's Uint32Array load is >= 2^31, one box.
//   S31 = words where a run starts at bit 31: popcnt32 gets x with bit 31 set and bit 30 clear, so x < -2^31 + 2^30,
//         and subtracts >= 2^30: a value below -2^31, one box.
//   E31 = words where bit 31 != bit 30 (a run starts at 31 or ends at 30): the last edge of the word is e = -2^31.
//   head     = 16 x (B31 + S31)
//   noview   = head + 16 x B31   (the walk loads each word unsigned, before its `v === open` skip)
//   nobranch = head + 16 x E31   (-e = 2^31)
//
//   shape | words, the rest 0                                   | B31 S31 E31 | head  noview nobranch
//   TOP30 | w 0..139 = 0x7FFFFFFF                               |   0   0 140 |    0       0     2240
//   ONES  | w 0..199 = 0xFFFFFFFF                               | 200   0   0 | 3200    6400     3200
//   CROSS | j 0..149: w 2j = 0x8000000F, w 2j+1 = 0x7FFFFFFF    | 150 150 300 | 4800    7200     9600
//
// Every expected value is a literal of the plan, never of a run. If V8 moves the status bits, re-derive 67.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CHILD = 'test/helpers/runAllocChild.mjs';
const FAKE = 'test/fakes/runalloc-fake.mjs';
const CHILD_MS = 60000; // max(60000, 5 x 385): 385 ms = worst head child wall of 10, 2026-12-28
const HANG_MS = 2000;

const TIER = ['--no-sparkplug', '--no-maglev', '--no-opt'];
const CAL = '67'; // 1 is a function + 2 optimizer off (isolate-wide) + 64 interpreted
const BOX_64 = 1024; // 64 HeapNumbers of 16 B
// [shape, bytes per call on head, res of every window: kind before > after : runs : size : wrong keys]
const SHAPES = [
    ['TOP30', 0, '3>4:140:4340:0'],
    ['ONES', 3200, '3>5:1:6400:0'],
    ['CROSS', 4800, '3>4:300:5400:0'],
];

// ---------------------------------------------------------------- parse

const WINDOWS = /^-?\d+,-?\d+,-?\d+,-?\d+$/;
const PRE_FIELDS = [['v8', /^\d+\.\d+\.\d+(\.\d+)?(-node\.\d+)?$/], ['smi', /^(31|32)$/], ['cal0', /^\d+$/],
    ['cal1', /^\d+$/]];
const ROW_FIELDS = [['e', WINDOWS], ['b', WINDOWS], ['k', WINDOWS], ['st', /^\d+\/\d+\/\d+$/],
    ['res', /^\d>\d:\d+:\d+:\d+(,\d>\d:\d+:\d+:\d+){3}$/]];
const END_FIELDS = [['rows', /^3$/]];

// The token lists of the lines that start with the tokens of `head`.
function linesOf(text, ...head) {
    return text.split('\n').map((l) => l.split(' ')).filter((t) => head.every((h, i) => t[i] === h));
}

// { values, bad }: fields are `name value` pairs from token `at`; bad is the first bad name.
function parseFields(tokens, at, fields) {
    const values = {};
    for (let i = 0; i < fields.length; i++) {
        const [name, re] = fields[i];
        const v = tokens[at + 2 * i + 1];
        if (tokens[at + 2 * i] !== name || v === undefined || !re.test(v)) return { values, bad: name };
        values[name] = v;
    }
    if (tokens.length !== at + 2 * fields.length) return { values, bad: fields[fields.length - 1][0] };
    return { values, bad: null };
}

// ---------------------------------------------------------------- judge

// The first problem of one shape, or null.
function shapeProblem(text, build, [shape, want, res]) {
    const rows = linesOf(text, 'ROW', build, shape);
    if (rows.length !== 1) return 'missing ROW ' + shape;
    const { values: r, bad } = parseFields(rows[0], 3, ROW_FIELDS);
    if (bad !== null) return shape + ' malformed ' + bad;
    if (r.st !== [CAL, CAL, CAL].join('/')) return shape + ' NO-VERDICT st';
    const [e, b, k] = [r.e, r.b, r.k].map((s) => s.split(',').slice(1).map(Number)); // W0 is never judged
    const empty = Math.min(...e);
    if (e.filter((x) => x === empty).length < 2) return shape + ' empty VOID';
    const box = Math.min(...b) - empty;
    if (box !== BOX_64) return shape + ' box ' + box + ' want ' + BOX_64;
    const wrong = r.res.split(',').find((x) => x !== res);
    if (wrong !== undefined) return shape + ' res ' + wrong + ' want ' + res;
    const bytes = Math.min(...k) - empty;
    if (bytes !== want) return shape + ' bytes ' + bytes + ' want ' + want;
    return null;
}

// The problem list of one child run, always against the head bytes.
function judge(run, build) {
    if (run.timedOut) return ['timeout'];
    if (run.signal !== null) return ['crash ' + run.signal];
    const pre = linesOf(run.stdout, 'PRE', build);
    if (pre.length !== 1) return ['missing PRE'];
    const { values: p, bad } = parseFields(pre[0], 2, PRE_FIELDS);
    if (bad !== null) return ['missing PRE'];
    if (p.smi !== '32') return ['smi ' + p.smi + ' want 32'];
    if (p.cal0 !== CAL) return ['cal0 ' + p.cal0 + ' want ' + CAL];
    if (p.cal1 !== CAL) return ['cal1 ' + p.cal1 + ' want ' + CAL];
    const out = SHAPES.map((s) => shapeProblem(run.stdout, build, s)).filter((x) => x !== null);
    const end = linesOf(run.stdout, 'END', build);
    if (end.length !== 1 || parseFields(end[0], 2, END_FIELDS).bad !== null) out.push('missing END');
    if (run.status !== 0) out.push('exit ' + run.status);
    return out;
}

// ---------------------------------------------------------------- children

// One `node <args>` child, stdio to files in a fresh temp dir that is always removed.
function spawnChild(args, ms) {
    const dir = mkdtempSync(join(tmpdir(), 'runalloc-'));
    try {
        const outPath = join(dir, 'out');
        const errPath = join(dir, 'err');
        const outFd = openSync(outPath, 'w');
        const errFd = openSync(errPath, 'w');
        const env = { ...process.env };
        delete env.NODE_OPTIONS; // the child takes no V8 flag but the ones passed here
        delete env.NODE_V8_COVERAGE; // nor a coverage mode, which may change the status
        let r;
        try {
            r = spawnSync(process.execPath, args, {
                cwd: ROOT, env, stdio: ['ignore', outFd, errFd], timeout: ms, killSignal: 'SIGKILL',
            });
        } finally {
            closeSync(outFd);
            closeSync(errFd);
        }
        return {
            timedOut: r.error !== undefined && r.error.code === 'ETIMEDOUT',
            signal: r.signal,
            status: r.status,
            stdout: readFileSync(outPath, 'utf8'),
            stderr: readFileSync(errPath, 'utf8'),
        };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

function expectProblems(run, build, expected) {
    const got = judge(run, build);
    assert.deepStrictEqual(got, expected,
        'problems ' + JSON.stringify(got) + ' want ' + JSON.stringify(expected) +
        '\nstdout: ' + run.stdout.slice(-2000) + (run.stderr ? '\nstderr: ' + run.stderr.slice(-2000) : ''));
}

// ---------------------------------------------------------------- 5 real runs

// [test name, child argv, tier flags, exact problem list]
const REAL = [
    ['head', ['head'], TIER, []],
    ['must-fail noview', ['noview'], TIER, ['ONES bytes 6400 want 3200', 'CROSS bytes 7200 want 4800']],
    ['must-fail nobranch', ['nobranch'], TIER, ['TOP30 bytes 2240 want 0', 'CROSS bytes 9600 want 4800']],
    ['control optimizer on', ['head'], ['--no-sparkplug'], ['cal0 65 want 67']],
    ['control ctl=noend', ['head', 'ctl=noend'], TIER, ['missing END', 'exit 3']],
];

for (const [name, argv, tier, expected] of REAL) {
    test(name, () => {
        const run = spawnChild(['--expose-gc', '--allow-natives-syntax', ...tier, CHILD, ...argv], CHILD_MS);
        expectProblems(run, argv[0], expected);
    });
}

// ---------------------------------------------------------------- 10 fakes

const FAKES = [
    ['hang', ['timeout']],
    ['crash', ['crash SIGKILL']],
    ['nopre', ['missing PRE']],
    ['pre2', ['missing PRE']],
    ['smi31', ['smi 31 want 32']],
    ['calhot', ['cal1 16387 want 67']],
    ['dup', ['missing ROW TOP30', 'missing ROW ONES', 'CROSS malformed k', 'missing END']],
    ['rows1', ['TOP30 NO-VERDICT st', 'ONES empty VOID', 'CROSS box 768 want 1024']],
    ['rows2', [
        'TOP30 res 3>3:140:4340:0 want 3>4:140:4340:0',
        'ONES res 3>5:1:6400:1 want 3>5:1:6400:0',
        'CROSS bytes 4816 want 4800',
        'missing END',
    ]],
    ['rows3', ['TOP30 bytes -16 want 0', 'CROSS NO-VERDICT st', 'exit 3']],
];

for (const [mode, expected] of FAKES) {
    test('fake ' + mode, () => {
        expectProblems(spawnChild([FAKE, mode], mode === 'hang' ? HANG_MS : CHILD_MS), 'head', expected);
    });
}
