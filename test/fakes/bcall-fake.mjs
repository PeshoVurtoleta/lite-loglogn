// Fake B/call child for test/BoxFreeBcall.test.js (plan G2-A5). It prints a canned
// transcript in the G2 line format, with the defects the mode names. No natives.
// argv: <mode> <build> <Class> <tier>
// Bytes per window (64 calls): EMPTY 2872 and KEY 2872 read 0.00 B/call, CTL and BOX
// 3896 read (3896 - 2872) / 64 = 16.00.

const [mode, build, cls, tier] = process.argv.slice(2);

const METHODS = ['has', 'add', 'delete', 'successor', 'predecessor'];
const TIER_CAL = { interp: 65, spark: 16385, maglev: 25 };

// mode -> [v8, cal and status of every row]; a mode not listed is clean on both.
const HEAD_OF = {
    emptytwo: ['14.60.0.0', 70],
    samecal: ['15.0.0.0', 65],
    wrongcal: ['14.6.0.0', 64],
    samecalMI: ['15.0.0.0', 65],
    samecalMS: ['15.0.0.0', 16385],
    nocalI: ['15.0.0.0', 16385],
    nocalS: ['15.0.0.0', 25],
    nocalMI: ['15.0.0.0', 25],
    wrongcalS: ['14.6.0.0', 64],
    wrongcalM: ['14.6.0.0', 41],
};
const [v8, cal] = HEAD_OF[mode] || ['14.6.202.34', TIER_CAL[tier]];
const NO_PRE = ['samecal', 'samecalMI', 'samecalMS', 'nocalI', 'nocalS', 'nocalMI',
    'wrongcal', 'wrongcalS', 'wrongcalM', 'short'];

const rows = {};
for (const m of METHODS) {
    rows[m] = {
        e: [2872, 2872, 2872, 2872],
        k: [2872, 2872, 2872, 2872],
        c: [3896, 3896, 3896, 3896],
        b: [3896, 3896, 3896, 3896],
        st: cal + '/' + cal,
        cal: String(cal),
        v8,
        smi: '32',
        boxb: '16',
        res: '512/0',
    };
}
const { has, add, successor, predecessor } = rows;
const del = rows.delete;
let preLast = 'false';
let order = METHODS;

// Add a trailing x to the last token of a field (the whole token for a list).
function near(row, ...fields) {
    for (const f of fields) row[f] = (Array.isArray(row[f]) ? row[f].join(',') : row[f]) + 'x';
}

if (mode === 'nearmiss') {
    preLast = 'false x';
    has.res = '511/1';
    near(has, 'k', 'c');
    near(add, 'c', 'b');
    near(del, 'e', 'k');
    near(successor, 'b', 'st');
    near(predecessor, 'st');
} else if (mode === 'emptyone') {
    has.k = [2872, 4400, 3896, 3896];
    has.e[2] = 3912;
    add.b = [3896, 3944, 3944, 3944];
    del.c[1] = 4936; del.c[2] = 4936;
    del.b[2] = 4936; del.b[3] = 4936;
    del.e[1] = 3912;
    successor.b[1] = 4936; successor.b[2] = 4936;
    successor.c[2] = 4936; successor.c[3] = 4936;
    successor.e[3] = 3912;
    predecessor.k[2] = 3912; predecessor.k[3] = 3912;
    predecessor.e[0] = 1832;
} else if (mode === 'emptytwo') {
    has.e[1] = 3912; has.e[2] = 3912;
    has.k = [3896, 3896, 3896, 3896];
    has.b = [2872, 2872, 2872, 2872];
    add.c = [3912, 3912, 3912, 3912];
    add.b = [3912, 3912, 3912, 3912];
    del.res = '256/0';
    successor.res = '512/1';
} else if (mode === 'short') {
    has.res = '512/0 x';
    successor.c = ['3896x', 3896, 3896, 3896];
} else if (mode === 'rowbad') {
    has.res = '511/1';
    has.st = '65/16385';
    has.k = [2888, 2888, 2888, 2888];
    add.st = '65/16385';
    add.k = [2888, 2888, 2888, 2888];
    add.e[1] = 3912; add.e[2] = 3912;
    del.k = [2888, 2888, 2888, 2888];
    successor.k = [2856, 2856, 2856, 2856];
    predecessor.c = [3896, 3944, 3944, 3944];
    order = METHODS.slice().reverse();
} else if (mode === 'badpre') {
    preLast = 'falsex';
    near(has, 'cal');
    near(add, 'v8');
    near(del, 'smi');
    near(successor, 'boxb');
    near(predecessor, 'res');
}

function line(text) { process.stdout.write(text + '\n'); }

function rowLine(m) {
    const r = rows[m];
    return ['ROW', build, cls, tier, m, 'e', String(r.e), 'k', String(r.k), 'c', String(r.c),
        'b', String(r.b), 'st', r.st, 'cal', r.cal, 'v8', r.v8, 'smi', r.smi, 'boxb', r.boxb,
        'res', r.res].join(' ');
}

const PRE = ['PRE', build, cls, tier, 'mapP32 true mapPpow true p32u box ppowu box tu box',
    'tlo undefined p32lo undefined tloSmi false p32loSmi', preLast].join(' ');
if (!NO_PRE.includes(mode)) line(PRE);

if (mode === 'hang') {
    setInterval(() => {}, 1000);
} else if (mode === 'crash') {
    line(rowLine('has'));
    process.kill(process.pid, 'SIGKILL');
} else if (mode === 'short') {
    // each decoy differs from the child's own header in one word
    for (const l of [PRE, rowLine('delete')]) {
        line(l.replace(build, 'head'));
        line(l.replace(cls, 'YFastTrie'));
        line(l.replace(tier, 'spark'));
    }
    line(rowLine('has'));
    line(rowLine('add').replace(' e ', ' E '));
    line(rowLine('successor'));
    line(rowLine('predecessor'));
    process.exitCode = 1;
} else {
    for (const m of order) line(rowLine(m));
    if (mode === 'emptytwo') {
        line(PRE);
        line(rowLine('predecessor'));
    }
    line(['END', build, cls, tier, 'rows 5'].join(' '));
}
