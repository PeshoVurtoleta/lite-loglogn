/**
 * @zakkster/lite-loglogn -- benchmark report renderer (zero-dep, hand-rolled SVG).
 *
 *     node benchmark/Report.mjs      # reads benchmark/results.json -> report.html
 *
 * Repo-only. Renders the collected results (benchmark/results.json, written by
 * Bench.mjs) to a SELF-CONTAINED, ZERO-DEPENDENCY HTML file with HAND-ROLLED
 * inline SVG charts -- no charting library, no web fonts, no external assets.
 * Theme-neutral, ASCII-only (`->`, `<=`, `x`), safe to open from disk.
 *
 * ADAPTED from the lite-o1 kit (cf38e24 benchmark/Report.mjs). What is UNCHANGED:
 * PALETTE, esc, num, sig, the three chart builders (bar / line / scatter),
 * renderSvg, tableRows and section -- the kit text, character for character. The
 * line builder plots x as log10(max(1, x)), so every caller hands a RAW x >= 1.
 * What is this package's own: renderHtml (five members, eight dimensions, the D1
 * witness panel, the D3 memory panel) and the fail-closed text helpers under it.
 *
 * Every timing number this file prints is REPORTED (one host, one run set, with
 * its provenance in the header): a measurement, never a gated law.
 *
 * exports: renderSvg (one chart spec -> an <svg> string), renderHtml (the full
 * payload -> a complete HTML document).
 */

import { readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CACHE_BANDS, paretoFrontier } from './Template.mjs';
import {
    NA, SUBJECTS, DIMENSION_TITLES, BASELINE, STRONG_BASELINE, COUNTER_FOIL, RATIONALE,
    OP_CLASS, OPS, CAPACITY_KNOB, NOT_ADOPTED, WORKLOADS,
} from './Matrix.mjs';
import { memoryPanel } from './Memory.mjs';
import { witnessPanel } from './Witness.mjs';

const RESULTS_PATH = fileURLToPath(new URL('./results.json', import.meta.url));
const REPORT_PATH = fileURLToPath(new URL('./report.html', import.meta.url));

const PALETTE = ['#2563eb', '#dc2626', '#059669', '#d97706', '#7c3aed', '#0891b2'];

function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function num(x) {
    if (typeof x !== 'number' || !isFinite(x)) return String(x);
    if (x === 0) return '0';
    if (x >= 1000) return x.toFixed(0);
    if (x >= 1) return x.toFixed(2);
    return x.toFixed(4);
}
/** Render a Mann-Whitney result as "sig p=.." / "ns p=.." / the NA string (never 0). */
function sig(mw) {
    if (!mw || typeof mw !== 'object') return String(mw);
    return (mw.significant ? 'sig' : 'ns') + ' p=' + (mw.p < 0.001 ? '<.001' : mw.p.toFixed(3));
}

// ---------------------------------------------------------------------------
// Hand-rolled SVG primitives.
// ---------------------------------------------------------------------------
function barChartSvg(spec) {
    const W = 640, H = 300, PADL = 56, PADB = 54, PADT = 28, PADR = 16;
    const plotW = W - PADL - PADR, plotH = H - PADT - PADB;
    const labels = spec.labels;
    const series = spec.series; // [{name, values, color}]
    const groups = labels.length;
    const perGroup = series.length;
    let max = 0;
    for (const s of series) for (const v of s.values) if (v > max) max = v;
    if (max <= 0) max = 1;
    const gGap = plotW / groups;
    const bW = (gGap * 0.72) / perGroup;

    let bars = '';
    for (let g = 0; g < groups; g++) {
        const gx = PADL + g * gGap + gGap * 0.14;
        for (let s = 0; s < perGroup; s++) {
            const v = series[s].values[g] || 0;
            const h = (v / max) * plotH;
            const x = gx + s * bW;
            const y = PADT + plotH - h;
            bars += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' +
                (bW * 0.9).toFixed(1) + '" height="' + h.toFixed(1) + '" fill="' + series[s].color + '"/>';
        }
        bars += '<text x="' + (PADL + g * gGap + gGap / 2).toFixed(1) + '" y="' + (H - PADB + 16) +
            '" font-size="11" text-anchor="middle" fill="#334155">' + esc(labels[g]) + '</text>';
    }
    // y axis ticks
    let ticks = '';
    for (let t = 0; t <= 4; t++) {
        const v = (max * t) / 4;
        const y = PADT + plotH - (t / 4) * plotH;
        ticks += '<line x1="' + PADL + '" y1="' + y.toFixed(1) + '" x2="' + (W - PADR) + '" y2="' +
            y.toFixed(1) + '" stroke="#e2e8f0"/>';
        ticks += '<text x="' + (PADL - 6) + '" y="' + (y + 4).toFixed(1) +
            '" font-size="10" text-anchor="end" fill="#64748b">' + num(v) + '</text>';
    }
    let legend = '';
    for (let s = 0; s < perGroup; s++) {
        legend += '<rect x="' + (PADL + s * 150) + '" y="6" width="12" height="12" fill="' + series[s].color + '"/>' +
            '<text x="' + (PADL + s * 150 + 16) + '" y="16" font-size="11" fill="#334155">' + esc(series[s].name) + '</text>';
    }
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="' +
        esc(spec.title) + '">' +
        '<text x="' + (W / 2) + '" y="' + (H - 6) + '" font-size="11" text-anchor="middle" fill="#475569">' +
        esc(spec.xlabel || '') + '</text>' +
        '<text x="14" y="' + (PADT + plotH / 2) + '" font-size="11" text-anchor="middle" fill="#475569" transform="rotate(-90 14 ' +
        (PADT + plotH / 2) + ')">' + esc(spec.ylabel || '') + '</text>' +
        ticks + bars + legend + '</svg>';
}

function lineChartSvg(spec) {
    const W = 640, H = 300, PADL = 56, PADB = 54, PADT = 28, PADR = 16;
    const plotW = W - PADL - PADR, plotH = H - PADT - PADB;
    const series = spec.series; // [{name, points:[{x,y}], color}]
    let xmin = Infinity, xmax = -Infinity, ymax = 0;
    for (const s of series) for (const p of s.points) {
        const lx = Math.log10(Math.max(1, p.x));
        if (lx < xmin) xmin = lx; if (lx > xmax) xmax = lx;
        if (p.y > ymax) ymax = p.y;
    }
    if (ymax <= 0) ymax = 1;
    if (xmax <= xmin) xmax = xmin + 1;
    const sx = (x) => PADL + ((Math.log10(Math.max(1, x)) - xmin) / (xmax - xmin)) * plotW;
    const sy = (y) => PADT + plotH - (y / ymax) * plotH;

    let ticks = '';
    for (let t = 0; t <= 4; t++) {
        const v = (ymax * t) / 4;
        const y = PADT + plotH - (t / 4) * plotH;
        ticks += '<line x1="' + PADL + '" y1="' + y.toFixed(1) + '" x2="' + (W - PADR) + '" y2="' +
            y.toFixed(1) + '" stroke="#e2e8f0"/>';
        ticks += '<text x="' + (PADL - 6) + '" y="' + (y + 4).toFixed(1) +
            '" font-size="10" text-anchor="end" fill="#64748b">' + num(v) + '</text>';
    }
    for (let t = 0; t <= 4; t++) {
        const lx = xmin + ((xmax - xmin) * t) / 4;
        const x = PADL + (t / 4) * plotW;
        ticks += '<text x="' + x.toFixed(1) + '" y="' + (H - PADB + 16) +
            '" font-size="10" text-anchor="middle" fill="#64748b">1e' + lx.toFixed(1) + '</text>';
    }
    let paths = '';
    for (const s of series) {
        let d = '';
        for (let i = 0; i < s.points.length; i++) {
            const p = s.points[i];
            d += (i === 0 ? 'M' : 'L') + sx(p.x).toFixed(1) + ' ' + sy(p.y).toFixed(1) + ' ';
        }
        paths += '<path d="' + d.trim() + '" fill="none" stroke="' + s.color + '" stroke-width="2"/>';
        for (const p of s.points) {
            paths += '<circle cx="' + sx(p.x).toFixed(1) + '" cy="' + sy(p.y).toFixed(1) +
                '" r="2.5" fill="' + s.color + '"/>';
        }
    }
    let legend = '';
    for (let s = 0; s < series.length; s++) {
        legend += '<rect x="' + (PADL + s * 150) + '" y="6" width="12" height="12" fill="' + series[s].color + '"/>' +
            '<text x="' + (PADL + s * 150 + 16) + '" y="16" font-size="11" fill="#334155">' + esc(series[s].name) + '</text>';
    }
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="' +
        esc(spec.title) + '">' +
        '<text x="' + (W / 2) + '" y="' + (H - 6) + '" font-size="11" text-anchor="middle" fill="#475569">' +
        esc(spec.xlabel || '') + '</text>' +
        '<text x="14" y="' + (PADT + plotH / 2) + '" font-size="11" text-anchor="middle" fill="#475569" transform="rotate(-90 14 ' +
        (PADT + plotH / 2) + ')">' + esc(spec.ylabel || '') + '</text>' +
        ticks + paths + legend + '</svg>';
}

/** Space-time Pareto scatter: x = bytes/live (compact <-), y = ops/ms (fast ^). Points
 * on the dominance frontier are drawn filled + connected; dominated points are hollow. */
function scatterChartSvg(spec) {
    const W = 640, H = 320, PADL = 60, PADB = 56, PADT = 28, PADR = 16;
    const plotW = W - PADL - PADR, plotH = H - PADT - PADB;
    const pts = spec.points; // [{label, x, y, onFrontier}]
    let xmin = Infinity, xmax = -Infinity, ymax = 0;
    for (const p of pts) {
        if (p.x < xmin) xmin = p.x; if (p.x > xmax) xmax = p.x;
        if (p.y > ymax) ymax = p.y;
    }
    if (!isFinite(xmin)) { xmin = 0; xmax = 1; }
    if (xmax <= xmin) xmax = xmin + 1;
    if (ymax <= 0) ymax = 1;
    const sx = (x) => PADL + ((x - xmin) / (xmax - xmin)) * plotW;
    const sy = (y) => PADT + plotH - (y / ymax) * plotH;
    let ticks = '';
    for (let t = 0; t <= 4; t++) {
        const vy = (ymax * t) / 4, yy = PADT + plotH - (t / 4) * plotH;
        ticks += '<line x1="' + PADL + '" y1="' + yy.toFixed(1) + '" x2="' + (W - PADR) + '" y2="' +
            yy.toFixed(1) + '" stroke="#e2e8f0"/>';
        ticks += '<text x="' + (PADL - 6) + '" y="' + (yy + 4).toFixed(1) +
            '" font-size="10" text-anchor="end" fill="#64748b">' + num(vy) + '</text>';
        const vx = xmin + ((xmax - xmin) * t) / 4, xx = PADL + (t / 4) * plotW;
        ticks += '<text x="' + xx.toFixed(1) + '" y="' + (H - PADB + 16) +
            '" font-size="10" text-anchor="middle" fill="#64748b">' + num(vx) + '</text>';
    }
    // Connect the frontier points left-to-right (ascending bytes/live).
    const front = pts.filter((p) => p.onFrontier).slice().sort((a, b) => a.x - b.x);
    let path = '';
    for (let i = 0; i < front.length; i++) {
        path += (i === 0 ? 'M' : 'L') + sx(front[i].x).toFixed(1) + ' ' + sy(front[i].y).toFixed(1) + ' ';
    }
    let dots = '';
    if (path) dots += '<path d="' + path.trim() + '" fill="none" stroke="#2563eb" stroke-width="1.5" stroke-dasharray="4 3"/>';
    for (const p of pts) {
        const cx = sx(p.x).toFixed(1), cy = sy(p.y).toFixed(1);
        dots += '<circle cx="' + cx + '" cy="' + cy + '" r="4" fill="' +
            (p.onFrontier ? '#2563eb' : 'none') + '" stroke="#2563eb" stroke-width="1.5"/>';
        dots += '<text x="' + (sx(p.x) + 6).toFixed(1) + '" y="' + (sy(p.y) - 6).toFixed(1) +
            '" font-size="9" fill="#334155">' + esc(p.label) + '</text>';
    }
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="' + esc(spec.title) + '">' +
        '<text x="' + (W / 2) + '" y="' + (H - 6) + '" font-size="11" text-anchor="middle" fill="#475569">' +
        esc(spec.xlabel || '') + '</text>' +
        '<text x="14" y="' + (PADT + plotH / 2) + '" font-size="11" text-anchor="middle" fill="#475569" transform="rotate(-90 14 ' +
        (PADT + plotH / 2) + ')">' + esc(spec.ylabel || '') + '</text>' +
        ticks + dots + '</svg>';
}

/**
 * Render one chart spec to an <svg> string.
 * @param {{type:'bar'|'line'|'scatter'}} spec
 * @returns {string}
 */
export function renderSvg(spec) {
    if (spec.type === 'bar') return barChartSvg(spec);
    if (spec.type === 'line') return lineChartSvg(spec);
    if (spec.type === 'scatter') return scatterChartSvg(spec);
    throw new Error('[report] unknown chart type ' + String(spec.type));
}

// ---------------------------------------------------------------------------
// Section builders.
// ---------------------------------------------------------------------------
function tableRows(headers, rows) {
    let h = '<tr>';
    for (const c of headers) h += '<th>' + esc(c) + '</th>';
    h += '</tr>';
    let b = '';
    for (const r of rows) {
        b += '<tr>';
        for (const c of r) b += '<td>' + esc(c) + '</td>';
        b += '</tr>';
    }
    return '<table>' + h + b + '</table>';
}

function section(title, note, chart, table) {
    return '<section><h2>' + esc(title) + '</h2>' +
        (note ? '<p class="note">' + esc(note) + '</p>' : '') +
        (chart ? '<div class="chart">' + chart + '</div>' : '') +
        (table || '') + '</section>';
}

// ---------------------------------------------------------------------------
// Fail-closed text. A value that is absent, null, non-finite, or an object where
// a number is expected prints the TEXT "n/a": never 0, never a chart mark. The
// kit helpers above (num, sig) are only ever called with a validated value.
// ---------------------------------------------------------------------------
const EMPTY = Object.freeze({});

/** Cold. True iff x is a finite number. */
function isNum(x) {
    return typeof x === 'number' && isFinite(x);
}

/** Cold. True iff x may be drawn as a chart mark: a finite number >= 0. */
function isMark(x) {
    return typeof x === 'number' && isFinite(x) && x >= 0;
}

/** Cold. True iff x is a plain record (an object that is not null and not an array). */
function isRec(x) {
    return x !== null && typeof x === 'object' && !Array.isArray(x);
}

/** Cold. x when it is a record, else one shared frozen empty record (so a field read is safe). */
function rec(x) {
    return isRec(x) ? x : EMPTY;
}

/** Cold. x when it is an array, else an empty array. */
function list(x) {
    return Array.isArray(x) ? x : [];
}

/** Cold. A measured value as text: a finite number through the kit num, a string or boolean as itself, else "n/a". */
function text(x) {
    if (isNum(x)) return num(x);
    if (typeof x === 'string' && x !== '') return x;
    if (typeof x === 'boolean') return String(x);
    return NA;
}

/** Cold. An exact figure (bytes, a universe, a count) as text: every digit, no rounding; else as text(). */
function count(x) {
    return isNum(x) ? String(x) : text(x);
}

/** Cold. A Mann-Whitney result through the kit sig when it is complete, a string as itself, else "n/a". */
function sigText(mw) {
    if (isRec(mw)) return typeof mw.significant === 'boolean' && isNum(mw.p) ? sig(mw) : NA;
    return text(mw);
}

/** Cold. A byte threshold as "32 KiB" / "1 MiB". */
function sizeLabel(bytes) {
    return bytes % 1048576 === 0 ? (bytes / 1048576) + ' MiB' : (bytes / 1024) + ' KiB';
}

/** Cold. The D-cell of a member, or the shared empty record when the payload has no such key. */
function cellOf(view, member, dim) {
    return rec(view.results[member + '/' + dim]);
}

/** Cold. "Dn -- <the Matrix title>". */
function titleOf(dim) {
    return dim + ' -- ' + DIMENSION_TITLES[dim];
}

// ---------------------------------------------------------------------------
// Chart specs. Only numeric points reach a spec: a member with a non-numeric
// value is a table row, not a mark; a chart with no numeric point is the text
// "n/a" (never an empty axis, never a zero bar).
// ---------------------------------------------------------------------------

/**
 * Cold. One line series per subject from `cell[listKey]`, keeping the points whose
 * x is a finite number >= 1 (the kit line builder plots log10(max(1, x))) and whose
 * y is a finite number >= 0. A subject with no such point has no series.
 */
function lineSeries(view, dim, listKey, xKey, yKey) {
    const out = [];
    for (let i = 0; i < view.subjects.length; i++) {
        const src = list(cellOf(view, view.subjects[i], dim)[listKey]);
        const points = [];
        for (let k = 0; k < src.length; k++) {
            const p = rec(src[k]);
            if (isNum(p[xKey]) && p[xKey] >= 1 && isMark(p[yKey])) points.push({ x: p[xKey], y: p[yKey] });
        }
        if (points.length > 0) {
            out.push({ name: String(view.subjects[i]), color: PALETTE[i % PALETTE.length], points });
        }
    }
    return out;
}

/** Cold. The line chart of the series, or the text "n/a" when no series is left. */
function lineChart(svg, title, xlabel, ylabel, series) {
    if (series.length === 0) return NA;
    return svg({ type: 'line', title, xlabel, ylabel, series });
}

/**
 * Cold. A grouped bar chart over the subjects for which EVERY named value is a
 * finite number >= 0 (valueOf(member, k) -> the value of series k); the others are
 * left out of the chart (they stay in the table). No such subject -> the text "n/a".
 */
function barChart(svg, title, xlabel, ylabel, subjects, names, valueOf) {
    const labels = [];
    const series = [];
    for (let k = 0; k < names.length; k++) series.push({ name: names[k], color: PALETTE[k % PALETTE.length], values: [] });
    for (let i = 0; i < subjects.length; i++) {
        const row = [];
        let ok = true;
        for (let k = 0; k < names.length; k++) {
            const v = valueOf(subjects[i], k);
            if (!isMark(v)) ok = false;
            row.push(v);
        }
        if (!ok) continue;
        labels.push(String(subjects[i]));
        for (let k = 0; k < names.length; k++) series[k].values.push(row[k]);
    }
    if (labels.length === 0) return NA;
    return svg({ type: 'bar', title, xlabel, ylabel, labels, series });
}

// ---------------------------------------------------------------------------
// Sections. Each returns one <section> string.
// ---------------------------------------------------------------------------

/**
 * RESEARCH.md numbers its eight dimensions on its own ordinal list; the cells keep
 * the kit ids. One row per RESEARCH item: [ordinal, what RESEARCH.md calls it, the
 * kit id it is measured under, where it is on this page].
 */
const RESEARCH_MAP = Object.freeze([
    ['1', 'Growth shape + fit quality (the witness)', 'D1', 'the D1 witness panel'],
    ['2', 'Latency distribution', 'D1', 'the D1 latency table'],
    ['3', 'Amortized cost over long mixed traces', 'D2', 'D2'],
    ['4', 'Memory footprint and stability (the co-headline)', 'D3', 'the D3 memory panel'],
    ['5', 'Cache and memory-subsystem behaviour', 'D4', 'D4'],
    ['6', 'GC pressure and allocation rate', 'D6', 'D6'],
    ['7', 'Scalability across universe sizes, densities and key distributions', 'D7', 'D7'],
    ['8', 'Workload micro-benches', 'D8', 'D8'],
    [NA, 'Bundle size + tree-shaking (a kit dimension with no RESEARCH.md item)', 'D5', 'D5'],
]);

function sectionOrdinalMap() {
    return section('Dimension ids: RESEARCH.md ordinal -> kit id',
        'RESEARCH.md lists the eight dimensions on its own ordinal list; every cell on this page keeps the ' +
        'id of the lite-o1 kit. The two numberings differ: RESEARCH dimension 4 (memory) is kit D3, and ' +
        'RESEARCH dimension 5 (cache) is kit D4. RESEARCH dimensions 1 and 2 are both inside kit D1, and ' +
        'kit D5 has no RESEARCH item.',
        null, tableRows(['RESEARCH dimension', 'RESEARCH.md name', 'kit id', 'on this page'], RESEARCH_MAP));
}

function sectionFoils(view) {
    const rows = view.subjects.map((m) => {
        const why = rec(RATIONALE[m]);
        return [String(m), text(BASELINE[m]), text(STRONG_BASELINE[m]), text(COUNTER_FOIL[m]),
            text(why.verdict), text(why.why)];
    });
    return section('Foils + fairness rationale',
        'Each member is measured against a PRIMARY foil (lite-logn Scapegoat, an O(log n) ordered set). The ' +
        'STRONG foil (lite-logn SortedArray, a binary search over one contiguous array) is an extra ' +
        'comparison on READ cells and reads n/a on churn cells, because its writes are O(n). The ' +
        'COUNTER-FOIL (a native Set: has() only, no successor) is carried by StratifiedBitset alone; the ' +
        'other four read n/a (the string, never 0). The rationale states why each foil is a fair opponent; ' +
        'it states no result.',
        null, tableRows(['member', 'primary', 'strong (read cells)', 'counter-foil', 'verdict', 'why'], rows));
}

const D1_BARS = Object.freeze(['p50', 'p99', 'max']);

const DEEP_SCAPEGOAT_REASON =
    'deep run: lite-logn Scapegoat is built only up to n 1e6 (Witness.mjs SCAPEGOAT_N_MAX), and the ' +
    'crossover rule runs over the WHOLE grid of the run, where a grid n with no foil measurement is not ' +
    'a win. --deep adds grid points above that cap, so on a deep run this crossover reads n/a by ' +
    'construction, not because the member lost. Read it from a run without --deep (test/witness.mjs ' +
    'applies the rule over the foil\'s own points instead).';

function sectionD1(view, svg) {
    const subjects = view.subjects;
    const chart = barChart(svg, 'D1 tail latency', 'member', 'ns/op', subjects, D1_BARS,
        (m, k) => rec(cellOf(view, m, 'D1').subject)[D1_BARS[k]]);
    const rows = [];
    const deepRows = [];
    for (let i = 0; i < subjects.length; i++) {
        const m = subjects[i];
        const r = cellOf(view, m, 'D1');
        const s = rec(r.subject);
        const g = rec(r.subjectGc);
        const ci = r.ci;
        const band = isRec(ci) ? (isNum(ci.lo) && isNum(ci.hi) ? num(ci.lo) + '..' + num(ci.hi) : NA) : text(ci);
        const rciw = isRec(ci) ? text(ci.rciw) : text(ci);
        rows.push([String(m), count(r.universe), count(r.bytes), text(s.p50), text(s.p90), text(s.p99),
            text(s.p999), text(s.p9999), text(s.max), text(g.p99), text(g.max), band, rciw,
            sigText(r.vsPrimary), sigText(r.vsStrong)]);
        const w = rec(r.witness);
        const cross = rec(rec(rec(w.nSweep).crossover).Scapegoat);
        if (w.deep === true && !(isNum(cross.n) && cross.n > 0)) deepRows.push([String(m), NA, DEEP_SCAPEGOAT_REASON]);
    }
    let tables = tableRows(['member', 'universe', 'bytes', 'p50', 'p90', 'p99', 'p99.9', 'p99.99', 'max',
        'p99(gc)', 'max(gc)', 'ci lo..hi', 'rciw', 'vs primary', 'vs strong'], rows);
    if (deepRows.length > 0) {
        tables += '<h3>Deep run: crossover vs Scapegoat reads n/a</h3>' +
            tableRows(['member', 'crossover vs Scapegoat', 'why it reads n/a'], deepRows);
    }
    return section(titleOf('D1'),
        'Per-op latency of one strict successor (ns/op), subject lane; p99(gc) / max(gc) are the lane under ' +
        'forced GC. universe and bytes are the cell\'s own (U and the backing bytes of the instance that was ' +
        'timed). ci = the 95% bootstrap band of the subject median (rciw = its relative width); vs primary / ' +
        'vs strong = the Mann-Whitney verdict against the primary and the strong foil. A value that was not ' +
        'measured reads n/a (never 0) and has no bar. No max is labelled with a structural tag: spike ' +
        'attribution is not adopted (see "Not adopted from the kit"). The witness panel follows.',
        chart, tables);
}

function sectionD2(view, svg) {
    const chart = lineChart(svg, 'D2 amortized', 'ops (log10)', 'cumulative ns/op',
        lineSeries(view, 'D2', 'points', 'ops', 'nsPerOp'));
    const rows = view.subjects.map((m) => {
        const r = cellOf(view, m, 'D2');
        return [String(m), count(r.universe), count(r.bytes), text(r.drift), text(r.baselineDrift)];
    });
    return section(titleOf('D2'),
        'Cumulative ns per delete+add at the checkpoints of the trace; drift = last / first (a value near 1 ' +
        'reads flat). primary foil drift = the same trace on the primary foil (lite-logn Scapegoat); the ' +
        'chart draws the members only, the foil trace is not drawn. The kit\'s boundary-crossing column ' +
        'needs the untimed tag lane of spike attribution; no tag lane is wired here, so it is not printed ' +
        '(see "Not adopted from the kit").',
        chart, tableRows(['member', 'universe', 'bytes', 'drift (last/first)', 'primary foil drift'], rows));
}

function sectionOpClass(payload, view) {
    const oc = isRec(payload.opClass) ? payload.opClass : OP_CLASS;
    const ops = Array.isArray(payload.ops) ? payload.ops : OPS;
    const rows = [];
    for (let i = 0; i < view.subjects.length; i++) {
        const row = rec(oc[view.subjects[i]]);
        for (let k = 0; k < ops.length; k++) rows.push([String(view.subjects[i]), String(ops[k]), text(row[ops[k]])]);
    }
    return section('Per-op stated bound (' + ops.join(' / ') + ')',
        'Each (member x op) row is the bound the shipped docs state for that op, cut from llms.txt ' +
        '(Matrix.OP_CLASS) in the docs\' own units: a big-O where the docs state one, an exact count where ' +
        'they state a count. A member whose docs state no per-op time bound reads n/a (the string, never ' +
        '0). These are doc statements, not measurements of this run.',
        null, tableRows(['member', 'op', 'stated bound'], rows));
}

function sectionD6(view, svg) {
    const chart = lineChart(svg, 'D6 throughput', 'n (log10)', 'ops/ms',
        lineSeries(view, 'D6', 'points', 'n', 'opsPerMs'));
    const rows = view.subjects.map((m) => {
        const r = cellOf(view, m, 'D6');
        const pts = list(r.points);
        let alloc = '';
        for (let k = 0; k < pts.length; k++) {
            const p = rec(pts[k]);
            alloc += (k === 0 ? '' : ' / ') + 'n ' + count(p.n) + ': ' + text(p.bytesPerOp);
        }
        return [String(m), text(r.zeroAlloc), alloc === '' ? NA : alloc, count(r.maxMajor),
            text(r.maxPauseMsPerMillion)];
    });
    return section(titleOf('D6'),
        'A delete-then-add churn at each peak n of the sweep. The cell needs --expose-gc (without it the ' +
        'cell throws); `npm run bench` takes it in a child process that runs exactly this one cell. B/op = ' +
        'new-space growth per op over an empty-op baseline, at the largest window of the allocation curve; ' +
        'a point whose windows scavenged reads n/a. zeroAlloc = at every window size the smallest growth ' +
        'over the baseline stayed under 1024 B (at the largest size: one 16 B box per 1024 ops). zeroAlloc ' +
        'true with max major GC 0 is the expected reading; both are REPORTED and change no exit code (the ' +
        'gated 0 B/op statements are `npm run torture` and `npm run test:perf`). The verdict is taken in a ' +
        'process that has run exactly one cell: a process that has run other cells can read a non-zero ' +
        'rate (on the engine before the box-free key guard: YFastTrie churn, 16 B per bucket split, until XFastTrie.add was optimized) (LEDGER #69). ' +
        'Throughput (ops/ms) is REPORTED.',
        chart, tableRows(['member', 'zeroAlloc', 'B/op at each n', 'max major GC', 'max pause ms/1e6op'], rows));
}

function sectionD8(view) {
    const rows = view.subjects.map((m) => {
        const r = cellOf(view, m, 'D8');
        const row = [String(m), count(r.universe), count(r.bytes)];
        for (let k = 0; k < WORKLOADS.length; k++) {
            const v = r[WORKLOADS[k]];
            if (!isRec(v)) {
                row.push(text(v));
                continue;
            }
            row.push(text(v.nsPerOp) + (typeof v.foil === 'string' && v.foil !== ''
                ? ' (' + v.foil + ' ' + text(v.foilNsPerOp) + ')' : ''));
        }
        return row;
    });
    const head = ['member', 'universe', 'bytes'];
    for (let k = 0; k < WORKLOADS.length; k++) head.push(WORKLOADS[k] + ' ns/op');
    return section(titleOf('D8'),
        'One column per workload of Matrix.WORKLOADS: strict successor over a seeded query ring, ordered ' +
        'iteration (ns per element of the min -> successor walk), min-drain (ns per min + delete until ' +
        'empty), gap-finding (successor(x) - x), delete-then-add churn at peak n, and membership: has() ' +
        'only, run for the one member that carries a counter-foil and printed as "member (foil ns/op)". A ' +
        'workload that does not apply, or that the cell does not carry, reads n/a (never 0).',
        null, tableRows(head, rows));
}

function sectionPareto(view, svg) {
    const subjects = view.subjects;
    const raw = [];
    const why = {};
    for (let i = 0; i < subjects.length; i++) {
        const m = subjects[i];
        const knob = CAPACITY_KNOB[m];
        if (typeof knob !== 'string' || knob === NA) {
            why[m] = 'no capacity knob: the member is sized by its universe alone';
            continue;
        }
        const p50 = rec(cellOf(view, m, 'D1').subject).p50;
        const bytesPerLive = cellOf(view, m, 'D3').bytesPerLive;
        if (!(isNum(p50) && p50 > 0)) {
            why[m] = 'no numeric p50 in the D1 cell';
        } else if (!(isNum(bytesPerLive) && bytesPerLive > 0)) {
            why[m] = 'no numeric bytesPerLive in the D3 cell';
        } else {
            raw.push({ member: m, opsPerMs: 1e6 / p50, bytesPerLive });
        }
    }
    const front = paretoFrontier(raw);
    const onFront = new Set(front.map((p) => p.member));
    const chart = raw.length === 0 ? NA : svg({
        type: 'scatter', title: 'Space-time Pareto',
        xlabel: 'bytes / live element (more compact <-)', ylabel: 'ops / ms (faster ^)',
        points: raw.map((p) => ({ label: String(p.member), x: p.bytesPerLive, y: p.opsPerMs, onFrontier: onFront.has(p.member) })),
    });
    const rows = subjects.map((m) => {
        const p = raw.find((q) => q.member === m);
        if (p === undefined) return [String(m), text(CAPACITY_KNOB[m]), NA, NA, NA, why[m]];
        return [String(m), text(CAPACITY_KNOB[m]), num(p.opsPerMs), num(p.bytesPerLive),
            onFront.has(m) ? 'FRONTIER' : 'dominated', 'measured'];
    });
    return section('Space-time Pareto (capacity-knob members only)',
        'The members with a capacity knob on the space-time plane: ops/ms (D1, 1e6 / p50 of strict ' +
        'successor) against bytes per live key (D3) -- measured points and a pure dominance filter (filled ' +
        '= on the frontier, hollow = dominated), no curve fit. The two axes come from two cells, each at its ' +
        'own (U, n): read them in the D1 and D3 tables. StratifiedBitset and vEBTree have no capacity knob ' +
        '(each is sized by its universe alone), so their row reads n/a (the string, never 0) and they have ' +
        'no point. The sparse tax is in the D3 panel.',
        chart, tableRows(['member', 'knob', 'ops/ms', 'bytes/live', 'pareto', 'note'], rows));
}

/** Cold. One cache tier of a D4 cell: its ratio, or the string the cell carries, or "n/a". */
function tierText(t) {
    return isRec(t) ? text(t.ratio) : text(t);
}

function sectionD4(view, svg) {
    const chart = lineChart(svg, 'D4 cache proxy', 'working set (log10 elements)', 'ns/element (ordered walk)',
        lineSeries(view, 'D4', 'strideSweep', 'workingSet', 'nsPerElem'));
    const rows = view.subjects.map((m) => {
        const r = cellOf(view, m, 'D4');
        const sweep = list(r.strideSweep);
        let bands = '';
        for (let k = 0; k < sweep.length; k++) bands += (k === 0 ? '' : '/') + text(rec(sweep[k]).band);
        const t = rec(r.tiers);
        return [String(m), count(r.universe), count(r.bytes), bands === '' ? NA : bands,
            tierText(t.L1), tierText(t.L2), tierText(t.L3), tierText(t.DRAM),
            text(r.denseNsPerOp), text(r.randomNsPerOp), text(r.gap)];
    });
    return section(titleOf('D4'),
        'PROXY ONLY: no hardware counter is read. Each working-set point carries a NOMINAL cache band from ' +
        'fixed byte thresholds (L1 <= ' + sizeLabel(CACHE_BANDS.L1) + ', L2 <= ' + sizeLabel(CACHE_BANDS.L2) +
        ', L3 <= ' + sizeLabel(CACHE_BANDS.L3) + ', else DRAM) -- a legibility label, NOT a measured cache ' +
        'miss. The line is ns per element of an ordered walk (min, then successor to the end). dense / ' +
        'random = has() over the stored keys in ascending / seeded order; r/d = random over dense at the ' +
        'last sweep point of a band. A band the sweep does not reach reads n/a (never 0).',
        chart, tableRows(['member', 'universe', 'bytes', 'sweep bands', 'L1 r/d', 'L2 r/d', 'L3 r/d', 'DRAM r/d',
            'dense ns/op', 'random ns/op', 'gap (random/dense)'], rows));
}

const D5_BARS = Object.freeze(['single import', 'all import']);

function sectionD5(view, svg) {
    const chart = barChart(svg, 'D5 bundle', 'member', 'gzip bytes', view.subjects, D5_BARS,
        (m, k) => rec(cellOf(view, m, 'D5')[k === 0 ? 'single' : 'all']).gzip);
    const rows = view.subjects.map((m) => {
        const r = cellOf(view, m, 'D5');
        const single = rec(r.single);
        const all = rec(r.all);
        const less = r.singleLessThanAll === true ? 'yes' : (r.singleLessThanAll === false ? 'no' : NA);
        return [String(m), count(single.min), count(single.gzip), count(all.min), count(all.gzip),
            isNum(r.ratio) ? r.ratio.toFixed(3) : text(r.ratio), less];
    });
    return section(titleOf('D5'),
        'Minified and gzip bytes of a single-member import against the whole-module import. This dimension ' +
        'has no baseline (n/a by design: there is nothing to compare a bundle size against). single < all? ' +
        'is the cell\'s singleLessThanAll: the single-member bundle is below the whole-module bundle in ' +
        'BOTH the minified and the gzip size. No percentage threshold is applied.',
        chart, tableRows(['member', 'single min', 'single gz', 'all min', 'all gz', 'ratio', 'single < all?'], rows));
}

function sectionD7(view, svg) {
    const subjects = view.subjects;
    // The load factors the cells carry, in first-seen order: one column each.
    const factors = [];
    for (let i = 0; i < subjects.length; i++) {
        const lf = list(cellOf(view, subjects[i], 'D7').loadFactors);
        for (let k = 0; k < lf.length; k++) {
            const f = rec(lf[k]).loadFactor;
            if (isNum(f) && !factors.includes(f)) factors.push(f);
        }
    }
    const head = ['member', 'universe', 'bytes', 'int ns/op', 'string', 'object'];
    if (factors.length === 0) head.push('ns/op per load factor');
    for (let k = 0; k < factors.length; k++) head.push('load ' + factors[k]);
    head.push('99% full', 'just resized');

    const rows = [];
    const sweepRows = [];
    const reasons = [];
    for (let i = 0; i < subjects.length; i++) {
        const m = subjects[i];
        const r = cellOf(view, m, 'D7');
        const kt = rec(r.keyTypes);
        const row = [String(m), count(r.universe), count(r.bytes), text(kt.int), text(kt.string), text(kt.object)];
        if (factors.length === 0) {
            // No cell labels its load factors: list the ns/op in the order the cell carries them.
            let lf = '';
            for (const l of list(r.loadFactors)) lf += (lf === '' ? '' : ' / ') + text(rec(l).nsPerOp);
            row.push(lf === '' ? text(r.loadFactors) : lf);
        }
        for (let k = 0; k < factors.length; k++) {
            row.push(text(rec(list(r.loadFactors).find((l) => rec(l).loadFactor === factors[k])).nsPerOp));
        }
        row.push(text(r.nearFullNs), text(r.justResizedNs));
        rows.push(row);
        if (typeof r.keyTypeReason === 'string' && r.keyTypeReason !== '' && !reasons.includes(r.keyTypeReason)) {
            reasons.push(r.keyTypeReason);
        }
        const sweep = list(r.universeSweep);
        if (sweep.length === 0) sweepRows.push([String(m), NA, NA, NA, NA, NA]);
        for (let k = 0; k < sweep.length; k++) {
            const p = rec(sweep[k]);
            sweepRows.push([String(m), count(p.universe), count(p.n), count(p.bytes), text(p.nsPerOp),
                isNum(p.nsPerOp) ? 'measured' : text(p.reason)]);
        }
    }
    let why = '';
    for (let k = 0; k < reasons.length; k++) {
        why += '<p class="note">' + esc('string / object keys: ' + reasons[k]) + '</p>';
    }

    // The sweep chart: RAW x = universe (the kit line builder plots log10 of it). It is drawn only
    // when at least two numeric points exist; an n/a point is a table row, never a mark.
    const series = lineSeries(view, 'D7', 'universeSweep', 'universe', 'nsPerOp');
    let numeric = 0;
    for (let k = 0; k < series.length; k++) numeric += series[k].points.length;
    const chart = numeric < 2 ? NA : svg({
        type: 'line', title: 'D7 universe sweep', xlabel: 'universe U (log10)',
        ylabel: 'ns/op, strict successor', series,
    });
    return section(titleOf('D7'),
        'Every member is a set of integers in [0, U): string and object keys read n/a (never 0). A load ' +
        'column is strict-successor ns/op on ONE instance filled to that fraction of n; 99% full is the 0.99 ' +
        'fill; just resized reads n/a because no member resizes (each allocates its whole store in its ' +
        'constructor). The universe sweep times strict successor at the cell\'s n over Matrix.UNIVERSE_SWEEP, ' +
        'then two bound rows (the engine cap and cap + 1). A point that cannot be built or timed reads n/a ' +
        'with its reason and has no chart mark.',
        null, tableRows(head, rows) + why +
        '<h3>Universe sweep (strict successor at the cell\'s n)</h3>' +
        '<div class="chart">' + chart + '</div>' +
        tableRows(['member', 'universe', 'n', 'bytes', 'ns/op', 'reason'], sweepRows));
}

const LANE_TITLES = Object.freeze({
    spikeAttribution: 'Spike attribution (the kit max tag and boundary-crossing trace)',
    clearWitness: 'clear() invariance witness',
});

function sectionNotAdopted(view) {
    let body = '';
    const lanes = Object.keys(NOT_ADOPTED);
    for (let i = 0; i < lanes.length; i++) {
        const reasons = rec(NOT_ADOPTED[lanes[i]]);
        const rows = view.subjects.map((m) => [String(m), NA, text(reasons[m])]);
        body += '<h3>' + esc(typeof LANE_TITLES[lanes[i]] === 'string' ? LANE_TITLES[lanes[i]] : lanes[i]) + '</h3>' +
            tableRows(['member', 'value', 'reason'], rows);
    }
    return section('Not adopted from the kit (the slot reads n/a, with its reason)',
        'Two lanes of the lite-o1 kit are not part of this adoption. Each is named here once, with a reason ' +
        'for every member, instead of being silently dropped; its value is the string n/a, never 0. ' +
        'Retention through clear() / refill is measured inside the D3 memory panel.',
        null, body);
}

// ---------------------------------------------------------------------------
// Header (provenance) and the document.
// ---------------------------------------------------------------------------

/** Cold. The drift sentinel of the run as one line of text, or "n/a". */
function sentinelText(s) {
    if (!isRec(s)) return NA;
    const drift = isNum(s.drift) ? (s.drift * 100).toFixed(1) + '%' : NA;
    const limit = isNum(s.limit) ? (s.limit * 100).toFixed(0) + '%' : NA;
    let verdict = '';
    if (isNum(s.drift) && isNum(s.limit)) {
        verdict = s.drift > s.limit
            ? ' -- ABOVE the disclosure limit: the host drifted during the run'
            : ' -- within the disclosure limit';
    }
    return text(s.cell) + ' p50 ' + text(s.firstP50) + ' -> ' + text(s.secondP50) + ' ns/op, drift ' + drift +
        ' (disclosure limit ' + limit + ')' + verdict;
}

function headerHtml(meta) {
    const seed = isNum(meta.seed) ? '0x' + (meta.seed >>> 0).toString(16) : NA;
    const cpu = text(meta.cpuModel) + (isNum(meta.cpuCount) ? ' x' + meta.cpuCount : '');
    const load1 = isNum(meta.load1) ? meta.load1.toFixed(2) : text(meta.load1);
    return '<header><h1>@zakkster/lite-loglogn -- benchmark report</h1>' +
        '<p class="meta">' + esc('seed ' + seed + ' | node ' + text(meta.node) + ' | ' + text(meta.arch) + '/' +
            text(meta.platform) + ' | cpu ' + cpu) + '</p>' +
        '<p class="meta">' + esc('universe ' + (meta.universe === NA ? 'per kernel (no --universe)' : count(meta.universe)) +
            ' | runs ' + count(meta.runs) +
            ' | load1 ' + load1 + ' | date ' + text(meta.date)) + '</p>' +
        '<p class="meta">' + esc('drift sentinel: ' + sentinelText(meta.sentinel)) + '</p>' +
        '<p class="note">' + esc(
            'Repo-only measurement infra (benchmark/ is not in the package files[]). Every timing number on ' +
            'this page is REPORTED: one host, one run set, with the provenance printed above. It is a ' +
            'measurement, not a gated law. The DETERMINISTIC gates (step and probe counts, 0 B/op, the ' +
            'zero-GC torture run) live in `npm test` and `npm run torture`, not here. n/a is TEXT: not ' +
            'applicable or not measured, never 0, and never drawn as a chart mark (a chart with no numeric ' +
            'point reads n/a). RoaringSet pools are sized to n (rule R, Matrix.roaringPools). D4 is a ' +
            'PROXY: no hardware counter is read.') + '</p></header>';
}

/**
 * Cold. Fails closed on a D3 cell without the one field the Pareto and the memory
 * panel both need: a present cell must carry `bytesPerLive` as a finite number
 * (or the string "n/a"). A missing D3 cell is fine (its rows read "n/a").
 */
function requireBytesPerLive(view) {
    for (let i = 0; i < view.subjects.length; i++) {
        const cell = view.results[view.subjects[i] + '/D3'];
        if (!isRec(cell)) continue;
        if (!isNum(cell.bytesPerLive) && cell.bytesPerLive !== NA) {
            throw new Error('[report] D3 cell of ' + String(view.subjects[i]) +
                ': bytesPerLive is required (a finite number); got ' + String(cell.bytesPerLive));
        }
    }
}

/**
 * Render the full payload (benchmark/results.json shape) to an HTML document.
 *
 * Reads `payload.meta`, `payload.subjects` (default Matrix.SUBJECTS),
 * `payload.results['<member>/<dim>']`, `payload.witnessRuns`, `payload.opClass`
 * and `payload.ops`. A cell the payload does not carry renders "n/a" rows; a cell
 * field that is absent or the string "n/a" prints the text "n/a" and is left out
 * of every chart. Throws on a payload that is not an object, on a subject that is
 * not one of Matrix.SUBJECTS, and on a D3 cell without `bytesPerLive`.
 * @param {object} payload
 * @param {(spec:object) => string} [svg] the chart renderer (default renderSvg);
 *   the seam a test wraps to read every chart spec
 * @returns {string}
 */
export function renderHtml(payload, svg = renderSvg) {
    if (!isRec(payload)) throw new TypeError('[report] renderHtml: payload must be an object');
    if (typeof svg !== 'function') throw new TypeError('[report] renderHtml: svg must be a function');
    const view = {
        subjects: Array.isArray(payload.subjects) ? payload.subjects : SUBJECTS,
        results: rec(payload.results),
        witnessRuns: payload.witnessRuns,
    };
    requireBytesPerLive(view);

    // Emit order (kit): the witness first, then its corroboration (per-op bounds, GC
    // pressure, workloads), then space (memory, Pareto, cache proxy), bundle, scalability.
    const body = sectionOrdinalMap() +
        sectionFoils(view) +
        sectionD1(view, svg) +
        witnessPanel(view, svg) +
        sectionD2(view, svg) +
        sectionOpClass(payload, view) +
        sectionD6(view, svg) +
        sectionD8(view) +
        memoryPanel(view, svg) +
        sectionPareto(view, svg) +
        sectionD4(view, svg) +
        sectionD5(view, svg) +
        sectionD7(view, svg) +
        sectionNotAdopted(view);

    return '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width, initial-scale=1">' +
        '<title>lite-loglogn benchmark report</title><style>' + STYLE + '</style></head><body>' +
        headerHtml(rec(payload.meta)) + body + '</body></html>';
}

const STYLE =
    ':root{--bg:#f8fafc;--card:#ffffff;--ink:#0f172a;--muted:#64748b;--line:#e2e8f0}' +
    '*{box-sizing:border-box}' +
    'body{margin:0;padding:1.5rem;background:var(--bg);color:var(--ink);' +
    'font:15px/1.55 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}' +
    'header{max-width:56rem;margin:0 auto 1.5rem}' +
    'h1{font-size:1.5rem;margin:0 0 .3rem}h2{font-size:1.15rem;margin:0 0 .5rem}' +
    'h3{font-size:1rem;margin:1rem 0 .4rem}' +
    '.meta{color:var(--muted);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.85rem;margin:.2rem 0}' +
    '.note{color:var(--muted);font-size:.85rem;margin:.2rem 0 .8rem}' +
    'ul.note{padding-left:1.2rem}' +
    'section{max-width:56rem;margin:0 auto 1.5rem;background:var(--card);border:1px solid var(--line);' +
    'border-radius:.6rem;padding:1rem 1.2rem;overflow-x:auto}' +
    '.chart{margin:.5rem 0 1rem}' +
    'table{width:100%;border-collapse:collapse;font-size:.85rem;' +
    'font-variant-numeric:tabular-nums}' +
    'th,td{text-align:right;padding:.35rem .5rem;border-bottom:1px solid var(--line);vertical-align:top}' +
    'th:first-child,td:first-child{text-align:left}' +
    'th{color:var(--muted);font-weight:600}';

// ---------------------------------------------------------------------------
// CLI: read results.json, write report.html (fail closed if results missing).
// ---------------------------------------------------------------------------
function main() {
    let payload;
    try {
        payload = JSON.parse(readFileSync(RESULTS_PATH, 'utf8'));
    } catch (e) {
        process.stderr.write('[report] cannot read benchmark/results.json -- run `npm run bench` first (' +
            e.message + ')\n');
        process.exitCode = 1;
        return;
    }
    if (!isRec(payload) || !isRec(payload.results) || Object.keys(payload.results).length === 0) {
        process.stderr.write('[report] benchmark/results.json holds no cell (no results map, or an empty one) -- ' +
            'run `npm run bench` again\n');
        process.exitCode = 1;
        return;
    }
    const html = renderHtml(payload);
    writeFileSync(REPORT_PATH, html);
    process.stdout.write('report written to benchmark/report.html (' +
        Buffer.byteLength(html) + ' bytes)\n');
}

/** True iff this file is the process entry point (realpath on both sides, as Bench.mjs: a symlinked path still runs). */
function isMainModule() {
    try {
        return typeof process.argv[1] === 'string' &&
            realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
    } catch {
        return false;
    }
}

if (isMainModule()) main();
