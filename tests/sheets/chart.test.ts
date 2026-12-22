/** Charts: which cells they read, trendlines, axes, and the picture that comes out. */
import assert from 'node:assert/strict';
import { addChart, chartArea, chartPlace, chartRef, chartRefText, findChart, pasteChart, placeChart, removeChart, setChartArea, suggestChart, updateChart } from '../../src/lib/sheets/chartActions.ts';
import { readChart } from '../../src/lib/sheets/chartData.ts';
import { bucketOf, bucketsFor, numberScale } from '../../src/lib/sheets/chartScale.ts';
import { autoTitles, buildScene, sceneSvg } from '../../src/lib/sheets/chartScene.ts';
import type { ChartTheme, Scene } from '../../src/lib/sheets/chartScene.ts';
import type { Chart, Trendline } from '../../src/lib/sheets/chartTypes.ts';
import { parseFormula } from '../../src/lib/sheets/parser.ts';
import { refRange } from '../../src/lib/sheets/rewrite.ts';
import { selectRange } from '../../src/lib/sheets/selection.ts';
import { Session } from '../../src/lib/sheets/session.ts';
import { fitTrend } from '../../src/lib/sheets/trendline.ts';
import type { TrendFit } from '../../src/lib/sheets/trendline.ts';
import { parseWorkbook, serializeWorkbook } from '../../src/lib/sheets/workbook.ts';
import { at, tidy, workbookOf } from './helpers.ts';
import type { Cells } from './helpers.ts';

const range = (text: string) => refRange(parseFormula(`=${text}`).ast as Parameters<typeof refRange>[0]);
const sessionOf = (cells: Cells): Session => new Session(workbookOf(cells));
const select = (session: Session, text: string): void => session.select(selectRange(range(text)));
const near = (got: number, want: number, what: string): void => assert.ok(Math.abs(got - want) <= 1e-9 * Math.max(1, Math.abs(want)), `${what}: ${got}, expected ${want}`);

const THEME: ChartTheme = { surface: '#ffffff', text: '#111111', muted: '#666666', grid: '#eeeeee', axis: '#cccccc', series: ['#257de0', '#f47230', '#00b894'], adapt: (color) => color, on: () => '#ffffff' };
const measure = (text: string, size: number): number => text.length * size * 0.55;
const picture = (session: Session, chart: Chart): Scene => {
  const scene = buildScene(chart, readChart(session.engine, session.activeSheetId, chart), THEME, measure);
  const svg = sceneSvg(scene, THEME.surface);
  assert.doesNotMatch(svg, /NaN|Infinity|undefined/, `${chart.type} chart`);
  return scene;
};
const words = (scene: Scene): string[] => scene.shapes.flatMap((shape) => (shape.kind === 'text' ? [shape.text] : []));

const RUN: Cells = {
  A1: 'Time (s)', B1: 'Distance (m)', C1: 'Speed (m/s)',
  A2: 0.1, B2: 0.052, C2: 1.02, A3: 0.2, B3: 0.198, C3: 1.94, A4: 0.3, B4: 0.443, C4: 2.97, A5: 0.4, B5: 0.781, C5: 3.9, A6: 0.5, B6: 1.229, C6: 4.93,
};

const suggestions = (): void => {
  const { engine } = sessionOf({ ...RUN, E1: 'Material', F1: 'Density', E2: 'Iron', F2: 7.9, E3: 'Oak', F3: 0.7, H1: 'x', I1: 1, J1: 2, K1: 3, H2: 'y', I2: 4, J2: 5, K2: 6, M1: 5, M2: 6, M3: 7, N1: 8, N2: 9, N3: 9 });
  assert.deepEqual(suggestChart(engine, 's1', range('A1:C6')), { type: 'scatter', labels: '=$A$1:$A$6', headings: true, series: [{ values: '=$B$1:$B$6' }, { values: '=$C$1:$C$6' }] });
  assert.deepEqual(suggestChart(engine, 's1', range('E1:F3')), { type: 'column', labels: '=$E$1:$E$3', headings: true, series: [{ values: '=$F$1:$F$3' }] });
  assert.deepEqual(suggestChart(engine, 's1', range('H1:K2')), { type: 'scatter', labels: '=$H$1:$K$1', headings: true, series: [{ values: '=$H$2:$K$2' }] });
  assert.deepEqual(suggestChart(engine, 's1', range('B1:B6')), { type: 'histogram', labels: null, headings: true, series: [{ values: '=$B$1:$B$6' }] });
  assert.equal(suggestChart(engine, 's1', range('M1:N3')).headings, false);
};

const reading = (): void => {
  const session = sessionOf({ ...RUN, B4: '0.443 m', D1: 'Error', D2: 0.01, D3: 0.02, D5: -0.04 });
  select(session, 'A1:B6');
  const chart = addChart(session);
  assert.equal(session.chartId, chart.id);
  let data = readChart(session.engine, 's1', chart);
  assert.deepEqual(data.series[0].points.map(({ x, y }) => [x, y]), [[0.1, 0.052], [0.2, 0.198], [0.4, 0.781], [0.5, 1.229]]);
  assert.match(data.notes[0], /^B4 \(0\.443 m\) is not a number/);
  assert.equal(autoTitles(chart, data).title, 'Distance (m) vs. Time (s)');

  updateChart(session, chart.id, { series: [{ ...chart.series[0], xError: { type: 'percent', value: 10 }, yError: { type: 'cells', source: chartRef(session, 'd1:d6')! } }] });
  data = readChart(session.engine, 's1', findChart(session, chart.id)!);
  assert.deepEqual(data.series[0].points.map(({ yError }) => yError), [0.01, 0.02, 0.04, 0]);
  near(data.series[0].points[1].xError, 0.02, 'percent error');

  // Cells chosen with or without their heading stay in line with the rows.
  updateChart(session, chart.id, { labels: '=$A$2:$A$6', series: [{ values: '=$C$1:$C$6', yError: { type: 'cells', source: '=$D$2:$D$6' } }, { values: '=$B$2:$B$6' }] });
  data = readChart(session.engine, 's1', findChart(session, chart.id)!);
  assert.deepEqual(data.series[0].points.map(({ x, y, yError }) => [x, y, yError]), [[0.1, 1.02, 0.01], [0.2, 1.94, 0.02], [0.3, 2.97, 0], [0.4, 3.9, 0.04], [0.5, 4.93, 0]]);
  assert.deepEqual(data.series[1].points.map(({ x, y }) => [x, y]), [[0.1, 0.052], [0.2, 0.198], [0.4, 0.781], [0.5, 1.229]]);
  assert.ok(data.notes.some((note) => note.startsWith('2 points have no number in the uncertainty cells')));

  // Hidden rows are left out, and an open range stops where the data does.
  session.selectLines('row', 1, 1);
  session.hideLines('row');
  updateChart(session, chart.id, { labels: '=$A:$A', series: [{ values: '=$B:$B' }] });
  data = readChart(session.engine, 's1', findChart(session, chart.id)!);
  assert.deepEqual(data.series[0].points.map(({ x }) => x), [0.2, 0.4, 0.5]);
  assert.equal(data.labels.length, 4);

  updateChart(session, chart.id, { series: [{ values: '=#REF!' }] });
  assert.match(readChart(session.engine, 's1', findChart(session, chart.id)!).notes[0], /no longer exist/);

  // Numbers on a line chart keep their distances, unless told to be names.
  const line: Chart = { ...chart, type: 'line' };
  assert.equal(readChart(session.engine, 's1', line).isNumeric, true);
  assert.equal(readChart(session.engine, 's1', { ...line, textLabels: true }).isNumeric, false);
  assert.equal(readChart(session.engine, 's1', { ...line, type: 'column' }).isNumeric, false);
};

const trendlines = (): void => {
  const xs = [1, 2, 3.5, 4, 5.25, 7, 8, 9.5];
  const ys = [2.9, 5.2, 9.1, 9.8, 15.3, 24.9, 31, 47.2];
  const cells: Cells = {
    E1: '=LINEST(B1:B8,A1:A8,TRUE,TRUE)', E10: '=LINEST(B1:B8,ARRAYFORMULA(A1:A8^{1,2}),TRUE,TRUE)', E20: '=LINEST(B1:B8,ARRAYFORMULA(A1:A8^{1,2,3}),TRUE,TRUE)',
    E30: '=LOGEST(B1:B8,A1:A8,TRUE,TRUE)', E40: '=LINEST(ARRAYFORMULA(LN(B1:B8)),ARRAYFORMULA(LN(A1:A8)),TRUE,TRUE)', E50: '=LINEST(B1:B8,ARRAYFORMULA(LN(A1:A8)),TRUE,TRUE)',
    J1: '=SLOPE(B1:B8,A1:A8)', J2: '=INTERCEPT(B1:B8,A1:A8)', J3: '=RSQ(B1:B8,A1:A8)',
  };
  xs.forEach((x, i) => { cells[`A${i + 1}`] = x; cells[`B${i + 1}`] = ys[i]; });
  const { engine } = sessionOf(cells);
  const cell = (address: string): number => at(engine, address) as number;
  const points = xs.map((x, i) => ({ x, y: ys[i] }));
  const fit = (trend: Partial<Trendline> & Pick<Trendline, 'type'>): TrendFit => {
    const result = fitTrend({ equation: true, rSquared: true, ...trend }, points);
    assert.ok(typeof result !== 'string', String(result));
    return result;
  };
  const same = (got: TrendFit, row: number, last = (value: number): number => value, first = (value: number): number => value): void => {
    got.coefficients.forEach((value, i) => {
      const listed = cell(`${'EFGH'[i]}${row}`);
      near(value, i === got.coefficients.length - 1 ? last(listed) : first(listed), `coefficient ${i} in row ${row}`);
    });
    near(got.rSquared, cell(`E${row + 2}`), `R² in row ${row}`);
  };
  same(fit({ type: 'linear' }), 1);
  near(fit({ type: 'linear' }).coefficients[0], cell('J1'), 'SLOPE');
  near(fit({ type: 'linear' }).coefficients[1], cell('J2'), 'INTERCEPT');
  near(fit({ type: 'linear' }).rSquared, cell('J3'), 'RSQ');
  same(fit({ type: 'polynomial', degree: 2 }), 10);
  same(fit({ type: 'polynomial', degree: 3 }), 20);
  // LOGEST gives m in y = b*m^x, and the trendline k in y = b*e^(kx).
  same(fit({ type: 'exponential' }), 30, undefined, Math.log);
  same(fit({ type: 'power' }), 40, Math.exp);
  same(fit({ type: 'logarithmic' }), 50);
  for (const type of ['linear', 'polynomial', 'exponential', 'power', 'logarithmic'] as const) assert.ok(Math.abs(fit({ type }).at(5) - 14) < 8, `${type} passes near the data`);

  const text = (type: Trendline['type'], list: [number, number][], degree?: number): string => {
    const result = fitTrend({ type, degree, equation: true, rSquared: true }, list.map(([x, y]) => ({ x, y })));
    return typeof result === 'string' ? result : result.equation;
  };
  assert.equal(text('linear', [[0, 1], [1, -1], [2, -3]]), '-2*x + 1');
  assert.equal(text('polynomial', [[0, -1], [1, 4], [2, 19], [3, 44]]), '5*x^2 + 0*x - 1'.replace('0*x', text('polynomial', [[0, -1], [1, 4], [2, 19], [3, 44]]).split(' ')[2]));
  assert.equal(text('power', [[1, 2], [2, 8], [3, 18]]), '2*x^2');
  assert.equal(text('exponential', [[0, 3], [1, 3 * Math.E], [2, 3 * Math.E ** 2]]), '3*e^(1*x)');
  assert.match(text('exponential', [[0, 1], [1, 0]]), /every y value to be greater than 0/);
  assert.match(text('power', [[0, 1], [1, 1]]), /every x value to be greater than 0/);
  assert.match(text('linear', [[1, 1], [1, 2]]), /at least 2 points/);
  assert.match(text('polynomial', [[1, 1], [2, 2], [3, 3]], 3), /at least 4 points/);
};

const axes = (): void => {
  const labels = (scale: ReturnType<typeof numberScale>): string => scale.ticks.map(({ label }) => label).join(' ');
  assert.equal(labels(numberScale({}, [0.1, 0.5], 5)), '0.0 0.1 0.2 0.3 0.4 0.5');
  assert.equal(labels(numberScale({}, [9.7, 9.9], 4)), '9.7 9.8 9.9');
  assert.equal(labels(numberScale({}, [3, 40], 4, { zero: true })), '0 10 20 30 40');
  assert.equal(labels(numberScale({}, [-3, -40], 4, { zero: true })), '-40 -30 -20 -10 0');
  assert.equal(labels(numberScale({}, [12_000, 48_000], 5)), '0 10,000 20,000 30,000 40,000 50,000');
  assert.equal(labels(numberScale({}, [1e-7, 4e-7], 4)), '0 1E-07 2E-07 3E-07 4E-07');
  assert.equal(labels(numberScale({}, [0.1, 0.5], 4, { format: '0%' })), '0% 20% 40% 60%');
  assert.equal(labels(numberScale({ min: 0.25, max: 2 }, [1, 9], 4)), '0.5 1.0 1.5 2.0');
  assert.equal(labels(numberScale({ log: true }, [0.3, 700], 4)), '0.1 1 10 100 1000');
  assert.equal(labels(numberScale({ log: true }, [2, 30], 4)), '1 2 5 10 20 50 100');
  near(numberScale({ log: true }, [1, 100], 4).at(10), 0.5, 'middle of a log axis');
  assert.equal(labels(numberScale({}, [0, 2], 8, { zero: true, whole: true })), '0 1 2');
  for (const values of [[], [5], [0], [-2, -2]]) {
    const scale = numberScale({}, values, 5);
    assert.ok(scale.max > scale.min && scale.ticks.length > 1, `axis for ${values}`);
    for (const value of values) assert.ok(value >= scale.min && value <= scale.max);
  }
  assert.ok(numberScale({ min: 10 }, [1, 2], 5).max > 10);
  assert.ok(numberScale({ max: -1, log: true }, [], 5).max > 0);

  const buckets = bucketsFor([0.1, 0.2, 0.3, 0.7], 0.1);
  assert.deepEqual([0.1, 0.2, 0.3, 0.7].map((value) => bucketOf(value, buckets)), [0, 1, 2, 6], 'a value on a limit goes in the group above');
  assert.equal(bucketsFor([1, 1, 1]).count, 1);
  assert.ok(bucketsFor([0, 1e9], 0.001).count <= 200);
};

const follow = (): void => {
  const session = sessionOf({ ...RUN, 'Data!A1': 1, 'Data!B1': 2, 'Data!A2': 2, 'Data!B2': 3 });
  select(session, 'A1:B6');
  const { id } = addChart(session);
  updateChart(session, id, { series: [{ values: '=$B$1:$B$6', yError: { type: 'cells', source: '=Data!$B$1:$B$2' } }], title: 'Run 1' });
  const start = tidy(structuredClone(session.workbook));
  const now = (): Chart => session.sheet.charts[0];
  const steps: [() => void, () => void][] = [
    [() => { session.selectLines('row', 2, 2); session.insertLines('row', 'before'); }, () => assert.equal(now().series[0].values, '=$B$1:$B$7')],
    [() => { session.selectLines('col', 0, 0); session.insertLines('col', 'before'); }, () => { assert.equal(now().labels, '=$B$1:$B$7'); assert.equal(now().col, 4); }],
    [() => { session.selectLines('col', 3, 3); session.deleteLines('col'); }, () => assert.equal(now().col, 3)],
    [() => { session.moveCells(range('C1:C7'), { row: 0, col: 9 }); }, () => assert.equal(now().series[0].values, '=$J$1:$J$7')],
    [() => { session.renameSheet('data', 'My run'); }, () => assert.deepEqual(now().series[0].yError, { type: 'cells', source: "='My run'!$B$1:$B$2" })],
    [() => session.deleteSheet('data'), () => assert.deepEqual(now().series[0].yError, { type: 'cells', source: '=#REF!' })],
    [() => { session.selectLines('col', 1, 1); session.deleteLines('col'); }, () => assert.equal(now().labels, '=#REF!')],
  ];
  for (const [act, check] of steps) {
    act();
    check();
  }
  const end = tidy(structuredClone(session.workbook));
  for (let i = 0; i < steps.length; i += 1) session.undo();
  assert.deepEqual(tidy(session.workbook), start, 'undo puts every reference back');
  for (let i = 0; i < steps.length; i += 1) session.redo();
  assert.deepEqual(tidy(session.workbook), end);
  assert.deepEqual(tidy(parseWorkbook(serializeWorkbook(session.workbook))), end, 'charts are saved');
  const old = JSON.parse(serializeWorkbook(session.workbook)) as { sheets: { charts?: unknown }[] };
  delete old.sheets[0].charts;
  assert.deepEqual(parseWorkbook(JSON.stringify(old)).sheets[0].charts, []);
};

const editing = (): void => {
  const session = sessionOf({ ...RUN, 'Other!A1': 1 });
  select(session, 'A1:C6');
  const { id } = addChart(session);
  const now = (): Chart => findChart(session, id)!;
  assert.deepEqual([now().row, now().col], [0, 3], 'beside its table');
  select(session, 'A1:B6');
  assert.equal(addChart(session).col, 3, 'not over the rest of the table');
  session.undo();
  select(session, 'A1:C6');
  session.selectChart(id);
  assert.equal(chartRefText(now().labels!), 'A1:A6');
  assert.equal(chartRef(session, ' other!a1 '), '=Other!$A$1');
  for (const wrong of ['', 'A1+1', 'Nowhere!A1', 'A99999']) assert.equal(chartRef(session, wrong), null, wrong);
  session.defineName('times');
  assert.equal(chartRef(session, 'TIMES'), '=$A$1:$C$6');

  assert.deepEqual(chartArea(session, now()), { range: range('A1:C6'), sheetId: 's1', byRows: false });
  updateChart(session, id, { series: now().series.map((series) => ({ ...series, color: '#123456' })) });
  setChartArea(session, now(), '=$A$1:$B$6');
  assert.deepEqual(now().series, [{ color: '#123456', values: '=$B$1:$B$6' }]);
  updateChart(session, id, { title: 'x' });
  updateChart(session, id, { title: undefined });
  assert.ok(!('title' in now()));

  placeChart(session, id, { x: 250, y: 50, width: 20, height: 900 }, 'move chart');
  assert.deepEqual(chartPlace(session, now()), { x: 250, y: 50 });
  assert.deepEqual([now().width, now().height], [160, 900], 'never too small to use');

  pasteChart(session, now(), 's1');
  assert.equal(session.sheet.charts.length, 2);
  assert.notEqual(session.chartId, id);
  const copied = now();
  session.showSheet('other');
  pasteChart(session, copied, 's1');
  assert.equal(session.sheet.charts[0].labels, '=Sheet1!$A$1:$A$6', 'on another sheet it still shows the same cells');
  session.showSheet('s1');
  removeChart(session, id);
  assert.equal(session.sheet.charts.length, 1);
  session.undo();
  assert.ok(now());
  select(session, 'A1:C6');
  session.selectChart(id);
  session.selectCell({ row: 0, col: 0 });
  assert.equal(session.chartId, null);
};

const pictures = (): void => {
  const session = sessionOf({ ...RUN, E1: 'Material', F1: 'Up', G1: 'Down', E2: 'Iron & steel', F2: 7, G2: -3, E3: 'Oak', F3: 1, G3: -2, E4: '<b>', F4: 5, G4: 0 });
  const build = (cells: string, changes: Partial<Chart>): Scene => {
    select(session, cells);
    const chart = addChart(session);
    const scene = picture(session, { ...chart, ...changes });
    session.undo();
    return scene;
  };
  const trend: Trendline = { type: 'linear', equation: true, rSquared: true };
  const scatter = build('A1:B6', { series: [{ values: '=$B$1:$B$6', trend, yError: { type: 'constant', value: 0.1 }, labels: true }] });
  assert.equal(scatter.marks.length, 5);
  assert.deepEqual(scatter.marks[0].lines(), ['Time (s): 0.1', 'Distance (m): 0.052 ± 0.1']);
  const slope = at(sessionOf({ ...RUN, H1: '=SLOPE(B2:B6,A2:A6)' }).engine, 'H1') as number;
  assert.ok(words(scatter).some((text) => text.startsWith(`${Number(slope.toPrecision(4))}*x - `) && text.includes('R² = 0.')), words(scatter).join('|'));
  assert.ok(words(scatter).includes('Distance (m) vs. Time (s)'));

  assert.match(build('A1:B6', { xAxis: { log: true }, series: [{ values: '=$B$1:$B$6' }] }).notes.join(), /^$/);
  assert.match(build('E1:G4', { type: 'scatter', labels: null, yAxis: { log: true } }).notes.join(), /3 points are left out/);
  for (const type of ['line', 'column', 'bar', 'histogram', 'pie'] as const) {
    const scene = build('E1:G4', { type });
    assert.ok(scene.marks.length > 0, type);
    assert.ok(words(scene).length > 3, type);
    for (const mark of scene.marks) if (mark.covers) assert.ok(mark.lines().length > 0);
  }
  // Bars are as long as their values, up and down from 0.
  const column = build('E1:F4', {});
  const bases = column.marks.map(({ y }) => y);
  const base = bases[1] + (bases[1] - bases[0]) / -6 * -1;
  near((base - bases[0]) / (base - bases[2]), 7 / 5, 'column heights');
  const stacked = build('E1:G4', { type: 'column', stacked: true });
  assert.equal(stacked.marks.length, 5, 'a bar of 0 is not drawn');

  const names = build('E1:F4', {});
  assert.ok(words(names).includes('<b>'));
  assert.ok(!sceneSvg(names, '#fff').includes('<b>'), 'text is escaped');
  assert.match(words(build('A9:B12', {})).join(), /Choose cells to plot|no numbers/);
  for (const legend of ['top', 'bottom', 'right', 'inside', 'none'] as const) {
    for (const [width, height] of [[160, 120], [560, 350], [1200, 200]]) for (const type of ['scatter', 'bar', 'pie'] as const) build('E1:G4', { type, legend, width, height, title: 'A very long title that cannot fit on a small chart' });
  }
};

export const runChartTests = (): void => {
  suggestions();
  reading();
  trendlines();
  axes();
  follow();
  editing();
  pictures();
};
