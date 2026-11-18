/**
 * @zakkster/lite-loglogn -- offset-LUT invariant checker (Batch B rung B-B2, PLAN-roaring-search B5, design D3).
 * Test-side only; never imported by the library.
 *
 * checkLut(rs) -> null when OK, else a string reason starting with `lut-inv` (fail-closed: a set without the
 * `_lLut` column reads as a violation, so a stale build dies with the named reason, not later via has()).
 *
 * Definition (SPEC, independent of the engine's `_lutBuild`): the column `_lLut` is a Uint16Array of
 * (maxL + 1) rows (one per large slot, the _conv spare included) of 2^T + 1 entries. T is derived from the
 * LENGTH ONLY: len / (maxL + 1) must be 2^T + 1 with T in {5, 6}. For every live kind-2 (array) chunk in
 * slot s with n = _card + 1 sorted keys at _lU16[(s << 12) + i], entry u (u = 0..2^T) of row s is the number of
 * keys whose bucket (key >>> (16 - T)) is < u. Dead slots and non-array chunks are not checked (unobservable).
 * Chunks are walked with _nextChunk / _mi, so direct and paged sets are covered alike.
 */

export function checkLut(rs) {
    const lut = rs._lLut;
    if (!(lut instanceof Uint16Array)) return 'lut-inv: _lLut column absent or not a Uint16Array';
    const rows = rs._maxL + 1;
    if (lut.length % rows !== 0) return 'lut-inv: length ' + lut.length + ' not a multiple of maxL + 1 = ' + rows;
    const S = lut.length / rows;
    const T = S === 33 ? 5 : S === 65 ? 6 : -1;
    if (T < 0) return 'lut-inv: row length ' + S + ' is not 2^T + 1 for T in {5, 6} (length ' + lut.length + ', maxL ' + rs._maxL + ')';
    const N = S - 1, sh = 16 - T;
    for (let c = rs._nextChunk(0); c >= 0; c = rs._nextChunk(c + 1)) {
        const m = rs._mi(c);
        if (rs._kind[m] !== 2) continue;
        const s = rs._slot[m], n = rs._card[m] + 1, base = s << 12, q = s * S;
        if (s > rs._maxL) return 'lut-inv: chunk ' + c + ' slot ' + s + ' out of range';
        let i = 0;
        for (let u = 0; u <= N; u++) {
            while (i < n && (rs._lU16[base + i] >>> sh) < u) i++;
            if (lut[q + u] !== i) return 'lut-inv: chunk ' + c + ' slot ' + s + ' T ' + T + ' entry ' + u + ' = ' + lut[q + u] + ' want ' + i + ' (len ' + n + ')';
        }
    }
    return null;
}

// ---- scripted E-site / W-site rows (shared instances, slot reuse; independent JS Set model) --------------------

const U = 1 << 18;                                   // 4 chunks

/** Small seeded xorshift32 (32-bit exact); its own stream, independent of any fuzz stream. */
function xs(seed) { let x = (seed | 0) || 1; return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return x >>> 0; }; }

function makeCtx(RoaringSet, maxS, maxL, seed) {
    const rs = new RoaringSet(U, maxS, maxL), model = new Set(), trans = new Set(), kr = xs(seed);
    let err = null;
    const x = { rs, model, trans, err: () => err };
    const bad = (t) => { if (err === null) err = t; };
    x.bad = bad;
    x.kind = (c) => rs._kind[rs._mi(c)];
    x.A = (k) => { rs.add(k); model.add(k); };
    x.D = (k) => { const r = rs.delete(k); if (r !== model.has(k)) bad('delete(' + k + ') returned ' + r); model.delete(k); };
    x.R = (a, b) => { rs.addRange(a, b); for (let y = a; y < b; y++) model.add(y); };
    x.keys = (c) => { const o = []; for (const k of model) if ((k >>> 16) === c) o.push(k); return o.sort((a, b) => a - b); };
    // checkLut + answers (has / successor / predecessor at keys, key +- 1 and every 1024 boundary +- 1) for chunk c
    x.verify = (c, tag) => {
        const e = checkLut(rs);
        if (e) { bad(tag + ': ' + e); return; }
        const ks = x.keys(c), b = c << 16;
        const probes = [];
        for (let i = 0; i < ks.length; i += (ks.length > 300 ? 11 : 1)) probes.push(ks[i] - 1, ks[i], ks[i] + 1);
        for (let u = 0; u <= 64; u++) probes.push(b + (u << 10) - 1, b + (u << 10), b + (u << 10) + 1);
        for (let i = 0; i < 40; i++) probes.push(b + (kr() & 0xFFFF));
        const all = [...model].sort((p, q) => p - q);
        for (const q of probes) {
            if (q < 0 || q >= U) continue;
            if (rs.has(q) !== model.has(q)) { bad(tag + ': has(' + q + ') ' + rs.has(q)); return; }
            // reference successor / predecessor: linear scan of the sorted model (independent of the engine)
            let s, p;
            for (let i = 0; i < all.length; i++) { if (all[i] > q) { s = all[i]; break; } }
            for (let i = all.length - 1; i >= 0; i--) { if (all[i] < q) { p = all[i]; break; } }
            if (rs.successor(q) !== s) { bad(tag + ': successor(' + q + ') ' + rs.successor(q) + ' want ' + s); return; }
            if (rs.predecessor(q) !== p) { bad(tag + ': predecessor(' + q + ') ' + rs.predecessor(q) + ' want ' + p); return; }
        }
        if (rs.size !== model.size) bad(tag + ': size ' + rs.size + ' want ' + model.size);
    };
    // run fn, record the kind transition of chunk c, require checkLut + answers; kind-2 results get in-place churn
    x.step = (c, tag, fn, want) => {
        const k0 = x.kind(c);
        fn();
        const k1 = x.kind(c);
        trans.add(k0 + '>' + k1 + ':' + tag);
        if (want !== undefined && k1 !== want) bad(tag + ': chunk ' + c + ' kind ' + k0 + ' -> ' + k1 + ', want ' + want);
        x.verify(c, tag);
        if (k1 === 2) {
            for (let i = 0; i < 300 && x.kind(c) === 2; i++) {                       // W1 / W2 in place on the fresh LUT
                const k = (c << 16) | (kr() & 0xFFFF & (i & 1 ? 0xFFFF : 0x0FFF));
                if (kr() & 1) { if (rs._card[rs._mi(c)] < 4000) x.A(k); } else if (rs._card[rs._mi(c)] > 70) x.D(k);
                if (i % 60 === 59) x.verify(c, tag + '+churn');
            }
            x.verify(c, tag + '+churn');
        }
    };
    x.fill = (c, n, f) => { for (let i = 0; i < n; i++) x.A((c << 16) | f(i)); };
    // dirty: leave stale, differing LUT rows in freed slots (an array of high keys, then of mid keys, each emptied)
    x.dirty = (c) => {
        x.fill(c, 300, (i) => 50000 + i * 17);
        x.step(c, 'dirty1', () => { for (const k of x.keys(c)) x.D(k); });
        x.fill(c, 200, (i) => 20000 + i * 3);
        x.step(c, 'dirty2', () => { for (const k of x.keys(c)) x.D(k); });
    };
    return x;
}

/** Deletes chunk c's keys in ascending order until its kind != 3 (the bitmap demotion). */
function demoteByDelete(x, c) {
    for (const k of x.keys(c)) { if (x.kind(c) !== 3) break; x.D(k); }
}

/**
 * The scripted rows. Each: { name, cfg: [maxSmall, maxLarge], need: transitions (`k0>k1:tag`) that must be seen,
 * run(x) }. Every row builds its own shared instance; slots are reused (dirty()) so a stale LUT row differs from
 * the right one.
 */
export const LUT_ROWS = [
    { name: 'E1 _promoteSingle (maxSmall 0)', cfg: [0, 3], need: ['7>2:E1'], run(x) {
        x.dirty(3);
        x.A(5);                                                        // SINGLE
        x.step(0, 'E1', () => x.A(40000), 2);
        x.A((1 << 16) | 65535);
        x.step(1, 'E1b', () => x.A(1 << 16), 2);
    } },
    { name: 'E2 _promoteSmallToArray', cfg: [4, 3], need: ['1>2:E2', '1>2:E2lo', '1>2:E2hi'], run(x) {
        x.dirty(3);
        x.fill(0, 64, (i) => (i * 911 + 7) & 0xFFFF);
        x.verify(0, 'E2 pre');
        x.step(0, 'E2', () => x.A(30001), 2);                         // the 65th key
        x.fill(1, 64, (i) => 1000 + i);
        x.step(1, 'E2lo', () => x.A((1 << 16) | 5), 2);                            // new minimum (j = 0)
        x.fill(2, 64, (i) => 1000 + i);
        x.step(2, 'E2hi', () => x.A((2 << 16) | 65535), 2);                        // new maximum (j = 64)
    } },
    { name: 'E3 _demoteBitmapToArray via delete, forced slot reuse', cfg: [4, 3], need: ['3>2:E3'], run(x) {
        x.dirty(3);
        x.fill(0, 300, (i) => 40000 + i * 29);                         // chunk 0 keeps an array slot of its own
        x.verify(0, 'E3 chunk0');
        // each rep rebuilds chunk 1 as a bitmap with a different key distribution, demotes it by delete into the
        // spare slab (a slot that previously held another rep's array, or the dirty arrays), then empties it
        for (let rep = 0; rep < 6; rep++) {
            const mul = 13 + 4 * rep, off = rep * 997 + 3;
            x.step(1, 'E3 bmp' + rep, () => x.fill(1, 4100, (i) => (i * mul + off) & 0xFFFF), 3);
            x.step(1, 'E3', () => demoteByDelete(x, 1), 2);
            x.step(1, 'E3 drain' + rep, () => { for (const k of x.keys(1)) x.D(k); });
        }
    } },
    { name: 'E3 runOptimize bitmap -> array', cfg: [4, 3], need: ['3>2:E3runOpt'], run(x) {
        x.dirty(3);
        for (let rep = 0; rep < 3; rep++) {
            x.step(1, 'E3o bmp' + rep, () => x.fill(1, 4097, (i) => 2 * i + 3 + rep), 3);
            x.step(1, 'E3runOpt', () => { x.D((1 << 16) | (3 + rep)); x.rs.runOptimize(); }, 2);
            x.step(1, 'E3o drain' + rep, () => { for (const k of x.keys(1)) x.D(k); });
        }
    } },
    { name: 'E4 runOptimize run -> array', cfg: [4, 3], need: ['4>2:E4'], run(x) {
        x.dirty(3);
        x.fill(2, 300, (i) => 40000 + i * 29);
        x.fill(1, 1000, (i) => 100 + i);
        x.step(1, 'E4 runs', () => x.rs.runOptimize());                // 1000 consecutive keys -> one run (kind 4)
        x.step(1, 'E4 frag', () => { for (let i = 1; i < 1000; i += 2) x.D((1 << 16) | (100 + i)); });
        x.step(1, 'E4', () => x.rs.runOptimize(), 2);                  // 500 isolated keys: array cheaper than runs
    } },
    { name: 'E5a _rangePart from SINGLE (maxSmall 0), k0 = 2 -> k1 = 2', cfg: [0, 3], need: ['7>2:E5', '2>2:E5k2'], run(x) {
        x.dirty(3);
        x.A(100);
        x.step(0, 'E5', () => x.R(500, 503), 2);                       // SINGLE + range -> array
        x.fill(2, 300, (i) => 100 + i * 37);                           // k0 = 2 ...
        x.step(2, 'E5k2', () => x.R((2 << 16) | 60000, (2 << 16) | 60007), 2);   // ... k1 = 2
        x.step(2, 'E5k2b', () => x.R((2 << 16) | 5, (2 << 16) | 9), 2);
    } },
    { name: 'E5b _rangePart from small', cfg: [4, 3], need: ['1>2:E5'], run(x) {
        x.dirty(3);
        x.fill(1, 60, (i) => 2000 + 7 * i);
        x.step(1, 'E5', () => x.R((1 << 16) | 30000, (1 << 16) | 30010), 2);   // 60 + 10 keys: small -> array
    } },
    { name: 'W1 add in place (len < 4096) / W2 delete in place', cfg: [4, 3], need: [], run(x) {
        x.dirty(3);
        x.fill(0, 70, (i) => (i * 911 + 7) & 0xFFFF);
        x.step(0, 'W seed', () => x.A(12345), 2);
        const kr = xs(77);
        for (let i = 0; i < 1500; i++) {
            const k = (kr() & 0xFFFF) & (i % 3 === 0 ? 0x07FF : 0xFFFF);
            const n = x.keys(0).length;
            if (i % 3 === 2 && n > 70) x.D(k); else if (n < 3900) x.A(k);
            if (x.kind(0) !== 2) { x.bad('W row left kind 2 at op ' + i); break; }
            if (i % 50 === 49) x.verify(0, 'W op ' + i);
        }
        x.verify(0, 'W end');
        // delete the top 39 keys (W2 at the max), then add above the new max over the stale slab tail (W1)
        const ks = x.keys(0);
        x.step(0, 'W2 top', () => { for (let i = ks.length - 1; i > ks.length - 40; i--) x.D(ks[i]); }, 2);
        x.step(0, 'W1 above max', () => { x.A(65535); x.A(65534); x.A(65000); }, 2);
    } },
    // add above the max over a stale slab tail: a mid delete shifts left and leaves the old last key at slab[len] (< lo);
    // lo lands in an empty bucket above the max, so the engine must read the empty-bucket window, not the stale key
    { name: 'W1 add above max over a stale slab tail', cfg: [4, 3], need: [], run(x) {
        x.dirty(3);
        x.fill(0, 100, (i) => 7 * i + 3);                              // keys 3..696: top buckets empty
        x.step(0, 'T seed', () => x.A(1000), 2);
        for (let r = 0; r < 6; r++) {
            const ks = x.keys(0);
            x.step(0, 'T del' + r, () => { x.D(ks[ks.length - 1]); x.D(ks[4 + r]); }, 2);
            const mx = x.keys(0).pop();
            x.step(0, 'T add' + r, () => x.A(((mx >>> 11) + 1 + r) * 2048 + r), 2);   // an empty bucket above the max (T 5 and 6)
        }
    } },
];

/**
 * Runs every row on RoaringSet. Returns { failures: string[], trans: string[] } -- a row is a failure when an answer or
 * checkLut fails, when it throws, or when a required transition was never seen (never-ran = FAIL).
 */
export function runLutRows(RoaringSet) {
    const failures = [], trans = [];
    for (const row of LUT_ROWS) {
        let x = null;
        try {
            x = makeCtx(RoaringSet, row.cfg[0], row.cfg[1], 12345);
            row.run(x);
        } catch (e) {
            failures.push(row.name + ': threw ' + (e && e.message));
            continue;
        }
        if (x.err() !== null) { failures.push(row.name + ': ' + x.err()); continue; }
        const missing = row.need.filter((t) => !x.trans.has(t));
        if (missing.length) failures.push(row.name + ': required transition(s) not seen: ' + missing.join(', ') + ' (saw ' + [...x.trans].join(' ') + ')');
        for (const t of x.trans) trans.push(row.name + ' ' + t);
    }
    return { failures, trans };
}
