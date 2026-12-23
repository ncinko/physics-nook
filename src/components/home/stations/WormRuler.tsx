import { memo, useEffect, useRef, useState } from 'react';

import { LINE_Y, STAGE_W, clamp } from '../../../lib/home/stage';
import { isWalking } from '../../../lib/home/wander';
import {
  CM,
  MAX_CM,
  MIN_CM,
  REST_CM,
  ZERO_X,
  startPull,
  stepPull,
  wormEnd,
  type WormPull,
} from '../../../lib/home/wormPull';
import { formatMeasurement } from '../../../lib/measurement/uncertainty';
import { CHICKEN_PULL_BEAK, ChickenSprite, type ChickenFrameName } from '../../measurement/ChickenSprite';
import { arrowKeyStep } from '../../shared/KeyboardHandles';
import { prefersReducedMotion } from '../../shared/useReducedMotion';
import { usePixel, useSimLoop, useStageDrag } from '../homeSimHooks';
import { FocusRing, INK, Station } from './Station';

// Measurement: the line is a ruler. Pull the chicken and it stretches the worm, whose
// length reads to half the smallest division. Left alone, the chicken strolls and pecks.

const RULER_CM = 10;
const DIVISION_CM = 0.2;
const TICKS_PER_CM = Math.round(1 / DIVISION_CM);
const CELL = 3;
const HALF_WIDTH = 8 * CELL; // of the chicken, in pixels
const STEP = 7; // pixels it walks on each foot
const START_X = 236;
// The worm and its band keep their own colors in every theme, as the animals do.
const WORM = '#d98391';
const WORM_BAND = '#b9616f';

const Chicken = memo(ChickenSprite);

const RULER = Array.from({ length: RULER_CM * TICKS_PER_CM + 1 }, (_, tick) => (
  <path
    key={tick}
    d={`M${(ZERO_X + (tick * CM) / TICKS_PER_CM).toFixed(1)} ${LINE_Y}v${tick % TICKS_PER_CM === 0 ? 16 : 8}`}
    {...INK}
    strokeWidth={1.25}
  />
));

function chickenFrame({ chicken, holding }: WormPull, running: boolean, pixel: number): ChickenFrameName {
  const foot = Math.floor(chicken.walked / (STEP * pixel)) % 2;
  if (holding) return foot ? 'pullStep' : 'pull';
  if (running || isWalking(chicken)) return foot ? 'stepA' : 'stepB';
  // It pecks at the ground a few times before it moves on.
  const pecking = chicken.pause > 0.4 && chicken.pause < 1.6 && Math.floor(chicken.pause * 5) % 2 === 0;
  return pecking ? 'peck' : 'stand';
}

export default function WormRuler() {
  const stage = useRef<SVGSVGElement>(null);
  const pixel = usePixel(stage);
  const beak = CHICKEN_PULL_BEAK * CELL * pixel;
  const [pull, setPull] = useState(() => startPull(START_X));
  const [want, setWant] = useState<number | null>(null);
  const strolls = useRef(false);
  const grab = useRef(0);

  const wake = useSimLoop(stage, (dt) => {
    const range = strolls.current
      ? { from: wormEnd(REST_CM) + (HALF_WIDTH + 3) * pixel, to: STAGE_W - (HALF_WIDTH + 2) * pixel }
      : null;
    const next = stepPull(pull, dt, { want, beak, range });
    setPull(next);
    return want !== null || range !== null || next.holding || next.length !== REST_CM;
  });

  useEffect(() => {
    strolls.current = !prefersReducedMotion();
  }, []);

  const ask = (cm: number | null) => {
    setWant(cm === null ? null : clamp(cm, MIN_CM, MAX_CM));
    wake();
  };

  const { held, handlers } = useStageDrag(stage, {
    start: ({ x }) => {
      // Taken by the chicken, the worm's end comes to where its beak is now.
      const end = x > wormEnd(pull.length) ? pull.chicken.x - beak : wormEnd(pull.length);
      grab.current = (end - ZERO_X - x) / CM;
      ask(grab.current + x / CM);
    },
    move: ({ x }) => ask(grab.current + x / CM),
    end: () => ask(null),
  });

  const { chicken, length } = pull;
  const endX = wormEnd(length);
  // The worm keeps its volume, so it gets thinner as it stretches.
  const thickness = 9 * Math.sqrt(REST_CM / length) * pixel;
  const wormY = LINE_Y - pixel - thickness / 2;
  const reading = `${formatMeasurement({ value: length, uncertainty: DIVISION_CM / 2 })} cm`;

  return (
    <Station stage={stage} label="Measurement. A ruler with a worm lying along it, and a chicken that can stretch the worm.">
      {RULER}
      <g
        role="slider"
        tabIndex={0}
        aria-label="Length of the worm in centimeters"
        aria-valuemin={MIN_CM}
        aria-valuemax={MAX_CM}
        aria-valuenow={Number((want ?? length).toFixed(1))}
        aria-valuetext={`${formatMeasurement({ value: want ?? length, uncertainty: DIVISION_CM / 2 })} cm`}
        className={`group touch-pan-y outline-none ${held ? 'cursor-grabbing' : 'cursor-grab'}`}
        onKeyDown={(event) => {
          const step = arrowKeyStep(event);
          if (step) ask(Math.round((want ?? length) * 10 + step.x + step.y) / 10);
        }}
        onBlur={() => ask(null)}
        {...handlers}
      >
        <path
          d={`M${ZERO_X + thickness / 2} ${wormY}H${endX - thickness / 2}`}
          stroke={WORM}
          strokeWidth={thickness}
          strokeLinecap="round"
        />
        <path d={`M${ZERO_X + length * CM * 0.3} ${wormY}h${length * CM * 0.12}`} stroke={WORM_BAND} strokeWidth={thickness} />
        <path d={`M${ZERO_X} ${LINE_Y - 12 * pixel}H${endX}`} stroke="transparent" strokeWidth={36 * pixel} pointerEvents="stroke" />
        <g transform={`translate(${chicken.x} ${LINE_Y + (CELL - 1) * pixel})`}>
          <g transform={`scale(${chicken.facing * pixel} ${pixel})`}>
            <Chicken frame={chickenFrame(pull, want !== null, pixel)} cell={CELL} />
          </g>
          <rect x={-26 * pixel} y={-46 * pixel} width={52 * pixel} height={52 * pixel} fill="transparent" />
          <FocusRing cy={-20 * pixel} r={29} pixel={pixel} />
        </g>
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
