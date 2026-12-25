/**
 * @zakkster/lite-loglogn -- QA fake (F10): BigUniverse.test.js stand-in that HANGS, BOUNDED.
 * Records the pid of this file's process and of one extra descendant (one pid per line, in
 * hang-pids.txt beside this file) and holds both for at most CAP_MS, then ends on its own, so
 * a launcher that fails to kill the tree cannot leak a forever-process. Not a test file;
 * consumed only by test/WorkerFakes.test.js (gate 4 hang row).
 */

import test from 'node:test';
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const CAP_MS = 30000;
const PIDS = fileURLToPath(new URL('./hang-pids.txt', import.meta.url));

const kid = spawn(process.execPath, ['-e', 'setTimeout(() => {}, ' + CAP_MS + ')'], { stdio: 'ignore' });
appendFileSync(PIDS, process.pid + '\n' + kid.pid + '\n');

test('hang', () => new Promise((resolve) => setTimeout(resolve, CAP_MS)));
