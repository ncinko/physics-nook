/** Everything that can be set on a chart: which cells it shows in Setup, and how it looks in Customise. */
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { rangeName } from '../../lib/sheets/address';
import { chartArea, chartRef, chartRefText, findChart, setChartArea, updateChart, withChanges } from '../../lib/sheets/chartActions';
import { readChart } from '../../lib/sheets/chartData';
import type { ChartData } from '../../lib/sheets/chartData';
import { CHART_TYPES, SHAPES, autoTitles, buildScene, seriesShape } from '../../lib/sheets/chartScene';
import type { Chart, ChartAxis, ChartSeries, ErrorBars, LegendPlace, PointShape, TrendType } from '../../lib/sheets/chartTypes';
import { lastRange } from '../../lib/sheets/selection';
import type { Session } from '../../lib/sheets/session';
import { TREND_TYPES, trendDegree } from '../../lib/sheets/trendline';
import type { App } from './actions';
import { LIGHT, measureChart } from './chartPicture';
import { ColorField, NumberField, TextField } from './fields';

interface PartProps {
  session: Session;
  chart: Chart;
  data: ChartData;
  change: (changes: Partial<Chart>) => void;
}

const LEGENDS: { id: LegendPlace; label: string }[] = [
  { id: 'top', label: 'Top' }, { id: 'bottom', label: 'Bottom' }, { id: 'right', label: 'Right' }, { id: 'inside', label: 'Inside' }, { id: 'none', label: 'None' },
];
const NO_RANGE = 'Type cells such as A1:A10';

/** A reference, typed or taken from the selected cells. */
function CellsField({ session, label, value, optional = false, onSave }: { session: Session; label: string; value: string | null; optional?: boolean; onSave: (formula: string | null) => void }) {
  return (
    <div className="ns-range-field">
      <TextField
        label={label} value={value ? chartRefText(value) : ''} placeholder={optional ? 'None' : NO_RANGE}
        onSave={(text) => {
          if (optional && !text.trim()) {
            onSave(null);
            return true;
          }
          const formula = chartRef(session, text);
          if (formula) onSave(formula);
          return formula !== null;
        }}
      />
      <button type="button" className="ns-button" title="Use the selected cells" aria-label={`${label}: use the selected cells`} onClick={() => onSave(chartRef(session, rangeName(lastRange(session.selection))))}>Use selection</button>
    </div>
  );
}

function Setup({ session, chart, data, change }: PartProps) {
  const area = chartArea(session, chart);
  const areaSheet = area && area.sheetId !== session.activeSheetId ? session.workbook.sheets.find(({ id }) => id === area.sheetId)?.name : undefined;
  const areaFormula = area && chartRef(session, `${areaSheet === undefined ? '' : `'${areaSheet.replace(/'/g, "''")}'!`}${rangeName(area.range)}`);
  const setSeries = (index: number, changes: Partial<ChartSeries>): void =>
    change({ series: chart.series.map((series, i) => (i === index ? withChanges(series, changes) : series)) });
  const isScatter = chart.type === 'scatter';
  return (
    <>
      <label>
        Chart type
        <select className="ns-field" value={chart.type} onChange={(event) => change({ type: event.target.value as Chart['type'] })}>
          {CHART_TYPES.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      {(chart.type === 'column' || chart.type === 'bar') && chart.series.length > 1 ? (
        <label><input type="checkbox" checked={chart.stacked === true} onChange={(event) => change({ stacked: event.target.checked || undefined })} /> Stack the series</label>
      ) : null}
      <CellsField session={session} label="Data range" value={areaFormula} onSave={(formula) => formula && setChartArea(session, chart, formula)} />
      {area && area.range.r2 > area.range.r1 && area.range.c2 > area.range.c1 && areaFormula ? (
        <button type="button" className="ns-text-button" onClick={() => setChartArea(session, chart, areaFormula, !area.byRows)}>Switch rows and columns</button>
      ) : null}
      <label><input type="checkbox" checked={chart.headings} onChange={(event) => change({ headings: event.target.checked })} /> The first cell of each range is a heading</label>
      {chart.type === 'histogram' ? null : (
        <fieldset>
          <legend>{isScatter ? 'X axis' : chart.type === 'pie' ? 'Labels' : chart.type === 'bar' ? 'Vertical axis' : 'Horizontal axis'}</legend>
          <CellsField session={session} label={isScatter ? 'X values' : 'Labels'} optional value={chart.labels} onSave={(labels) => change({ labels })} />
          {isScatter && chart.labels === null ? <p className="ns-hint">With no x values, the points are spaced 1, 2, 3 and so on.</p> : null}
          {chart.type === 'line' ? <label><input type="checkbox" checked={chart.textLabels === true} onChange={(event) => change({ textLabels: event.target.checked || undefined })} /> Treat labels as text</label> : null}
          {chart.type === 'line' && data.isNumeric === false && !chart.textLabels && chart.labels ? <p className="ns-hint">These labels are not all numbers, so they are spaced evenly.</p> : null}
        </fieldset>
      )}
      <fieldset>
        <legend>{chart.type === 'pie' ? 'Values' : 'Series'}</legend>
        {chart.series.map((series, i) => (
          <div key={i} className="ns-series">
            <CellsField session={session} label={data.series[i]?.name ?? `Series ${i + 1}`} value={series.values} onSave={(values) => values && setSeries(i, { values })} />
            <button type="button" className="ns-icon" aria-label={`Remove ${data.series[i]?.name ?? 'series'}`} title="Remove" onClick={() => change({ series: chart.series.filter((_, other) => other !== i) })}><Trash2 aria-hidden="true" size={15} /></button>
          </div>
        ))}
        <button
          type="button" className="ns-button" title="Select its cells first"
          onClick={() => {
            const values = chartRef(session, rangeName(lastRange(session.selection)));
            if (values) change({ series: [...chart.series, { values }] });
          }}
        >
          <Plus aria-hidden="true" size={16} /> Add the selected cells
        </button>
      </fieldset>
      {chart.type === 'histogram' ? <NumberField label="Bucket size" value={chart.bucket} onSave={(bucket) => (bucket !== undefined && bucket <= 0 ? false : change({ bucket }))} /> : null}
    </>
  );
}

function ErrorFields({ session, label, value, onChange }: { session: Session; label: string; value: ErrorBars | undefined; onChange: (value: ErrorBars | undefined) => void }) {
  const change = (type: string): void => {
    if (type === 'none') onChange(undefined);
    else if (type === 'cells') onChange({ type, source: chartRef(session, rangeName(lastRange(session.selection)))! });
    else onChange({ type: type as 'constant', value: value && 'value' in value ? value.value : type === 'percent' ? 5 : 0.1 });
  };
  return (
    <div className="ns-condition">
      <label>
        {label}
        <select className="ns-field" value={value?.type ?? 'none'} onChange={(event) => change(event.target.value)}>
          <option value="none">None</option>
          <option value="constant">The same for every point</option>
          <option value="percent">Percent of the value</option>
          <option value="cells">From cells</option>
        </select>
      </label>
      {value?.type === 'cells' ? <CellsField session={session} label="Uncertainties" value={value.source} onSave={(source) => source && onChange({ type: 'cells', source })} /> : null}
      {value && value.type !== 'cells' ? (
        <NumberField label={value.type === 'percent' ? 'Percent (±)' : 'Uncertainty (±)'} value={value.value} placeholder="0" onSave={(number) => ((number ?? 0) < 0 ? false : onChange({ ...value, value: number ?? 0 }))} />
      ) : null}
    </div>
  );
}

function SeriesLooks({ session, chart, data, change }: PartProps) {
  const [picked, setPicked] = useState(0);
  const index = Math.min(picked, chart.series.length - 1);
  if (index < 0) return <p className="ns-hint">Add a series in Setup first.</p>;
  const series = chart.series[index];
  const set = (changes: Partial<ChartSeries>): void => change({ series: chart.series.map((other, i) => (i === index ? withChanges(other, changes) : other)) });
  const { type } = chart;
  const hasPoints = type === 'scatter' || type === 'line';
  const { trend } = series;
  return (
    <>
      {chart.series.length > 1 ? (
        <label>
          Apply to
          <select className="ns-field" value={index} onChange={(event) => setPicked(Number(event.target.value))}>
            {data.series.map(({ name }, i) => <option key={i} value={i}>{name}</option>)}
          </select>
        </label>
      ) : null}
      <TextField key={index} label="Name" value={data.series[index].name} onSave={(name) => set({ name: name.trim() || undefined })} onReset={series.name ? () => set({ name: undefined }) : undefined} />
      <ColorField label="Colour" value={series.color ?? LIGHT.series[index % LIGHT.series.length]} none="Automatic" onChange={(color) => set({ color: color ?? undefined })} />
      {hasPoints ? (
        <div className="ns-pair">
          <label>
            Point shape
            <select className="ns-field" value={seriesShape(series, index)} onChange={(event) => set({ shape: event.target.value as PointShape })}>
              {SHAPES.map((shape) => <option key={shape} value={shape}>{shape[0].toUpperCase() + shape.slice(1)}</option>)}
            </select>
          </label>
          <label>
            Point size
            <select className="ns-field" value={series.pointSize ?? (type === 'scatter' ? 8 : 0)} onChange={(event) => set({ pointSize: Number(event.target.value) })}>
              {[0, 4, 6, 8, 10, 14].map((size) => <option key={size} value={size}>{size ? `${size} px` : 'None'}</option>)}
            </select>
          </label>
        </div>
      ) : null}
      {hasPoints ? <label><input type="checkbox" checked={series.joined ?? type === 'line'} onChange={(event) => set({ joined: event.target.checked === (type === 'line') ? undefined : event.target.checked })} /> Join the points with a line</label> : null}
      <label><input type="checkbox" checked={series.labels === true} onChange={(event) => set({ labels: event.target.checked || undefined })} /> Show the values</label>
      {type === 'histogram' || chart.stacked ? null : (
        <>
          <ErrorFields key={`y${index}`} session={session} label={type === 'scatter' ? 'Error bars, y' : 'Error bars'} value={series.yError} onChange={(yError) => set({ yError })} />
          {type === 'scatter' ? <ErrorFields key={`x${index}`} session={session} label="Error bars, x" value={series.xError} onChange={(xError) => set({ xError })} /> : null}
        </>
      )}
      {hasPoints || type === 'column' ? (
        <fieldset>
          <label><input type="checkbox" checked={trend !== undefined} onChange={(event) => set({ trend: event.target.checked ? { type: 'linear', equation: true, rSquared: true } : undefined })} /> Trendline</label>
          {trend ? (
            <div className="ns-condition">
              <div className="ns-pair">
                <label>
                  Type
                  <select className="ns-field" value={trend.type} onChange={(event) => set({ trend: { ...trend, type: event.target.value as TrendType } })}>
                    {TREND_TYPES.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                  </select>
                </label>
                {trend.type === 'polynomial' ? (
                  <label>
                    Degree
                    <select className="ns-field" value={trendDegree(trend)} onChange={(event) => set({ trend: { ...trend, degree: Number(event.target.value) } })}>
                      {[2, 3, 4, 5, 6].map((degree) => <option key={degree}>{degree}</option>)}
                    </select>
                  </label>
                ) : null}
              </div>
              <label><input type="checkbox" checked={trend.equation} onChange={(event) => set({ trend: { ...trend, equation: event.target.checked } })} /> Show the equation</label>
              <label><input type="checkbox" checked={trend.rSquared} onChange={(event) => set({ trend: { ...trend, rSquared: event.target.checked } })} /> Show R²</label>
              {trend.type === 'linear' ? <p className="ns-hint">=LINEST gives the same slope and intercept with their uncertainties.</p> : null}
            </div>
          ) : null}
        </fieldset>
      ) : null}
    </>
  );
}

function AxisLooks({ axis, isNumeric, canLog, onChange }: { axis: ChartAxis; isNumeric: boolean; canLog: boolean; onChange: (axis: ChartAxis) => void }) {
  const set = (changes: Partial<ChartAxis>): void => onChange(withChanges(axis, changes));
  if (!isNumeric) return <p className="ns-hint">This axis shows names, so it has no scale to set.</p>;
  return (
    <>
      <div className="ns-pair">
        <NumberField label="Lowest" value={axis.min} onSave={(min) => (min !== undefined && axis.max !== undefined && min >= axis.max ? false : set({ min }))} />
        <NumberField label="Highest" value={axis.max} onSave={(max) => (max !== undefined && axis.min !== undefined && max <= axis.min ? false : set({ max }))} />
      </div>
      {canLog ? <label><input type="checkbox" checked={axis.log === true} onChange={(event) => set({ log: event.target.checked || undefined })} /> Log scale</label> : null}
      <label><input type="checkbox" checked={!axis.hideGrid} onChange={(event) => set({ hideGrid: event.target.checked ? undefined : true })} /> Grid lines</label>
    </>
  );
}

function Section({ title, isOpen, children }: { title: string; isOpen?: boolean; children: ReactNode }) {
  return (
    <details className="ns-section" open={isOpen}>
      <summary>{title}</summary>
      <div>{children}</div>
    </details>
  );
}

function Customise(props: PartProps) {
  const { chart, data, change } = props;
  const auto = autoTitles(chart, data);
  const { type, xAxis, yAxis } = chart;
  const isPie = type === 'pie';
  const isBar = type === 'bar';
  const hasBars = type === 'column' || isBar || type === 'histogram';
  const x = <AxisLooks axis={xAxis} isNumeric={data.isNumeric && !hasBars} canLog onChange={(axis) => change({ xAxis: axis })} />;
  const y = <AxisLooks axis={yAxis} isNumeric canLog={!hasBars} onChange={(axis) => change({ yAxis: axis })} />;
  const xTitle = <TextField label={isBar ? 'Vertical axis title' : 'Horizontal axis title'} value={xAxis.title ?? auto.x} placeholder="Quantity (unit)" onSave={(title) => change({ xAxis: { ...xAxis, title: title.trim() } })} onReset={xAxis.title === undefined ? undefined : () => change({ xAxis: withChanges(xAxis, { title: undefined }) })} />;
  const yTitle = <TextField label={isBar ? 'Horizontal axis title' : 'Vertical axis title'} value={yAxis.title ?? auto.y} placeholder="Quantity (unit)" onSave={(title) => change({ yAxis: { ...yAxis, title: title.trim() } })} onReset={yAxis.title === undefined ? undefined : () => change({ yAxis: withChanges(yAxis, { title: undefined }) })} />;
  return (
    <>
      <Section title={isPie ? 'Titles' : 'Chart and axis titles'} isOpen>
        <TextField label="Chart title" value={chart.title ?? auto.title} onSave={(title) => change({ title: title.trim() })} onReset={chart.title === undefined ? undefined : () => change({ title: undefined })} />
        <TextField label="Subtitle" value={chart.subtitle ?? ''} onSave={(subtitle) => change({ subtitle: subtitle.trim() || undefined })} />
        {isPie ? null : isBar ? <>{yTitle}{xTitle}</> : <>{xTitle}{yTitle}</>}
      </Section>
      {isPie ? <Section title="Pie chart"><label><input type="checkbox" checked={chart.hole === true} onChange={(event) => change({ hole: event.target.checked || undefined })} /> Leave a hole in the middle</label></Section> : (
        <>
          <Section title="Series: points, error bars, trendline"><SeriesLooks {...props} /></Section>
          <Section title="Horizontal axis">{isBar ? y : x}</Section>
          <Section title="Vertical axis">{isBar ? x : y}</Section>
        </>
      )}
      <Section title="Legend">
        <label>
          Position
          <select className="ns-field" value={chart.legend ?? 'auto'} onChange={(event) => change({ legend: event.target.value === 'auto' ? undefined : event.target.value as LegendPlace })}>
            <option value="auto">Automatic</option>
            {LEGENDS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
      </Section>
    </>
  );
}

export default function ChartPanel({ app }: { app: App }) {
  const { session } = app;
  // Clicking a cell lets go of the chart, but the panel stays with it.
  const [id, setId] = useState(session.chartId);
  if (session.chartId && session.chartId !== id) setId(session.chartId);
  const [tab, setTab] = useState<'setup' | 'customise'>('setup');
  const chart = findChart(session, id);
  if (!chart) return <p className="ns-hint">Choose a chart in the sheet, or add one from the Insert menu.</p>;
  const data = readChart(session.engine, session.activeSheetId, chart);
  const { notes } = buildScene(chart, data, LIGHT, measureChart);
  const Part = tab === 'setup' ? Setup : Customise;
  return (
    <>
      <div className="ns-switch" role="group" aria-label="Chart settings">
        <button type="button" aria-pressed={tab === 'setup'} onClick={() => setTab('setup')}>Setup</button>
        <button type="button" aria-pressed={tab === 'customise'} onClick={() => setTab('customise')}>Customise</button>
      </div>
      {notes.length ? <ul className="ns-notes">{notes.map((note) => <li key={note}>{note}</li>)}</ul> : null}
      <Part key={chart.id} session={session} chart={chart} data={data} change={(changes) => void updateChart(session, chart.id, changes)} />
    </>
  );
}
