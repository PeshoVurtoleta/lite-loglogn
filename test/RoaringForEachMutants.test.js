/**
 * @zakkster/lite-loglogn -- RoaringSet forEach mutant suite (0.8.0, PLAN-rfe task 7; DETERMINISTIC tier, no
 * timing assertion).
 *
 * The 19 row checks of _eachIn and the function guard of forEach, removed one at a time, and five bent walk bounds:
 * the chunk end in forEach (top), the empty chunk (dead), the restart key of a FULL chunk (from0) and the last bitmap
 * word, one short (last-word) and one over (past-end). A mutant is one substitution on the TEXT of ../LogLogN.js: the
 * anchor is a whole source line, found exactly once, and the clause is found exactly once in that line (S1-S3 become
 * `true`, the other checks and dead `false`; the guard line goes; the bounds as typed in ROWS). It is loaded as a
 * data: URL in a Worker under a 60 s kill timer and must be killed by its named FAIL row of a lane of
 * _roaring-foreach-worker.mjs; a kill by the timer, by a load error, by a throwing lane or by another row only is
 * a test failure. The UNMUTATED text goes through every lane the mutants use and must come back clean.
 * Lane W runs scenarios 0..299 here: each W mutant first differs at or below scenario 160.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startForEachJob } from './_roaring-foreach-worker.mjs';

const ROW_MS = 60000;
const POOL = 4;
const W_RANGE = [0, 300];

const SRC = readFileSync(new URL('../LogLogN.js', import.meta.url), 'utf8');
const LINES = SRC.split('\n');
const urlOf = (text) => 'data:text/javascript;base64,' + Buffer.from(text, 'utf8').toString('base64');

const L_GUARD = "        if (typeof fn !== 'function') throwRFn(fn);";
const L_SINGLE = '            return kind[m] === k && slots[m] === slot && this._mi(c) === m ? 65536 : slot + 1;';
const L_FULL = '                if (kind[m] !== k || this._mi(c) !== m) return lo + 1;';
const L_BITMAP = '                if (kind[m] !== k || slots[m] !== slot || this._mi(c) !== m) return ((w << 5) | t) + 1;';
const L_ARRAY = '                if (kind[m] !== k || slots[m] !== slot || a[base + i] !== x || i > card[m] || this._mi(c) !== m) return x + 1;';
const L_RUNS = '                if (kind[m] !== k || slots[m] !== slot || a[p] !== s || r > runs[m] || this._mi(c) !== m) return x + 1;';
const L_END = '                if (x > e) return x + 1;';
const L_NEXT = '            if (lo > 0xFFFF) { c = this._nextChunk(c + 1); lo = 0; }';
const L_ENTRY = '        if (k === 0 || lo > this._cMax[m]) return 65536;';
const L_FILL = '            for (; lo < 65536; lo++) {';
const L_WORDS = '                while (v === 0) { if (++w === 2048) return 65536; v = u32[b + w] | 0; }';

// [id, anchor line, clause, replacement, lane, killing row]
const ROWS = [
    ['S1', L_SINGLE, 'kind[m] === k', 'true', 'S', 'S promote'],
    ['S2', L_SINGLE, 'slots[m] === slot', 'true', 'S', 'S replaced'],
    ['S3', L_SINGLE, 'this._mi(c) === m', 'true', 'S', 'S two pages'],
    ['F1', L_FULL, 'kind[m] !== k', 'false', 'W', 'W scenario'],
    ['F2', L_FULL, 'this._mi(c) !== m', 'false', 'P', 'P full'],
    ['B1', L_BITMAP, 'kind[m] !== k', 'false', 'W', 'W scenario'],
    ['B2', L_BITMAP, 'slots[m] !== slot', 'false', 'W', 'W scenario'],
    ['B3', L_BITMAP, 'this._mi(c) !== m', 'false', 'P', 'P bitmap'],
    ['A1', L_ARRAY, 'kind[m] !== k', 'false', 'W', 'W scenario'],
    ['A2', L_ARRAY, 'slots[m] !== slot', 'false', 'W', 'W scenario'],
    ['A3', L_ARRAY, 'a[base + i] !== x', 'false', 'W', 'W scenario'],
    ['A4', L_ARRAY, 'i > card[m]', 'false', 'W', 'W scenario'],
    ['A5', L_ARRAY, 'this._mi(c) !== m', 'false', 'P', 'P small'],
    ['R1', L_RUNS, 'kind[m] !== k', 'false', 'W', 'W scenario'],
    ['R2', L_RUNS, 'slots[m] !== slot', 'false', 'W', 'W scenario'],
    ['R3', L_RUNS, 'a[p] !== s', 'false', 'W', 'W scenario'],
    ['R4', L_RUNS, 'r > runs[m]', 'false', 'W', 'W scenario'],
    ['R5', L_RUNS, 'this._mi(c) !== m', 'false', 'P', 'P runs'],
    ['R6', L_END, 'x > e', 'false', 'W', 'W scenario'],
    ['guard', L_GUARD, L_GUARD, '', 'G', 'G undefined-empty'],
    ['top', L_NEXT, 'lo > 0xFFFF', 'lo >= 0xFFFF', 'T', 'T restart-at-top'],
    ['dead', L_ENTRY, 'k === 0', 'false', 'T', 'T empty-chunk'],
    ['from0', L_FILL, 'for (;', 'for (lo = 0;', 'T', 'T fill-chunk'],
    ['last-word', L_WORDS, '2048', '2047', 'R', 'R direct bitmap'],
    ['past-end', L_WORDS, '2048', '2049', 'R', 'R direct two-bitmaps'],
];
const CONTROLS = [...new Set(ROWS.map((r) => r[4]))];

const found = (line) => LINES.filter((l) => l === line).length;
const inLine = (line, clause) => line.split(clause).length - 1;

function mutated([, line, clause, repl]) {
    const out = LINES.slice();
    out[out.indexOf(line)] = line.replace(clause, () => repl);
    return out.join('\n');
}

// at most POOL jobs at once
const queue = [];
const later = (src, lane) => new Promise((res) => queue.push(() => startForEachJob(src, [lane], ROW_MS, W_RANGE).then(res)));
const clean = new Map(CONTROLS.map((lane) => [lane, later(urlOf(SRC), lane)]));
const jobs = ROWS.map((r) => (found(r[1]) === 1 ? later(urlOf(mutated(r)), r[4]) : null));
let next = 0;
const runner = async () => { while (next < queue.length) await queue[next++](); };
for (let i = 0; i < POOL; i++) runner();

test('every anchor line occurs exactly once in ../LogLogN.js and holds its clause once; 25 mutants, ids unique', () => {
    assert.deepEqual(ROWS.filter((r) => found(r[1]) !== 1).map((r) => r[0] + ' lines ' + found(r[1])), []);
    assert.deepEqual(ROWS.filter((r) => inLine(r[1], r[2]) !== 1).map((r) => r[0] + ' clauses ' + inLine(r[1], r[2])), []);
    assert.equal(new Set(ROWS.map((r) => r[0])).size, ROWS.length);
    assert.equal(ROWS.length, 25);
});

for (const lane of CONTROLS) {
    test('control ' + lane + ': the unmutated text comes back clean', async () => {
        const r = await clean.get(lane);
        assert.deepEqual(r.fails, [], r.fails.slice(0, 20).join('\n'));
        assert.equal(r.kill, null);
    });
}

ROWS.forEach((row, i) => {
    test('mutant ' + row[0] + ': killed by ' + row[5], async (t) => {
        assert.notEqual(jobs[i], null, 'anchor lines ' + found(row[1]));
        const r = await jobs[i];
        const named = r.fails.filter((f) => f.startsWith('FAIL ' + row[5] + ' '));
        t.diagnostic(named[0] || 'no named row');
        assert.equal(r.kill, 'row', 'kill ' + r.kill + '\n' + r.fails.slice(0, 20).join('\n'));
        assert.ok(named.length > 0, 'not killed by ' + row[5] + '; rows:\n' + r.fails.slice(0, 20).join('\n'));
        assert.deepEqual(r.fails.filter((f) => f.startsWith('FAIL job:') || f.startsWith('FAIL threw ')), []);
    });
});
