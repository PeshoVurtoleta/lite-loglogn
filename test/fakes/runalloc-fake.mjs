// Fake child for test/RoaringRunAlloc.test.js (PLAN-audit-fix unit 1, task 3): a canned transcript in the line format of
// test/helpers/runAllocChild.mjs, build head, with the defects the mode names. No natives.
// argv: <mode>. Clean bytes: e 2872, b 3896 (+1,024 = 64 boxes), k 2872 + the head bytes of the shape.
// A row with two defects checks that the judge names the earlier one only.

const mode = process.argv[2];

const row = (want, res) => ({
    e: [2872, 2872, 2872, 2872],
    b: [3896, 3896, 3896, 3896],
    k: Array(4).fill(2872 + want),
    st: '67/67/67',
    res: Array(4).fill(res),
});
const rows = {
    TOP30: row(0, '3>4:140:4340:0'),
    ONES: row(3200, '3>5:1:6400:0'),
    CROSS: row(4800, '3>4:300:5400:0'),
};
const { TOP30, ONES, CROSS } = rows;
let smi = '32';
let cal1 = '67';

if (mode === 'smi31') {
    smi = '31';
    cal1 = '16387';
} else if (mode === 'calhot') {
    cal1 = '16387';
    TOP30.st = '16387/67/67';
} else if (mode === 'dup') {
    CROSS.k[3] += 'x';
} else if (mode === 'rows1') {
    TOP30.st = '67/67/16387';
    TOP30.e = [2872, 2872, 2888, 2904];
    ONES.e = [2872, 2872, 2888, 2904];
    ONES.b.fill(3640);
    CROSS.b.fill(3640);
    CROSS.res[1] = '3>4:300:5400:1';
} else if (mode === 'rows2') {
    TOP30.res[3] = '3>3:140:4340:0';
    TOP30.k.fill(2888);
    ONES.res.fill('3>5:1:6400:1');
    CROSS.k.fill(2872 + 4816);
} else if (mode === 'rows3') {
    TOP30.k.fill(2856);
    CROSS.st = '16387/67/67';
    for (const lane of [ONES.e, ONES.b, ONES.k]) {
        lane[0] = 999999;
        lane[2] += 1040;
    }
}

const line = (text) => process.stdout.write(text + '\n');
const rowLine = (name) => {
    const r = rows[name];
    return ['ROW head', name, 'e', r.e, 'b', r.b, 'k', r.k, 'st', r.st, 'res', r.res].join(' ');
};
const PRE = 'PRE head v8 14.6.202.34 smi ' + smi + ' cal0 67 cal1 ' + cal1;
const END = 'END head rows ' + (mode === 'rows2' ? 2 : 3);

if (mode !== 'nopre') line(PRE);
if (mode === 'pre2') line(PRE);
if (mode === 'hang') {
    setInterval(() => {}, 1000);
} else if (mode === 'crash') {
    line(rowLine('TOP30'));
    process.kill(process.pid, 'SIGKILL');
} else {
    line(rowLine('TOP30'));
    if (mode === 'dup') line(rowLine('TOP30'));
    line(mode === 'dup' ? rowLine('ONES').replace('head', 'noview') : rowLine('ONES'));
    line(rowLine('CROSS'));
    line(END);
    if (mode === 'dup') line(END);
    if (mode === 'rows3') process.exitCode = 3;
}
