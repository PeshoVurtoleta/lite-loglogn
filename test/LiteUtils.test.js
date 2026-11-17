/**
 * @zakkster/lite-loglogn -- the @zakkster/lite-utils devDependency is what the plan says it is.
 * Per bin: present in node_modules/.bin, executable, its realpath inside node_modules/@zakkster/lite-utils/.
 * Installed version pinned to 1.0.0 (an unknown version is a FAIL, not a skip). Contract (lite-utils llms.txt
 * "Rules for a caller"): -h exits 2; an unknown option exits 2 with no VERDICT line on stdout.
 * Control: a nonexistent bin name FAILs through the same checker function.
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
const BINS = ['allocation-diff', 'bytecode-budget', 'deopt-diff', 'ic-diff', 'inlining-budget-diff'];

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
function runBin(name, args) {
    const r = spawnSync(join(NM, '.bin', name), args, { encoding: 'utf8', timeout: 60000 });
    return { status: r.status, out: r.stdout || '', err: r.stderr || '' };
}

test('installed version is exactly 1.0.0 (unknown = FAIL)', () => {
    const v = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8')).version;
    assert.equal(v, '1.0.0');
});

for (const name of BINS) {
    test(name + ': present, executable, realpath inside lite-utils', () => {
        assert.deepEqual(checkBin(name), []);
    });
    test(name + ': -h exits 2, prints its own header on stdout, nothing on stderr', () => {
        const r = runBin(name, ['-h']);
        assert.equal(r.status, 2);
        assert.ok(r.out.startsWith(name + '.sh -- '), r.out.slice(0, 80));
        assert.equal(r.err, '');
    });
    test(name + ': --bogus exits 2 with no VERDICT line on stdout', () => {
        const r = runBin(name, ['--bogus']);
        assert.equal(r.status, 2, r.out + r.err);
        assert.ok(!/^VERDICT /m.test(r.out), 'stdout must hold no VERDICT line');
        assert.match(r.err, /unknown option --bogus/);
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
