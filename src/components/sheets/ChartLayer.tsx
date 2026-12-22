import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { EllipsisVertical, TriangleAlert } from 'lucide-react';
import { chartPane, chartPlace, placeChart, removeChart } from '../../lib/sheets/chartActions';
import { readChart } from '../../lib/sheets/chartData';
import { buildScene, sceneSvg } from '../../lib/sheets/chartScene';
import type { Box, ChartTheme, Mark, Scene } from '../../lib/sheets/chartScene';
import { MIN_CHART_HEIGHT, MIN_CHART_WIDTH } from '../../lib/sheets/chartTypes';
import type { Chart } from '../../lib/sheets/chartTypes';
import type { Session } from '../../lib/sheets/session';
import { onThemeChange } from '../shared/themeColors';
import { DARK, LIGHT, measureChart } from './chartPicture';

export interface ChartHandlers {
  onEdit: () => void;
  /** Opens the chart's menu at a point in the window. */
  onMenu: (x: number, y: number, anchor?: Element) => void;
  /** The keyboard goes back to the cells. */
  onLeave: () => void;
}

const EDGES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
type Edge = (typeof EDGES)[number];
/** How far from a mark the pointer still asks about it. */
const REACH = 26;
const NUDGE = 10;

const themeNow = (): ChartTheme => (document.documentElement.getAttribute('data-theme') === 'dark' ? DARK : LIGHT);

const resized = (box: Box, edge: Edge | null, dx: number, dy: number): Box => {
  if (!edge) return { ...box, x: Math.max(0, box.x + dx), y: Math.max(0, box.y + dy) };
  const next = { ...box };
  if (edge.includes('e')) next.width = Math.max(MIN_CHART_WIDTH, box.width + dx);
  if (edge.includes('s')) next.height = Math.max(MIN_CHART_HEIGHT, box.height + dy);
  if (edge.includes('w')) {
    next.width = Math.max(MIN_CHART_WIDTH, box.width - Math.max(dx, -box.x));
    next.x = box.x + box.width - next.width;
  }
  if (edge.includes('n')) {
    next.height = Math.max(MIN_CHART_HEIGHT, box.height - Math.max(dy, -box.y));
    next.y = box.y + box.height - next.height;
  }
  return next;
};

const markAt = ({ marks }: Scene, x: number, y: number): Mark | null => {
  const covering = marks.find((mark) => mark.covers?.(x, y));
  if (covering) return covering;
  let best: Mark | null = null;
  let least = REACH;
  for (const mark of marks) {
    if (mark.covers) continue;
    const distance = Math.hypot(mark.x - x, mark.y - y);
    if (distance < least) {
      best = mark;
      least = distance;
    }
  }
  return best;
};

function ChartView({ session, chart, theme, onEdit, onMenu, onLeave }: ChartHandlers & { session: Session; chart: Chart; theme: ChartTheme }) {
  const [preview, setPreview] = useState<Box | null>(null);
  const [hover, setHover] = useState<Mark | null>(null);
  const drag = useRef<{ x: number; y: number; edge: Edge | null; moved: boolean } | null>(null);
  const { activeSheetId: sheetId, changes, engine } = session;
  const isSelected = session.chartId === chart.id;
  const place: Box = { ...chartPlace(session, chart), width: chart.width, height: chart.height };
  const box = preview ?? place;

  const data = useMemo(() => readChart(engine, sheetId, chart), [engine, sheetId, chart, changes]);
  const scene = useMemo(() => buildScene({ ...chart, width: box.width, height: box.height }, data, theme, measureChart), [chart, box.width, box.height, data, theme]);
  const svg = useMemo(() => sceneSvg(scene, theme.surface), [scene, theme]);

  const { zoom } = session.view;
  const look = (event: { clientX: number; clientY: number; currentTarget: Element }): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    setHover(markAt(scene, (event.clientX - rect.left) / zoom, (event.clientY - rect.top) / zoom));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    event.stopPropagation();
    if (event.button !== 0 || (event.target as Element).closest('button')) return;
    // On a touch screen a first tap selects, and only then does a drag move the chart and not the sheet.
    if (event.pointerType === 'touch' && !isSelected) return;
    if (!session.commitEdit()) return;
    session.selectChart(chart.id);
    const edge = ((event.target as HTMLElement).dataset.edge ?? null) as Edge | null;
    drag.current = { x: event.clientX, y: event.clientY, edge, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    event.stopPropagation();
    const held = drag.current;
    if (!held) {
      if (event.pointerType !== 'touch') look(event);
      return;
    }
    const dx = (event.clientX - held.x) / zoom;
    const dy = (event.clientY - held.y) / zoom;
    held.moved ||= Math.hypot(dx, dy) > 3;
    if (!held.moved) return;
    setHover(null);
    setPreview(resized(place, held.edge, dx, dy));
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>, finished: boolean): void => {
    event.stopPropagation();
    const held = drag.current;
    drag.current = null;
    setPreview(null);
    if (finished && held?.moved && preview) placeChart(session, chart.id, preview, held.edge ? 'resize chart' : 'move chart');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return;
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (step) placeChart(session, chart.id, { ...place, x: place.x + step[0] * NUDGE, y: place.y + step[1] * NUDGE }, 'move chart');
    else if (event.key === 'Delete' || event.key === 'Backspace') {
      removeChart(session, chart.id);
      onLeave();
    } else if (event.key === 'Enter') onEdit();
    else if (event.key === 'Escape') {
      session.selectChart(null);
      onLeave();
    } else return;
    event.preventDefault();
  };

  const openMenu = (x: number, y: number, anchor?: Element): void => {
    if (!session.commitEdit()) return;
    session.selectChart(chart.id);
    onMenu(x, y, anchor);
  };

  const isLeft = hover !== null && hover.x > box.width / 2;
  return (
    <div
      className={`ns-chart${isSelected ? ' ns-chart-selected' : ''}`}
      style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
      data-chart={chart.id}
      role="group"
      aria-label={`Chart. ${scene.summary}`}
      tabIndex={0}
      onFocus={(event) => {
        if (event.target === event.currentTarget && session.commitEdit()) session.selectChart(chart.id);
      }}
      onMouseDown={(event) => event.stopPropagation()}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => endDrag(event, true)}
      onPointerCancel={(event) => endDrag(event, false)}
      onPointerLeave={() => setHover(null)}
      onClick={(event) => {
        event.stopPropagation();
        if (!(event.target as Element).closest('button')) look(event);
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onEdit();
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        // The menu key gives no place, so the menu opens on the chart itself.
        const rect = event.currentTarget.getBoundingClientRect();
        openMenu(event.clientX || rect.left + 20, event.clientY || rect.top + 20);
      }}
      onKeyDown={onKeyDown}
    >
      {/* Built by sceneSvg, which escapes every text from the cells. */}
      <div className="ns-chart-picture" dangerouslySetInnerHTML={{ __html: svg }} />
      {hover ? (
        <>
          <i className="ns-chart-mark" style={{ left: hover.x, top: hover.y, borderColor: hover.color }} />
          <div role="tooltip" className="ns-chart-tip" style={{ top: Math.max(4, Math.min(box.height - 60, hover.y - 14)), ...(isLeft ? { right: box.width - hover.x + 12 } : { left: hover.x + 12 }) }}>
            {hover.lines().map((line, i) => <p key={i}>{line}</p>)}
          </div>
        </>
      ) : null}
      <div className="ns-chart-buttons">
        {scene.notes.length ? <button type="button" className="ns-icon" aria-label="Something was left out of this chart" title={scene.notes.join('\n')} onClick={() => { session.selectChart(chart.id); onEdit(); }}><TriangleAlert aria-hidden="true" size={16} /></button> : null}
        <button
          type="button" className="ns-icon" aria-label="Chart menu" aria-haspopup="menu"
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            openMenu(rect.left, rect.bottom + 2, event.currentTarget);
          }}
        >
          <EllipsisVertical aria-hidden="true" size={16} />
        </button>
      </div>
      {isSelected ? EDGES.map((edge) => <i key={edge} className={`ns-chart-edge ns-chart-edge-${edge}`} data-edge={edge} />) : null}
    </div>
  );
}

/**
 * The charts of the active sheet, over its cells. Each pane is a window that
 * stays put while the sheet scrolls, so that charts pass under the headers and
 * the frozen lines. `Grid` places the panes each time it draws.
 */
export default function ChartLayer({ session, ...handlers }: ChartHandlers & { session: Session }) {
  const [theme, setTheme] = useState(themeNow);
  useEffect(() => onThemeChange(() => setTheme(themeNow())), []);
  const { charts, id } = session.sheet;
  if (!charts.length) return null;
  const places = charts.map((chart) => ({ chart, pane: chartPane(session, chart) }));
  return (['under', 'over', 'stays'] as const).flatMap((row) => (['under', 'over', 'stays'] as const).map((col) => {
    const inside = places.filter(({ pane }) => pane.row === row && pane.col === col).map(({ chart }) => chart);
    return inside.length ? (
      <div key={`${id} ${row} ${col}`} className="ns-chart-pane" data-row={row} data-col={col}>
        <div className="ns-chart-window"><div className="ns-chart-sheet">{inside.map((chart) => <ChartView key={chart.id} session={session} chart={chart} theme={theme} {...handlers} />)}</div></div>
      </div>
    ) : null;
  }));
}
