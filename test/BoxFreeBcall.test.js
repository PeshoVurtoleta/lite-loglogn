// Box-free G2: the natives B/call gate (PLAN-boxfree-g2.md, G2-A1..A13; PLAN-gatefix.md, gatefix-1226).
// One spawned child per (build x class x tier) prints PRE / ROW / LO / END lines (ROW: a key
// below _lo; LO: x === _lo); this file is the judge. It compares new_space byte counts
// between gc()'d windows at a tier it checks against a same-child calibration dummy, so host
// load cannot change a verdict.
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
const CHILD_MS = 60000; // max(60000, 5 x 200): 200 ms = worst child wall, gatefix-1226 probe 2026-12-26 (vEBTree)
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
const PRE_FIELDS = [['mapP32', BOOL], ['mapPpow', BOOL], ['mapTp', BOOL], ['p32u', REP],
    ['ppowu', REP], ['tu', REP], ['tpu', REP], ['tlo', LO], ['p32lo', LO], ['tloSmi', BOOL],
    ['p32loSmi', BOOL]];
// one table for ROW and LO lines
const ROW_FIELDS = [['e', WINDOWS], ['k', WINDOWS], ['c', WINDOWS], ['b', WINDOWS],
    ['st', /^\d+\/\d+$/], ['cal', /^\d+$/], ['v8', /^\d+\.\d+\.\d+(\.\d+)?(-node\.\d+)?$/],
    ['smi', /^32$/], ['boxb', /^16$/], ['res', /^\d+\/\d+$/]];
const END_FIELDS = [['rows', /^5$/], ['maxrss', /^\d+$/]];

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
    if (p.mapTp !== 'true') out.push('sameMap Tp false');
    if (p.p32u !== 'box') out.push('P32._u Smi');
    if (p.ppowu !== 'box') out.push('Ppow._u Smi');
    if (p.tu !== 'box') out.push('t._u Smi');
    if (p.tpu !== 'box') out.push('tp._u Smi');
    if (ctx.build === 'head') {
        if (p.tlo !== LO_HEAD.tlo) out.push('t._lo ' + p.tlo + ' want ' + LO_HEAD.tlo);
        if (p.p32lo !== LO_HEAD.p32lo) out.push('P32._lo ' + p.p32lo + ' want ' + LO_HEAD.p32lo);
        if (p.tloSmi !== 'true') out.push('t._lo not Smi');
        if (p.p32loSmi !== 'true') out.push('P32._lo not Smi');
    }
    return out;
}

// Bytes per call of one lane against EMPTY: per-lane MIN over W1..W3 (G2-A1).
function perCall(lane, emptyMin) {
    return (Math.min(lane[1], lane[2], lane[3]) - emptyMin) / WIN;
}

// The exact KEY bytes of an LO line: at x === _lo only these two successors load the boxed _u, once.
function loWant(cls, tier, m) {
    const loads = m === 'successor' && (cls === 'StratifiedBitset' || cls === 'RoaringSet');
    return loads && tier !== 'maglev' ? BOX_BYTES : 0;
}

// The problems of one ROW or LO line; `want` is its exact KEY bytes per call.
function rowProblems(label, tokens, cal, tier, want) {
    const { values: r, bad } = parseFields(tokens, 5, ROW_FIELDS);
    if (bad !== null) return [label + ' malformed ' + bad];
    if (r.res !== '512/0') return [label + ' res ' + r.res];
    const [s0, s1] = r.st.split('/').map(Number);
    if (s0 !== cal) return [label + ' NO-VERDICT s0'];
    if (s1 !== cal) return [label + ' NO-VERDICT s1'];
    const e = r.e.split(',').map(Number);
    const emptyMin = Math.min(e[1], e[2], e[3]);
    if (e.slice(1).filter((x) => x === emptyMin).length < 2) return [label + ' empty VOID'];
    const box = perCall(r.b.split(',').map(Number), emptyMin);
    if (!(Math.abs(box - BOX_BYTES) <= BOX_TOL)) return [label + ' box VOID'];
    const out = [];
    const key = perCall(r.k.split(',').map(Number), emptyMin);
    if (key !== want) out.push(label + ' min ' + key.toFixed(2) + ' want ' + want.toFixed(2));
    const ctl = perCall(r.c.split(',').map(Number), emptyMin);
    if (tier !== 'maglev' && !(Math.abs(ctl - BOX_BYTES) <= BOX_TOL)) {
        out.push(label + ' ctl ' + ctl.toFixed(2) + ' want ' + BOX_BYTES.toFixed(2));
    }
    return out;
}

function endOk(text, ctx) {
    const lines = linesOf(text, 'END', ctx);
    return lines.length === 1 && parseFields(lines[0], 4, END_FIELDS).bad === null;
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
        else out.push(...rowProblems(m, own[0], cal, ctx.tier, 0));
    }
    const los = linesOf(run.stdout, 'LO', ctx);
    for (const m of METHODS) {
        const own = los.filter((t) => t[4] === m);
        if (own.length !== 1) out.push('missing LO ' + m);
        else out.push(...rowProblems(m + '@lo', own[0], cal, ctx.tier, loWant(ctx.cls, ctx.tier, m)));
    }
    if (!endOk(run.stdout, ctx)) out.push('missing END');
    if (run.status !== 0) out.push('exit ' + run.status);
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
            status: r.status,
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

// LO lines of a build that loads the boxed _u at x === _lo (frozen, slip), interp and spark.
const LO_16 = [
    'has@lo min 16.00 want 0.00',
    'add@lo min 16.00 want 0.00',
    'delete@lo min 16.00 want 0.00',
    'successor@lo min 16.00 want 0.00',
    'predecessor@lo min 16.00 want 0.00',
];
const LO_32_SUCC = [
    'has@lo min 16.00 want 0.00',
    'add@lo min 16.00 want 0.00',
    'delete@lo min 16.00 want 0.00',
    'successor@lo min 32.00 want 16.00',
    'predecessor@lo min 16.00 want 0.00',
];
// G2-A5 form of A2: the head judge on the frozen build, interp and spark.
const FROZEN_16 = [
    'has min 16.00 want 0.00',
    'add min 16.00 want 0.00',
    'delete min 16.00 want 0.00',
    'successor min 16.00 want 0.00',
    'predecessor min 16.00 want 0.00',
    ...LO_16,
];
const FROZEN_32_SUCC = [
    'has min 16.00 want 0.00',
    'add min 16.00 want 0.00',
    'delete min 16.00 want 0.00',
    'successor min 32.00 want 0.00',
    'predecessor min 16.00 want 0.00',
    ...LO_32_SUCC,
];
const FROZEN_LOW = {
    StratifiedBitset: FROZEN_32_SUCC,
    RoaringSet: FROZEN_32_SUCC,
    XFastTrie: FROZEN_16,
    YFastTrie: FROZEN_16,
    vEBTree: FROZEN_16,
};
const SLIP = {
    StratifiedBitset: LO_32_SUCC,
    RoaringSet: LO_32_SUCC,
    XFastTrie: LO_16,
    YFastTrie: LO_16,
    vEBTree: LO_16,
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

// ---------------------------------------------------------------- 5 slip controls

// LogLogN.js with all 26 key guards `!(x < this._lo)`, the `_u` half as it ships (bcallChild.mjs): only the LO lines may see it.
for (const cls of CLASSES) {
    test('control slip ' + cls + ' interp', () => {
        const run = natives(['slip', cls, 'interp'], 'interp');
        expectProblems(run, { build: 'slip', cls, tier: 'interp', cals: {} }, SLIP[cls]);
    });
}

// ---------------------------------------------------------------- 6 real controls

// [build, class, tier, control, exact problem list]
const REAL_CONTROLS = [
    ['frozen', 'XFastTrie', 'maglev', 'mistier', [
        'has NO-VERDICT s0',
        'add NO-VERDICT s0',
        'delete NO-VERDICT s0',
        'successor NO-VERDICT s0',
        'predecessor NO-VERDICT s0',
        'has@lo NO-VERDICT s0',
        'add@lo NO-VERDICT s0',
        'delete@lo NO-VERDICT s0',
        'successor@lo NO-VERDICT s0',
        'predecessor@lo NO-VERDICT s0',
    ]],
    ['frozen', 'XFastTrie', 'interp', 'deadbox', [
        'has box VOID',
        'add box VOID',
        'delete box VOID',
        'successor box VOID',
        'predecessor box VOID',
        'has@lo box VOID',
        'add@lo box VOID',
        'delete@lo box VOID',
        'successor@lo box VOID',
        'predecessor@lo box VOID',
    ]],
    ['frozen', 'XFastTrie', 'interp', 'smipol', [
        'P32._u Smi',
        'Ppow._u Smi',
        't._u Smi',
        'tp._u Smi',
        'has ctl 0.00 want 16.00',
        'add ctl 0.00 want 16.00',
        'delete ctl 0.00 want 16.00',
        'successor ctl 0.00 want 16.00',
        'predecessor ctl 0.00 want 16.00',
        'has@lo ctl 0.00 want 16.00',
        'add@lo ctl 0.00 want 16.00',
        'delete@lo ctl 0.00 want 16.00',
        'successor@lo ctl 0.00 want 16.00',
        'predecessor@lo ctl 0.00 want 16.00',
    ]],
    ['frozen', 'XFastTrie', 'maglev', 'mapsplit', [
        'sameMap P32 false',
        'sameMap Ppow false',
        'sameMap Tp false',
    ]],
    ['head', 'StratifiedBitset', 'interp', 'smipol', [
        'P32._u Smi',
        'Ppow._u Smi',
        't._u Smi',
        'tp._u Smi',
        'P32._lo 4095 want 1073741823',
        'has ctl 0.00 want 16.00',
        'add ctl 0.00 want 16.00',
        'delete ctl 0.00 want 16.00',
        'successor ctl 0.00 want 16.00',
        'predecessor ctl 0.00 want 16.00',
        'has@lo ctl 0.00 want 16.00',
        'add@lo ctl 0.00 want 16.00',
        'delete@lo ctl 0.00 want 16.00',
        'successor@lo min 0.00 want 16.00',
        'successor@lo ctl 0.00 want 16.00',
        'predecessor@lo ctl 0.00 want 16.00',
    ]],
    ['frozen', 'XFastTrie', 'maglev', 'noend', [
        'missing END',
        'exit 3',
    ]],
];

for (const [build, cls, tier, ctl, expected] of REAL_CONTROLS) {
    test('control ' + build + ' ' + cls + ' ' + tier + ' ctl=' + ctl, () => {
        const cals = calsFor(build, cls, tier);
        const run = natives([build, cls, tier, 'ctl=' + ctl], tier);
        expectProblems(run, { build, cls, tier, cals }, expected);
    });
}

// ---------------------------------------------------------------- 24 fakes

// The literal reference cals the fakes are judged with.
const LIT = { interp: 65, spark: 16385 };

// [mode, tier, cals, exact problem list, build (default frozen), class (default XFastTrie)]
const FAKES = [
    ['hang', 'interp', LIT, ['timeout']],
    ['crash', 'interp', LIT, ['crash SIGKILL']],
    ['short', 'interp', LIT, [
        'missing PRE',
        'has malformed res',
        'add malformed e',
        'missing ROW delete',
        'successor malformed c',
        'missing LO delete',
        'missing END',
        'exit 1',
    ]],
    ['nearmiss', 'interp', LIT, [
        'missing PRE',
        'has malformed k',
        'add malformed c',
        'delete malformed e',
        'successor malformed b',
        'predecessor malformed st',
        'missing END',
    ]],
    ['emptyone', 'interp', LIT, ['has min 16.00 want 0.00', 'add box VOID']],
    ['emptytwo', 'interp', LIT, [
        'missing PRE',
        'has empty VOID',
        'delete res 256/0',
        'successor res 512/1',
        'missing ROW predecessor',
        'has@lo empty VOID',
        'add@lo empty VOID',
        'missing LO predecessor',
        'missing END',
    ]],
    ['samecal', 'spark', LIT, ['spark cal 65 = interp cal 65']],
    ['wrongcal', 'interp', LIT, ['interp cal 64 want 65']],
    ['rowbad', 'interp', LIT, [
        'has res 511/1',
        'add NO-VERDICT s1',
        'delete min 0.25 want 0.00',
        'successor min -0.25 want 0.00',
        'predecessor ctl 16.75 want 16.00',
        'has@lo min 0.25 want 0.00',
        'predecessor@lo min -0.25 want 0.00',
        'missing END',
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
        'has@lo malformed smi',
        'add@lo malformed boxb',
        'missing END',
    ]],
    ['exit3', 'interp', LIT, ['exit 3']],
    ['noend', 'interp', LIT, ['missing END']],
    ['silent', 'interp', LIT, [
        'missing PRE',
        'missing ROW has',
        'missing ROW add',
        'missing ROW delete',
        'missing ROW successor',
        'missing ROW predecessor',
        'missing LO has',
        'missing LO add',
        'missing LO delete',
        'missing LO successor',
        'missing LO predecessor',
        'missing END',
        'exit 1',
    ]],
    ['nocal', 'interp', LIT, ['missing interp cal']],
    ['headpre', 'interp', LIT, [
        't._lo 1048574 want 1048575',
        'P32._lo 1073741822 want 1073741823',
        't._lo not Smi',
        'P32._lo not Smi',
    ], 'head'],
    ['lolow', 'interp', LIT, ['successor@lo min 0.00 want 16.00'], 'frozen', 'StratifiedBitset'],
    ['lohigh', 'spark', LIT, [
        'has ctl 0.00 want 16.00',
        'add@lo ctl 0.00 want 16.00',
        'successor@lo min 16.25 want 16.00',
    ], 'frozen', 'RoaringSet'],
];

for (const [mode, tier, cals, expected, build = 'frozen', cls = 'XFastTrie'] of FAKES) {
    test('fake ' + mode, () => {
        const run = spawnChild([FAKE, mode, build, cls, tier], mode === 'hang' ? HANG_MS : CHILD_MS);
        expectProblems(run, { build, cls, tier, cals }, expected);
    });
}
