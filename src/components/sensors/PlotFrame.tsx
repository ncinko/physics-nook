import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ImageDown, SlidersHorizontal, X } from 'lucide-react';
import { AnalysisPlot, type PlotPin, type PlotSeries } from '../kinematics/videoAnalysis/AnalysisPlot';
import AxisPopover from './AxisPopover';
import Popover from './Popover';
import { ToolButton } from './toolbar';
import type { AxisRange } from '../../lib/sensors/axis';
import type { PlotMarks } from '../../lib/sensors/plots';
import type { SensorChannel } from '../../lib/sensors/types';

type Menu = 'x' | 'y' | 'data' | 'options';

/** The buttons that open each panel, by accessible name; the first three are drawn in the graph. */
const PARTS: Record<Menu, string> = {
  x: 'Set horizontal axis range',
  y: 'Set vertical axis range',
  data: 'Choose what is plotted',
  options: 'Graph options',
};

interface PlotFrameProps {
  number: number;
  height: number;
  channels: SensorChannel[];
  shown: string[];
  onToggle: (id: string) => void;
  series: PlotSeries[];
  yLabel: string;
  xRange: AxisRange | null;
  /** The bounds in view, for the range panels to start from. */
  viewX: AxisRange;
  viewY: AxisRange;
  xManual: boolean;
  onXRange: (range: AxisRange | null) => void;
  yRange: AxisRange | null;
  onYRange: (range: AxisRange | null) => void;
  pins: PlotPin[];
  onPins?: (pins: PlotPin[]) => void;
  formatHover: (pin: PlotPin) => string;
  analyzing: boolean;
  /** Why analysis is not available, or null when it is. */
  analyzeBlocked: string | null;
  onAnalyze: () => void;
  fitRange: AxisRange | null;
  onFitRange: (range: AxisRange) => void;
  fitCurve: { x: number; y: number }[] | null;
  onSaveImage: (svg: SVGSVGElement) => void;
  onRemove?: () => void;
  emptyMessage: string;
  marks: PlotMarks;
  onMarks: (marks: PlotMarks) => void;
  /** The analysis of this graph, shown inside its frame. */
  children?: ReactNode;
}

/** One graph with everything that acts on it: what it shows, its axes, its analysis. */
export default function PlotFrame(props: PlotFrameProps) {
  const { number, channels, shown, series, yLabel, analyzing, pins, xManual, yRange } = props;
  const frameRef = useRef<HTMLElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [size, setSize] = useState({ width: 720, height: 400 });
  const [menu, setMenu] = useState<Menu | null>(null);

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return undefined;
    const measure = () => {
      if (box.clientWidth > 0 && box.clientHeight > 0) {
        setSize({ width: box.clientWidth, height: box.clientHeight });
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  // Drawn at the size it is shown, so text stays one size however the graph is
  // stretched, growing a little on a projector-sized screen.
  const zoom = Math.min(1.35, Math.max(1, size.width / 1000));
  const part = (which: Menu) => () => frameRef.current?.querySelector(`[aria-label="${PARTS[which]}"]`) ?? null;
  const toggle = (which: Menu) => setMenu((current) => (current === which ? null : which));
  const close = () => setMenu(null);

  const onPlot = channels.filter((entry) => shown.includes(entry.id));
  const shows = (quantity: string) => onPlot.some((entry) => entry.quantity === quantity);
  const title =
    onPlot.length === 1 ? onPlot[0].name : [...new Set(onPlot.map((entry) => entry.quantity))].join(', ');

  return (
    <section
      ref={frameRef}
      aria-label={`Plot ${number}`}
      data-lab-part={['Position', 'Velocity'].filter(shows).map((name) => `plot-${name.toLowerCase()}`).join(' ') || undefined}
      style={{ '--plot-height': `${props.height}px`, '--plot-share': props.height } as CSSProperties}
      className={`sensor-lab-frame flex flex-col rounded-[var(--radius-control)] border bg-[var(--surface-plot)] ${
        analyzing ? 'border-[var(--accent-blue)] ring-1 ring-[var(--accent-blue)]' : 'border-[var(--grid-line)]'
      }`}
    >
      <header className="flex shrink-0 items-center justify-between gap-2 py-1 pl-3 pr-1">
        <span className="min-w-0 truncate text-sm font-semibold">{title || 'Nothing plotted'}</span>
        <span className="flex shrink-0 items-center">
          {pins.length > 0 && !analyzing ? (
            <ToolButton onClick={() => props.onPins?.([])}>Clear pins</ToolButton>
          ) : null}
          {xManual || yRange ? (
            <ToolButton
              onClick={() => {
                props.onXRange(null);
                props.onYRange(null);
              }}
            >
              Autoscale
            </ToolButton>
          ) : null}
          <ToolButton
            aria-pressed={analyzing}
            data-lab-part={shows('Velocity') ? 'analyze-velocity' : undefined}
            disabled={props.analyzeBlocked !== null}
            title={props.analyzeBlocked ?? 'Statistics and curve fits for this graph'}
            onClick={props.onAnalyze}
          >
            {analyzing ? 'Analyzing' : 'Analyze'}
          </ToolButton>
          <ToolButton
            aria-label={PARTS.options}
            title={PARTS.options}
            aria-haspopup="dialog"
            aria-expanded={menu === 'options'}
            onClick={() => toggle('options')}
          >
            <SlidersHorizontal aria-hidden="true" className="h-4 w-4" />
          </ToolButton>
          <ToolButton
            aria-label="Save plot image"
            title="Save plot image"
            disabled={series.every((entry) => entry.points.length === 0)}
            onClick={() => svgRef.current && props.onSaveImage(svgRef.current)}
          >
            <ImageDown aria-hidden="true" className="h-4 w-4" />
          </ToolButton>
          {props.onRemove ? (
            <ToolButton aria-label={`Remove plot ${number}`} title="Remove plot" onClick={props.onRemove}>
              <X aria-hidden="true" className="h-4 w-4" />
            </ToolButton>
          ) : null}
        </span>
      </header>
      <div ref={boxRef} className="sensor-lab-plotbox overflow-hidden">
        <AnalysisPlot
          series={series}
          xLabel="Time (s)"
          yLabel={yLabel}
          fitCurve={props.fitCurve}
          fitColor="var(--text-primary)"
          fitRange={props.fitRange}
          onFitRangeChange={(min, max) => props.onFitRange({ min, max })}
          residuals={null}
          summary={`Graph of ${yLabel} against time`}
          exportRef={svgRef}
          emptyMessage={shown.length === 0 ? 'Click the vertical axis title to choose what to plot.' : props.emptyMessage}
          xRange={props.xRange}
          yRange={yRange}
          hover={!analyzing}
          formatHover={props.formatHover}
          pins={analyzing ? [] : pins}
          onPinsChange={analyzing ? undefined : props.onPins}
          onAxisClick={toggle}
          onYLabelClick={() => toggle('data')}
          marks={props.marks}
          viewWidth={size.width / zoom}
          plotHeight={size.height / zoom}
        />
      </div>
      {props.children}
      {menu === 'options' ? (
        <Popover label="Graph options" anchor={part('options')} onClose={close} className="!gap-2">
          {(['points', 'lines'] as const).map((mark) => {
            const other = mark === 'points' ? 'lines' : 'points';
            return (
              <label key={mark} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={props.marks[mark]}
                  // Turning off the only one left swaps to the other, so data never vanishes.
                  onChange={(event) => {
                    const on = event.target.checked;
                    props.onMarks({ ...props.marks, [mark]: on, [other]: on ? props.marks[other] : true });
                  }}
                />
                {mark === 'points' ? 'Points' : 'Lines'}
              </label>
            );
          })}
        </Popover>
      ) : null}
      {menu === 'x' ? (
        <AxisPopover
          label="Time"
          unit="s"
          range={props.viewX}
          manual={xManual}
          onChange={props.onXRange}
          anchor={part('x')}
          side="above"
          onClose={close}
        />
      ) : null}
      {menu === 'y' ? (
        <AxisPopover
          label="Vertical"
          unit={yLabel}
          range={props.viewY}
          manual={yRange !== null}
          onChange={props.onYRange}
          anchor={part('y')}
          side="right"
          onClose={close}
        />
      ) : null}
      {menu === 'data' ? (
        <Popover label="What to plot" anchor={part('data')} side="right" onClose={close} className="!gap-2">
          {channels.map((entry) => (
            <label key={entry.id} className="flex items-center gap-2">
              <input type="checkbox" checked={shown.includes(entry.id)} onChange={() => props.onToggle(entry.id)} />
              {entry.name} ({entry.unit})
            </label>
          ))}
          {channels.length === 0 ? <p className="type-supporting m-0">Connect a sensor first.</p> : null}
        </Popover>
      ) : null}
    </section>
  );
}
