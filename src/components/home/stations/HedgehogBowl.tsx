import { useEffect, useRef, useState } from 'react';

import {
  BOWL_FROM,
  BOWL_TO,
  ballOn,
  bowlPath,
  isAtRest,
  settleAboveBowl,
  standOn,
  stepBall,
  type BallState,
} from '../../../lib/home/ballBowl';
import { STAGE_W, clamp } from '../../../lib/home/stage';
import { isWalking, standAt, stroll, type Walker } from '../../../lib/home/wander';
import { STAND_FRAME, WALK_CYCLE, strideIndex } from '../../../lib/kinematics/hedgehogGait';
import { HEDGEHOG_ROLL_RADIUS, HedgehogSprite, rollPose } from '../../kinematics/HedgehogSprite';
import { arrowKeyStep } from '../../shared/KeyboardHandles';
import { prefersReducedMotion } from '../../shared/useReducedMotion';
import { usePixel, useSimLoop, useStageDrag } from '../homeSimHooks';
import { FocusRing, INK, Station, lineAround } from './Station';

// Mechanics: the line dips into a bowl. Lift the hedgehog and drop or throw it; it curls
// up and rolls back and forth, losing energy. Once it stops, it uncurls and strolls.

const BOWL = bowlPath();
const LEVEL = lineAround(BOWL_FROM, BOWL_TO);
const MIDDLE = STAGE_W / 2;
const START_X = 58;
const MAX_THROW = 450; // units/s
const NUDGE = 70; // units/s for each press of an arrow key
const TOSS = 2 * NUDGE;
const UNCURL_SECONDS = 0.6;
const STROLL = { from: MIDDLE - 80, to: MIDDLE + 80 };
const STROLL_SPEED = 26; // units/s
const STRIDE = 24; // pixels it walks in four frames
const FEET = 13; // pixels from its middle to its feet

/** Curled up in `ball`, or on its feet when there is a `walker`. */
interface Hedgehog {
  ball: BallState;
  walker: Walker | null;
  /** Seconds since the ball stopped. */
  still: number;
}

export default function HedgehogBowl() {
  const stage = useRef<SVGSVGElement>(null);
  const pixel = usePixel(stage);
  const radius = HEDGEHOG_ROLL_RADIUS * pixel;
  const hedgehog = useRef<Hedgehog>({ ball: ballOn(START_X, radius), walker: null, still: 0 });
  const [{ ball, walker }, setShown] = useState(hedgehog.current);
  const strolls = useRef(false);
  const throwing = useRef({ dx: 0, dy: 0, last: { x: 0, y: 0 }, time: 0, vx: 0, vy: 0 });

  const become = (next: Hedgehog) => {
    hedgehog.current = next;
    setShown(next);
  };

  const wake = useSimLoop(stage, (dt) => {
    if (held) return false;
    const now = hedgehog.current;
    if (now.walker) {
      if (strolls.current) become({ ...now, walker: stroll(now.walker, dt, STROLL, STROLL_SPEED) });
      return strolls.current;
    }
    const next = stepBall(now.ball, dt, radius);
    const still = isAtRest(next, radius) ? now.still + dt : 0;
    const facing = Math.sin(next.angle) < 0 ? -1 : 1;
    become({ ball: next, walker: still < UNCURL_SECONDS ? null : standAt(next.x, facing), still });
    return true;
  });

  /** The ball it is, or the one it curls into where it stands. */
  const curled = (): BallState => {
    const now = hedgehog.current;
    return now.walker ? ballOn(now.walker.x, radius) : now.ball;
  };

  const { held, handlers } = useStageDrag(stage, {
    start: (at) => {
      const { x, y } = curled();
      throwing.current = { dx: x - at.x, dy: y - at.y, last: at, time: performance.now(), vx: 0, vy: 0 };
      become({ ball: { ...curled(), vx: 0, vy: 0 }, walker: null, still: 0 });
    },
    move: (at) => {
      const grab = throwing.current;
      const now = performance.now();
      const dt = Math.max((now - grab.time) / 1000, 1e-3);
      // Smoothed pointer velocity, so a flick carries into the throw.
      grab.vx = 0.5 * grab.vx + 0.5 * ((at.x - grab.last.x) / dt);
      grab.vy = 0.5 * grab.vy + 0.5 * ((at.y - grab.last.y) / dt);
      grab.last = at;
      grab.time = now;
      become({
        ball: settleAboveBowl({ ...curled(), x: at.x + grab.dx, y: at.y + grab.dy }, radius),
        walker: null,
        still: 0,
      });
    },
    end: () => {
      const { vx, vy, time } = throwing.current;
      const paused = performance.now() - time > 80; // paused before letting go: a plain drop
      const speed = (v: number) => (paused ? 0 : clamp(v, -MAX_THROW, MAX_THROW));
      become({ ball: { ...curled(), vx: speed(vx), vy: speed(vy) }, walker: null, still: 0 });
      wake();
    },
  });

  useEffect(() => {
    strolls.current = !prefersReducedMotion();
    if (!strolls.current) become({ ...hedgehog.current, walker: standAt(MIDDLE) });
  }, []);

  // The size of a pixel in the picture's units changes with the screen, and the ball with it.
  useEffect(() => {
    become({ ...hedgehog.current, ball: settleAboveBowl(hedgehog.current.ball, radius) });
  }, [radius]);

  let { x, y } = ball;
  let turn: number;
  let sprite;
  if (walker) {
    const { y: ground, tilt } = standOn(walker.x, FEET * pixel);
    x = walker.x + Math.sin(tilt) * radius;
    y = ground - Math.cos(tilt) * radius;
    turn = (tilt * 180) / Math.PI;
    const frame = isWalking(walker) ? WALK_CYCLE[strideIndex(walker.walked, STRIDE * pixel)] : STAND_FRAME;
    sprite = <HedgehogSprite frame={frame} />;
  } else {
    const { frame, quarterTurns } = rollPose(ball.angle);
    turn = quarterTurns * 90;
    sprite = <HedgehogSprite frame={frame} />;
  }

  return (
    <Station
      stage={stage}
      line={LEVEL}
      label="Mechanics. A hedgehog in a bowl; lifted and dropped, it curls up and rolls back and forth until it stops."
    >
      <path d={BOWL} {...INK} />
      <g
        role="button"
        tabIndex={0}
        aria-label="Hedgehog. Press to toss it, or roll it with the left and right arrow keys."
        className={`group touch-none outline-none ${held ? 'cursor-grabbing' : 'cursor-grab'}`}
        transform={`translate(${x.toFixed(2)} ${y.toFixed(2)})`}
        onKeyDown={(event) => {
          const press = event.key === 'Enter' || event.key === ' ';
          if (press) event.preventDefault();
          const step = press ? { x: 0, y: 1 } : arrowKeyStep(event);
          if (!step) return;
          const from = curled();
          become({
            ball: {
              ...from,
              vx: clamp(from.vx + step.x * NUDGE, -MAX_THROW, MAX_THROW),
              vy: clamp(from.vy - Math.max(0, step.y) * TOSS, -MAX_THROW, MAX_THROW),
            },
            walker: null,
            still: 0,
          });
          wake();
        }}
        {...handlers}
      >
        <g transform={`rotate(${turn.toFixed(1)}) translate(0 ${radius}) scale(${(walker?.facing ?? 1) * pixel} ${pixel})`}>
          {sprite}
        </g>
        <circle r={26 * pixel} fill="transparent" />
        <FocusRing r={30} pixel={pixel} />
      </g>
    </Station>
  );
}
