import { useEffect, useRef, useState } from 'react';

import { TAU, eccentricityOf, orbitPeriod, orbitPoint } from '../../../lib/home/orbit';
import { LINE_Y, STAGE_W, clamp } from '../../../lib/home/stage';
import { arrowKeyStep } from '../../shared/KeyboardHandles';
import { usePixel, useSimLoop, useStageDrag } from '../homeSimHooks';
import { INK, Station } from './Station';

// Astronomy: the line loops into an orbit. Pull it longer and the planet takes more time
// to go around, hurrying past the Sun and lingering at the far end.

const CX = STAGE_W / 2;
const B = 46; // semi-minor axis
const CY = LINE_Y - B;
const MIN_A = B;
const MAX_A = 96; // any longer and the planet would pass through the Sun's disk
const START_A = 68;
const SUN_RADIUS = 7;
const PLANET_RADIUS = 4.5;
const CIRCLE_SECONDS = 3;
const START_ANOMALY = 2.2;

export default function StretchedOrbit() {
  const stage = useRef<SVGSVGElement>(null);
  const planet = useRef<SVGCircleElement>(null);
  const pixel = usePixel(stage);
  const [a, setA] = useState(START_A);
  const anomaly = useRef(START_ANOMALY);
  const grab = useRef({ side: 1, offset: 0 });
  const e = eccentricityOf(a, B);

  const draw = () => {
    const at = orbitPoint(anomaly.current, e, a, CX, CY);
    planet.current?.setAttribute('cx', at.x.toFixed(2));
    planet.current?.setAttribute('cy', at.y.toFixed(2));
  };

  const wake = useSimLoop(stage, (dt) => {
    anomaly.current = (anomaly.current + (dt / orbitPeriod(a, B, CIRCLE_SECONDS)) * TAU) % TAU;
    draw();
    return true;
  });

  useEffect(draw, [a]);

  const { held, handlers } = useStageDrag(stage, {
    start: ({ x }) => {
      const side = x < CX ? -1 : 1;
      grab.current = { side, offset: a - side * (x - CX) };
      wake();
    },
    move: ({ x }) => setA(clamp(grab.current.offset + grab.current.side * (x - CX), MIN_A, MAX_A)),
  });

  const first = orbitPoint(START_ANOMALY, eccentricityOf(START_A, B), START_A, CX, CY);
  const orbit = { cx: CX, cy: CY, rx: a, ry: B };

  return (
    <Station
      stage={stage}
      label="Astronomy. A planet going around the Sun on an orbit that can be stretched; it moves fastest near the Sun."
    >
      <g
        role="slider"
        tabIndex={0}
        aria-label="How stretched the orbit is"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round((100 * (a - MIN_A)) / (MAX_A - MIN_A))}
        className={`group touch-pan-y outline-none ${held ? 'cursor-grabbing' : 'cursor-ew-resize'}`}
        onKeyDown={(event) => {
          const step = arrowKeyStep(event);
          if (!step) return;
          setA(clamp(a + 4 * (step.x + step.y), MIN_A, MAX_A));
          wake();
        }}
        {...handlers}
      >
        <ellipse
          {...orbit}
          fill="none"
          stroke="var(--accent-blue)"
          strokeWidth={8}
          strokeOpacity={0.35}
          vectorEffect="non-scaling-stroke"
          className="opacity-0 group-focus-visible:opacity-100"
        />
        <ellipse {...orbit} {...INK} />
        <circle cx={CX + a * e} cy={CY} r={SUN_RADIUS} fill="#fbbf24" stroke="#d97706" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        <circle ref={planet} cx={first.x} cy={first.y} r={PLANET_RADIUS} fill="var(--accent-blue)" />
        <ellipse {...orbit} fill="transparent" stroke="transparent" strokeWidth={30 * pixel} pointerEvents="all" />
      </g>
    </Station>
  );
}
