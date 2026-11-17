// lu-pair.mjs -- run ONE @zakkster/lite-utils diff bin (driver mode) on a before / after pair of LogLogN.js builds.
//
//   node test/tools/lu-pair.mjs BIN --driver D --before LIB --after LIB --fn LIST [--runs N] [--tiers LIST]
//        [--no-bytecode] [KEY=VALUE ...]
//   BIN = inlining-budget-diff | deopt-diff | ic-diff   (npm run inline-budget-diff / deopt-diff / ic-diff -- ...)
//   --tiers and --no-bytecode are inlining-budget-diff options only; KEY=VALUE goes to the driver's env (both sides).
//
// lite-loglogn drivers (test/tools/inl-*.mjs). Each takes the LogLogN.js to import from argv[2], else
// $LLN_LIB, else ../../LogLogN.js; deterministic keys (a fixed LCG), warm loops long enough for TurboFan:
//   inl-yft.mjs  YFastTrie add / has / successor / predecessor / delete rounds (splits, merges, borrows),
//                U = 2^20 and U = 2^32 (keys, so reps, >= 2^31); $LLN_U = 20 | 32 | both (default both)
//   inl-xft.mjs  the same rounds on XFastTrie, same $LLN_U
//   inl-veb.mjs  vEBTree add / has / successor / predecessor / delete / min / max rounds, U = 2^16,
//                2^24 + 1, 2^28 (leaf, depth-1, depth-2); $LLN_U = 16 | 24 | 28 | all (default all)
//   inl-sb.mjs   the same rounds on StratifiedBitset, U = 2^20 and U = 2^26 ($LLN_U = 20 | 26 | both)
//   inl-roar.mjs RoaringSet rounds over the array-search kinds; $LLN_KIND = array | small | mix,
//                $LLN_OP = has | successor | predecessor | churn
// The bins run a driver with no argv, so this wrapper stages each side with
//   node test/tools/inl-stage.mjs DRIVER LIB DIR [KEY=VALUE ...]   -> DIR/run.mjs
// (it COPIES the driver and LIB into DIR: the copy is the freeze) into ONE fresh mkdtemp dir, gives the bin a
// fresh --out inside it, and removes that dir when the bin exits (the report is the bin's stdout).
// E.g. (before = a FROZEN build, never the live file):
//   node ~/.claude/hooks/quiet-lock.mjs run "loglogn inline-budget" -- \
//     npm run inline-budget-diff -- --driver test/tools/inl-yft.mjs --before .handoff/frozen/<c>-<sha>/LogLogN.js \
//       --after LogLogN.js --fn add,delete,_split,_shrink --runs 3 LLN_U=32
//
// Contract (LiteUtils llms.txt "Rules for a caller"):
//   * --fn is REQUIRED here: upstream inlining-budget-diff defaults --fn to $ME, else m0, so a missing --fn
//     would diff a function this package does not have. ME is also DELETED from the bin's env.
//   * The bin is R/node_modules/.bin/BIN (devDependency @zakkster/lite-utils); its realpath must lie inside
//     node_modules/@zakkster/lite-utils/. Absent / not executable / elsewhere -> exit 3 (FAIL, never a skip).
//   * Exit 0 SAME, 1 DIFF, 2 NO-VERDICT pass through only when the bin's stdout holds exactly one
//     `VERDICT (SAME|DIFF|NO-VERDICT)` line whose word matches the exit. A bin refusal / die (exit 2 with no
//     stdout VERDICT line and exactly one `VERDICT NO-VERDICT` line on stderr, as the contract says) passes
//     through as exit 2. Anything else (no VERDICT line, two, a stdout VERDICT beside a stderr VERDICT, a word
//     that does not match the exit, a signal, another exit code) -> exit 3 FAIL.
//   * SIGINT / SIGTERM to this wrapper: the bin is killed, the temp dir removed, exit 2 NO-VERDICT.
//   * Own refusals (unknown BIN, missing --fn, an unknown / repeated option, a missing driver / LIB, a bad
//     KEY=VALUE, a failed staging) print `lu-pair: <why>` and `VERDICT NO-VERDICT` on stderr, exit 2, before
//     any bin runs. -h / --help prints this header and exits 2 (as the bins do).
// Tier: the verdicts are STATISTICAL (tier-up timing); run them under the host quiet lock. Test tooling
// only: not shipped, not part of npm test as a live comparison.
import { spawn, spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const STAGE = join(HERE, 'inl-stage.mjs');
const BINS = ['inlining-budget-diff', 'deopt-diff', 'ic-diff'];
const VALUE_OPTS = ['--driver', '--before', '--after', '--fn', '--runs', '--tiers'];
const FLAG_OPTS = ['--no-bytecode'];
const IBD_ONLY = ['--tiers', '--no-bytecode'];
const ALL_OPTS = VALUE_OPTS.concat(FLAG_OPTS, ['--help']);
const WORD_RC = { SAME: 0, DIFF: 1, 'NO-VERDICT': 2 };
let tmp = '';   // the one mkdtemp dir (both staged sides + --out), removed on every exit path
let cleaned = false;
function clean() { if (!cleaned && tmp !== '') { cleaned = true; rmSync(tmp, { recursive: true, force: true }); } }
// an unexpected throw must never read as exit 1 DIFF
process.on('uncaughtException', (e) => {
    try { clean(); } catch { /* still exit 3 */ }
    process.stderr.write('lu-pair: FAIL unexpected error: ' + (e && e.stack ? e.stack : String(e)) + '\n');
    process.exit(3);
});

function refuse(msg) {
    process.stderr.write('lu-pair: ' + msg + '\nVERDICT NO-VERDICT\n');
    process.exit(2);
}
function fail(msg) {
    process.stderr.write('lu-pair: FAIL ' + msg + '\n');
    process.exitCode = 3;
}
function hint(a) {
    for (const o of ALL_OPTS) if (o.startsWith(a) || a.startsWith(o)) return ' (did you mean ' + o + '?)';
    return '';
}
function usage() {
    const src = readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n');
    let out = '';
    for (const l of src) { if (!l.startsWith('//')) break; out += l.replace(/^\/\/ ?/, '') + '\n'; }
    process.stdout.write(out);
    process.exit(2);
}

const argv = process.argv.slice(2);
if (argv.length > 0 && (argv[0] === '-h' || argv[0] === '--help')) usage();
const BIN = argv.length > 0 ? argv[0] : '';
if (!BINS.includes(BIN)) refuse('BIN must be one of ' + BINS.join(', ') + ', got ' + JSON.stringify(BIN));

const opt = Object.create(null);
const kv = [];
for (let i = 1; i < argv.length; i++) {
    let a = argv[i];
    let v = null;
    if (a === '-h' || a === '--help') usage();
    if (a.startsWith('--')) {
        const eq = a.indexOf('=');
        if (eq > 0) { v = a.slice(eq + 1); a = a.slice(0, eq); }
        if (FLAG_OPTS.includes(a)) {
            if (v !== null) refuse(a + ' takes no value');
            v = true;
        } else if (VALUE_OPTS.includes(a)) {
            if (v === null) {
                if (i + 1 >= argv.length) refuse(a + ' needs a value');
                v = argv[++i];
            }
            if (v === '') refuse(a + ' needs a non-empty value');
        } else {
            refuse('unknown option ' + a + hint(a));
        }
        if (a in opt) refuse(a + ' given twice');
        if (BIN !== 'inlining-budget-diff' && IBD_ONLY.includes(a)) refuse(a + ' is an inlining-budget-diff option, not ' + BIN);
        opt[a] = v;
    } else if (/^[A-Z_][A-Z0-9_]*=/.test(a)) {
        kv.push(a);
    } else {
        refuse('unexpected argument ' + JSON.stringify(a) + ' (options, then KEY=VALUE for the driver)');
    }
}
if (!('--fn' in opt)) refuse('--fn LIST is required (upstream would default it to $ME, else m0)');
for (const k of ['--driver', '--before', '--after']) {
    if (!(k in opt)) refuse(k + ' is required');
    const p = resolve(opt[k]);
    if (!existsSync(p) || !statSync(p).isFile()) refuse(k + ' not found: ' + p);
}

// the bin: present, executable, and really the devDependency's script
const binLink = join(ROOT, 'node_modules', '.bin', BIN);
const pkgDir = join(ROOT, 'node_modules', '@zakkster', 'lite-utils') + sep;
let binReal = '';
try {
    accessSync(binLink, constants.X_OK);
    binReal = realpathSync(binLink);
} catch (e) {
    fail('bin ' + binLink + ' is absent or not executable (npm i -D @zakkster/lite-utils): ' + e.code);
    process.exit(3);
}
let pkgReal = '';
try { pkgReal = realpathSync(pkgDir) + sep; } catch { pkgReal = ''; }
if (pkgReal === sep || pkgReal === '' || !binReal.startsWith(pkgReal)) {
    fail('bin ' + binLink + ' resolves to ' + binReal + ', not inside ' + pkgDir);
    process.exit(3);
}

tmp = mkdtempSync(join(tmpdir(), 'lu-pair-'));
let kid = null;
for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
        if (kid !== null) { try { kid.kill('SIGTERM'); } catch { /* gone */ } }
        try { clean(); } catch { /* still exit 2 */ }
        process.stderr.write('lu-pair: interrupted (' + sig + ')\nVERDICT NO-VERDICT\n');
        process.exit(2);
    });
}

function stage(side, lib) {
    const r = spawnSync(process.execPath, [STAGE, resolve(opt['--driver']), resolve(lib), join(tmp, side)].concat(kv),
        { encoding: 'utf8' });
    if (r.status !== 0) {
        process.stderr.write(r.stderr || '');
        clean();
        refuse('staging the ' + side + ' side failed (inl-stage exit ' + r.status + ')');
    }
    return r.stdout.trim();
}
const runB = stage('before', opt['--before']);
const runA = stage('after', opt['--after']);

const args = ['--fn', opt['--fn'], '--out', join(tmp, 'out')];
if ('--runs' in opt) args.push('--runs', opt['--runs']);
if ('--tiers' in opt) args.push('--tiers', opt['--tiers']);
if ('--no-bytecode' in opt) args.push('--no-bytecode');
args.push(runB, runA);

const env = Object.assign({}, process.env);
delete env.ME;

let out = '';
let err = '';
const child = spawn(binLink, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
kid = child;
child.stdout.setEncoding('utf8');
child.stderr.setEncoding('utf8');
child.stdout.on('data', (s) => { out += s; process.stdout.write(s); });
child.stderr.on('data', (s) => { err += s; process.stderr.write(s); });
child.on('error', (e) => { clean(); fail('cannot spawn ' + binLink + ': ' + e.code); process.exit(3); });
child.on('close', (rc, sig) => {
    clean();
    const vo = out.split('\n').filter((l) => l.startsWith('VERDICT'));
    const ve = err.split('\n').filter((l) => l.startsWith('VERDICT'));
    if (sig !== null || rc === null) { fail(BIN + ' ended by signal ' + sig); return; }
    if (vo.length === 1 && ve.length === 0) {
        const m = /^VERDICT (SAME|DIFF|NO-VERDICT)$/.exec(vo[0]);
        if (m === null) { fail(BIN + ' printed a malformed verdict line ' + JSON.stringify(vo[0]) + ' (exit ' + rc + ')'); return; }
        if (WORD_RC[m[1]] !== rc) { fail(BIN + ' printed VERDICT ' + m[1] + ' but exited ' + rc); return; }
        process.exitCode = rc;
        return;
    }
    if (vo.length === 0 && rc === 2 && ve.length === 1 && ve[0] === 'VERDICT NO-VERDICT') {
        process.exitCode = 2;   // a refusal / die: the contract prints its VERDICT on stderr
        return;
    }
    fail(BIN + ' exited ' + rc + ' with ' + vo.length + ' VERDICT line(s) on stdout and ' + ve.length +
        ' on stderr (one on stdout matching the exit is required)');
});
