import { useEffect, useRef, useState } from 'react';

import {
  BOWL_FROM,
  BOWL_TO,
  ballOn,
  bowlPath,
  isAtRest,
  settleAboveBowl,
  stepBall,
  type BallState,
} from '../../../lib/home/ballBowl';
import { STAGE_W, clamp } from '../../../lib/home/stage';
import { HEDGEHOG_ROLL_RADIUS, HedgehogSprite } from '../../kinematics/HedgehogSprite';
import { arrowKeyStep } from '../../shared/KeyboardHandles';
import { prefersReducedMotion } from '../../shared/useReducedMotion';
import { usePixel, useSimLoop, useStageDrag, type Point } from '../homeSimHooks';
import { FocusRing, INK, Station, lineAround } from './Station';

// Mechanics: the line dips into a bowl. Lift the hedgehog and drop or throw it; it rolls
// back and forth, losing energy, then uncurls once it has stopped.

const BOWL = bowlPath();
const LEVEL = lineAround(BOWL_FROM, BOWL_TO);
const START_X = 58;
const MAX_THROW = 450; // units/s
const NUDGE = 70; // units/s for each press of an arrow key
const TOSS = 2 * NUDGE;
const UNCURL_SECONDS = 0.6;

export default function HedgehogBowl() {
  const stage = useRef<SVGSVGElement>(null);
  const body = useRef<SVGGElement>(null);
  const pixel = usePixel(stage);
  const radius = HEDGEHOG_ROLL_RADIUS * pixel;
  const [curled, setCurled] = useState(true);
  const [facing, setFacing] = useState(1);
  const ball = useRef<BallState>(ballOn(START_X, radius));
  const stillFor = useRef(0);
  const throwing = useRef({ dx: 0, dy: 0, last: { x: 0, y: 0 }, time: 0, vx: 0, vy: 0 });

  const draw = () => {
    const { x, y, angle } = ball.current;
    body.current?.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
    body.current?.firstElementChild?.setAttribute(
      'transform',
      `rotate(${curled ? ((angle * 180) / Math.PI).toFixed(1) : 0})`,
    );
  };

  const wake = useSimLoop(stage, (dt) => {
    if (held) return false;
    ball.current = stepBall(ball.current, dt, radius);
    draw();
    if (Math.abs(ball.current.vx) > 8) setFacing(Math.sign(ball.current.vx));
    if (!isAtRest(ball.current, radius)) {
      stillFor.current = 0;
      return true;
    }
    stillFor.current += dt;
    if (stillFor.current < UNCURL_SECONDS) return true;
    ball.current = { ...ball.current, vx: 0, vy: 0, angle: 0 };
    setCurled(false);
    return false;
  });

  const curlUp = () => {
    stillFor.current = 0;
    setCurled(true);
  };

  const { held, handlers } = useStageDrag(stage, {
    start: (at) => {
      const { x, y } = ball.current;
      throwing.current = { dx: x - at.x, dy: y - at.y, last: at, time: performance.now(), vx: 0, vy: 0 };
      curlUp();
    },
    move: (at: Point) => {
      const grab = throwing.current;
      const now = performance.now();
      const dt = Math.max((now - grab.time) / 1000, 1e-3);
      // Smoothed pointer velocity, so a flick carries into the throw.
      grab.vx = 0.5 * grab.vx + 0.5 * ((at.x - grab.last.x) / dt);
      grab.vy = 0.5 * grab.vy + 0.5 * ((at.y - grab.last.y) / dt);
      grab.last = at;
      grab.time = now;
      ball.current = settleAboveBowl({ ...ball.current, x: at.x + grab.dx, y: at.y + grab.dy }, radius);
      draw();
    },
    end: () => {
      const { vx, vy, time } = throwing.current;
      const paused = performance.now() - time > 80; // paused before letting go: a plain drop
      const speed = (v: number) => (paused ? 0 : clamp(v, -MAX_THROW, MAX_THROW));
      ball.current = { ...ball.current, vx: speed(vx), vy: speed(vy) };
      wake();
    },
  });

  // The size of a pixel in the picture's units changes with the screen, and the ball with it.
  useEffect(() => {
    if (prefersReducedMotion() && curled && stillFor.current === 0 && ball.current.vx === 0) {
      ball.current = ballOn(STAGE_W / 2, radius);
      setCurled(false);
    } else {
      ball.current = settleAboveBowl(ball.current, radius);
    }
    draw();
  }, [radius]);

  useEffect(draw, [curled]);

  const start = ball.current;
  return (
    <Station
      stage={stage}
      line={LEVEL}
      label="Mechanics. A hedgehog in a bowl; lifted and dropped, it curls up and rolls back and forth until it stops."
    >
      <path d={BOWL} {...INK} />
      <g
        ref={body}
        role="button"
        tabIndex={0}
        aria-label="Hedgehog. Press to toss it, or roll it with the left and right arrow keys."
        className={`group touch-none outline-none ${held ? 'cursor-grabbing' : 'cursor-grab'}`}
        transform={`translate(${start.x.toFixed(2)} ${start.y.toFixed(2)})`}
        onKeyDown={(event) => {
          const press = event.key === 'Enter' || event.key === ' ';
          if (press) event.preventDefault();
          const step = press ? { x: 0, y: 1 } : arrowKeyStep(event);
          if (!step) return;
          const { vx, vy } = ball.current;
          ball.current = {
            ...ball.current,
            vx: clamp(vx + step.x * NUDGE, -MAX_THROW, MAX_THROW),
            vy: clamp(vy - Math.max(0, step.y) * TOSS, -MAX_THROW, MAX_THROW),
          };
          curlUp();
          wake();
        }}
        {...handlers}
      >
        <g>
          <g transform={`translate(0 ${radius}) scale(${facing * pixel} ${pixel})`}>
            <HedgehogSprite frame={curled ? 'roll' : 'walk1'} />
          </g>
        </g>
        <circle r={26 * pixel} fill="transparent" />
        <FocusRing r={30} pixel={pixel} />
      </g>
    </Station>
  );
}
