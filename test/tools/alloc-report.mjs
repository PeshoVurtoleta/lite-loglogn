// alloc-report.mjs -- run @zakkster/lite-utils allocation-diff --zero on the control and the five member drivers.
//
//   npm run alloc:report      (= node test/tools/alloc-report.mjs; takes no option, -h / --help exits 2)
//   node ~/.claude/hooks/quiet-lock.mjs run "loglogn alloc-report" -- npm run alloc:report
//
// Drivers (test/tools/alloc-<name>.mjs), in this order: ctl (a window that MUST allocate), roar, veb, xft, yft, sb
// (torture.mjs's mixed step, one 2^20-op window each). Before any spawn: the six drivers and R/LogLogN.js exist (else
// exit 2) and the bin R/node_modules/.bin/allocation-diff is executable with its realpath inside
// node_modules/@zakkster/lite-utils/ (else exit 3). Each driver is staged by inl-stage.mjs (a COPY of the driver and
// of LogLogN.js: the copy is the freeze) into <mkdtemp alloc-report->/<name>/, and the bin runs as
//   allocation-diff --zero --node <process.execPath> <tmp>/<name>/run.mjs
// detached (its own process group), NODE_NO_WARNINGS deleted from its env (lite-utils #84), its stdout and stderr
// streamed to this wrapper's stderr. The temp dir is removed on every exit path.
//
// Judge (lite-utils llms.txt "Rules for a caller", as lu-pair.mjs): a word counts only when the bin's stdout holds
// exactly one `VERDICT (ZERO|NONZERO|NO-VERDICT)` line, none on stderr, and the exit matches the word (0 / 1 / 2);
// or a refusal / die: exit 2, no stdout VERDICT, exactly one `VERDICT NO-VERDICT` on stderr. Anything else (no
// VERDICT, two, SAME / DIFF, a word that does not match the exit, a signal) is FAIL.
// The control must read NONZERO / 1, else no member runs (NOT-RUN): a lane that cannot see the control's
// allocation cannot report a member's ZERO. One exception (PLAN-alloc-lane AL-2, maintainer ruling "accept a pure
// edge flip"): a control NO-VERDICT / 2 whose ONLY reason is the null control (run k's young count differs from
// run 1's: a GC at the window edge) and whose one "young per run" list is all >= 1 is accepted as
// `ROW ctl NONZERO-FLIP 2 young=<y1>,..,<yN>`; it does not raise the exit. Both lines are parsed strictly in the
// formats allocation-diff.sh 1.0.0 printed (see flipYoung); anything else is a control NO-VERDICT. Members keep the
// strict judge: a member flip is NO-VERDICT. At the installed lite-utils 1.4.2 a `--zero` run with a young GC in
// every run reads NONZERO / 1 whatever the per-run counts, so the real bin no longer reaches the AL-2 path (line
// numbers at flipYoung); the code is unchanged and whether AL-2 stays is a maintainer ruling.
//
// stdout: two head lines (the REPORTED tag; node version, LIB sha256/8), six `ROW <name> <word> <rc|->` lines
// (word = ZERO | NONZERO | NO-VERDICT | FAIL | NOT-RUN; ctl also NONZERO-FLIP, with a young= field), then
// `REPORT <COMPLETE|FINDING|NO-VERDICT|FAIL>`. A refusal before staging (an option, a missing driver / LIB: exit 2;
// a bad bin: exit 3) prints its reason on stderr and leaves stdout empty.
// Exit 3 FAIL (a FAIL row, a bad bin, an unexpected error) > 2 NO-VERDICT (a NO-VERDICT row, a control that is not
// NONZERO, a refusal, SIGINT / SIGTERM / SIGHUP) > 1 FINDING (a member NONZERO) > 0 COMPLETE (every member ZERO).
// SIGINT / SIGTERM / SIGHUP: the bin's process group gets SIGTERM, the temp dir is removed, exit 2.
// Tier: REPORTED. allocation-diff counts young-GC EVENTS (ZERO = under one 1 MiB semi-space in the window, i.e.
// < 1 B/op over 2^20 ops; never zero bytes) and the verdict follows tier-up timing: STATISTICAL, never a gate.
// Test tooling only: not shipped, not part of npm test or verify.
import { spawn, spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const STAGE = join(HERE, 'inl-stage.mjs');
const LIB = join(ROOT, 'LogLogN.js');
const BIN = 'allocation-diff';
const NAMES = ['ctl', 'roar', 'veb', 'xft', 'yft', 'sb'];
const WORD_RC = { ZERO: 0, NONZERO: 1, 'NO-VERDICT': 2 };
let tmp = '';   // the one mkdtemp dir (six staged drivers), removed on every exit path
let cleaned = false;
let kid = null;    // the running bin (detached: its pid is its process group); every exit path kills that group
// stdout / stderr are written with writeSync only (process.stdout is never touched, so a pipe stays blocking and
// nothing written before a process.exit is lost, also on macOS where an async pipe write would be dropped)
function w(fd, s) {
    const b = Buffer.from(s, 'utf8');
    let o = 0;
    while (o < b.length) {
        try { o += writeSync(fd, b, o); } catch (e) { if (e.code !== 'EAGAIN') throw e; }
    }
}
function clean() { if (!cleaned && tmp !== '') { cleaned = true; rmSync(tmp, { recursive: true, force: true }); } }
// an unexpected throw must never read as exit 0 / 1
process.on('uncaughtException', (e) => {
    if (kid !== null && kid.pid !== undefined) {
        try { process.kill(-kid.pid, 'SIGTERM'); } catch { /* group gone */ }
    }
    try { clean(); } catch { /* still exit 3 */ }
    try { w(2, 'alloc-report: FAIL unexpected error: ' + (e && e.stack ? e.stack : String(e)) + '\n'); } catch { /* still exit 3 */ }
    process.exit(3);
});

function refuse(msg) {
    try { clean(); } catch { /* still exit 2 */ }
    w(2, 'alloc-report: ' + msg + '\nREPORT NO-VERDICT\n');
    process.exit(2);
}
function failExit(msg) {
    try { clean(); } catch { /* still exit 3 */ }
    w(2, 'alloc-report: FAIL ' + msg + '\n');
    process.exit(3);
}
function usage() {
    const src = readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n');
    let out = '';
    for (const l of src) { if (!l.startsWith('//')) break; out += l.replace(/^\/\/ ?/, '') + '\n'; }
    w(1, out);
    process.exit(2);
}
function sha8(p) { return createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 8); }

const argv = process.argv.slice(2);
if (argv.length > 0 && (argv[0] === '-h' || argv[0] === '--help')) usage();
if (argv.length > 0) refuse('takes no option or argument, got ' + JSON.stringify(argv[0]) + ' (-h for help)');

// the drivers and the LIB: present files
for (const n of NAMES) {
    const p = join(HERE, 'alloc-' + n + '.mjs');
    if (!existsSync(p) || !statSync(p).isFile()) refuse('driver not found: ' + p);
}
if (!existsSync(LIB) || !statSync(LIB).isFile()) refuse('LIB not found: ' + LIB);

// the bin: present, executable, and really the devDependency's script
const binLink = join(ROOT, 'node_modules', '.bin', BIN);
const pkgDir = join(ROOT, 'node_modules', '@zakkster', 'lite-utils') + sep;
let binReal = '';
try {
    accessSync(binLink, constants.X_OK);
    binReal = realpathSync(binLink);
} catch (e) {
    failExit('bin ' + binLink + ' is absent or not executable (npm i -D @zakkster/lite-utils): ' + e.code);
}
let pkgReal = '';
try { pkgReal = realpathSync(pkgDir) + sep; } catch { pkgReal = ''; }
if (pkgReal === sep || pkgReal === '' || !binReal.startsWith(pkgReal)) {
    failExit('bin ' + binLink + ' resolves to ' + binReal + ', not inside ' + pkgDir);
}

// table state and the signal handlers, before the temp dir exists (a signal is handled at the first await, after
// staging; the handler kills the running bin's process group, removes the temp dir and exits 2)
const rows = [];       // [name, word, rc|'-']
let printed = 0;
function emit() {
    while (printed < rows.length) {
        const r = rows[printed++];
        w(1, 'ROW ' + r[0] + ' ' + r[1] + ' ' + r[2] + (r.length > 3 ? ' ' + r[3] : '') + '\n');
    }
}
let current = '';
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(sig, () => {
        if (kid !== null && kid.pid !== undefined) {
            try { process.kill(-kid.pid, 'SIGTERM'); } catch { /* group gone */ }
        }
        try { clean(); } catch { /* still exit 2 */ }
        if (current !== '') rows.push([current, 'NO-VERDICT', '-']);
        for (const n of NAMES) if (!rows.some((r) => r[0] === n)) rows.push([n, 'NOT-RUN', '-']);
        emit();
        w(2, 'alloc-report: interrupted (' + sig + ')\n');
        w(1, 'REPORT NO-VERDICT\n');
        process.exit(2);
    });
}

// stage all six first (one freeze of LogLogN.js for the whole table); a LIB that changes meanwhile is refused
const libSha = sha8(LIB);
tmp = mkdtempSync(join(tmpdir(), 'alloc-report-'));
const runs = Object.create(null);
for (const n of NAMES) {
    const r = spawnSync(process.execPath, [STAGE, join(HERE, 'alloc-' + n + '.mjs'), LIB, join(tmp, n)],
        { encoding: 'utf8' });
    if (r.status !== 0) {
        w(2, r.stderr || '');
        refuse('staging ' + n + ' failed (inl-stage exit ' + r.status + ')');
    }
    const staged = join(tmp, n, 'LogLogN.js');
    if (sha8(staged) !== libSha) refuse('LogLogN.js changed while staging (' + libSha + ' -> ' + sha8(staged) + ')');
    runs[n] = r.stdout.trim();
    if (runs[n] !== join(tmp, n, 'run.mjs')) refuse('inl-stage printed ' + JSON.stringify(runs[n]) + ' for ' + n);
}

const env = Object.assign({}, process.env);
delete env.NODE_NO_WARNINGS;

function finish() {
    let fail = false;
    let nov = false;
    let nonzero = false;
    for (const r of rows) {
        if (r[1] === 'FAIL') fail = true;
        else if (r[1] === 'NO-VERDICT') nov = true;
        else if (r[1] === 'NONZERO' && r[0] !== 'ctl') nonzero = true;
    }
    const ctl = rows[0];
    // a toothless (or missing) control is no verdict; an accepted edge flip (AL-2) is not
    if (!((ctl[1] === 'NONZERO' && ctl[2] === 1) || (ctl[1] === 'NONZERO-FLIP' && ctl[2] === 2))) nov = true;
    const rc = fail ? 3 : nov ? 2 : nonzero ? 1 : 0;
    clean();
    w(1, 'REPORT ' + ['COMPLETE', 'FINDING', 'NO-VERDICT', 'FAIL'][rc] + '\n');
    process.exit(rc);
}

// AL-2: the control's young-per-run list when its NO-VERDICT is a pure edge flip, else null. The two formats were
// pinned from allocation-diff.sh 1.0.0; re-read 2026-12-07 against the installed
// node_modules/@zakkster/lite-utils/allocation-diff.sh 1.4.2 (every line number below is 1.4.2's):
//   reason  :1321 say "  NO-VERDICT -- driver: $JWHY" (the --zero branch, :1317-1333), JWHY from judge. The reason
//           RE_WHY parses,
//           "null control: run <k> differs from run 1 (<n> kind(s) differ, first: run 1 x<a> | run <k> x<b>  <kind>)"
//           is still built at :609-613 (the judge's LAST check: every earlier reason -- driver exit, unparseable
//           trace, no fence GC, guard count, old-generation GC -- passed for every run before it is reached), but
//           in DIFF mode only. Under --zero a multiset difference sets `JEQ=0; continue` (:608) and gives no reason:
//           the --zero null control is per question (:596-603; upstream CHANGELOG 1.1.2 "Changed") and fires only
//           when run 1 and run k disagree on young 0 vs young >= 1, as
//           "null control: run <k> differs from run 1 (--zero: run 1 young <a> | run <k> young <b>)" (:601).
//           RE_WHY does not match that line, and its list holds a 0, which the >= 1 rule below rejects too.
//           A --zero run with young >= 1 in every run and moving counts now ends
//           "  NONZERO -- young GC(s) in the window in every run (young per run <YL0>)", exit 1 (:1330), which the
//           strict judge reads as NONZERO / 1. So at 1.4.2 no run of the real bin makes flipYoung return non-null:
//           the path is reached by a fake bin only (test/AllocReport.test.js).
//   counts  :620 side_line "  driver: run 1 <counts>; young per run <YL0>" (called at :1319), counts() :543-550 =
//           "young <y>[ [<kind> x<n>, ..]], old <o> in the window; <g> GC line(s) before the fence, <p> after end",
//           YL0 :1311-1312 = comma-joined run young counts, "-" for a run that did not exit 0
// Required: exit 2, no signal, stdout VERDICT lines exactly ["VERDICT NO-VERDICT"], none on stderr; exactly one
// "  NO-VERDICT -- " line and it is the null-control one; exactly one "young per run" line, old 0; every list entry a
// canonical decimal >= 1; the list's first entry = run 1's young; 2 <= k <= N; runs 2..k-1 equal run 1 and run k's
// young differs from run 1's (the bin names the FIRST differing run; a same-total kind swap is not an edge flip).
const RE_WHY = /^ {2}NO-VERDICT -- driver: null control: run ([1-9][0-9]*) differs from run 1 \(([1-9][0-9]*) kind\(s\) differ, first: run 1 x(0|[1-9][0-9]*) \| run ([1-9][0-9]*) x(0|[1-9][0-9]*) {2}[A-Za-z][A-Za-z -]*\)$/;
const RE_YPR = /^ {2}driver: run 1 young (0|[1-9][0-9]*)(?: \[[A-Za-z][A-Za-z -]* x[1-9][0-9]*(?:, [A-Za-z][A-Za-z -]* x[1-9][0-9]*)*\])?, old 0 in the window; (0|[1-9][0-9]*) GC line\(s\) before the fence, (0|[1-9][0-9]*) after end; young per run ([^ ]*)$/;
function flipYoung(rc, out, err) {
    if (rc !== 2) return null;
    const ol = out.split('\n');
    const vo = ol.filter((l) => l.startsWith('VERDICT'));
    const ve = err.split('\n').filter((l) => l.startsWith('VERDICT'));
    if (vo.length !== 1 || vo[0] !== 'VERDICT NO-VERDICT' || ve.length !== 0) return null;
    const why = ol.filter((l) => l.includes('NO-VERDICT --'));
    const ypr = ol.filter((l) => l.includes('young per run'));
    if (why.length !== 1 || ypr.length !== 1) return null;
    const mw = RE_WHY.exec(why[0]);
    const my = RE_YPR.exec(ypr[0]);
    if (mw === null || my === null || mw[1] !== mw[4]) return null;
    const ys = my[4].split(',');
    if (ys.length < 2 || ys.length > 20) return null;
    const y = [];
    for (const t of ys) {
        if (!/^[1-9][0-9]{0,8}$/.test(t)) return null;   // canonical, >= 1 ("-", "0", "", "01" all fail)
        y.push(Number(t));
    }
    const k = Number(mw[1]);
    if (Number(my[1]) !== y[0] || !(k >= 2 && k <= y.length) || y[k - 1] === y[0]) return null;
    for (let j = 1; j < k - 1; j++) if (y[j] !== y[0]) return null;
    return ys.join(',');
}

// one bin run -> [word, rc|'-', its stdout, its stderr]; never rejects
function judge(name) {
    return new Promise((done) => {
        let out = '';
        let err = '';
        let settled = false;
        const child = spawn(binLink, ['--zero', '--node', process.execPath, runs[name]],
            { env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
        kid = child;
        current = name;
        function end(word, rc, why) {
            if (settled) return;
            settled = true;
            kid = null;
            current = '';
            if (why !== '') w(2, 'alloc-report: FAIL ' + name + ': ' + why + '\n');
            done([word, rc, out, err]);
        }
        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', (s) => { out += s; w(2, s); });
        child.stderr.on('data', (s) => { err += s; w(2, s); });
        child.on('error', (e) => end('FAIL', '-', 'cannot spawn ' + binLink + ': ' + e.code));
        child.on('close', (rc, sig) => {
            const vo = out.split('\n').filter((l) => l.startsWith('VERDICT'));
            const ve = err.split('\n').filter((l) => l.startsWith('VERDICT'));
            if (sig !== null || rc === null) { end('FAIL', '-', BIN + ' ended by signal ' + sig); return; }
            if (vo.length === 1 && ve.length === 0) {
                const m = /^VERDICT (ZERO|NONZERO|NO-VERDICT)$/.exec(vo[0]);
                if (m === null) { end('FAIL', rc, BIN + ' printed a malformed verdict line ' + JSON.stringify(vo[0]) + ' (exit ' + rc + ')'); return; }
                if (WORD_RC[m[1]] !== rc) { end('FAIL', rc, BIN + ' printed VERDICT ' + m[1] + ' but exited ' + rc); return; }
                end(m[1], rc, '');
                return;
            }
            if (vo.length === 0 && rc === 2 && ve.length === 1 && ve[0] === 'VERDICT NO-VERDICT') {
                end('NO-VERDICT', 2, '');   // a refusal / die: the contract prints its VERDICT on stderr
                return;
            }
            end('FAIL', rc, BIN + ' exited ' + rc + ' with ' + vo.length + ' VERDICT line(s) on stdout and ' + ve.length +
                ' on stderr (one on stdout matching the exit is required)');
        });
    });
}

w(1, 'alloc-report: REPORTED (STATISTICAL: young-GC event counts in one marked 2^20-op window per ' +
    'driver, allocation-diff --zero; never a gate)\n');
w(1, 'node ' + process.version + ' ' + process.execPath + ' | LIB LogLogN.js sha256/8 ' + libSha + '\n');

const c = await judge('ctl');
const flip = c[0] === 'NO-VERDICT' ? flipYoung(c[1], c[2], c[3]) : null;
if (flip !== null) {
    rows.push(['ctl', 'NONZERO-FLIP', 2, 'young=' + flip]);
    w(2, 'alloc-report: the control read NO-VERDICT on a pure edge flip (young per run ' + flip + '): accepted (AL-2)\n');
} else {
    rows.push(['ctl', c[0], c[1]]);
}
emit();
if (!((c[0] === 'NONZERO' && c[1] === 1) || flip !== null)) {
    w(2, 'alloc-report: the control read ' + c[0] + ' (exit ' + c[1] + '), want NONZERO / 1: no member runs\n');
    for (const n of NAMES) if (n !== 'ctl') rows.push([n, 'NOT-RUN', '-']);
    emit();
    finish();
}
for (const n of NAMES) {
    if (n === 'ctl') continue;
    const r = await judge(n);
    rows.push([n, r[0], r[1]]);
    emit();
}
finish();
