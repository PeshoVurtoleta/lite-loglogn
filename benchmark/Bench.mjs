/**
 * @zakkster/lite-loglogn -- benchmark orchestrator (plan AD-23 (4), AD-24 (6)).
 *
 *     npm run bench          # every (member x dimension) cell -> benchmark/results.json
 *     npm run bench:report   # the above, then benchmark/report.html
 *
 * Repo-only dev infra: not in the published tarball, never loaded by LogLogN.js.
 * The parent spawns ONE `--expose-gc` child per cell (clean JIT and heap state);
 * the child runs exactly one dimension and prints ONE JSON line. The parent
 * judges a child by that line: it must parse, name the cell that was asked for,
 * and pass vacuityCheck and spaceCheck again after the JSON round trip (a NaN
 * arrives as null and fails there). A failed cell makes the run exit non-zero
 * and no results.json is written.
 *
 * Flags: --seed <uint32>, --universe <U> (an integer in [2^16, Matrix.TIMED_U_MAX],
 * checked before any cell runs), --runs <K> (default 2: D1 is run K times for
 * every member, so the witness verdicts are read over K runs), --deep; child
 * mode: --cell --member <m> --dim <d>. An unknown flag is an error.
 *
 * Importing this file runs nothing and prints nothing (main guard at the end).
 * No path calls process.exit(): a child sets process.exitCode and lets its
 * output drain, with a timeout cap per child (LEDGER #67). Every timing this
 * file prints is REPORTED.
 */

import { spawnSync } from 'node:child_process';
import { writeFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { runDimension, vacuityCheck, spaceCheck } from './Dimensions.mjs';
import {
    NA, SUBJECTS, DIMENSIONS, DIMENSION_TITLES, TIMED_U_MAX, OP_CLASS, OPS, NOT_ADOPTED, cells,
} from './Matrix.mjs';
import { DEFAULT_SEED } from './Harness.mjs';
import { memorySummary } from './Memory.mjs';
import { witnessSummary } from './Witness.mjs';

const THIS_FILE = fileURLToPath(import.meta.url);
const RESULTS_PATH = fileURLToPath(new URL('./results.json', import.meta.url));

/** The cheap cell re-run after the matrix to disclose host drift. */
const SENTINEL_MEMBER = 'StratifiedBitset';
/** --universe lower bound: the anchor n (2^14) and the D4 / D6 grids need this much room. */
const UNIVERSE_MIN_CLI = 2 ** 16;
const DEFAULT_RUNS = 2;
const MAX_RUNS = 16;
const CELL_TIMEOUT_MS = 10 * 60 * 1000; // backstop per child (LEDGER #67); nominal
const VALUE_FLAGS = ['--member', '--dim', '--seed', '--universe', '--runs'];
const BOOL_FLAGS = ['--cell', '--deep'];

/** Threshold above which the drift sentinel discloses thermal / turbo noise. */
export const DRIFT_LIMIT = 0.10;

/**
 * Fractional drift between two readings of the same cheap cell: |second - first| / first.
 * Fails closed: a non-positive first reading returns 0 (no basis to claim drift).
 * @param {number} first
 * @param {number} second
 * @returns {number}
 */
export function driftFraction(first, second) {
    if (!(first > 0) || !isFinite(second)) return 0;
    return Math.abs(second - first) / first;
}

/** True iff the drift fraction exceeds the disclosure threshold. */
export function driftExceeds(first, second, limit = DRIFT_LIMIT) {
    return driftFraction(first, second) > limit;
}

/**
 * Parses a child's stdout as the JSON cell. A child that printed nothing, half a
 * line, or more than the one JSON line is a named failure.
 * @param {string} member
 * @param {string} dim
 * @param {string} stdout
 * @returns {object}
 */
export function parseCellResult(member, dim, stdout) {
    try {
        return JSON.parse((stdout || '').trim());
    } catch (e) {
        throw new Error('[bench] cell ' + member + '/' + dim + ' bad JSON: ' + e.message);
    }
}

/**
 * The honesty header of a run. Pure but for the os and Date reads. `universe`
 * and `runs` read "n/a" when the caller gives none (no --universe override: each
 * kernel ran its own grid).
 * opts is a plain object; an unknown key throws.
 * @param {{seed?:number, universe?:number, runs?:number}} [opts]
 * @returns {{seed:number, node:string, arch:string, platform:string, cpuModel:string, cpuCount:number,
 *   universe:number|'n/a', date:string, load1:number, runs:number|'n/a'}}
 */
export function headerMeta(opts) {
    const o = {};
    if (opts !== undefined) {
        const proto = opts === null || typeof opts !== 'object' || Array.isArray(opts) ? undefined : Object.getPrototypeOf(opts);
        if (proto !== Object.prototype && proto !== null) throw new TypeError('[bench] headerMeta: opts must be a plain object {seed, universe, runs}');
        for (const key of Reflect.ownKeys(opts)) {
            if (key !== 'seed' && key !== 'universe' && key !== 'runs') throw new Error('[bench] headerMeta: unknown option: ' + String(key) + '; valid keys: seed, universe, runs');
            o[key] = opts[key];
        }
    }
    const cpus = os.cpus();
    return {
        seed: o.seed === undefined ? DEFAULT_SEED : o.seed,
        node: process.version, arch: process.arch, platform: process.platform,
        cpuModel: cpus && cpus.length ? cpus[0].model : 'unknown',
        cpuCount: cpus ? cpus.length : 0,
        universe: o.universe === undefined ? NA : o.universe,
        date: new Date().toISOString(),
        load1: os.loadavg()[0],
        runs: o.runs === undefined ? NA : o.runs,
    };
}

/** A number as short text; anything else through String (the "n/a" string stays "n/a"). */
function fmt(x) {
    if (typeof x !== 'number' || !isFinite(x)) return String(x);
    if (x === 0) return '0';
    if (x >= 1000) return x.toFixed(0);
    if (x >= 1) return x.toFixed(2);
    return x.toFixed(4);
}

/** A Mann-Whitney result as "sig p=.." / "ns p=..", or the "n/a" string. */
function sigStr(mw) {
    if (mw === null || typeof mw !== 'object') return String(mw);
    return (mw.significant ? 'sig' : 'ns') + ' p=' + (mw.p < 0.001 ? '<.001' : mw.p.toFixed(3));
}

/** One table row: the member name, then right-aligned columns. */
function tableRow(member, cols, width) {
    let line = '  ' + String(member).padEnd(17);
    for (const c of cols) line += ' ' + String(c).padStart(width);
    return line;
}

/**
 * The text summary of a payload: the kit tables (D1 latency, D1 fairness audit,
 * D2 drift, D5 bundle, D6 GC), then Memory.memorySummary of the D3 cells and
 * Witness.witnessSummary of the D1 witnesses over payload.witnessRuns. A cell the
 * payload does not carry reads "n/a". Every figure is REPORTED.
 * @param {{subjects?:string[], results:object, witnessRuns?:object}} payload
 * @returns {string[]}
 */
export function summarize(payload) {
    if (payload === null || typeof payload !== 'object' || payload.results === null || typeof payload.results !== 'object') {
        throw new TypeError('[bench] summarize: payload must be an object with a results map');
    }
    const subjects = Array.isArray(payload.subjects) ? payload.subjects : SUBJECTS;
    const get = (m, d) => {
        const r = payload.results[m + '/' + d];
        return r !== null && typeof r === 'object' ? r : null;
    };
    const lines = [];
    const table = (title, head, width, dim, cols) => {
        lines.push('-- ' + title + ' ' + '-'.repeat(Math.max(3, 74 - title.length)));
        lines.push(tableRow('member', head, width));
        for (const m of subjects) {
            const r = get(m, dim);
            lines.push(r === null ? tableRow(m, [NA], width) : tableRow(m, cols(r), width));
        }
        lines.push('');
    };

    table('D1 latency (strict successor, ns/op, no GC)', ['p50', 'p90', 'p99', 'p99.9', 'p99.99', 'max', 'universe', 'bytes'],
        10, 'D1', (r) => [fmt(r.subject.p50), fmt(r.subject.p90), fmt(r.subject.p99), fmt(r.subject.p999),
            String(r.subject.p9999), fmt(r.subject.max), String(r.universe), String(r.bytes)]);
    table('D1 fairness audit (95% CI of the subject median, Mann-Whitney vs foils)',
        ['ci lo..hi', 'rciw', 'vs primary', 'vs strong'], 18, 'D1', (r) => {
            const ci = r.ci !== null && typeof r.ci === 'object' ? r.ci : null;
            return [ci ? fmt(ci.lo) + '..' + fmt(ci.hi) : String(r.ci), ci ? fmt(ci.rciw) : String(r.ci),
                sigStr(r.vsPrimary), sigStr(r.vsStrong)];
        });
    table('D2 amortized drift (last / first cumulative ns per delete+add)', ['drift', 'foil drift', 'bytes'],
        12, 'D2', (r) => [fmt(r.drift), fmt(r.baselineDrift), String(r.bytes)]);
    table('D5 bundle size (esbuild min + gzip, bytes)', ['single.gz', 'all.gz', 'ratio', 'single<all'],
        10, 'D5', (r) => [String(r.single.gzip), String(r.all.gzip), fmt(r.ratio), r.singleLessThanAll ? 'yes' : 'NO']);
    table('D6 GC pressure (over the churn n sweep)', ['zeroAlloc', 'maxMajorGC', 'pause ms/1e6op'],
        14, 'D6', (r) => [String(r.zeroAlloc), String(r.maxMajor), fmt(r.maxPauseMsPerMillion)]);

    const d3 = [];
    const witnesses = [];
    const deepNa = [];
    for (const m of subjects) {
        const mem = get(m, 'D3');
        if (mem !== null) d3.push(mem);
        const d1 = get(m, 'D1');
        const w = d1 !== null && d1.witness !== null && typeof d1.witness === 'object' ? d1.witness : null;
        if (w === null) continue;
        witnesses.push(w);
        const x = w.nSweep && w.nSweep.crossover ? w.nSweep.crossover.Scapegoat : null;
        if (w.deep === true && x && x.n === NA) deepNa.push(m);
    }
    lines.push('-- D3 memory ' + '-'.repeat(64));
    if (d3.length === 0) lines.push('  ' + NA + ' (no D3 cell in this payload)');
    else for (const l of memorySummary(d3)) lines.push(l);
    lines.push('');
    lines.push('-- D1 witness ' + '-'.repeat(63));
    if (witnesses.length === 0) lines.push('  ' + NA + ' (no D1 cell in this payload)');
    else for (const l of witnessSummary(witnesses, payload.witnessRuns)) lines.push(l);
    if (deepNa.length > 0) {
        lines.push('  | D1 witness (--deep): crossover vs Scapegoat reads n/a for ' + deepNa.join(', ') +
            ' by construction: Scapegoat is timed up to n 1e6 only and the crossover rule runs over the whole ' +
            'scheduled grid, so a foil that stops before the last grid n has no crossover there.');
    }
    lines.push('');
    return lines;
}

// ---- CLI (cold) -------------------------------------------------------------

/** An integer flag value ("123" or "0x7b") as a number, or NaN. */
function intOf(text) {
    return typeof text === 'string' && /^(0x[0-9a-f]+|[0-9]+)$/i.test(text) ? Number(text) : NaN;
}

/**
 * Reads argv (without node and the script). Returns {error} on an unknown flag,
 * a flag with no value, or a value out of range; nothing is defaulted silently
 * except --seed (Harness.DEFAULT_SEED) and --runs (2).
 */
function parseCli(argv) {
    const cli = { cell: false, deep: false, member: undefined, dim: undefined, seed: DEFAULT_SEED, universe: undefined, runs: DEFAULT_RUNS };
    const raw = {};
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (BOOL_FLAGS.includes(a)) { cli[a.slice(2)] = true; continue; }
        if (!VALUE_FLAGS.includes(a)) {
            return { error: '[bench] unknown flag: ' + a + '; valid flags: ' + VALUE_FLAGS.concat(BOOL_FLAGS).join(', ') };
        }
        if (i + 1 >= argv.length) return { error: '[bench] ' + a + ' needs a value' };
        raw[a.slice(2)] = argv[++i];
    }
    if (raw.member !== undefined) cli.member = raw.member;
    if (raw.dim !== undefined) cli.dim = raw.dim;
    if (raw.seed !== undefined) {
        cli.seed = intOf(raw.seed);
        if (!(cli.seed >= 0 && cli.seed <= 4294967295)) {
            return { error: '[bench] --seed must be an integer in [0, 2^32-1]; got ' + raw.seed };
        }
    }
    if (raw.universe !== undefined) {
        cli.universe = intOf(raw.universe);
        if (!(cli.universe >= UNIVERSE_MIN_CLI && cli.universe <= TIMED_U_MAX)) {
            return {
                error: '[bench] --universe must be an integer in [' + UNIVERSE_MIN_CLI + ', ' + TIMED_U_MAX +
                    '] (2^16 .. Matrix.TIMED_U_MAX): the anchor n 2^14 and the n grids do not fit a smaller ' +
                    'universe, and a timed lane stops at 2^30; got ' + raw.universe,
            };
        }
    }
    if (raw.runs !== undefined) {
        cli.runs = intOf(raw.runs);
        if (!(cli.runs >= 1 && cli.runs <= MAX_RUNS)) {
            return { error: '[bench] --runs must be an integer in [1, ' + MAX_RUNS + ']; got ' + raw.runs };
        }
    }
    if (!cli.cell && (raw.member !== undefined || raw.dim !== undefined)) {
        return { error: '[bench] --member and --dim need --cell: the parent always runs the whole matrix' };
    }
    if (cli.cell && (!SUBJECTS.includes(cli.member) || !DIMENSIONS.includes(cli.dim))) {
        return { error: '[bench] bad cell: member=' + String(cli.member) + ' dim=' + String(cli.dim) };
    }
    return cli;
}

/** Child mode: one dimension, ONE JSON line on stdout. A throw is exit code 1 with the reason on stderr. */
async function runCell(cli) {
    const opts = { seed: cli.seed };
    if (cli.universe !== undefined) opts.universe = cli.universe;
    if (cli.deep) opts.deep = true;
    try {
        const cell = await runDimension(cli.member, cli.dim, opts);
        process.stdout.write(JSON.stringify(cell) + '\n');
    } catch (e) {
        process.stderr.write('[bench] cell ' + cli.member + '/' + cli.dim + ' threw: ' + String(e && e.stack ? e.stack : e) + '\n');
        process.exitCode = 1;
    }
}

/** Spawns one cell and returns it only when its output proves it: exit 0, one JSON line, the right cell, both gates. */
function spawnCell(member, dim, cli) {
    const args = ['--expose-gc', THIS_FILE, '--cell', '--member', member, '--dim', dim, '--seed', String(cli.seed)];
    if (cli.universe !== undefined) args.push('--universe', String(cli.universe));
    if (cli.deep) args.push('--deep');
    const r = spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: CELL_TIMEOUT_MS });
    const at = '[bench] cell ' + member + '/' + dim;
    if (r.error) throw new Error(at + ' did not finish (' + String(r.error.code) + '): ' + r.error.message);
    if (r.status !== 0) {
        throw new Error(at + ' FAILED (exit ' + String(r.status) + (r.signal ? ', signal ' + r.signal : '') + '): ' +
            ((r.stderr || '').trim() || 'no stderr'));
    }
    const cell = parseCellResult(member, dim, r.stdout);
    if (cell === null || typeof cell !== 'object' || cell.dim !== dim || cell.member !== member) {
        throw new Error(at + ' printed another cell, or no cell');
    }
    vacuityCheck(cell);
    spaceCheck(cell);
    return cell;
}

/** Parent mode: the matrix, the D1 re-runs, the drift sentinel, the summary, results.json. */
function orchestrate(cli) {
    const meta = headerMeta({ seed: cli.seed, universe: cli.universe, runs: cli.runs });
    console.log('===========================================================================');
    console.log('@zakkster/lite-loglogn -- benchmark suite (' + DIMENSIONS.length + ' dimensions, ' + SUBJECTS.length +
        ' members vs lite-logn foils)');
    console.log('===========================================================================');
    console.log('  seed:     0x' + meta.seed.toString(16) + ' (' + meta.seed + ')');
    console.log('  node:     ' + meta.node + ' | ' + meta.arch + ' / ' + meta.platform);
    console.log('  cpu:      ' + meta.cpuModel + ' x' + meta.cpuCount + ' | load1 ' + meta.load1.toFixed(2));
    console.log('  universe: ' + (meta.universe === NA ? 'per kernel (no --universe)' : String(meta.universe)) +
        ' | runs ' + meta.runs + (cli.deep ? ' | --deep' : ''));
    console.log('  date:     ' + meta.date);
    console.log('  NOTE:     children run with --expose-gc; D4 is a PORTABLE PROXY; every timing is REPORTED.');
    console.log('');

    const results = {};
    const witnessRuns = {};
    let failures = 0;
    const run = (member, dim) => {
        process.stderr.write('  running ' + member + '/' + dim + ' (' + DIMENSION_TITLES[dim] + ') ...\n');
        try {
            return spawnCell(member, dim, cli);
        } catch (e) {
            failures++;
            process.stderr.write('  ' + e.message + '\n');
            return null;
        }
    };
    const all = cells();
    for (const c of all) {
        const cell = run(c.member, c.dim);
        if (cell !== null) results[c.member + '/' + c.dim] = cell;
    }
    for (const m of SUBJECTS) {
        const first = results[m + '/D1'];
        if (first === undefined) continue;
        witnessRuns[m] = [first.witness];
        for (let k = 1; k < cli.runs; k++) {
            const again = run(m, 'D1');
            if (again !== null) witnessRuns[m].push(again.witness);
        }
    }
    // Drift sentinel: one cheap cell again, after everything else. A large gap between its two
    // p50 readings means the host changed speed during the run: disclosed, never a failure.
    let sentinel = NA;
    const sentinelKey = SENTINEL_MEMBER + '/D1';
    if (results[sentinelKey] !== undefined) {
        const second = run(SENTINEL_MEMBER, 'D1');
        if (second !== null) {
            const firstP50 = results[sentinelKey].subject.p50;
            const secondP50 = second.subject.p50;
            sentinel = { cell: sentinelKey, firstP50, secondP50, drift: driftFraction(firstP50, secondP50), limit: DRIFT_LIMIT };
        }
    }
    if (failures > 0) {
        process.stderr.write('[bench] ' + failures + ' cell run(s) failed; no results.json written\n');
        process.exitCode = 1;
        return;
    }

    const payload = {
        meta: { ...meta, sentinel },
        subjects: SUBJECTS, dimensions: DIMENSIONS, titles: DIMENSION_TITLES,
        results, witnessRuns, opClass: OP_CLASS, ops: OPS, notAdopted: NOT_ADOPTED,
    };
    for (const line of summarize(payload)) console.log(line);
    if (sentinel !== NA && driftExceeds(sentinel.firstP50, sentinel.secondP50)) {
        console.log('[bench] WARNING: drift ' + (sentinel.drift * 100).toFixed(0) + '% on the sentinel cell (' +
            sentinelKey + ' p50 ' + fmt(sentinel.firstP50) + ' -> ' + fmt(sentinel.secondP50) +
            ' ns/op) -- results may be noisy');
    }
    writeFileSync(RESULTS_PATH, JSON.stringify(payload, null, 2));
    console.log('results written to benchmark/results.json (' + all.length + ' cells, D1 x' + cli.runs + ')');
}

/** True iff this file is the process entry point (so an import runs nothing). */
function isMainModule() {
    try {
        return typeof process.argv[1] === 'string' && realpathSync(process.argv[1]) === realpathSync(THIS_FILE);
    } catch {
        return false;
    }
}

if (isMainModule()) {
    const cli = parseCli(process.argv.slice(2));
    if (cli.error !== undefined) {
        process.stderr.write(cli.error + '\n');
        process.exitCode = 2;
    } else if (cli.cell) {
        await runCell(cli);
    } else {
        orchestrate(cli);
    }
}
