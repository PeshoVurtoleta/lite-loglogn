/**
 * @zakkster/lite-loglogn -- RoaringSet counting kernels (PLAN-isx task 5, ASSERTIONS 2-4; DETERMINISTIC tier, no
 * timing assertion): table A = array x bitmap (_intersectArrayBitmap), table B = bitmap x bitmap
 * (_intersectBitmapBitmap + csAnd32), table C (below B) = array x array merge (_mergeArrayArray, called by
 * _intersectArrayArray). The tables are independent (own rows, anchors, mutants, reach probe): any section can be
 * deleted without touching the others.
 *
 * Expected values are typed by hand from the plan's tables and ALSO counted from a JS Set of the keys added; none comes
 * from the engine. Every row asserts the container kinds read from dump().
 *
 * Rows run through the public intersectionSize / intersects in both argument orders, on three layouts (direct,
 * direct x paged, paged with different pageBits) and with equal or different container slots (a decoy container, in a
 * chunk the other set does not hold, fills the slot a wrong slot number would read). The early-stop rows call the
 * private kernels with read-counting Proxies.
 *
 * Mutants: one substitution each on the text of ../LogLogN.js, anchor found exactly once, loaded as a data: URL. The
 * sets are built once by the real class and re-pointed at the mutant's prototype, so every row runs on the mutant; the
 * named row must be among the failures and no row may throw. Fixed seed (LOGLOGN_SEED is not read).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RoaringSet } from '../LogLogN.js';

const SRC = readFileSync(new URL('../LogLogN.js', import.meta.url), 'utf8');
const dataUrl = (text) => 'data:text/javascript;base64,' + Buffer.from(text, 'utf8').toString('base64');
const hits = (anchor) => SRC.split(anchor).length - 1;
const loadText = async (text) => (await import(dataUrl(text))).RoaringSet;
async function patched(anchor, clause, replacement) {
    assert.equal(hits(anchor), 1, 'anchor count of ' + JSON.stringify(anchor));
    assert.equal(anchor.split(clause).length - 1, 1, 'clause count of ' + JSON.stringify(clause));
    const bent = anchor.replace(clause, () => replacement);
    return loadText(SRC.replace(anchor, () => bent));
}

// run fn with the sets re-pointed at class C's prototype
function asClass(C, sets, fn) {
    for (const s of sets) Object.setPrototypeOf(s, C.prototype);
    try { return fn(); } finally { for (const s of sets) Object.setPrototypeOf(s, RoaringSet.prototype); }
}

// a typed array that counts its element reads
function counted(arr) {
    const c = { n: 0 };
    c.p = new Proxy(arr, { get(t, k) { if (typeof k === 'string' && /^\d+$/.test(k)) c.n++; return t[k]; } });
    return c;
}

const U = 1 << 20;                                                   // 16 chunks: pb1 and pb2 with 2 pages are paged
const TARGET = 9, DECOY_A = 2, DECOY_B = 3, BASE = TARGET * 65536;
const LAYOUTS = [['direct', null, null], ['direct x paged', null, [2, 1]], ['paged pb1 x pb2', [2, 1], [2, 2]]];

function mkSet(lay, maxSmall = 16) {
    const s = lay === null ? new RoaringSet(U, maxSmall, 2) : new RoaringSet(U, maxSmall, 2, lay[0], lay[1]);
    assert.equal(s.paged, lay !== null, 'layout');
    return s;
}
function addChunk(s, chunk, keys) { for (const k of keys) s.add(chunk * 65536 + k); }
function wordKeys(words) {
    const out = [];
    for (let w = 0; w < 2048; w++) for (let b = 0; b < 32; b++) if ((words[w] >>> b) & 1) out.push(w * 32 + b);
    return out;
}
const words = (f) => { const a = new Uint32Array(2048); for (let w = 0; w < 2048; w++) a[w] = f(w >>> 5, w & 31) >>> 0; return a; };
const bits = (...b) => b.reduce((m, x) => (m | (1 << x)) >>> 0, 0);
const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const kindsOf = (s) => s.dump().chunks.map((c) => c.chunk + ':' + c.kind).join(' ');
const slotOf = (s, chunk) => s._slot[s._mi(chunk)];
// |A n B| counted from a Set of A's keys
function setCount(keysA, keysB) { const s = new Set(keysA); let n = 0; for (const k of keysB) if (s.has(k)) n++; return n; }

// public rows: both orders, intersectionSize and intersects
function publicFails(C, r, out) {
    asClass(C, r.a === r.b ? [r.a] : [r.a, r.b], () => {
        for (const [p, q, o] of [[r.a, r.b, ''], [r.b, r.a, ' swapped']]) {
            const got = p.intersectionSize(q);
            if (got !== r.want) out.push({ row: r.name, msg: o + ' intersectionSize ' + got + ' want ' + r.want });
            const any = p.intersects(q);
            if (any !== r.want > 0) out.push({ row: r.name, msg: o + ' intersects ' + any });
        }
    });
}

function tableFails(C, publicRows, privateRows) {
    const out = [];
    for (const r of publicRows) {
        try { publicFails(C, r, out); } catch (e) { out.push({ row: r.name, threw: true, msg: String(e && e.stack) }); }
    }
    for (const r of privateRows) {
        try {
            const got = r.run(C);
            if (JSON.stringify(got) !== JSON.stringify(r.want)) out.push({ row: r.name, msg: JSON.stringify(got) + ' want ' + JSON.stringify(r.want) });
        } catch (e) { out.push({ row: r.name, threw: true, msg: String(e && e.stack) }); }
    }
    return out;
}
const show = (fails) => fails.slice(0, 20).map((f) => f.row + ': ' + f.msg).join('\n');

function mutantTests(table, rows, publicRows, privateRows) {
    test(table + ': mutant anchors each found once; ' + rows.length + ' mutants, ids unique', () => {
        assert.deepEqual(rows.filter((m) => hits(m[1]) !== 1).map((m) => m[0] + ' hits ' + hits(m[1])), []);
        assert.equal(new Set(rows.map((m) => m[0])).size, rows.length);
    });
    for (const [id, anchor, clause, repl, killer] of rows) {
        test(table + ' mutant ' + id + ': killed by "' + killer + '"', async () => {
            assert.ok([...publicRows, ...privateRows].some((r) => r.name === killer), 'no row ' + killer);
            const fails = tableFails(await patched(anchor, clause, repl), publicRows, privateRows);
            assert.deepEqual(fails.filter((f) => f.threw), [], show(fails.filter((f) => f.threw)));
            assert.ok(fails.some((f) => f.row === killer), 'not killed by ' + killer + '; failures:\n' + show(fails));
        });
    }
}

// =====================================================================================================================
// TABLE A -- array x bitmap. Bitmap: bits {0, 7, 31} of all 2,048 words (6,144 keys).
// =====================================================================================================================

const A_BITMAP = wordKeys(words(() => bits(0, 7, 31)));
const A_DECOY_BM = wordKeys(words((g, w) => (w & 1) === 0 ? 0xFFFFFFFF : 0));   // even words only

// [id, keys, want (hand), kind, maxSmall]
const A_CASES = [
    ['n2', [31, 65535], 2, 'small', 16],
    ['n64', seq(64, (i) => 1024 * i + 31), 64, 'small', 16],                      // all bit 31
    ['n65', seq(65, (i) => 992 * i + (i & 1 ? 31 : 30)), 32, 'array', 16],        // odd i hit: 32 of 0..64
    ['n4096 16i+15', seq(4096, (i) => 16 * i + 15), 2048, 'array', 16],           // bit 15 or 31: odd i hit
    ['n4096 16i', seq(4096, (i) => 16 * i), 2048, 'array', 16],                   // bit 0 or 16: even i hit
    ['n2 maxSmall 0', [31, 65535], 2, 'array', 0],
    // for the early-stop loop: 992i + 16 is bit 16, never set; then one hit, at the first or at the last key only
    ['n65 none', seq(65, (i) => 992 * i + 16), 0, 'array', 16],
    ['n65 first', seq(65, (i) => i === 0 ? 31 : 992 * i + 16), 1, 'array', 16],
    ['n65 last', seq(65, (i) => i === 64 ? 65535 : 992 * i + 16), 1, 'array', 16],
];

// slot arrangements: eq = array slot == bitmap slot; diffA = the array sits behind a decoy array; diffB = the bitmap
// does not sit in slot 0, and slot 0 of its set holds a decoy bitmap
function buildA(c, slots, layName, la, lb) {
    const [id, keys, want, kind, maxSmall] = c;
    const arr = mkSet(la, maxSmall), bm = mkSet(lb, maxSmall);
    if (slots === 'diffA') addChunk(arr, DECOY_A, seq(keys.length, (i) => 16 * i + 1));    // bit 1 / 17: never set
    addChunk(arr, TARGET, keys);
    if (slots === 'diffB') { addChunk(bm, TARGET, A_BITMAP); addChunk(bm, DECOY_B, A_DECOY_BM); }
    else { addChunk(bm, DECOY_B, A_DECOY_BM); addChunk(bm, TARGET, A_BITMAP); }
    const name = id + ' ' + slots + ' ' + layName;
    return { name, id, slots, a: arr, b: bm, want, kind, keys, decoy: slots === 'diffA' };
}
const A_ROWS = [];
for (const c of A_CASES) for (const slots of ['eq', 'diffA', 'diffB']) for (const lay of LAYOUTS) A_ROWS.push(buildA(c, slots, ...lay));

const aRow = (id, slots = 'eq') => A_ROWS.find((r) => r.name === id + ' ' + slots + ' direct');

// private call of _intersectArrayBitmap on a built row: [returned, reads of uA, reads of uB]
function aPrivate(C, r, stopAtOne) {
    const m = r.a._mi(TARGET);
    const small = r.kind === 'small';
    const uA = counted(small ? r.a._sData : r.a._lU16), uB = counted(r.b._lU32);
    const base = r.a._slot[m] * (small ? 64 : 4096);
    const got = C.prototype._intersectArrayBitmap(base, r.keys.length, slotOf(r.b, TARGET), stopAtOne, uA.p, uB.p);
    return [got, uA.n, uB.n];
}
const aOne = (C, key) => {                                        // n = 1 is SINGLE in the public API
    const r = aRow('n2');
    return C.prototype._intersectArrayBitmap(0, 1, slotOf(r.b, TARGET), false, Uint16Array.of(key), r.b._lU32);
};
const A_PRIVATE = [
    { name: 'private n1 key 31', want: 1, run: (C) => aOne(C, 31) },
    { name: 'private n1 key 30', want: 0, run: (C) => aOne(C, 30) },
    { name: 'stop A first key', want: [1, 1, 1], run: (C) => aPrivate(C, aRow('n64'), true) },
    { name: 'reads A n64', want: [64, 64, 64], run: (C) => aPrivate(C, aRow('n64'), false) },
    { name: 'reads A n4096', want: [2048, 4096, 4096], run: (C) => aPrivate(C, aRow('n4096 16i'), false) },
    { name: 'reads A n65 diffA', want: [32, 65, 65], run: (C) => aPrivate(C, aRow('n65', 'diffA'), false) },
];

test('table A rows: hand values == Set counts, kinds from dump(), slot arrangements', () => {
    for (const r of A_ROWS) {
        assert.equal(setCount(A_BITMAP, r.keys), r.want, r.name + ' Set count');
        assert.equal(r.a.size, r.keys.length * (r.decoy ? 2 : 1), r.name + ' array size');
        assert.equal(r.b.size, 6144 + 32768, r.name + ' bitmap size');
        assert.equal(kindsOf(r.a), (r.decoy ? DECOY_A + ':' + r.kind + ' ' : '') + TARGET + ':' + r.kind, r.name + ' array kinds');
        assert.equal(kindsOf(r.b), DECOY_B + ':bitmap ' + TARGET + ':bitmap', r.name + ' bitmap kinds');
        const sA = slotOf(r.a, TARGET), sB = slotOf(r.b, TARGET);
        if (r.slots === 'eq') assert.equal(sA, sB, r.name + ' slots equal');
        else assert.notEqual(sA, sB, r.name + ' slots differ');
        if (r.slots === 'diffA') assert.equal(slotOf(r.a, DECOY_A), 0, r.name + ' decoy array in slot 0');
        if (r.slots === 'diffB') {
            assert.equal(slotOf(r.b, DECOY_B), 0, r.name + ' decoy bitmap in slot 0');
            assert.equal((sB + 1) * 2048, r.b._lU32.length, r.name + ' target bitmap in the last slot');
        }
    }
});

test('table A: public and private rows on the real engine', () => {
    const fails = tableFails(RoaringSet, A_ROWS, A_PRIVATE);
    assert.deepEqual(fails, [], show(fails));
    for (const [id, , want] of A_CASES) console.log('# A ' + id + ': want ' + want + ' got ' + aRow(id).a.intersectionSize(aRow(id).b));
});

const A_IF = '        if (!stopAtOne) {\n';
const A_LOOP = '            for (let i = 0; i < lenA; i++) {\n                const lo = uA[baseA + i];\n';
const A_ADD = '                count += (uB[bBase + (lo >>> 5)] >>> (lo & 31)) & 1;\n';
const A_HEAD = A_LOOP + A_ADD;
// the early-stop loop (run by intersects)
const S_IF = '            if ((uB[bBase + (lo >>> 5)] & (1 << (lo & 31))) !== 0)';
const S_HEAD = '        for (let i = 0; i < lenA; i++) {\n            const lo = uA[baseA + i];\n' + S_IF;

test('table A reach probe: +1 in the branch-free loop\'s return reads high by 1 per array x bitmap chunk on every row', async () => {
    const tail = A_ADD + '            }\n            return count;\n';
    const C = await patched(tail, 'return count;', 'return count + 1;');
    let n = 0;
    for (const r of A_ROWS) {
        asClass(C, [r.a, r.b], () => {
            assert.equal(r.a.intersectionSize(r.b), r.want + 1, r.name);
            assert.equal(r.b.intersectionSize(r.a), r.want + 1, r.name + ' swapped');
        });
        n += 2;
    }
    console.log('# A reach probe: ' + n + ' of ' + A_ROWS.length * 2 + ' calls read want + 1');
});

// [id, anchor, clause, replacement, killing row]
mutantTests('table A', [
    ['lo & 15', A_ADD, 'lo & 31', 'lo & 15', 'n64 eq direct'],
    ['lo >>> 4', A_ADD, 'lo >>> 5', 'lo >>> 4', 'n2 diffB direct'],   // key 65535 reads past _lU32 (last slot)
    ['& 1 dropped', A_ADD, ' & 1;', ';', 'n65 eq direct'],
    ['last key skipped', A_HEAD, 'i < lenA', 'i < lenA - 1', 'n64 eq direct'],
    ['bBase dropped', A_ADD, 'bBase + ', '', 'n2 diffB direct'],
    ['baseA dropped', A_HEAD, 'baseA + i', 'i', 'n2 diffA direct'],
    ['guard true', A_IF, '!stopAtOne', 'true', 'stop A first key'],
    ['stop: last key skipped', S_HEAD, 'i < lenA', 'i < lenA - 1', 'n65 last eq direct'],
    ['stop: first key skipped', S_HEAD, 'let i = 0', 'let i = 1', 'n65 first eq direct'],
    ['stop: only 64 keys read', S_HEAD, 'i < lenA', 'i < lenA && i < 64', 'n65 last eq direct'],
    ['stop: bBase dropped', S_IF, 'bBase + ', '', 'n65 none diffB direct'],   // slot 0 holds the even-words decoy
    ['stop: baseA dropped', S_HEAD, 'baseA + i', 'i', 'n65 first diffA direct'],
    ['stop: wrong shift', S_IF, 'lo & 31', 'lo & 15', 'n65 none eq direct'],
], A_ROWS, A_PRIVATE);

// =====================================================================================================================
// TABLE B -- bitmap x bitmap. A group is 32 words (one summary word); a full group has all 32 words non-zero in both.
// =====================================================================================================================

const R1A = () => bits(0, 1, 31), R1B = () => bits(2, 3, 31);
// [id, A(g, w), B(g, w), want (hand), full groups (hand)]
const B_CASES = [
    ['row1', R1A, R1B, 2048, 64],
    ['row2', () => bits(0, 2, 4), () => bits(1, 3, 5), 0, 64],
    ['row3', R1A, (g, w) => w === g % 32 ? 0 : R1B(), 1984, 0],
    ...[0, 31, 32, 63].map((G) => ['row4 G=' + G, R1A, (g, w) => w === 31 && g !== G ? 0 : R1B(), 1985, 1]),
    ['row5', (g, w) => g === 0 && w === 0 ? 0xFFFFFFFE : 0xFFFFFFFF, (g, w) => g === 63 && w === 31 ? 0x7FFFFFFF : 0xFFFFFFFF, 65534, 64],
    // groups j = 0..32 share j all-ones words, the rest non-empty but disjoint; groups 33..63 empty
    ['row6', (g, w) => g > 32 ? 0 : (w < g ? 0xFFFFFFFF : 1), (g, w) => g > 32 ? 0 : (w < g ? 0xFFFFFFFF : 2), 16896, 33],
    ...seq(32, (p) => ['pos ' + p, (g, w) => w === p ? 0xFFFFFFFF : bits(0, 1), (g, w) => w === p ? 0xFFFFFFFF : bits(2, 3), 2048, 64]),
];

// full groups counted from the key sets: word w is held when the set has a key in it
function setFullGroups(keysA, keysB) {
    const a = new Set(keysA.map((k) => k >>> 5)), b = new Set(keysB.map((k) => k >>> 5));
    let n = 0;
    for (let g = 0; g < 64; g++) {
        let w = 0;
        while (w < 32 && a.has(g * 32 + w) && b.has(g * 32 + w)) w++;
        if (w === 32) n++;
    }
    return n;
}

const B_DECOY = wordKeys(words((g, w) => (w & 1) === 0 ? 0xFFFFFFFF : 0));   // even words only

// eq: no decoy, both targets take the same slot. diff: A = target then decoy, B = decoy then target, so the two target
// slots differ and A's slot at B's slot number holds A's decoy
function buildBPair(keysA, keysB, slots, la, lb) {
    const a = mkSet(la), b = mkSet(lb);
    addChunk(a, TARGET, keysA);
    if (slots === 'diff') { addChunk(a, DECOY_A, B_DECOY); addChunk(b, DECOY_B, B_DECOY); }
    addChunk(b, TARGET, keysB);
    return { a, b };
}

const B_ROWS = [];
for (const [id, fa, fb, want, full] of B_CASES) {
    const keysA = wordKeys(words(fa)), keysB = wordKeys(words(fb));
    const inSet = setCount(keysA, keysB), fullInSet = setFullGroups(keysA, keysB);
    for (const slots of ['eq', 'diff']) for (const [layName, la, lb] of LAYOUTS) {
        B_ROWS.push({ name: id + ' ' + slots + ' ' + layName, id, slots, want, full, inSet, fullInSet, sizes: [keysA.length, keysB.length], ...buildBPair(keysA, keysB, slots, la, lb) });
    }
}
{
    const keysA = wordKeys(words(R1A));
    for (const [layName, la] of [['direct', null], ['paged pb1', [2, 1]], ['paged pb2', [2, 2]]]) {
        const a = mkSet(la);
        addChunk(a, TARGET, keysA);
        B_ROWS.push({ name: 'row7 self ' + layName, id: 'row7', slots: 'self', want: 6144, full: 64, inSet: setCount(keysA, keysA), fullInSet: setFullGroups(keysA, keysA), sizes: [6144, 6144], a, b: a });
    }
}

// 300 seeded pairs, one shared row name "random": densities 7 / 13 / 50 / 90 %, separate streams for A and B
function rng(seed) {                                                  // mulberry32, 32-bit exact
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return (t ^ (t >>> 14)) >>> 0;
    };
}
const DENSITY = [0.07, 0.13, 0.5, 0.9];
function drawKeys(next, d) {
    const lim = d * 4294967296, out = [];
    for (let k = 0; k < 65536; k++) if (next() < lim) out.push(k);
    return out;
}
const PAIRS = 300;
for (let i = 0; i < PAIRS; i++) {
    const d = DENSITY[i & 3];
    const keysA = drawKeys(rng(Math.imul(i + 1, 0x9e3779b1)), d), keysB = drawKeys(rng(Math.imul(i + 1, 0x85ebca6b) ^ 0x5bf03635), d);
    const slots = (i >>> 2) & 1 ? 'diff' : 'eq';
    const [, la, lb] = LAYOUTS[i % 3];
    const inSet = setCount(keysA, keysB);
    B_ROWS.push({ name: 'random', id: 'random', slots, want: inSet, full: setFullGroups(keysA, keysB), inSet, sizes: [keysA.length, keysB.length], ...buildBPair(keysA, keysB, slots, la, lb) });
}

const bRow = (name) => B_ROWS.find((r) => r.name === name);

// private call of _intersectBitmapBitmap on a built row: [returned, reads of uA, uB, sumA, sumB]
function bPrivate(C, r, stopAtOne) {
    const c = [counted(r.a._lU32), counted(r.b._lU32), counted(r.a._bSum), counted(r.b._bSum)];
    const got = C.prototype._intersectBitmapBitmap(slotOf(r.a, TARGET), slotOf(r.b, TARGET), stopAtOne, c[0].p, c[1].p, c[2].p, c[3].p);
    return [got, c[0].n, c[1].n, c[2].n, c[3].n];
}
const B_PRIVATE = [
    { name: 'stop B row1 first word', want: [1, 1, 1, 1, 1], run: (C) => bPrivate(C, bRow('row1 eq direct'), true) },
    { name: 'reads B row1', want: [2048, 2048, 2048, 64, 64], run: (C) => bPrivate(C, bRow('row1 eq direct'), false) },
    { name: 'no-stop B row3 reads', want: [1984, 1984, 1984, 64, 64], run: (C) => bPrivate(C, bRow('row3 eq direct'), false) },
];

test('table B rows: hand values == Set counts, kinds from dump(), slot arrangements', () => {
    for (const r of B_ROWS) {
        assert.equal(r.inSet, r.want, r.name + ' Set count');
        if (r.fullInSet !== undefined) assert.equal(r.fullInSet, r.full, r.name + ' full groups from the Set');
        assert.ok(r.sizes[0] > 4096 && r.sizes[1] > 4096, r.name + ' sizes ' + r.sizes);
        const decoys = r.slots === 'diff';
        for (const [s, decoy] of [[r.a, DECOY_A], [r.b, DECOY_B]]) {
            assert.equal(kindsOf(s), (decoys ? decoy + ':bitmap ' : '') + TARGET + ':bitmap', r.name + ' kinds');
        }
        const sA = slotOf(r.a, TARGET), sB = slotOf(r.b, TARGET);
        if (!decoys) assert.equal(sA, sB, r.name + ' slots equal');
        else {
            assert.notEqual(sA, sB, r.name + ' slots differ');
            assert.equal(slotOf(r.a, DECOY_A), sB, r.name + ' A decoy in B\'s slot number');
        }
    }
});

test('table B coverage: the random pairs hold many full and many partial groups', () => {
    const rnd = B_ROWS.filter((r) => r.id === 'random');
    const full = rnd.reduce((n, r) => n + r.full, 0), all = PAIRS * 64;
    console.log('# B random: ' + rnd.length + ' pairs, full groups ' + full + ' of ' + all + ', diff-slot pairs ' + rnd.filter((r) => r.slots === 'diff').length);
    assert.equal(rnd.length, PAIRS);
    // nominal full-group fraction over the four densities is about 0.62 (1 - (1 - d)^32 per word, to the 64th power)
    assert.ok(full >= all / 2, 'full ' + full);
    assert.ok(all - full >= all / 4, 'partial ' + (all - full));
});

test('table B: public and private rows on the real engine', () => {
    const fails = tableFails(RoaringSet, B_ROWS, B_PRIVATE);
    assert.deepEqual(fails, [], show(fails));
    for (const [id, , , want, full] of B_CASES) {
        const r = bRow(id + ' eq direct');
        console.log('# B ' + id + ': want ' + want + ' got ' + r.a.intersectionSize(r.b) + ', full groups ' + full);
    }
    console.log('# B row7 self: want 6144 got ' + bRow('row7 self direct').a.intersectionSize(bRow('row7 self direct').a) + ', full groups 64');
});

const B_CALL = '                count += csAnd32(uA, bA + (s1 << 5), uB, bB + (s1 << 5));\n';
const B_FULL = '            const full = sumA[sA + s1] & sumB[sB + s1];\n';
const B_IF = '            if (full === -1 && !stopAtOne) {\n';
const B_ONES = 'b = uA[i] & uB[k]; c = uA[i + 1] & uB[k + 1]; u = ones ^ b; tA = (ones & b) | (u & c); ones = u ^ c;';
const B_TWOS = 'u = twos ^ tA; fA = (twos & tA) | (u & tB); twos = u ^ tB;';
const B_FOURS = 'u = fours ^ fA; e8 = (fours & fA) | (u & fB); fours = u ^ fB;';
const B_SUM = 'return n8 * 8 + popcnt32(fours) * 4 + popcnt32(twos) * 2 + popcnt32(ones);';

test('table B reach probe: count += 1 + csAnd32( reads high by the full-group number on every row', async () => {
    const C = await patched(B_CALL, 'count += ', 'count += 1 + ');
    let calls = 0, extra = 0;
    for (const r of B_ROWS) {
        asClass(C, r.a === r.b ? [r.a] : [r.a, r.b], () => {
            assert.equal(r.a.intersectionSize(r.b), r.want + r.full, r.name);
            assert.equal(r.b.intersectionSize(r.a), r.want + r.full, r.name + ' swapped');
        });
        calls += 2;
        extra += r.full;
    }
    console.log('# B reach probe: ' + calls + ' calls read want + full groups; full groups summed over rows ' + extra);
});

mutantTests('table B', [
    ['uB[k + 4] for uB[k + 5]', 'uB[k + 5]', 'k + 5', 'k + 4', 'pos 5 eq direct'],
    ['fours term dropped', B_SUM, ' + popcnt32(fours) * 4', '', 'row6 eq direct'],
    ['twos term dropped', B_SUM, ' + popcnt32(twos) * 2', '', 'row6 eq direct'],
    ['ones term dropped', B_SUM, ' + popcnt32(ones)', '', 'row6 eq direct'],
    ['n8 * 4', B_SUM, 'n8 * 8', 'n8 * 4', 'row1 eq direct'],
    // carry halves: the (u & x) half fires on row1 (empty accumulator); the other half needs a set accumulator
    ['ones carry: (ones & b) dropped', B_ONES, '(ones & b) | ', '', 'random'],
    ['ones carry: (u & c) dropped', B_ONES, ' | (u & c)', '', 'row1 eq direct'],
    ['twos carry: (twos & tA) dropped', B_TWOS, '(twos & tA) | ', '', 'random'],
    ['twos carry: (u & tB) dropped', B_TWOS, ' | (u & tB)', '', 'row1 eq direct'],
    ['fours carry: (fours & fA) dropped', B_FOURS, '(fours & fA) | ', '', 'random'],
    ['fours carry: (u & fB) dropped', B_FOURS, ' | (u & fB)', '', 'row1 eq direct'],
    ['i + 24', 'const e = i + 32;', 'i + 32', 'i + 24', 'row1 eq direct'],
    ['s1 << 4 on A', B_CALL, 'bA + (s1 << 5)', 'bA + (s1 << 4)', 'row6 eq direct'],
    ['s1 << 4 on B', B_CALL, 'bB + (s1 << 5)', 'bB + (s1 << 4)', 'row6 eq direct'],
    ['continue dropped', B_CALL + '                continue;\n', '                continue;\n', '', 'row1 eq direct'],
    ['sumB read from sumA', B_FULL, 'sumB[', 'sumA[', 'row1 diff direct'],
    ['=== -1 to !== 0', B_IF, '=== -1', '!== 0', 'no-stop B row3 reads'],
    ['!stopAtOne dropped', B_IF, ' && !stopAtOne', '', 'stop B row1 first word'],
], B_ROWS, B_PRIVATE);

// =====================================================================================================================
// TABLE C -- array x array (PLAN-isx hunk C, C-4 to C-7, G-18). With cardinalities lo <= hi and !stopAtOne, hi < 8 lo
// takes _mergeArrayArray; else (and always with stopAtOne) the galloping merge of _intersectArrayArray.
// =====================================================================================================================

const cSeq = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const cRun = (from, n) => cSeq(n, (i) => from + i);
const cBlocks = (at) => cSeq(1600, (i) => 64 * (i >>> 4) + at + (i & 15));      // 100 blocks of 16
const cEnds = (odd) => [0, ...cSeq(998, (i) => 2 * (i + 1) + odd), 65535];

// [id, keys of a, keys of b, want (hand)]
const C_CASES = [
    // lo = 100, so the cut is at 800 keys: 799 merges, 800 and 801 gallop; 16i <= 799 for i < 50, 16 x 50 = 800
    ['cut 799', cSeq(100, (i) => 16 * i), cRun(0, 799), 50],
    ['cut 800', cSeq(100, (i) => 16 * i), cRun(0, 800), 50],
    ['cut 801', cSeq(100, (i) => 16 * i), cRun(0, 801), 51],
    // far on the gallop side (16x and more)
    ...[1599, 1600, 1601].map((n) => ['cut ' + n, cSeq(100, (i) => 16 * i), cRun(0, n), 100]),
    ['disjoint ranges', cRun(0, 100), cRun(60000, 100), 0],
    ['odd-even 1000', cSeq(1000, (i) => 2 * i), cSeq(1000, (i) => 2 * i + 1), 0],
    ['last match', [...cSeq(999, (i) => 2 * i), 65535], [...cSeq(999, (i) => 2 * i + 1), 65535], 1],
    ['both ends', cEnds(0), cEnds(1), 2],
    ['blocks', cBlocks(0), cBlocks(8), 800],
    ['self 4096', cRun(0, 4096), cRun(0, 4096), 4096],
    ['shift 4096', cRun(0, 4096), cRun(1, 4096), 4095],
    ['self 3i 65', cSeq(65, (i) => 3 * i), cSeq(65, (i) => 3 * i), 65],
    ['self 1000i 64', cSeq(64, (i) => 1000 * i + 31), cSeq(64, (i) => 1000 * i + 31), 64],
    ['992i 64 x 65', cSeq(64, (i) => 992 * i), cSeq(65, (i) => 992 * i), 64],
    // skip edges, not in C-4: the 4th key EQUALS the other cursor's key (first two), and the key right after a skip hits
    ['edge skip A', [0, 1, 2, 3], [3, 4, 5, 6, 7], 1],
    ['edge skip B', [3, 10], [0, 1, 2, 3, 4], 1],
    ['edge skip 5', [0, 1, 2, 3, 4], [4, 5, 6, 7, 8], 1],
];
const C_GRID_WANT = (a, b) => Math.min(a, Math.ceil(b / 2));

// decoy container of n keys, in the slot a dropped base reads; up to 65 keys it shares nothing with {992i}
const cDecoy = (n) => cSeq(n, n <= 65 ? (i) => 992 * i + 1 : (i) => 16 * i + 1);
// maxSmall pairs by the sizes: a chunk of <= 64 keys is small with maxSmall 16 and a slot array with maxSmall 0
function cVariants(na, nb) {
    if (na <= 64 && nb <= 64) return [[16, 16], [16, 0], [0, 0]];
    return na <= 64 || nb <= 64 ? [[16, 16], [0, 0]] : [[16, 16]];
}
const cKind = (n, ms) => (n <= 64 && ms > 0 ? 'small' : 'array');
const C_SLOTS = ['eq', 'decoyA', 'decoyB'];

function buildC(id, keysA, keysB, want, ms, slots, lay) {
    const [layName, la, lb] = lay;
    const a = mkSet(la, ms[0]), b = mkSet(lb, ms[1]);
    if (slots === 'decoyA') addChunk(a, DECOY_A, cDecoy(keysA.length));
    if (slots === 'decoyB') addChunk(b, DECOY_B, cDecoy(keysB.length));
    addChunk(a, TARGET, keysA);
    addChunk(b, TARGET, keysB);
    const name = id + ' ms' + ms[0] + 'x' + ms[1] + ' ' + slots + ' ' + layName;
    return { name, id, slots, a, b, want, keysA, keysB, kinds: [cKind(keysA.length, ms[0]), cKind(keysB.length, ms[1])] };
}

const C_ROWS = [];
for (const [id, keysA, keysB, want] of C_CASES) {
    for (const ms of cVariants(keysA.length, keysB.length)) {
        for (const slots of C_SLOTS) for (const lay of LAYOUTS) C_ROWS.push(buildC(id, keysA, keysB, want, ms, slots, lay));
    }
}
// the grid a, b = 2..9 (a or b = 1 is SINGLE: private rows below); the layout rotates with the cell and the variant
for (let na = 2; na <= 9; na++) for (let nb = 2; nb <= 9; nb++) {
    cVariants(na, nb).forEach((ms, v) => {
        for (const slots of C_SLOTS) {
            C_ROWS.push(buildC('grid ' + na + ' ' + nb, cSeq(na, (i) => 2 * i), cRun(0, nb), C_GRID_WANT(na, nb), ms, slots, LAYOUTS[(na + nb + v) % 3]));
        }
    });
}

// 300 seeded pairs, sizes 2..4,096 (log-uniform, so both sides of 8x occur). Separate streams: sizes, keys of a, of b
function cRng(seed) {                                                 // mulberry32, 32-bit exact
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return (t ^ (t >>> 14)) >>> 0;
    };
}
function cDraw(next, n, range) {
    const s = new Set();
    while (s.size < n) s.add(next() % range);
    return [...s].sort((x, y) => x - y);
}
const C_PAIRS = 300;
{
    const sizes = cRng(0x0c5eed01);
    const size = () => Math.min(4096, Math.floor(2 * Math.pow(2048.5, sizes() / 4294967296)));
    for (let i = 0; i < C_PAIRS; i++) {
        const na = size(), nb = size();
        const range = i & 1 ? 65536 : 2 * Math.max(na, nb);          // dense range: many matches
        const keysA = cDraw(cRng(Math.imul(i + 1, 0x9e3779b1)), na, range);
        const keysB = cDraw(cRng(Math.imul(i + 1, 0x85ebca6b) ^ 0x5bf03635), nb, range);
        const ms = (i & 6) === 6 ? [0, 0] : [16, 16];
        C_ROWS.push(buildC('random ' + i, keysA, keysB, setCount(keysA, keysB), ms, C_SLOTS[((i / 3) | 0) % 3], LAYOUTS[i % 3]));
    }
}

// ---- guarded private calls: a read outside [base, base + len) throws, and so does a side read more often than
// 4 (lenA + lenB) + 32 times (a merge that stops advancing)
class CGuard extends Error {}
function cGuarded(arr, base, len, budget, log) {
    let n = 0;
    return new Proxy(arr, { get(t, k) {
        if (typeof k === 'string' && /^\d+$/.test(k)) {
            const at = Number(k) - base;
            log.push(at);
            if (at < 0 || at >= len) throw new CGuard('read outside the container, at ' + at + ' of ' + len);
            if (++n > budget) throw new CGuard('read budget');
        }
        return t[k];
    } });
}
// a container as (array, base, len): from a built set, or from bare keys (base 8, the rest of the buffer is junk)
function cSide(s, kind) {
    const m = s._mi(TARGET);
    const small = kind === 'small';
    return [small ? s._sData : s._lU16, s._slot[m] * (small ? 64 : 4096), s._card[m] + 1];
}
function cBare(keys) {
    const buf = new Uint16Array(keys.length + 16).fill(1);
    buf.set(keys, 8);
    return [buf, 8, keys.length];
}
// [returned, first uA index read, reads of uA, reads of uB]
function cCall(C, x, y, stopAtOne) {
    const budget = 4 * (x[2] + y[2]) + 32;
    const logX = [], logY = [];
    const got = C.prototype._intersectArrayArray(x[1], x[2], y[1], y[2], stopAtOne,
        cGuarded(x[0], x[1], x[2], budget, logX), cGuarded(y[0], y[1], y[2], budget, logY));
    return [got, logX[0], logX.length, logY.length];
}
const C_GUARD = [];
for (const r of C_ROWS) {
    const x = cSide(r.a, r.kinds[0]), y = cSide(r.b, r.kinds[1]);
    C_GUARD.push({ name: 'guard ' + r.name, want: [r.want, r.want], run: (C) => [cCall(C, x, y, false)[0], cCall(C, y, x, false)[0]] });
}
for (let na = 1; na <= 9; na++) for (let nb = 1; nb <= 9; nb++) {
    if (na > 1 && nb > 1) continue;
    const x = cBare(cSeq(na, (i) => 2 * i)), y = cBare(cRun(0, nb)), want = C_GRID_WANT(na, nb);
    C_GUARD.push({ name: 'guard one ' + na + ' ' + nb, want: [want, want], run: (C) => [cCall(C, x, y, false)[0], cCall(C, y, x, false)[0]] });
}

const cRow = (id, slots = 'eq', ms = 'ms16x16') => {
    const r = C_ROWS.find((q) => q.name === id + ' ' + ms + ' ' + slots + ' direct');
    assert.ok(r !== undefined, 'no row ' + id);
    return r;
};
const cCallRow = (C, r, stopAtOne) => cCall(C, cSide(r.a, r.kinds[0]), cSide(r.b, r.kinds[1]), stopAtOne);
// the merge reads uA[i + 3] first, the galloping merge reads uA[0] first: [count, first uA index]. cut rows: lo = 100
const cPath = (C, n) => cCallRow(C, cRow('cut ' + n), false).slice(0, 2);
// stopAtOne, the first key shared: [returned, reads of uA, reads of uB]
const cStop = (C, id) => { const [got, , a, b] = cCallRow(C, cRow(id), true); return [got, a, b]; };
const C_PRIVATE = [
    { name: 'path 799', want: [50, 3], run: (C) => cPath(C, 799) },
    { name: 'path 800', want: [50, 0], run: (C) => cPath(C, 800) },
    { name: 'path 801', want: [51, 0], run: (C) => cPath(C, 801) },
    { name: 'path 1599', want: [100, 0], run: (C) => cPath(C, 1599) },
    { name: 'path 1600', want: [100, 0], run: (C) => cPath(C, 1600) },
    { name: 'path 1601', want: [100, 0], run: (C) => cPath(C, 1601) },
    // a = 0..99, b = 60000..60099, by hand. Every a key is below every b key: 25 skips of 4 on the smaller side,
    // one read of each side per skip. Swapped, each step first fails the uA skip (one read of each side), then takes
    // the uB skip (one read of each side): 25 x 2 = 50 reads per side
    { name: 'reads C disjoint', want: [0, 3, 25, 25], run: (C) => cCallRow(C, cRow('disjoint ranges'), false) },
    { name: 'reads C disjoint swapped', want: [0, 3, 50, 50], run: (C) => { const r = cRow('disjoint ranges'); return cCall(C, cSide(r.b, r.kinds[1]), cSide(r.a, r.kinds[0]), false); } },
    { name: 'stop C first key 65', want: [1, 1, 1], run: (C) => cStop(C, 'self 3i 65') },
    { name: 'stop C first key 4096', want: [1, 1, 1], run: (C) => cStop(C, 'self 4096') },
];

// like tableFails, with a guard trip kept apart from any other throw
function cFails(C, publicRows, privateRows) {
    const out = [];
    for (const r of publicRows) {
        try { publicFails(C, r, out); } catch (e) { out.push({ row: r.name, threw: true, msg: String(e && e.stack) }); }
    }
    for (const r of privateRows) {
        try {
            const got = r.run(C);
            if (JSON.stringify(got) !== JSON.stringify(r.want)) out.push({ row: r.name, msg: JSON.stringify(got) + ' want ' + JSON.stringify(r.want) });
        } catch (e) {
            if (e instanceof CGuard) out.push({ row: r.name, guard: true, msg: e.message });
            else out.push({ row: r.name, threw: true, msg: String(e && e.stack) });
        }
    }
    return out;
}

test('table C rows: hand values == Set counts, kinds from dump(), slot arrangements', () => {
    for (const r of C_ROWS) {
        assert.equal(setCount(r.keysA, r.keysB), r.want, r.name + ' Set count');
        for (const [s, side, keys, decoy] of [[r.a, 0, r.keysA, 'decoyA'], [r.b, 1, r.keysB, 'decoyB']]) {
            const kind = r.kinds[side];
            const chunk = side === 0 ? DECOY_A : DECOY_B;
            assert.equal(s.size, keys.length * (r.slots === decoy ? 2 : 1), r.name + ' size');
            assert.equal(kindsOf(s), (r.slots === decoy ? chunk + ':' + kind + ' ' : '') + TARGET + ':' + kind, r.name + ' kinds');
            if (r.slots === decoy) {
                assert.equal(slotOf(s, chunk), 0, r.name + ' decoy in slot 0');
                assert.notEqual(slotOf(s, TARGET), 0, r.name + ' target behind the decoy');
            }
        }
    }
});

test('table C coverage: the random pairs reach both sides of 8x, with matches', () => {
    const rnd = C_ROWS.filter((r) => r.id.startsWith('random '));
    const merge = rnd.filter((r) => Math.max(r.keysA.length, r.keysB.length) < 8 * Math.min(r.keysA.length, r.keysB.length)).length;
    const hit = rnd.filter((r) => r.want > 0).length, total = rnd.reduce((n, r) => n + r.want, 0);
    console.log('# C random: ' + rnd.length + ' pairs, merge ' + merge + ', gallop ' + (rnd.length - merge) + ', pairs with a match ' + hit + ', matches ' + total + '; rows ' + C_ROWS.length + ', guard rows ' + C_GUARD.length);
    assert.equal(rnd.length, C_PAIRS);
    assert.ok(merge >= 100, 'merge ' + merge);
    assert.ok(rnd.length - merge >= 100, 'gallop ' + (rnd.length - merge));
    assert.ok(hit >= 200, 'pairs with a match ' + hit);
});

test('table C: public, guarded (no read outside a container) and private rows on the real engine', () => {
    const fails = cFails(RoaringSet, C_ROWS, [...C_GUARD, ...C_PRIVATE]);
    assert.deepEqual(fails, [], show(fails));
    for (const [id, , , want] of C_CASES) {
        const r = C_ROWS.find((q) => q.id === id);
        console.log('# C ' + id + ': want ' + want + ' got ' + r.a.intersectionSize(r.b));
    }
});

const C_IF = 'if (!stopAtOne && lenB < lenA * 8) return this._mergeArrayArray(baseA, lenA, baseB, lenB, uA, uB);';
const C_CURSORS = 'let i = baseA, j = baseB, n = 0;';
const C_SKIP_A = 'if (i + 4 <= endA && uA[i + 3] < uB[j]) { i += 4; continue; }';
const C_SKIP_B = 'if (j + 4 <= endB && uB[j + 3] < uA[i]) { j += 4; continue; }';
const C_GROUP = 'let s = endA - i < endB - j ? endA - i : endB - j;';
const C_PQ = 'const p = (d - 1) >>> 31, q = (~d) >>> 31;';
const C_COUNT = 'n += p + q - 1;';

test('table C reach probe: a merge that starts at n = 1 reads want + 1 exactly where hi < 8 lo', async () => {
    const C = await patched(C_CURSORS, 'n = 0', 'n = 1');
    let plus = 0, same = 0;
    for (const r of C_ROWS) {
        const lo = Math.min(r.keysA.length, r.keysB.length), hi = Math.max(r.keysA.length, r.keysB.length);
        const want = r.want + (hi < 8 * lo ? 1 : 0);
        asClass(C, [r.a, r.b], () => {
            assert.equal(r.a.intersectionSize(r.b), want, r.name);
            assert.equal(r.b.intersectionSize(r.a), want, r.name + ' swapped');
        });
        if (want === r.want) same += 2; else plus += 2;
    }
    const cut = [799, 800, 801].map((n) => asClass(C, [cRow('cut ' + n).a, cRow('cut ' + n).b], () => cRow('cut ' + n).a.intersectionSize(cRow('cut ' + n).b)));
    assert.deepEqual(cut, [51, 50, 51]);
    console.log('# C reach probe: ' + plus + ' calls read want + 1, ' + same + ' read want; cut 799 / 800 / 801 = ' + cut.join(' / '));
});

// [id, anchor, clause, replacement, killing row, guard reason the killer must give (null: a wrong value), guard rows only]
// Not planted, EQUIVALENT: `if (s > 4) s = 5` (s is already <= both rests); and the call with the two sides swapped,
// _mergeArrayArray(baseB, lenB, baseA, lenA, uB, uA): the loop and both skips are symmetric in the sides (only keys
// strictly below the other cursor's key are skipped), so the count and the bounds are the same for every input.
const C_MUTANTS = [
    ['<= lenA * 8', C_IF, 'lenB < ', 'lenB <= ', 'path 800', null],
    ['(d - 2)', C_PQ, '(d - 1)', '(d - 2)', 'odd-even 1000 ms16x16 eq direct', null],
    ['d >>> 31 for (d - 1) >>> 31', C_PQ, '(d - 1) >>> 31', 'd >>> 31', 'self 4096 ms16x16 eq direct', null],
    // q = d >>> 31: with a > b neither cursor moves, so only the budgeted guard rows can run this one
    ['~d -> d', C_PQ, '(~d)', 'd', 'guard edge skip B ms16x16 eq direct', 'read budget', true],
    ['p and q swapped', C_PQ, 'p = (d - 1) >>> 31, q = (~d) >>> 31', 'q = (d - 1) >>> 31, p = (~d) >>> 31', 'shift 4096 ms16x16 eq direct', null],
    ['- 1 dropped in n', C_COUNT, ' - 1', '', 'odd-even 1000 ms16x16 eq direct', null],
    ['<= in the skip of a', C_SKIP_A, '< uB[j]', '<= uB[j]', 'edge skip A ms16x16 eq direct', null],
    ['<= in the skip of b', C_SKIP_B, '< uA[i]', '<= uA[i]', 'edge skip B ms16x16 eq direct', null],
    ['end check of the a skip dropped', C_SKIP_A, 'i + 4 <= endA && ', '', 'guard edge skip B ms16x16 eq direct', 'read outside'],
    ['end check of the b skip dropped', C_SKIP_B, 'j + 4 <= endB && ', '', 'guard grid 2 3 ms16x16 eq paged pb1 x pb2', 'read outside'],
    ['group min replaced by 4', C_GROUP, 'endA - i < endB - j ? endA - i : endB - j', '4', 'guard edge skip B ms16x16 eq direct', 'read outside'],
    ['i += 4 -> i += 5', C_SKIP_A, 'i += 4', 'i += 5', 'edge skip 5 ms16x16 eq direct', null],
    ['stopAtOne guard dropped', C_IF, '!stopAtOne && ', '', 'stop C first key 65', null],
    ['baseA dropped', C_CURSORS, 'i = baseA', 'i = 0', '992i 64 x 65 ms16x16 decoyA direct', null],
    ['baseB dropped', C_CURSORS, 'j = baseB', 'j = 0', '992i 64 x 65 ms16x16 decoyB direct', null],
];

test('table C: mutant anchors each found once; 15 mutants, ids unique', () => {
    assert.deepEqual(C_MUTANTS.filter((m) => hits(m[1]) !== 1).map((m) => m[0] + ' hits ' + hits(m[1])), []);
    assert.equal(C_MUTANTS.length, 15);
    assert.equal(new Set(C_MUTANTS.map((m) => m[0])).size, C_MUTANTS.length);
});

for (const [id, anchor, clause, repl, killer, reason, guardOnly] of C_MUTANTS) {
    test('table C mutant ' + id + ': killed by "' + killer + '"', async () => {
        const publicRows = guardOnly ? [] : C_ROWS;
        const privateRows = guardOnly ? C_GUARD : [...C_GUARD, ...C_PRIVATE];
        assert.ok([...publicRows, ...privateRows].some((r) => r.name === killer), 'no row ' + killer);
        const fails = cFails(await patched(anchor, clause, repl), publicRows, privateRows);
        assert.deepEqual(fails.filter((f) => f.threw), [], show(fails.filter((f) => f.threw)));
        const kill = fails.filter((f) => f.row === killer);
        assert.ok(kill.length > 0, 'not killed by ' + killer + '; failures:\n' + show(fails));
        if (reason === null) assert.ok(kill.every((f) => !f.guard), 'a guard trip, not a wrong value: ' + show(kill));
        else assert.ok(kill.every((f) => f.guard && f.msg.startsWith(reason)), 'want "' + reason + '": ' + show(kill));
    });
}
