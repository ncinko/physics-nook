import React, { useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button, ControlBar, Select, Slider, Toggle } from '../shared/InlineControls';
import { Readout } from '../shared/Readout';
import { getCssColor } from '../shared/themeColors';
import { usePlotWidth } from '../shared/usePlotWidth';

const REST = 'var(--text-primary)';
const MOVING = 'var(--accent-red)';
const LIGHT = 'var(--accent-green)';
const EVENT = 'var(--accent-blue)';
const DEFAULT_BOUNDS = 11;
const EVENT_STEP = 0.5;

const SCENARIOS = [
  {
    value: 'simultaneity',
    label: 'Relativity of simultaneity',
    description:
      'A and B happen at the same time in the rest frame (ct = 4). Their ct′ values differ, so for the moving observer they are not simultaneous.',
    beta: 0.5,
    events: [
      { name: 'A', x: -5, ct: 4 },
      { name: 'B', x: 5, ct: 4 },
    ],
  },
  {
    value: 'time_dilation',
    label: 'Time dilation',
    description:
      'A clock rides at the origin of the moving frame (x′ = 0) and ticks at ct′ = 0, 4 and 8. In the rest frame those ticks come at ct = 0, 5 and 10.',
    beta: 0.6,
    events: [
      { name: 'Tick 0', x: 0, ct: 0 },
      { name: 'Tick 1', x: 3, ct: 5 },
      { name: 'Tick 2', x: 6, ct: 10 },
    ],
  },
  {
    value: 'length_contraction',
    label: 'Length contraction',
    description:
      'A rod of length 10 is at rest. To measure it, the moving observer marks both ends at the same time in their own frame (ct′ = 0), and gets a length of 8.',
    beta: 0.6,
    events: [
      { name: 'Left end', x: -5, ct: -3 },
      { name: 'Right end', x: 5, ct: 3 },
    ],
  },
  {
    value: 'train_tunnel',
    label: 'Train and tunnel paradox',
    description:
      'Train (red) and tunnel (gray) are each 8 long at rest. In the tunnel’s frame the back enters before the front exits, so the train fits inside. In the train’s frame the front exits first, so it never fits.',
    beta: 0.8,
    events: [
      { name: 'Back enters', x: -4, ct: -2 },
      { name: 'Front exits', x: 4, ct: 2 },
    ],
  },
];

const round = (value) => Math.round(value * 10) / 10;
const number = (value) => {
  const text = value.toFixed(1);
  return text === '-0.0' ? '0.0' : text.replace('-', '−');
};

/** What the sign of the interval says about this event and the origin. */
const describeInterval = ({ x, ct }) => {
  const interval = ct ** 2 - x ** 2;
  if (Math.hypot(x, ct) < 0.05) return 'This event is the origin, which both frames share.';
  if (Math.abs(interval) < 0.05) return 'Only light could connect it with the origin.';
  return interval > 0
    ? 'It is timelike: something slower than light could connect it with the origin.'
    : 'It is spacelike: nothing could travel fast enough to connect it with the origin.';
};

/** `initialEvents` is a list of { name, x, ct }; the first one starts selected. */
export default function SpacetimeDiagram({ initialBeta = 0.5, initialEvents = [] }) {
  const [beta, setBeta] = useState(initialBeta);
  const [show, setShow] = useState({ restGrid: true, movingGrid: true, wholeGrid: false, ticks: true, light: true });
  const [events, setEvents] = useState(() => initialEvents.map((event, index) => ({ ...event, id: index + 1 })));
  const [selectedId, setSelectedId] = useState(initialEvents.length > 0 ? 1 : null);
  const [scenario, setScenario] = useState('custom');
  const [bounds, setBounds] = useState(DEFAULT_BOUNDS);
  const [plotRef, size] = usePlotWidth(280, 680);
  const svgRef = useRef(null);
  const nextIdRef = useRef(initialEvents.length + 1);
  const dragRef = useRef(null);

  const gamma = 1 / Math.sqrt(1 - beta * beta);
  const unit = size / (2 * bounds);
  const reach = 3 * bounds;
  const selected = events.find(({ id }) => id === selectedId);
  const activeScenario = SCENARIOS.find(({ value }) => value === scenario);

  // Pixel position of a point given in either frame's coordinates.
  const at = (x, ct) => [size / 2 + x * unit, size / 2 - ct * unit];
  const atMoving = (xp, ctp) => at(gamma * (xp + beta * ctp), gamma * (ctp + beta * xp));
  const toMoving = ({ x, ct }) => ({ xp: gamma * (x - beta * ct), ctp: gamma * (ct - beta * x) });
  const line = ([x1, y1], [x2, y2]) => `M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`;
  const polygon = (points) => points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

  const whole = Array.from({ length: 2 * Math.ceil(bounds) + 1 }, (_, index) => index - Math.ceil(bounds)).filter((k) => k !== 0);
  const movingMarks = Array.from({ length: 2 * reach + 1 }, (_, index) => index - reach).filter(
    (k) => k !== 0 && (show.wholeGrid || k > 0),
  );
  const movingFrom = show.wholeGrid ? -reach : 0;
  const tick = 5 / unit;

  const loadScenario = (value) => {
    setScenario(value);
    const next = SCENARIOS.find((entry) => entry.value === value);
    if (!next) return;
    setBeta(next.beta);
    setBounds(DEFAULT_BOUNDS);
    setEvents(next.events.map((event) => ({ ...event, id: nextIdRef.current++ })));
    setSelectedId(null);
  };

  const addEvent = (x, ct) => {
    const id = nextIdRef.current++;
    setScenario('custom');
    setEvents((current) => {
      let index = 1;
      while (current.some(({ name }) => name === `E${index}`)) index += 1;
      return [...current, { id, name: `E${index}`, x: round(x), ct: round(ct) }];
    });
    setSelectedId(id);
  };

  const moveEvent = (id, x, ct) => {
    const keep = (value) => round(Math.max(-bounds, Math.min(bounds, value)));
    setScenario('custom');
    setEvents((current) => current.map((event) => (event.id === id ? { ...event, x: keep(x), ct: keep(ct) } : event)));
  };

  const removeEvent = (id) => {
    setScenario('custom');
    setEvents((current) => current.filter((event) => event.id !== id));
    if (selectedId === id) setSelectedId(null);
  };

  const fromPointer = (pointer) => {
    const rect = svgRef.current.getBoundingClientRect();
    return [
      ((pointer.clientX - rect.left) / rect.width - 0.5) * 2 * bounds,
      (0.5 - (pointer.clientY - rect.top) / rect.height) * 2 * bounds,
    ];
  };

  const handleEventKey = (keyEvent, event) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[keyEvent.key];
    if (step) {
      keyEvent.preventDefault();
      setSelectedId(event.id);
      moveEvent(event.id, event.x + step[0] * EVENT_STEP, event.ct + step[1] * EVENT_STEP);
    } else if (keyEvent.key === 'Delete' || keyEvent.key === 'Backspace') {
      keyEvent.preventDefault();
      removeEvent(event.id);
    } else if (keyEvent.key === 'Enter' || keyEvent.key === ' ') {
      keyEvent.preventDefault();
      setSelectedId(event.id);
    }
  };

  const downloadSvg = () => {
    // A saved file has no theme to look its colors up in, so write them out.
    const source = new XMLSerializer()
      .serializeToString(svgRef.current)
      .replace(/var\((--[\w-]+)\)/g, (_, name) => getCssColor(name, '#000000'))
      .replace('<svg', `<svg style="background:${getCssColor('--surface-plot', '#ffffff')};font-family:sans-serif"`);
    const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `spacetime-beta-${beta.toFixed(2)}.svg`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const [labelX, labelXpY] = at(bounds * 0.93, bounds * 0.93 * beta);
  const [labelCtpX, labelY] = at(bounds * 0.93 * beta, bounds * 0.93);
  const lean = beta >= 0 ? 1 : -1;

  return (
    <div className="grid gap-x-8 gap-y-5 p-4 text-[var(--text-primary)] sm:p-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <div>
        <div ref={plotRef}>
          <svg
            ref={svgRef}
            xmlns="http://www.w3.org/2000/svg"
            viewBox={`0 0 ${size} ${size}`}
            className="block h-auto w-full cursor-crosshair rounded-[var(--radius-control)] bg-[var(--surface-plot)]"
            role="group"
            aria-label={`Spacetime diagram with the moving frame at β = ${beta.toFixed(2)}`}
            fontSize="14"
            onClick={(pointer) => addEvent(...fromPointer(pointer))}
          >
            {show.restGrid ? (
              <path
                d={whole.map((k) => line(at(k, -bounds), at(k, bounds)) + line(at(-bounds, k), at(bounds, k))).join('')}
                stroke="var(--grid-line)"
                fill="none"
              />
            ) : null}
            {show.movingGrid ? (
              <>
                {show.wholeGrid ? null : (
                  <polygon points={polygon([atMoving(0, 0), atMoving(reach, 0), atMoving(reach, reach), atMoving(0, reach)])} fill={MOVING} opacity="0.07" />
                )}
                <path
                  d={movingMarks
                    .map((k) => line(atMoving(k, movingFrom), atMoving(k, reach)) + line(atMoving(movingFrom, k), atMoving(reach, k)))
                    .join('')}
                  stroke={MOVING}
                  fill="none"
                  opacity="0.35"
                />
              </>
            ) : null}
            {show.light ? (
              <>
                <path d={line(at(-bounds, -bounds), at(bounds, bounds)) + line(at(-bounds, bounds), at(bounds, -bounds))} stroke={LIGHT} strokeWidth="2" strokeDasharray="8 6" fill="none" />
                <text x="8" y="62" fill={LIGHT} fontWeight="600" stroke="var(--surface-plot)" strokeWidth="4" paintOrder="stroke">light</text>
              </>
            ) : null}

            {scenario === 'train_tunnel' ? (
              <g strokeWidth="2.5">
                <polygon points={polygon([at(-4, -bounds), at(4, -bounds), at(4, bounds), at(-4, bounds)])} fill="var(--text-muted)" opacity="0.2" />
                <polygon points={polygon([atMoving(-4, -reach), atMoving(4, -reach), atMoving(4, reach), atMoving(-4, reach)])} fill={MOVING} opacity="0.16" />
                <path d={line(at(-4, -bounds), at(-4, bounds)) + line(at(4, -bounds), at(4, bounds))} stroke="var(--text-muted)" />
                <path d={line(atMoving(-4, -reach), atMoving(-4, reach)) + line(atMoving(4, -reach), atMoving(4, reach))} stroke={MOVING} />
              </g>
            ) : null}

            <g fill="none" strokeWidth="2">
              <path d={line(at(-bounds, 0), at(bounds, 0)) + line(at(0, -bounds), at(0, bounds))} stroke={REST} />
              <path d={line(atMoving(-reach, 0), atMoving(reach, 0)) + line(atMoving(0, -reach), atMoving(0, reach))} stroke={MOVING} />
              {show.ticks ? (
                <>
                  <path d={whole.map((k) => line(at(k, -tick), at(k, tick)) + line(at(-tick, k), at(tick, k))).join('')} stroke={REST} />
                  <path
                    d={whole.map((k) => line(atMoving(k, -tick), atMoving(k, tick)) + line(atMoving(-tick, k), atMoving(tick, k))).join('')}
                    stroke={MOVING}
                  />
                </>
              ) : null}
            </g>
            <g fontSize="17" fontWeight="700" fontStyle="italic" textAnchor="middle" stroke="var(--surface-plot)" strokeWidth="4" paintOrder="stroke">
              <text x={labelX} y={size / 2 + (lean > 0 ? 22 : -12)} fill={REST}>x</text>
              <text x={size / 2 - lean * 16} y={labelY + 6} fill={REST}>ct</text>
              <text x={labelX} y={labelXpY - lean * 14 + (lean > 0 ? 0 : 10)} fill={MOVING}>x<tspan fontStyle="normal">′</tspan></text>
              <text x={labelCtpX + lean * 20} y={labelY + 6} fill={MOVING}>ct<tspan fontStyle="normal">′</tspan></text>
            </g>

            {selected
              ? (() => {
                  const { xp, ctp } = toMoving(selected);
                  const here = at(selected.x, selected.ct);
                  return (
                    <g fill="none" strokeWidth="2" strokeDasharray="4 5">
                      <path d={line(here, at(selected.x, 0)) + line(here, at(0, selected.ct))} stroke={REST} />
                      <path d={line(here, atMoving(xp, 0)) + line(here, atMoving(0, ctp))} stroke={MOVING} />
                    </g>
                  );
                })()
              : null}

            {events.map((event) => {
              const [x, y] = at(event.x, event.ct);
              const nearRight = x > size - 90;
              return (
                <g
                  key={event.id}
                  className="group cursor-grab touch-none outline-none active:cursor-grabbing"
                  role="button"
                  tabIndex={0}
                  aria-pressed={event.id === selectedId}
                  aria-label={`${event.name} at x = ${number(event.x)}, ct = ${number(event.ct)}. Arrow keys move it.`}
                  onClick={(click) => click.stopPropagation()}
                  onKeyDown={(keyEvent) => handleEventKey(keyEvent, event)}
                  onPointerDown={(pointer) => {
                    pointer.currentTarget.setPointerCapture(pointer.pointerId);
                    dragRef.current = { id: event.id, x: pointer.clientX, y: pointer.clientY, moved: false };
                    setSelectedId(event.id);
                  }}
                  onPointerMove={(pointer) => {
                    const drag = dragRef.current;
                    if (drag?.id !== event.id) return;
                    // A tap wobbles a little; do not let that nudge the event.
                    if (!drag.moved && Math.hypot(pointer.clientX - drag.x, pointer.clientY - drag.y) < 4) return;
                    drag.moved = true;
                    moveEvent(event.id, ...fromPointer(pointer));
                  }}
                  onPointerUp={() => (dragRef.current = null)}
                  onPointerCancel={() => (dragRef.current = null)}
                >
                  <circle cx={x} cy={y} r="16" fill="transparent" />
                  <circle cx={x} cy={y} r="11" fill="none" stroke={EVENT} strokeWidth="2" className="opacity-0 group-focus-visible:opacity-100" />
                  <circle cx={x} cy={y} r={event.id === selectedId ? 7.5 : 5.5} fill={EVENT} />
                  <text
                    x={nearRight ? x - 11 : x + 11}
                    y={y < 26 ? y + 20 : y - 9}
                    textAnchor={nearRight ? 'end' : 'start'}
                    fill={EVENT}
                    fontWeight="600"
                    stroke="var(--surface-plot)"
                    strokeWidth="4"
                    paintOrder="stroke"
                  >
                    {event.name}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
        <p className="type-supporting mt-2 mb-0">
          {activeScenario
            ? activeScenario.description
            : selected
              ? `Follow the dashed lines from ${selected.name}: dark ones to the x and ct axes, red ones to the x′ and ct′ axes. ${describeInterval(selected)}`
              : 'Click the diagram to place an event. Drag an event to move it.'}
        </p>
      </div>

      <div className="space-y-5">
        <Select
          label="Example"
          value={scenario}
          onChange={loadScenario}
          options={[{ value: 'custom', label: 'My own events' }, ...SCENARIOS]}
        />
        <ControlBar align="start">
          <Slider
            label={<>Velocity <i>β</i> = <i>v</i>/<i>c</i></>}
            min={-0.99}
            max={0.99}
            step={0.01}
            value={beta}
            format={(value) => value.toFixed(2).replace('-', '−')}
            onChange={(value) => {
              setBeta(value);
              setScenario('custom');
            }}
          />
          <Readout variant="inline" className="text-base tabular-nums">
            <Readout.Value label={<i>γ</i>} value={gamma.toFixed(2)} />
          </Readout>
        </ControlBar>
        <ControlBar align="start">
          <Toggle label="Rest grid" checked={show.restGrid} onChange={(restGrid) => setShow({ ...show, restGrid })} />
          <Toggle label="Moving grid" checked={show.movingGrid} onChange={(movingGrid) => setShow({ ...show, movingGrid })} />
          {show.movingGrid ? (
            <Toggle label="Full moving grid" checked={show.wholeGrid} onChange={(wholeGrid) => setShow({ ...show, wholeGrid })} />
          ) : null}
          <Toggle label="Ticks" checked={show.ticks} onChange={(ticks) => setShow({ ...show, ticks })} />
          <Toggle label="Light cone" checked={show.light} onChange={(light) => setShow({ ...show, light })} />
        </ControlBar>

        {events.length > 0 ? (
          <table className="w-full border-collapse text-sm tabular-nums">
            <thead>
              <tr className="border-b border-[var(--text-muted)] text-right">
                <th scope="col" className="py-1.5 text-left font-semibold">Event</th>
                <th scope="col" className="font-semibold italic">x</th>
                <th scope="col" className="font-semibold italic">ct</th>
                <th scope="col" className="font-semibold italic text-[var(--accent-red)]">x′</th>
                <th scope="col" className="font-semibold italic text-[var(--accent-red)]">ct′</th>
                <th scope="col" className="font-semibold"><i>s</i>²</th>
                <th scope="col"><span className="sr-only">Remove</span></th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => {
                const { xp, ctp } = toMoving(event);
                return (
                  <tr key={event.id} className="border-b border-[var(--grid-line)] text-right">
                    <th scope="row" className="text-left font-normal">
                      <button
                        type="button"
                        aria-pressed={event.id === selectedId}
                        className={`py-1.5 text-left text-[var(--accent-blue)] hover:underline ${event.id === selectedId ? 'font-bold' : ''}`}
                        onClick={() => setSelectedId(event.id)}
                      >
                        {event.name}
                      </button>
                    </th>
                    <td>{number(event.x)}</td>
                    <td>{number(event.ct)}</td>
                    <td className="text-[var(--accent-red)]">{number(xp)}</td>
                    <td className="text-[var(--accent-red)]">{number(ctp)}</td>
                    <td>{number(event.ct ** 2 - event.x ** 2)}</td>
                    <td>
                      <button
                        type="button"
                        aria-label={`Remove ${event.name}`}
                        className="p-1.5 align-middle text-[var(--text-muted)] hover:text-[var(--accent-red)]"
                        onClick={() => removeEvent(event.id)}
                      >
                        <Trash2 aria-hidden="true" className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : null}

        <ControlBar align="start" className="gap-x-3">
          <Button type="button" variant="secondary" onClick={() => addEvent(3, 5)}>Add event</Button>
          {events.length > 0 ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setEvents([]);
                setScenario('custom');
              }}
            >
              Clear events
            </Button>
          ) : null}
          <Button type="button" variant="secondary" disabled={bounds <= 3} onClick={() => setBounds(bounds - 2)}>Zoom in</Button>
          <Button type="button" variant="secondary" disabled={bounds >= 21} onClick={() => setBounds(bounds + 2)}>Zoom out</Button>
          <Button type="button" variant="secondary" onClick={downloadSvg}>Save as SVG</Button>
        </ControlBar>
      </div>
    </div>
  );
}
