import { useRef, useState } from 'react';

import {
  LIGHT,
  REACH,
  fieldLinePoint,
  remember,
  stepCharge,
  type Sample,
} from '../../../lib/home/chargeOnWire';
import { LINE_Y, STAGE_W, clamp } from '../../../lib/home/stage';
import { arrowKeyStep } from '../../shared/KeyboardHandles';
import { usePixel, useSimLoop, useStageDrag } from '../homeSimHooks';
import { FocusRing, INK, Station } from './Station';

// Electromagnetism: the line is a wire with a charge on it. Shake the charge and the bends
// in its field lines travel outward at the speed of light.

const RADIUS = 9;
const FROM = REACH;
const TO = STAGE_W - REACH;
const KEY_STEP = 24;
const LINES = 16;
const START = STAGE_W / 2;

// The lines fade with distance, as the field does. Each band is drawn in one go.
const BANDS = 6;
const STEPS = 6; // points along a line in each band
const seconds = (step: number) => (REACH * step) / (BANDS * STEPS) / LIGHT;

function bandPath(history: Sample[], band: number): string {
  let d = '';
  for (let line = 0; line < LINES; line += 1) {
    const angle = ((line + 0.5) / LINES) * 2 * Math.PI;
    for (let i = 0; i <= STEPS; i += 1) {
      const { x, y } = fieldLinePoint(history, angle, seconds(band * STEPS + i));
      d += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${(LINE_Y + y).toFixed(1)}`;
    }
  }
  return d;
}

export default function ShakenCharge() {
  const stage = useRef<SVGSVGElement>(null);
  const pixel = usePixel(stage);
  const [history, setHistory] = useState<Sample[]>([{ t: 0, x: START, v: 0 }]);
  const [target, setTarget] = useState(START);
  const grab = useRef(0);
  const { x } = history[history.length - 1]!;

  const wake = useSimLoop(stage, (dt) => {
    const now = history[history.length - 1]!;
    const next = stepCharge(now, target, dt);
    const stopped = Math.abs(next.x - target) < 0.1 && Math.abs(next.v) < 0.5;
    const after = remember(history, stopped ? { t: next.t, x: target, v: 0 } : next);
    setHistory(after);
    // Keep going until the news of its last move has left the picture.
    return after.some((sample) => sample.x !== target);
  });

  const put = (to: number) => {
    setTarget(clamp(to, FROM, TO));
    wake();
  };

  const { held, handlers } = useStageDrag(stage, {
    start: (at) => {
      grab.current = x - at.x;
    },
    move: (at) => put(at.x + grab.current),
    end: () => put(x),
  });

  return (
    <Station
      stage={stage}
      label="Electromagnetism. A charge on a wire with its electric field lines; when the charge is shaken, the bends in the lines travel outward."
    >
      {Array.from({ length: BANDS }, (_, band) => (
        <path
          key={band}
          d={bandPath(history, band)}
          {...INK}
          stroke="var(--accent-red)"
          strokeWidth={1.5}
          strokeOpacity={0.85 * (1 - (band + 0.5) / BANDS)}
        />
      ))}
      <g
        role="slider"
        tabIndex={0}
        aria-label="Charge on the wire"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round((100 * (target - FROM)) / (TO - FROM))}
        className={`group touch-pan-y outline-none ${held ? 'cursor-grabbing' : 'cursor-grab'}`}
        transform={`translate(${x.toFixed(2)} ${LINE_Y})`}
        onKeyDown={(event) => {
          const step = arrowKeyStep(event);
          if (step) put(target + KEY_STEP * (step.x + step.y));
        }}
        {...handlers}
      >
        <circle r={RADIUS} fill="var(--accent-red)" />
        <path d="M-4 0H4M0-4V4" stroke="var(--on-accent)" strokeWidth={2} />
        <circle r={Math.max(RADIUS, 24 * pixel)} fill="transparent" />
        <FocusRing r={RADIUS / pixel + 6} pixel={pixel} />
      </g>
    </Station>
  );
}
