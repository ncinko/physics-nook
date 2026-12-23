import { useRef, useState } from 'react';

import { HEIGHT, LIGHT, clockSpeed, lightAt, pathLength } from '../../../lib/home/lightClock';
import { LINE_Y, STAGE_W, clamp } from '../../../lib/home/stage';
import { arrowKeyStep } from '../../shared/KeyboardHandles';
import { usePixel, useSimLoop, useStageDrag } from '../homeSimHooks';
import { INK, Station, lineAround } from './Station';

// Relativity: the line is the path of light inside a moving clock. Pull the path wider and
// the clock moves faster; the light has further to go at the same speed, so it ticks slower.

const CX = STAGE_W / 2;
const TOP_Y = LINE_Y - HEIGHT;
const MAX_HALF = 136;
const START_HALF = 58;
const MIRROR = 17; // half its length

export default function LightClock() {
  const stage = useRef<SVGSVGElement>(null);
  const pixel = usePixel(stage);
  const [half, setHalf] = useState(START_HALF);
  const [ticks, setTicks] = useState(0.18);
  const grab = useRef({ side: 1, offset: 0 });

  const wake = useSimLoop(stage, (dt) => {
    setTicks((ticks + (LIGHT * dt) / pathLength(half)) % 2);
    return true;
  });

  const { held, handlers } = useStageDrag(stage, {
    start: ({ x }) => {
      const side = x < CX ? -1 : 1;
      grab.current = { side, offset: half - side * (x - CX) };
      wake();
    },
    move: ({ x }) => setHalf(clamp(grab.current.offset + grab.current.side * (x - CX), 0, MAX_HALF)),
  });

  const light = lightAt(ticks, half);
  const path = `M${CX - half} ${LINE_Y}L${CX} ${TOP_Y}L${CX + half} ${LINE_Y}`;
  const percent = Math.round(100 * clockSpeed(half));

  return (
    <Station
      stage={stage}
      line={lineAround(CX - half, CX + half)}
      label="Relativity. A moving clock in which light bounces between two mirrors; the faster the clock moves, the longer the light's path and the slower it ticks."
    >
      <g
        role="slider"
        tabIndex={0}
        aria-label="Speed of the clock"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${percent}% of the speed of light`}
        className={`group touch-pan-y outline-none ${held ? 'cursor-grabbing' : 'cursor-ew-resize'}`}
        onKeyDown={(event) => {
          const step = arrowKeyStep(event);
          if (!step) return;
          setHalf(clamp(half + 6 * (step.x + step.y), 0, MAX_HALF));
          wake();
        }}
        {...handlers}
      >
        <path
          d={path}
          fill="none"
          stroke="var(--accent-blue)"
          strokeWidth={8}
          strokeOpacity={0.35}
          vectorEffect="non-scaling-stroke"
          className="opacity-0 group-focus-visible:opacity-100"
        />
        <path d={path} {...INK} />
        <g transform={`translate(${(CX + light.x).toFixed(2)} 0)`}>
          <path d={`M${-MIRROR} ${TOP_Y - 3}H${MIRROR}M${-MIRROR} ${LINE_Y + 3}H${MIRROR}`} {...INK} strokeWidth={5} />
          <circle cy={LINE_Y - light.y} r={5} fill="#fbbf24" stroke="#d97706" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        </g>
        <path d={path} fill="none" stroke="transparent" strokeWidth={44 * pixel} strokeLinejoin="round" pointerEvents="stroke" />
      </g>
    </Station>
  );
}
