// Box-free G2: the natives B/call gate (PLAN-boxfree-g2.md, G2-A1..A12).
// One spawned child per (build x class x tier) prints PRE / ROW / END lines; this file
// is the judge. It compares new_space byte counts between gc()'d windows at a tier it
// checks against a same-child calibration dummy, so host load cannot change a verdict.
// Every expected list below is a literal from the plan's ASSERTIONS, never from a run.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CHILD = 'test/helpers/bcallChild.mjs';
const FAKE = 'test/fakes/bcall-fake.mjs';
const CHILD_MS = 60000; // max(60000, 5 x 147): 147 ms = worst child wall, G2 census 2026-12-25 (YFastTrie)
const HANG_MS = 2000;

const BUILDS = ['head', 'frozen'];
const CLASSES = ['StratifiedBitset', 'RoaringSet', 'XFastTrie', 'YFastTrie', 'vEBTree'];
const TIERS = ['interp', 'spark', 'maglev'];
const METHODS = ['has', 'add', 'delete', 'successor', 'predecessor'];

const WIN = 64;
const BOX_BYTES = 16; // one HeapNumber, 32-bit Smi, no pointer compression
const BOX_TOL = 0.5;
const KNOWN_V8 = '14.6.';
const KNOWN_CAL = { interp: 65, spark: 16385, maglev: 25 };
const LO_HEAD = { tlo: '1048575', p32lo: '1073741823' };

// ---------------------------------------------------------------- parse

const BOOL = /^(true|false)$/;
const REP = /^(smi|box)$/;
const LO = /^(undefined|-?\d+)$/;
const WINDOWS = /^-?\d+,-?\d+,-?\d+,-?\d+$/;
const PRE_FIELDS = [['mapP32', BOOL], ['mapPpow', BOOL], ['p32u', REP], ['ppowu', REP],
    ['tu', REP], ['tlo', LO], ['p32lo', LO], ['tloSmi', BOOL], ['p32loSmi', BOOL]];
const ROW_FIELDS = [['e', WINDOWS], ['k', WINDOWS], ['c', WINDOWS], ['b', WINDOWS],
    ['st', /^\d+\/\d+$/], ['cal', /^\d+$/], ['v8', /^\d+\.\d+\.\d+(\.\d+)?(-node\.\d+)?$/],
    ['smi', /^(31|32)$/], ['boxb', /^(12|16)$/], ['res', /^\d+\/\d+$/]];

// The token lists of the lines that start `<tag> <build> <cls> <tier> `.
function linesOf(text, tag, ctx) {
    const out = [];
    for (const l of text.split('\n')) {
        const t = l.split(' ');
        if (t[0] === tag && t[1] === ctx.build && t[2] === ctx.cls && t[3] === ctx.tier) out.push(t);
    }
    return out;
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

// The first valid value of one ROW field, read by position even off a malformed line.
function fieldOfAnyRow(rows, name) {
    const i = ROW_FIELDS.findIndex((f) => f[0] === name);
    for (const t of rows) {
        const v = t[5 + 2 * i + 1];
        if (t[5 + 2 * i] === name && v !== undefined && ROW_FIELDS[i][1].test(v)) return v;
    }
    return undefined;
}

// ---------------------------------------------------------------- judge

function calProblem(tier, cal, v8, cals) {
    if (cal === undefined) return 'missing ' + tier + ' cal';
    if (tier !== 'interp' && cals.interp === undefined) return 'missing interp cal';
    if (tier === 'maglev' && cals.spark === undefined) return 'missing spark cal';
    if (tier !== 'interp' && cal === cals.interp) {
        return tier + ' cal ' + cal + ' = interp cal ' + cals.interp;
    }
    if (tier === 'maglev' && cal === cals.spark) {
        return tier + ' cal ' + cal + ' = spark cal ' + cals.spark;
    }
    if (v8 !== undefined && v8.startsWith(KNOWN_V8) && cal !== KNOWN_CAL[tier]) {
        return tier + ' cal ' + cal + ' want ' + KNOWN_CAL[tier];
    }
    return null;
}

function preProblems(text, ctx) {
    const lines = linesOf(text, 'PRE', ctx);
    if (lines.length !== 1) return ['missing PRE'];
    const { values: p, bad } = parseFields(lines[0], 4, PRE_FIELDS);
    if (bad !== null) return ['missing PRE'];
    const out = [];
    if (p.mapP32 !== 'true') out.push('sameMap P32 false');
    if (p.mapPpow !== 'true') out.push('sameMap Ppow false');
    if (p.p32u === 'smi') out.push('P32._u Smi');
    if (p.ppowu === 'smi') out.push('Ppow._u Smi');
    if (p.tu === 'smi') out.push('t._u Smi');
    if (ctx.build === 'head') {
        if (p.tlo !== LO_HEAD.tlo) out.push('t._lo ' + p.tlo + ' want ' + LO_HEAD.tlo);
        if (p.p32lo !== LO_HEAD.p32lo) out.push('P32._lo ' + p.p32lo + ' want ' + LO_HEAD.p32lo);
    }
    return out;
}

// Bytes per call of one lane against EMPTY: per-lane MIN over W1..W3 (G2-A1).
function perCall(lane, emptyMin) {
    return (Math.min(lane[1], lane[2], lane[3]) - emptyMin) / WIN;
}

function rowProblems(m, tokens, cal, tier) {
    const { values: r, bad } = parseFields(tokens, 5, ROW_FIELDS);
    if (bad !== null) return [m + ' malformed ' + bad];
    if (r.res !== '512/0') return [m + ' res ' + r.res];
    const [s0, s1] = r.st.split('/').map(Number);
    if (s0 !== cal) return [m + ' NO-VERDICT s0'];
    if (s1 !== cal) return [m + ' NO-VERDICT s1'];
    const e = r.e.split(',').map(Number);
    const emptyMin = Math.min(e[1], e[2], e[3]);
    if (e.slice(1).filter((x) => x === emptyMin).length < 2) return [m + ' empty VOID'];
    const box = perCall(r.b.split(',').map(Number), emptyMin);
    if (Math.abs(box - BOX_BYTES) > BOX_TOL) return [m + ' box VOID'];
    const out = [];
    const key = perCall(r.k.split(',').map(Number), emptyMin);
    if (key !== 0) out.push(m + ' min ' + key.toFixed(2) + ' want 0.00');
    const ctl = perCall(r.c.split(',').map(Number), emptyMin);
    if (tier !== 'maglev' && Math.abs(ctl - BOX_BYTES) > BOX_TOL) {
        out.push(m + ' ctl ' + ctl.toFixed(2) + ' want ' + BOX_BYTES.toFixed(2));
    }
    return out;
}

// The problem list of one child run. ctx: { build, cls, tier, cals: { interp, spark } }.
function judge(run, ctx) {
    if (run.timedOut) return ['timeout'];
    if (run.signal !== null) return ['crash ' + run.signal];
    const rows = linesOf(run.stdout, 'ROW', ctx);
    const calText = fieldOfAnyRow(rows, 'cal');
    const cal = calText === undefined ? undefined : Number(calText);
    // A child with no ROW line at all has no cal to judge: its missing lines are the problems.
    const calBad = rows.length === 0 ? null
        : calProblem(ctx.tier, cal, fieldOfAnyRow(rows, 'v8'), ctx.cals);
    if (calBad !== null) return [calBad];
    const out = preProblems(run.stdout, ctx);
    for (const m of METHODS) {
        const own = rows.filter((t) => t[4] === m);
        if (own.length !== 1) out.push('missing ROW ' + m);
        else out.push(...rowProblems(m, own[0], cal, ctx.tier));
    }
    return out;
}

// ---------------------------------------------------------------- children

// One `node <args>` child, stdio to files in a fresh temp dir that is always removed.
function spawnChild(args, ms) {
    const dir = mkdtempSync(join(tmpdir(), 'bcall-'));
    try {
        const outPath = join(dir, 'out');
        const errPath = join(dir, 'err');
        const outFd = openSync(outPath, 'w');
        const errFd = openSync(errPath, 'w');
        const env = { ...process.env };
        delete env.NODE_OPTIONS; // the child takes no V8 flag but the ones passed here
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
            stdout: readFileSync(outPath, 'utf8'),
            stderr: readFileSync(errPath, 'utf8'),
        };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

function natives(argv, tier) {
    const flags = ['--expose-gc', '--allow-natives-syntax'];
    if (tier === 'interp') flags.push('--no-sparkplug');
    return spawnChild([...flags, CHILD, ...argv], CHILD_MS);
}

// Real runs are memoized: a tier's cal check needs the same build x class at lower tiers.
const memo = new Map();
function realRun(build, cls, tier) {
    const key = build + ' ' + cls + ' ' + tier;
    if (!memo.has(key)) memo.set(key, natives([build, cls, tier], tier));
    return memo.get(key);
}

function calOf(build, cls, tier) {
    const run = realRun(build, cls, tier);
    const v = fieldOfAnyRow(linesOf(run.stdout, 'ROW', { build, cls, tier }), 'cal');
    return v === undefined ? undefined : Number(v);
}

function calsFor(build, cls, tier) {
    const cals = {};
    if (tier !== 'interp') cals.interp = calOf(build, cls, 'interp');
    if (tier === 'maglev') cals.spark = calOf(build, cls, 'spark');
    return cals;
}

function expectProblems(run, ctx, expected) {
    const got = judge(run, ctx);
    assert.deepStrictEqual(got, expected,
        'problems ' + JSON.stringify(got) + ' want ' + JSON.stringify(expected) +
        (run.stderr ? '\nstderr: ' + run.stderr.slice(-2000) : ''));
}

// ---------------------------------------------------------------- expected (literals)

// G2-A5 form of A2: the head judge on the frozen build, interp and spark.
const FROZEN_16 = [
    'has min 16.00 want 0.00',
    'add min 16.00 want 0.00',
    'delete min 16.00 want 0.00',
    'successor min 16.00 want 0.00',
    'predecessor min 16.00 want 0.00',
];
const FROZEN_32_SUCC = [
    'has min 16.00 want 0.00',
    'add min 16.00 want 0.00',
    'delete min 16.00 want 0.00',
    'successor min 32.00 want 0.00',
    'predecessor min 16.00 want 0.00',
];
const FROZEN_LOW = {
    StratifiedBitset: FROZEN_32_SUCC,
    RoaringSet: FROZEN_32_SUCC,
    XFastTrie: FROZEN_16,
    YFastTrie: FROZEN_16,
    vEBTree: FROZEN_16,
};

// ---------------------------------------------------------------- 15 head + 15 frozen

for (const build of BUILDS) {
    for (const cls of CLASSES) {
        for (const tier of TIERS) {
            const expected = build === 'frozen' && tier !== 'maglev' ? FROZEN_LOW[cls] : [];
            test(build + ' ' + cls + ' ' + tier, () => {
                const cals = calsFor(build, cls, tier);
                expectProblems(realRun(build, cls, tier), { build, cls, tier, cals }, expected);
            });
        }
    }
}

// ---------------------------------------------------------------- 4 real controls

const REAL_CONTROLS = [
    ['maglev', 'mistier', [
        'has NO-VERDICT s0',
        'add NO-VERDICT s0',
        'delete NO-VERDICT s0',
        'successor NO-VERDICT s0',
        'predecessor NO-VERDICT s0',
    ]],
    ['interp', 'deadbox', [
        'has box VOID',
        'add box VOID',
        'delete box VOID',
        'successor box VOID',
        'predecessor box VOID',
    ]],
    ['interp', 'smipol', [
        'P32._u Smi',
        'Ppow._u Smi',
        't._u Smi',
        'has ctl 0.00 want 16.00',
        'add ctl 0.00 want 16.00',
        'delete ctl 0.00 want 16.00',
        'successor ctl 0.00 want 16.00',
        'predecessor ctl 0.00 want 16.00',
    ]],
    ['maglev', 'mapsplit', [
        'sameMap P32 false',
        'sameMap Ppow false',
    ]],
];

for (const [tier, ctl, expected] of REAL_CONTROLS) {
    test('control frozen XFastTrie ' + tier + ' ctl=' + ctl, () => {
        const build = 'frozen';
        const cls = 'XFastTrie';
        const cals = calsFor(build, cls, tier);
        const run = natives([build, cls, tier, 'ctl=' + ctl], tier);
        expectProblems(run, { build, cls, tier, cals }, expected);
    });
}

// ---------------------------------------------------------------- 17 fakes

// The literal reference cals the fakes are judged with.
const LIT = { interp: 65, spark: 16385 };

// [mode, tier, cals, exact problem list]
const FAKES = [
    ['hang', 'interp', LIT, ['timeout']],
    ['crash', 'interp', LIT, ['crash SIGKILL']],
    ['short', 'interp', LIT, [
        'missing PRE',
        'has malformed res',
        'add malformed e',
        'missing ROW delete',
        'successor malformed c',
    ]],
    ['nearmiss', 'interp', LIT, [
        'missing PRE',
        'has malformed k',
        'add malformed c',
        'delete malformed e',
        'successor malformed b',
        'predecessor malformed st',
    ]],
    ['emptyone', 'interp', LIT, ['has min 16.00 want 0.00', 'add box VOID']],
    ['emptytwo', 'interp', LIT, [
        'missing PRE',
        'has empty VOID',
        'delete res 256/0',
        'successor res 512/1',
        'missing ROW predecessor',
    ]],
    ['samecal', 'spark', LIT, ['spark cal 65 = interp cal 65']],
    ['wrongcal', 'interp', LIT, ['interp cal 64 want 65']],
    ['rowbad', 'interp', LIT, [
        'has res 511/1',
        'add NO-VERDICT s1',
        'delete min 0.25 want 0.00',
        'successor min -0.25 want 0.00',
        'predecessor ctl 16.75 want 16.00',
    ]],
    ['samecalMI', 'maglev', LIT, ['maglev cal 65 = interp cal 65']],
    ['samecalMS', 'maglev', LIT, ['maglev cal 16385 = spark cal 16385']],
    ['nocalI', 'spark', { spark: 16385 }, ['missing interp cal']],
    ['nocalS', 'maglev', { interp: 65 }, ['missing spark cal']],
    ['nocalMI', 'maglev', { spark: 16385 }, ['missing interp cal']],
    ['wrongcalS', 'spark', LIT, ['spark cal 64 want 16385']],
    ['wrongcalM', 'maglev', LIT, ['maglev cal 41 want 25']],
    ['badpre', 'interp', LIT, [
        'missing PRE',
        'has malformed cal',
        'add malformed v8',
        'delete malformed smi',
        'successor malformed boxb',
        'predecessor malformed res',
    ]],
];

for (const [mode, tier, cals, expected] of FAKES) {
    test('fake ' + mode, () => {
        const build = 'frozen';
        const cls = 'XFastTrie';
        const run = spawnChild([FAKE, mode, build, cls, tier], mode === 'hang' ? HANG_MS : CHILD_MS);
        expectProblems(run, { build, cls, tier, cals }, expected);
    });
}
