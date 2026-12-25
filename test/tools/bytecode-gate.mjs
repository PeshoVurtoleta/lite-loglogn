// bytecode-gate.mjs -- `npm run gates:bytecode`: the V8 bytecode LENGTHS of the hot methods of RoaringSet, vEBTree,
// XFastTrie and YFastTrie, gated by @zakkster/lite-utils' bytecode-budget (gate mode) against EXPECTED below.
// A second oracle beside test/*Bytecode.test.js (same workloads, an independent parser: the bin's).
//
//   node test/tools/bytecode-gate.mjs [--lib FILE] [--member roar|veb|xft|yft] [--node-version vX.Y.Z]
//   --lib FILE           gate this LogLogN.js instead of R/LogLogN.js (e.g. a frozen build: a must-fail control)
//   --member NAME        gate one member only (a narrowed run: the full gate is the no-argument run)
//   --node-version V     passed to the bin; anything but v26.8.2 ends NO-VERDICT (the pins are v26.8.2's)
//   Each option at most once; each can only make the run fail, never pass what the default run fails.
//
// Per member: test/tools/inl-stage.mjs COPIES test/tools/bc-<member>.mjs and the LIB into a fresh mkdtemp
// (lln-bcg-*, removed on every exit path) behind a run.mjs that sets $LLN_LIB, then
//   bytecode-budget --node <process.execPath> --max fn=N,.. --node-version v26.8.2 --out DIR run.mjs
// The bin counts EVERY function of a gated name (a multiset), hence one driver per member.
// Parsed per fn (bytecode-budget.sh 1.4.2 gate-mode lines, :1569 and :1574 in the per-fn loop :1561-1576):
//   "  <fn>: <count> match(es): <l1,l2,..>"   and   "  <fn>: <WITHIN|OVER|NO-VERDICT> -- <why>"
// A member FAILS (exit 1) on: VERDICT OVER; a count other than EXPECTED (default 1: a stray same-name compile is a
// FAIL, never a raised count); a pinned length != its pin (EQUALITY, roar + veb); an expected fn with no line;
// an fn line EXPECTED does not name; a per-fn word other than WITHIN.
// Exit: 0 every member PASS; 1 a member FAIL; 2 NO-VERDICT (the bin's, a timeout, an interrupt, a refused option,
// a node that is not v26.8.2: the pins are v26.8.2's; a narrowed --member / --lib run that would pass: the gate
// PASS is the no-option run only; never a pass); 3 the bin absent / not executable / its
// realpath outside node_modules/@zakkster/lite-utils, or its stdout without exactly one VERDICT line matching its
// exit. Over members: 3 > 2 > 1 > 0 (as the bin: NO-VERDICT outranks a FAIL). -h / --help: this text, exit 2.
// Tier: DETERMINISTIC (one node binary, one driver; the bin's null control makes any run-to-run change
// NO-VERDICT). No quiet lock needed. Test tooling only: not shipped.
// Exports EXPECTED, PIN_NODE, resolveBin, fnsOf, judgeMember(stdout, rc, expected); main-guarded.
import { spawn, spawnSync } from 'node:child_process';
import {
    accessSync, constants, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync, writeSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const STAGE = join(HERE, 'inl-stage.mjs');
const MEMBER_MS = 300000;

export const PIN_NODE = 'v26.8.2';

// Cited to the test files, never cut from a bin run (LEDGER law 2). roar / veb: exact pins (max = pin, then
// EQUALITY); xft / yft: their NAMES at max BUDGET. counts: fns that compile more than once under the member's own
// workload (default 1).
export const EXPECTED = deepFreeze({
    roar: {   // test/RoaringBytecode.test.js:110-116 PINS['14.6'] (node v26.8.2, V8 14.6.202.34-node.28; B-A10 re-cut;
              // _mi / _lbRun added by audit 2026-12-07 T5: the non-search bodies RoaringSet#has calls;
              // has / add / delete / successor / predecessor re-cut 2026-12-11, box-free guard, PLAN-boxfree-guard TASK 3)
        driver: 'bc-roar.mjs',
        pins: {
            has: 455, add: 942, delete: 1002, successor: 597, predecessor: 704, min: 56, max: 56,
            _bmpNextGEQ: 363, _bmpPrevLEQ: 332, _lb16: 91, _lbArr: 150,
            _mi: 47, _lbRun: 79,
        },
        counts: {},
    },
    veb: {    // test/VebBytecode.test.js:59-61 PINS['14.6'] (has / add / delete / successor / predecessor re-cut 2026-12-11, TASK 3)
        driver: 'bc-veb.mjs',
        pins: { has: 228, add: 460, delete: 1295, successor: 860, predecessor: 848, min: 114, max: 133 },
        counts: {},
    },
    xft: {    // test/XftBytecode.test.js:42 BUDGET, :46-47 NAMES (exactly one header per name)
        driver: 'bc-xft.mjs',
        names: ['has', 'add', 'delete', 'successor', 'predecessor', 'min', 'max', '_slot', '_put', '_near', 'fmix32'],
        budget: 460,
        counts: {},
    },
    yft: {    // test/YftBytecode.test.js:47 BUDGET, :51 NAMES, :53 INNER (one Y header + the inner XFastTrie's)
        driver: 'bc-yft.mjs',
        names: ['has', 'add', 'delete', 'successor', 'predecessor', 'min', 'max', '_loc', '_lb'],
        budget: 460,
        counts: { add: 2, delete: 2 },
    },
});

function deepFreeze(o) {
    for (const v of Object.values(o)) if (v !== null && typeof v === 'object') deepFreeze(v);
    return Object.freeze(o);
}

/** [{ fn, max, count, pin }] of one EXPECTED member (pin null when the member is budget-gated only). */
export function fnsOf(exp) {
    const out = [];
    const counts = exp.counts || {};
    if (exp.pins) {
        for (const fn of Object.keys(exp.pins)) {
            out.push({ fn, max: exp.pins[fn], count: Object.hasOwn(counts, fn) ? counts[fn] : 1, pin: exp.pins[fn] });
        }
    } else {
        for (const fn of exp.names) {
            out.push({ fn, max: exp.budget, count: Object.hasOwn(counts, fn) ? counts[fn] : 1, pin: null });
        }
    }
    return out;
}

/**
 * The bin at ROOT/node_modules/.bin/NAME: present, executable, its realpath inside
 * ROOT/node_modules/@zakkster/lite-utils/. Returns { bin, real, why }: bin '' and a reason when refused.
 */
export function resolveBin(root = ROOT, name = 'bytecode-budget') {
    const link = join(root, 'node_modules', '.bin', name);
    const pkgDir = join(root, 'node_modules', '@zakkster', 'lite-utils') + sep;
    let real = '';
    try {
        accessSync(link, constants.X_OK);
        real = realpathSync(link);
    } catch (e) {
        return { bin: '', real: '', why: 'bin ' + link + ' is absent or not executable (npm i -D @zakkster/lite-utils): ' + e.code };
    }
    let pkgReal = '';
    try { pkgReal = realpathSync(pkgDir) + sep; } catch { pkgReal = ''; }
    if (pkgReal === '' || pkgReal === sep || !real.startsWith(pkgReal)) {
        return { bin: '', real, why: 'bin ' + link + ' resolves to ' + real + ', not inside ' + pkgDir };
    }
    return { bin: link, real, why: '' };
}

const WORD_RC = { WITHIN: 0, OVER: 1, 'NO-VERDICT': 2 };
const FN = '[A-Za-z_$][A-Za-z0-9_$]*';
const MATCH_RE = new RegExp('^  (' + FN + '): (\\d+) match\\(es\\): (-|\\d+(?:,\\d+)*)$');
const WORD_RE = new RegExp('^  (' + FN + '): (WITHIN|OVER|REPORTED|NO-VERDICT) -- (.*)$');

/**
 * Judge one member's bytecode-budget gate run. Returns { code, verdict, lengths, problems }:
 * code 0 PASS, 1 FAIL, 2 NO-VERDICT, 3 no usable VERDICT line (missing, doubled, malformed, or not the exit's).
 */
export function judgeMember(stdout, rc, expected) {
    const problems = [];
    const lengths = Object.create(null);
    const text = typeof stdout === 'string' ? stdout : '';
    const lines = text.split('\n');
    const vl = lines.filter((l) => l.startsWith('VERDICT'));
    if (vl.length !== 1) return { code: 3, verdict: null, lengths, problems: [vl.length + ' VERDICT line(s) on stdout, want 1'] };
    const vm = /^VERDICT (WITHIN|OVER|NO-VERDICT)$/.exec(vl[0]);
    if (vm === null) return { code: 3, verdict: null, lengths, problems: ['malformed verdict line ' + JSON.stringify(vl[0])] };
    const verdict = vm[1];
    if (WORD_RC[verdict] !== rc) return { code: 3, verdict, lengths, problems: ['VERDICT ' + verdict + ' but exit ' + rc] };
    const matches = Object.create(null);
    const words = Object.create(null);
    for (const l of lines) {
        let m = MATCH_RE.exec(l);
        if (m !== null) {
            if (m[1] in matches) problems.push(m[1] + ': two match lines');
            matches[m[1]] = { n: Number(m[2]), lens: m[3] === '-' ? [] : m[3].split(',').map(Number) };
            continue;
        }
        m = WORD_RE.exec(l);
        if (m !== null) {
            if (m[1] in words) problems.push(m[1] + ': two verdict lines');
            words[m[1]] = { word: m[2], why: m[3] };
        }
    }
    if (verdict === 'NO-VERDICT') {
        for (const fn of Object.keys(words)) if (words[fn].word === 'NO-VERDICT') problems.push(fn + ': NO-VERDICT -- ' + words[fn].why);
        problems.push('NO-VERDICT: the bin gave no verdict (never a pass)');
        return { code: 2, verdict, lengths, problems };
    }
    const fns = fnsOf(expected);
    const want = new Set(fns.map((f) => f.fn));
    for (const fn of Object.keys(matches)) if (!want.has(fn)) problems.push(fn + ': a line for a function EXPECTED does not name');
    for (const fn of Object.keys(words)) if (!want.has(fn)) problems.push(fn + ': a verdict for a function EXPECTED does not name');
    for (const f of fns) {
        const m = matches[f.fn];
        const w = words[f.fn];
        if (m === undefined) { problems.push(f.fn + ': no "match(es)" line'); continue; }
        lengths[f.fn] = m.lens;
        if (m.n !== m.lens.length) problems.push(f.fn + ': count ' + m.n + ' but ' + m.lens.length + ' length(s)');
        if (m.n !== f.count) {
            problems.push(f.fn + ': ' + m.n + ' match(es), EXPECTED ' + f.count +
                (m.n > f.count ? ' (a stray same-name compile)' : ''));
        }
        for (const n of m.lens) {
            if (!(n <= f.max)) problems.push(f.fn + ': length ' + n + ' > max ' + f.max);
            if (f.pin !== null && n !== f.pin) problems.push(f.fn + ': length ' + n + ' != pin ' + f.pin);
        }
        if (w === undefined) problems.push(f.fn + ': no per-fn verdict line');
        else if (w.word !== 'WITHIN') problems.push(f.fn + ': ' + w.word + ' -- ' + w.why);
    }
    if (verdict === 'OVER' && problems.length === 0) problems.push('VERDICT OVER');
    return { code: problems.length === 0 ? 0 : 1, verdict, lengths, problems };
}

// --- main ---------------------------------------------------------------------------------------------------------

function out(s) { writeSync(1, s + '\n'); }
function sha8(p) { return createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 8); }

function usage() {
    const src = readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n');
    let s = '';
    for (const l of src) { if (!l.startsWith('//')) break; s += l.replace(/^\/\/ ?/, '') + '\n'; }
    writeSync(1, s);
    process.exit(2);
}

function main() {
    let tmp = '';
    let cleaned = false;
    const kids = new Set();
    let interrupted = '';
    const clean = () => { if (!cleaned && tmp !== '') { cleaned = true; rmSync(tmp, { recursive: true, force: true }); } };
    const refuse = (msg) => {
        clean();
        writeSync(2, 'bytecode-gate: ' + msg + '\nVERDICT NO-VERDICT\n');
        process.exit(2);
    };
    const failHard = (msg) => {
        clean();
        writeSync(2, 'bytecode-gate: FAIL ' + msg + '\n');
        process.exit(3);
    };
    process.on('uncaughtException', (e) => {
        for (const k of kids) { try { k.kill('SIGKILL'); } catch { /* exit 3 regardless */ } }
        try { clean(); } catch { /* exit 3 regardless */ }
        writeSync(2, 'bytecode-gate: FAIL unexpected error: ' + (e && e.stack ? e.stack : String(e)) + '\n');
        process.exit(3);
    });
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
        process.on(sig, () => { interrupted = sig; for (const k of kids) { try { k.kill('SIGTERM'); } catch { /* gone */ } } });
    }

    const OPTS = ['--lib', '--member', '--node-version'];
    const opt = Object.create(null);
    const argv = process.argv.slice(2);
    for (let i = 0; i < argv.length; i++) {
        let a = argv[i];
        let v = null;
        if (a === '-h' || a === '--help') usage();
        const eq = a.indexOf('=');
        if (a.startsWith('--') && eq > 0) { v = a.slice(eq + 1); a = a.slice(0, eq); }
        if (!OPTS.includes(a)) {
            let hint = '';
            for (const o of OPTS) if (a.length > 2 && (o.startsWith(a) || a.startsWith(o))) hint = ' (did you mean ' + o + '?)';
            refuse('unknown argument ' + JSON.stringify(argv[i]) + hint);
        }
        if (v === null) {
            if (i + 1 >= argv.length) refuse(a + ' needs a value');
            v = argv[++i];
        }
        if (v === '') refuse(a + ' needs a non-empty value');
        if (a in opt) refuse(a + ' given twice');
        opt[a] = v;
    }
    const members = Object.keys(EXPECTED);
    if ('--member' in opt && !members.includes(opt['--member'])) {
        refuse('--member must be one of ' + members.join(', ') + ', got ' + JSON.stringify(opt['--member']));
    }
    const nodeVersion = '--node-version' in opt ? opt['--node-version'] : PIN_NODE;
    if (!/^v\d+\.\d+\.\d+$/.test(nodeVersion)) refuse('--node-version must be vX.Y.Z, got ' + JSON.stringify(nodeVersion));
    const lib = resolve('--lib' in opt ? opt['--lib'] : join(ROOT, 'LogLogN.js'));
    if (!existsSync(lib) || !statSync(lib).isFile()) refuse('--lib not found: ' + lib);
    const run = '--member' in opt ? [opt['--member']] : members;

    const rb = resolveBin();
    if (rb.bin === '') failHard(rb.why);

    tmp = mkdtempSync(join(tmpdir(), 'lln-bcg-'));
    // the staged LogLogN.js is ESM: say so, so node never takes the CommonJS-then-detect path
    writeFileSync(join(tmp, 'package.json'), '{ "type": "module" }\n');
    const staged = Object.create(null);
    for (const m of run) {
        const drv = join(HERE, EXPECTED[m].driver);
        const r = spawnSync(process.execPath, [STAGE, drv, lib, join(tmp, 'stage-' + m)], { encoding: 'utf8' });
        if (r.status !== 0) refuse('staging ' + m + ' failed (inl-stage exit ' + r.status + '): ' + String(r.stderr).trim());
        staged[m] = r.stdout.trim();
    }

    out('bytecode-gate  node ' + process.version + '  ' + process.execPath + '  pins for ' + PIN_NODE +
        '  --node-version ' + nodeVersion);
    out('bin     ' + rb.real + '  sha256/8 ' + sha8(rb.real));
    out('lib     ' + lib + '  sha256/8 ' + sha8(lib));

    const jobs = run.map((m) => new Promise((done) => {
        const max = fnsOf(EXPECTED[m]).map((f) => f.fn + '=' + f.max).join(',');
        const args = ['--node', process.execPath, '--max', max, '--node-version', nodeVersion,
            '--out', join(tmp, 'out-' + m), staged[m]];
        const env = Object.assign({}, process.env);
        delete env.NODE_OPTIONS;
        let so = '';
        let se = '';
        let timedOut = false;
        const child = spawn(rb.bin, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
        kids.add(child);
        const timer = setTimeout(() => { timedOut = true; child.kill('SIGTERM'); }, MEMBER_MS);
        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', (s) => { so += s; });
        child.stderr.on('data', (s) => { se += s; });
        child.on('error', (e) => { clearTimeout(timer); kids.delete(child); done({ m, so, se, rc: null, sig: null, spawnErr: e.code, timedOut }); });
        child.on('close', (rc, sig) => { clearTimeout(timer); kids.delete(child); done({ m, so, se, rc, sig, spawnErr: '', timedOut }); });
    }));

    Promise.all(jobs).then((results) => {
        clean();
        let worst = 0;
        const offPin = nodeVersion !== PIN_NODE || process.version !== PIN_NODE;
        const rank = (c) => (c === 3 ? 3 : c === 2 ? 2 : c === 1 ? 1 : 0);
        const summary = [];
        for (const r of results) {
            const exp = EXPECTED[r.m];
            out('');
            out('== ' + r.m + '  driver test/tools/' + exp.driver + '  sha256/8 ' + sha8(join(HERE, exp.driver)));
            let j;
            if (r.spawnErr !== '') j = { code: 3, verdict: null, lengths: {}, problems: ['cannot spawn the bin: ' + r.spawnErr] };
            else if (r.timedOut) j = { code: 2, verdict: null, lengths: {}, problems: ['timed out after ' + MEMBER_MS + ' ms'] };
            else if (r.sig !== null || r.rc === null) j = { code: interrupted !== '' ? 2 : 3, verdict: null, lengths: {}, problems: ['bin ended by signal ' + r.sig] };
            else j = judgeMember(r.so, r.rc, exp);
            for (const l of r.so.split('\n')) if (MATCH_RE.test(l) || WORD_RE.test(l) || l.startsWith('VERDICT')) out(l);
            if (j.code !== 0) {
                for (const p of j.problems) out('  PROBLEM ' + p);
                const se = r.se.trim();
                if (se !== '') for (const l of se.split('\n')) out('  stderr: ' + l);
            }
            // under a node / --node-version that is not the pins' a clean member is NO-VERDICT, never PASS
            if (j.code === 0 && offPin) j = { code: 2, verdict: j.verdict, lengths: j.lengths, problems: ['the pins are ' + PIN_NODE + "'s"] };
            const word = j.code === 0 ? 'PASS' : j.code === 1 ? 'FAIL' : j.code === 2 ? 'NO-VERDICT' : 'FAIL(tool)';
            out('GATE ' + r.m + ' ' + word + (j.code === 0 ? '' : ' (' + j.problems.length + ' problem(s))'));
            summary.push(r.m + '=' + word);
            worst = Math.max(worst, rank(j.code));
        }
        if (interrupted !== '') { worst = Math.max(worst, 2); out('interrupted (' + interrupted + '): NO-VERDICT'); }
        if (offPin) {
            worst = Math.max(worst, 2);
            out('NO-VERDICT: the pins are ' + PIN_NODE + "'s (node " + process.version + ', --node-version ' + nodeVersion + ')');
        }
        if (worst === 0 && (run.length !== members.length || lib !== resolve(join(ROOT, 'LogLogN.js')))) {
            worst = 2;
            out('NO-VERDICT: a --member / --lib run is never the gate PASS (the gate is the no-option run)');
        }
        if (run.length !== members.length) out('NOTE    --member ' + run[0] + ': a narrowed run (the full gate runs every member)');
        out('');
        out('bytecode-gate ' + summary.join(' ') + ' -> exit ' + worst);
        process.exitCode = worst;
    });
}

function isMain() {
    if (!process.argv[1]) return false;
    try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
}
if (isMain()) main();
