/**
 * @zakkster/lite-loglogn -- the @zakkster/lite-utils devDependency is what the plan says it is.
 * Installed version pinned to 1.4.2 (an unknown version is a FAIL, not a skip). BINS is a typed literal of the
 * nine bins 1.4.2 ships; one row compares it to the sorted `bin` keys of the INSTALLED package.json, so a bin
 * added, dropped or renamed upstream FAILS here instead of going unchecked.
 * Per bin, three rows: (1) present in node_modules/.bin, executable, its realpath inside
 * node_modules/@zakkster/lite-utils/; (2) -h exits 2 and prints its own header on stdout, nothing on stderr;
 * (3) an unknown option exits 2 with no VERDICT line on stdout.
 * Contract (lite-utils 1.4.2 llms.txt "Rules for a caller" and its exit table; measured 2026-12-07,
 * .handoff/evidence/liteutils-1.4.2/after/measure.txt section 0c):
 *   the eight bash bins (<name>.sh): a refusal prints `<name>: <why>` then `VERDICT NO-VERDICT` on STDERR.
 *     <why> is `unknown option --bogus (see --help)` for the five 1.0.0 bins and `unknown option: --bogus (see
 *     --help)` (a colon) for the three newer ones, code-size-diff, import-audit and shape-diff (COLON).
 *   alloc-per-op (alloc-per-op.mjs, the one node bin) has its own contract: it prints no VERDICT line on either
 *     stream, ever; a refusal is `alloc-per-op: <why>` on stderr only, exit 2.
 * Controls: a nonexistent bin name and a bin outside lite-utils both FAIL through the same checker function.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { accessSync, constants, readFileSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const NM = join(ROOT, 'node_modules');
const PKG = join(NM, '@zakkster', 'lite-utils');
// typed literals (never read from the package): the nine bins, sorted; the one node bin; the colon spellers
const BINS = ['alloc-per-op', 'allocation-diff', 'bytecode-budget', 'code-size-diff', 'deopt-diff', 'ic-diff',
    'import-audit', 'inlining-budget-diff', 'shape-diff'];
const NODE_BIN = 'alloc-per-op';
const COLON = ['code-size-diff', 'import-audit', 'shape-diff'];

// -> list of problems; [] = the bin is present, executable and really lite-utils'
function checkBin(name) {
    const p = join(NM, '.bin', name);
    const bad = [];
    let real = '';
    try { real = realpathSync(p); } catch { return [name + ': not present at ' + p]; }
    try { accessSync(p, constants.X_OK); } catch { bad.push(name + ': not executable'); }
    if (!real.startsWith(realpathSync(PKG) + sep)) bad.push(name + ': realpath outside lite-utils: ' + real);
    return bad;
}
// -> the installed package.json; {} when it cannot be read (the two rows that use it then FAIL, none is skipped)
function installed() {
    try { return JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8')); } catch { return {}; }
}
function runBin(name, args) {
    const r = spawnSync(join(NM, '.bin', name), args, { encoding: 'utf8', timeout: 60000 });
    return { status: r.status, out: r.stdout || '', err: r.stderr || '' };
}

test('installed version is exactly 1.4.2 (unknown = FAIL)', () => {
    assert.equal(installed().version, '1.4.2');
});

test('BINS == sorted keys of the installed package.json bin (a new or dropped bin = FAIL)', () => {
    assert.deepEqual(Object.keys(installed().bin || {}).sort(), BINS);
});

for (const name of BINS) {
    const file = name + (name === NODE_BIN ? '.mjs' : '.sh');
    test(name + ': present, executable, realpath inside lite-utils', () => {
        assert.deepEqual(checkBin(name), []);
    });
    test(name + ': -h exits 2, prints its own header on stdout, nothing on stderr', () => {
        const r = runBin(name, ['-h']);
        assert.equal(r.status, 2);
        assert.ok(r.out.startsWith(file + ' -- '), r.out.slice(0, 80));
        assert.ok(!/^VERDICT /m.test(r.out), 'a header holds no VERDICT line');
        assert.equal(r.err, '');
    });
    if (name === NODE_BIN) {
        test(name + ': --bogus exits 2 with no VERDICT line on either stream, `' + name + ': <why>` on stderr', () => {
            const r = runBin(name, ['--bogus']);
            assert.equal(r.status, 2, r.out + r.err);
            assert.ok(!/^VERDICT /m.test(r.out), 'stdout must hold no VERDICT line');
            assert.ok(!/^VERDICT /m.test(r.err), 'alloc-per-op prints no VERDICT line on stderr either');
            assert.ok(r.err.startsWith(name + ': '), r.err.slice(0, 80));
            assert.match(r.err, /unknown option --bogus/);
        });
        continue;
    }
    test(name + ': --bogus exits 2 with no VERDICT line on stdout', () => {
        const r = runBin(name, ['--bogus']);
        assert.equal(r.status, 2, r.out + r.err);
        assert.ok(!/^VERDICT /m.test(r.out), 'stdout must hold no VERDICT line');
        const why = name + ': unknown option' + (COLON.includes(name) ? ':' : '') + ' --bogus';
        assert.ok(r.err.startsWith(why), r.err.slice(0, 80));
        assert.match(r.err, /^VERDICT NO-VERDICT$/m);
    });
}

test('control: a nonexistent bin name FAILs the same checker', () => {
    const bad = checkBin('no-such-diff');
    assert.equal(bad.length, 1);
    assert.match(bad[0], /not present/);
});

test('control: a bin outside lite-utils FAILs the realpath check', () => {
    const bad = checkBin('esbuild');
    assert.equal(bad.length, 1);
    assert.match(bad[0], /realpath outside lite-utils/);
});
