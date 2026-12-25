// Box-free bound guard G1: trace helper (pure ESM, no top-level side effects, no gc(), no argv, no import of LogLogN.js).
// Ported from .handoff/research/boxfree/q3/q3-parity.mjs lines 21-93 (file sha256 9e89694222531fe7c34221f3c39a7fea2253dc8060cdd9dd29ed9590999afe57),
// logic unchanged, per PLAN-boxfree-guard.md CURRENT C-11 / C-19. Differences: W pinned to 12 (no argv `w=`), kept as a
// binding so RT = 2 ** W is computed at run time (a literal 2 ** 12 is parser-folded); trace/make take the class C
// (build namespace member) as a parameter; isBig added (C-19 / O-7); FIXTURE_SHA + loadFixture added.
// Law 2: the expected trace comes from the fixture test/fixtures/LogLogN-8b8072bd.js (loadFixture checks its sha256
// and THROWS on mismatch, never skips), never from the live build under test.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

export const FIXTURE_SHA = '8b8072bd901d29e9de4e2b1f022721962227000eb62982d36f93265ab7510914';
const FIXTURE_URL = new URL('../fixtures/LogLogN-8b8072bd.js', import.meta.url);

export async function loadFixture() {
    const got = createHash('sha256').update(readFileSync(FIXTURE_URL)).digest('hex');
    if (got !== FIXTURE_SHA) throw new Error('fixture sha mismatch: LogLogN-8b8072bd.js is ' + got + ', expected ' + FIXTURE_SHA);
    return import(FIXTURE_URL.href);
}

export const CLASSES = ['StratifiedBitset', 'XFastTrie', 'YFastTrie', 'vEBTree', 'RoaringSet'];
const P30 = 1073741824, P31 = 2147483648, P32 = 4294967296;
export const W = 12;
export const RT = 2 ** W; // run-time 2 ** 12 (a HeapNumber small integer, not a folded literal)
export const US = [1, 2, 31, 32, 33, 1000, 65536, 65537, 1048576, P30 - 1, P30, P30 + 1, P31 - 1, P31, P31 + 1, P32, RT];
export const ULABEL = (U, i) => (i === US.length - 1 ? 'rt2**' + W + '=' + U : String(U));
export const isBig = (cls, U) => cls === 'StratifiedBitset' && U >= 2147483647;
export function keysFor(U) {
    const raw = [0, 1, U - 2, U - 1, U, U + 1, P30 - 2, P30 - 1, P30, P30 + 1, P31 - 1, P31, P32 - 1, P32, -1, 0.5, NaN, '5'];
    const ks = [];
    for (const k of raw) if (!ks.some((v) => Object.is(v, k))) ks.push(k);
    return ks;
}
export function seeded(U, ci) {
    let s = (0x9e3779b9 ^ Math.imul(ci + 1, 0x85ebca6b) ^ (U >>> 0)) | 0;
    if (s === 0) s = 1;
    const out = [];
    for (let i = 0; i < 24; i++) {
        s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
        out.push(Math.floor(((s >>> 0) / 4294967296) * U));
    }
    return out;
}
const SELF = { self: 1 };
export function show(v) {
    if (v === SELF) return 'THIS';
    if (typeof v === 'number') return Object.is(v, -0) ? 'n:-0' : 'n:' + String(v);
    if (typeof v === 'string') return 's:' + v;
    return typeof v + ':' + String(v);
}
function r(fn) {
    try { return 'v ' + show(fn()); } catch (e) { return 'e ' + (e && e.constructor && e.constructor.name) + ': ' + (e && e.message); }
}
export function make(C, cls, U) {
    if (cls === 'XFastTrie' || cls === 'YFastTrie') return new C(U, U < 64 ? (U < 1 ? 1 : U) : 64);
    return new C(U);
}
export function trace(C, cls, U, ci) {
    const out = [];
    let t = null;
    out.push('ctor ' + r(() => { t = make(C, cls, U); return 0; }));
    if (t === null) return out;
    out.push('universe ' + show(t.universe));
    const addv = (k) => r(() => { const v = t.add(k); return v === t ? SELF : v; });
    for (const k of seeded(U, ci)) out.push('seed ' + show(k) + ' ' + addv(k));
    out.push('seed size ' + t.size);
    const ks = keysFor(U);
    for (const k of ks) {
        const K = show(k);
        out.push('p1 has0 ' + K + ' ' + r(() => t.has(k)));
        out.push('p1 add ' + K + ' ' + addv(k));
        out.push('p1 has1 ' + K + ' ' + r(() => t.has(k)));
        out.push('p1 suc ' + K + ' ' + r(() => t.successor(k)));
        out.push('p1 pre ' + K + ' ' + r(() => t.predecessor(k)));
        out.push('p1 size ' + K + ' ' + t.size);
        out.push('p1 del ' + K + ' ' + r(() => t.delete(k)));
        out.push('p1 has2 ' + K + ' ' + r(() => t.has(k)));
        out.push('p1 del2 ' + K + ' ' + r(() => t.delete(k)));
    }
    for (const k of ks) out.push('p2 add ' + show(k) + ' ' + addv(k));
    for (const k of ks) {
        const K = show(k);
        out.push('p2 has ' + K + ' ' + r(() => t.has(k)));
        out.push('p2 suc ' + K + ' ' + r(() => t.successor(k)));
        out.push('p2 pre ' + K + ' ' + r(() => t.predecessor(k)));
    }
    out.push('p2 size ' + t.size + ' min ' + r(() => t.min()) + ' max ' + r(() => t.max()));
    // full successor walk
    const walk = [];
    let x = t.has(0) ? 0 : t.successor(0);
    let steps = 0;
    while (x !== undefined && steps < 4096) { walk.push(x); x = t.successor(x); steps++; }
    out.push('walk n ' + walk.length + ' end ' + show(x) + ' [' + walk.join(',') + ']');
    return out;
}
