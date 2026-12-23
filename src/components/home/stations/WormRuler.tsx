import { useRef, useState } from 'react';

import { LINE_Y, clamp } from '../../../lib/home/stage';
import { formatMeasurement } from '../../../lib/measurement/uncertainty';
import { CHICKEN_PULL_BEAK, ChickenSprite } from '../../measurement/ChickenSprite';
import { arrowKeyStep } from '../../shared/KeyboardHandles';
import { usePixel, useStageDrag } from '../homeSimHooks';
import { FocusRing, INK, Station } from './Station';

// Measurement: the line is a ruler. Pull the chicken and it stretches the worm, whose
// length reads to half the smallest division.

const ZERO_X = 20;
const CM = 28;
const RULER_CM = 10;
const DIVISION_CM = 0.2;
const MIN_CM = 2;
const MAX_CM = 7.8;
const START_CM = 5;
const CELL = 3;
// The worm and its band keep their own colors in every theme, as the animals do.
const WORM = '#d98391';
const WORM_BAND = '#b9616f';

const TICKS = Array.from({ length: Math.round(RULER_CM / DIVISION_CM) + 1 }, (_, i) => i);
const TICKS_PER_CM = Math.round(1 / DIVISION_CM);

export default function WormRuler() {
  const stage = useRef<SVGSVGElement>(null);
  const pixel = usePixel(stage);
  const [length, setLength] = useState(START_CM);
  const grab = useRef(0);
  const { held, handlers } = useStageDrag(stage, {
    start: ({ x }) => {
      grab.current = length - x / CM;
    },
    move: ({ x }) => setLength(clamp(grab.current + x / CM, MIN_CM, MAX_CM)),
  });

  const endX = ZERO_X + length * CM;
  // The worm keeps its volume, so it gets thinner as it stretches.
  const thickness = 9 * Math.sqrt(START_CM / length) * pixel;
  const wormY = LINE_Y - pixel - thickness / 2;
  const reading = `${formatMeasurement({ value: length, uncertainty: DIVISION_CM / 2 })} cm`;

  return (
    <Station stage={stage} label="Measurement. A ruler with a worm lying along it, held at one end by a chicken.">
      {TICKS.map((tick) => (
        <path
          key={tick}
          d={`M${(ZERO_X + (tick * CM) / TICKS_PER_CM).toFixed(1)} ${LINE_Y}v${tick % TICKS_PER_CM === 0 ? 16 : 8}`}
          {...INK}
          strokeWidth={1.25}
        />
      ))}
      <g
        role="slider"
        tabIndex={0}
        aria-label="Length of the worm in centimeters"
        aria-valuemin={MIN_CM}
        aria-valuemax={MAX_CM}
        aria-valuenow={Number(length.toFixed(1))}
        aria-valuetext={reading}
        className={`group touch-pan-y outline-none ${held ? 'cursor-grabbing' : 'cursor-grab'}`}
        onKeyDown={(event) => {
          const step = arrowKeyStep(event);
          if (step) setLength(clamp(Math.round((length + (step.x + step.y) / 10) * 10) / 10, MIN_CM, MAX_CM));
        }}
        {...handlers}
      >
        <path
          d={`M${ZERO_X + thickness / 2} ${wormY}H${endX - thickness / 2}`}
          stroke={WORM}
          strokeWidth={thickness}
          strokeLinecap="round"
        />
        <path
          d={`M${ZERO_X + length * CM * 0.3} ${wormY}h${length * CM * 0.12}`}
          stroke={WORM_BAND}
          strokeWidth={thickness}
        />
        <g transform={`translate(${endX + CHICKEN_PULL_BEAK * CELL * pixel} ${LINE_Y + (CELL - 1) * pixel})`}>
          <g transform={`scale(${-pixel} ${pixel})`}>
            <ChickenSprite frame="pull" cell={CELL} />
          </g>
          <FocusRing cy={-18 * pixel} r={27} pixel={pixel} />
        </g>
        <rect
          x={endX - 12 * pixel}
          y={LINE_Y - 44 * pixel}
          width={56 * pixel}
          height={52 * pixel}
          fill="transparent"
        />
        <text
          x={ZERO_X + (length * CM) / 2}
          y={LINE_Y - 24 * pixel}
          textAnchor="middle"
          fontSize={15 * pixel}
          fill="var(--text-primary)"
          className={held ? 'tabular-nums' : 'tabular-nums opacity-0 group-focus-visible:opacity-100'}
        >
          {reading}
        </text>
      </g>
    </Station>
  );
}
