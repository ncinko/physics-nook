import { useEffect, useRef, useState } from 'react';

import { FROM, TO, displacement, isStill, type Pluck } from '../../../lib/home/pluckedString';
import { LINE_Y, clamp } from '../../../lib/home/stage';
import { prefersReducedMotion } from '../../shared/useReducedMotion';
import { usePixel, useSimLoop, useStageDrag } from '../homeSimHooks';
import { INK, Station, lineAround } from './Station';

// Waves: the line is a string. Pull it aside and let go: the pluck splits into two pulses
// that run to the ends, turn over, and come back.

const LEVEL = lineAround(FROM, TO);
const MARGIN = 24; // plucks stay this far from the ends
const HIGHEST = -72;
const LOWEST = 56;
const TAP = { pull: -38, age: -0.12 };
const FIRST: Pluck = { at: 104, pull: -44, age: -1.4 };

function stringPath(pluck: Pluck): string {
  let d = `M${FROM} ${LINE_Y}`;
  for (let x = FROM + 2; x <= TO; x += 2) d += `L${x} ${(LINE_Y + displacement(pluck, x)).toFixed(1)}`;
  return d;
}

export default function PluckedString() {
  const stage = useRef<SVGSVGElement>(null);
  const pixel = usePixel(stage);
  const [pluck, setPluck] = useState<Pluck>(FIRST);
  const pressed = useRef(0);

  const wake = useSimLoop(stage, (dt) => {
    if (held || isStill(pluck)) return false;
    setPluck({ ...pluck, age: pluck.age + dt });
    return true;
  });

  const { held, handlers } = useStageDrag(stage, {
    start: ({ x, y }) => {
      pressed.current = y;
      setPluck({ at: clamp(x, FROM + MARGIN, TO - MARGIN), pull: 0, age: 0 });
    },
    move: ({ x, y }) =>
      setPluck({
        at: clamp(x, FROM + MARGIN, TO - MARGIN),
        pull: clamp(y - pressed.current, HIGHEST, LOWEST),
        age: 0,
      }),
    end: () => {
      // A tap plucks the string too.
      if (Math.abs(pluck.pull) < 4) setPluck({ at: pluck.at, ...TAP });
      wake();
    },
  });

  // Nothing moves by itself for a reader who asks for less motion.
  useEffect(() => {
    if (prefersReducedMotion()) setPluck({ ...FIRST, pull: 0, age: 0 });
  }, []);

  return (
    <Station
      stage={stage}
      line={LEVEL}
      label="Waves and oscillations. A string fixed at both ends; a pluck splits into two pulses that reflect at the ends."
    >
      <g
        role="button"
        tabIndex={0}
        aria-label="Pluck the string"
        className={`group touch-none outline-none ${held ? 'cursor-grabbing' : 'cursor-grab'}`}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          setPluck({ at: FIRST.at, ...TAP });
          wake();
        }}
        {...handlers}
      >
        <path
          d={`M${FROM} ${LINE_Y}H${TO}`}
          stroke="var(--accent-blue)"
          strokeWidth={8}
          strokeOpacity={0.35}
          vectorEffect="non-scaling-stroke"
          className="opacity-0 group-focus-visible:opacity-100"
        />
        <path d={stringPath(pluck)} {...INK} />
        <circle cx={FROM} cy={LINE_Y} r={3.5} fill="var(--text-primary)" />
        <circle cx={TO} cy={LINE_Y} r={3.5} fill="var(--text-primary)" />
        <rect x={FROM} y={LINE_Y - 24 * pixel} width={TO - FROM} height={48 * pixel} fill="transparent" />
      </g>
    </Station>
  );
}
