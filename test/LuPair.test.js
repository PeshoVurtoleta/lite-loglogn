/**
 * @zakkster/lite-loglogn -- must-fail rows for test/tools/lu-pair.mjs's VERDICT judge (LEDGER law 1).
 * A mkdtemp tree T looks like the package root to a copy of lu-pair.mjs (ROOT = two dirs above the script):
 * T/test/tools/{lu-pair,inl-stage}.mjs and a FAKE lite-utils bin (bash; behaviour picked by $FAKE_CASE).
 * Expected exits come from the lite-utils contract (llms.txt "Rules for a caller"): stdout holds exactly one
 * `VERDICT <word>` line whose word matches the exit (0 SAME, 1 DIFF, 2 NO-VERDICT); a refusal / die is exit 2
 * with the one VERDICT line on stderr; everything else is lu-pair exit 3 (FAIL, never a verdict).
 * Deterministic: no JIT, no timing; the fake bin does no work.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('./tools/', import.meta.url));
const T = mkdtempSync(join(tmpdir(), 'lln-lupair-'));
after(() => { rmSync(T, { recursive: true, force: true }); });

mkdirSync(join(T, 'test', 'tools'), { recursive: true });
for (const f of ['lu-pair.mjs', 'inl-stage.mjs']) copyFileSync(join(SRC, f), join(T, 'test', 'tools', f));
const PKG = join(T, 'node_modules', '@zakkster', 'lite-utils');
const BINDIR = join(T, 'node_modules', '.bin');
mkdirSync(PKG, { recursive: true });
mkdirSync(BINDIR, { recursive: true });
const REAL = join(PKG, 'inlining-budget-diff.sh');
const LINK = join(BINDIR, 'inlining-budget-diff');
const OUTSIDE = join(T, 'outside.sh');
const FAKE = `#!/bin/bash
echo "ME=[\${ME-UNSET}]"
case "$FAKE_CASE" in
  same0)   echo "VERDICT SAME"; exit 0;;
  diff1)   echo "VERDICT DIFF"; exit 1;;
  nov2err) echo "VERDICT NO-VERDICT" >&2; exit 2;;
  same1)   echo "VERDICT SAME"; exit 1;;
  none0)   echo "no verdict here"; exit 0;;
  two)     echo "VERDICT SAME"; echo "VERDICT SAME"; exit 0;;
  maybe)   echo "VERDICT MAYBE"; exit 0;;
  silent2) exit 2;;
  bad2)    echo boom >&2; echo "VERDICT SAME" >&2; exit 2;;
  diff5)   echo "VERDICT DIFF"; exit 5;;
  both)    echo "VERDICT SAME"; echo "VERDICT NO-VERDICT" >&2; exit 0;;
  kill)    kill -9 $$;;
esac
exit 9
`;
writeFileSync(REAL, FAKE, { mode: 0o755 });
writeFileSync(OUTSIDE, FAKE, { mode: 0o755 });
writeFileSync(join(T, 'drv.mjs'), 'export {};\n');
writeFileSync(join(T, 'lib.js'), 'export const x = 1;\n');

function setBin(kind) {   // kind: ok | outside | absent | noexec
    try { unlinkSync(LINK); } catch { /* absent */ }
    chmodSync(REAL, kind === 'noexec' ? 0o644 : 0o755);
    if (kind === 'absent') return;
    symlinkSync(kind === 'outside' ? OUTSIDE : REAL, LINK);
}
function run(fakeCase, extraEnv = {}) {
    const env = Object.assign({}, process.env, { FAKE_CASE: fakeCase }, extraEnv);
    const r = spawnSync(process.execPath, [join(T, 'test', 'tools', 'lu-pair.mjs'), 'inlining-budget-diff',
        '--driver', join(T, 'drv.mjs'), '--before', join(T, 'lib.js'), '--after', join(T, 'lib.js'), '--fn', 'f'],
    { cwd: T, env, encoding: 'utf8', timeout: 60000 });
    return { status: r.status, out: r.stdout || '', err: r.stderr || '' };
}

const ROWS = [
    ['SAME + exit 0 passes as 0', 'same0', 0],
    ['DIFF + exit 1 passes as 1', 'diff1', 1],
    ['stderr-only VERDICT NO-VERDICT + exit 2 passes as 2', 'nov2err', 2],
    ['SAME + exit 1 (word / exit mismatch) is 3', 'same1', 3],
    ['no VERDICT + exit 0 is 3', 'none0', 3],
    ['two stdout VERDICT lines is 3', 'two', 3],
    ['VERDICT MAYBE is 3', 'maybe', 3],
    ['silent exit 2 is 3', 'silent2', 3],
    ['DIFF + exit 5 is 3', 'diff5', 3],
    ['stdout SAME + stderr VERDICT NO-VERDICT + exit 0 is 3', 'both', 3],
    ['SIGKILL of the bin is 3', 'kill', 3],
    ['stderr VERDICT SAME + exit 2 is 3', 'bad2', 3],
];
for (const [name, c, want] of ROWS) {
    test(name, () => {
        setBin('ok');
        const r = run(c);
        assert.equal(r.status, want, r.out + r.err);
    });
}

test('ME in lu-pair env reaches the bin UNSET (upstream would default --fn to $ME)', () => {
    setBin('ok');
    const r = run('same0', { ME: 'zzz' });
    assert.equal(r.status, 0, r.out + r.err);
    assert.match(r.out, /^ME=\[UNSET\]$/m);
});

for (const kind of ['outside', 'absent', 'noexec']) {
    test('bin ' + kind + ' is 3 (FAIL, never a skip)', () => {
        setBin(kind);
        const r = run('same0');
        assert.equal(r.status, 3, r.out + r.err);
        assert.ok(!/^VERDICT /m.test(r.out), 'no verdict line on stdout');
    });
}
test('control: the restored bin is SAME again', () => {
    setBin('ok');
    assert.equal(run('same0').status, 0);
});
