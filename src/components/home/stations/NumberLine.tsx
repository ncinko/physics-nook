import { memo, useRef, useState } from 'react';

import { LINE_Y, STAGE_H, STAGE_W, clamp } from '../../../lib/home/stage';
import { BunnySprite } from '../../math/BunnySprite';
import { Arrow } from '../../shared/Arrow';
import { arrowKeyStep } from '../../shared/KeyboardHandles';
import { svgPoint, usePixel, useSimLoop } from '../homeSimHooks';
import { FocusRing, INK, Station } from './Station';

// Math: the line is a number line. Point anywhere and the bunny hops there, one whole
// number at a time; the arrow is its displacement from zero.

const REACH = 5; // the line runs from -5 to 5
const UNIT = 28;
const ZERO_X = STAGE_W / 2;
const START = 3;
const HOP_SECONDS = 0.2;
const HOP_HEIGHT = 26;

const xOf = (value: number) => ZERO_X + value * UNIT;
const TICKS = Array.from({ length: 2 * REACH + 1 }, (_, i) => i - REACH);

const Sitting = memo(() => <BunnySprite frame="sit" cell={3} />);
const Hopping = memo(() => <BunnySprite frame="hop" cell={3} />);

export default function NumberLine() {
  const stage = useRef<SVGSVGElement>(null);
  const pixel = usePixel(stage);
  const [target, setTarget] = useState(START);
  const [hop, setHop] = useState({ from: START, facing: 1, progress: 0 });

  const wake = useSimLoop(stage, (dt) => {
    if (hop.from === target) return false;
    const facing = Math.sign(target - hop.from);
    const progress = hop.progress + dt / HOP_SECONDS;
    if (progress < 1) {
      setHop({ from: hop.from, facing, progress });
      return true;
    }
    const landed = hop.from + facing;
    setHop({ from: landed, facing, progress: 0 });
    return landed !== target;
  });

  const send = (value: number) => {
    setTarget(clamp(value, -REACH, REACH));
    wake();
  };

  const x = xOf(hop.from + hop.facing * hop.progress);
  const lift = HOP_HEIGHT * Math.sin(Math.PI * hop.progress);

  return (
    <Station stage={stage} label="Math. A number line with a bunny on it; an arrow shows how far the bunny is from zero.">
      {TICKS.map((value) => (
        <path key={value} d={`M${xOf(value)} ${LINE_Y}v${value === 0 ? 16 : 8}`} {...INK} strokeWidth={value === 0 ? 2 : 1.25} />
      ))}
      <rect
        width={STAGE_W}
        height={STAGE_H}
        fill="transparent"
        className="cursor-pointer"
        onClick={(event) => {
          if (stage.current) send(Math.round((svgPoint(stage.current, event.clientX, event.clientY).x - ZERO_X) / UNIT));
        }}
      />
      <g
        role="slider"
        tabIndex={0}
        aria-label="Bunny on the number line"
        aria-valuemin={-REACH}
        aria-valuemax={REACH}
        aria-valuenow={target}
        className="group pointer-events-none outline-none"
        transform={`translate(${x} ${LINE_Y - pixel - lift})`}
        onKeyDown={(event) => {
          const step = arrowKeyStep(event);
          if (step) send(target + step.x + step.y);
        }}
      >
        <g transform={`scale(${hop.facing * pixel} ${pixel})`}>{hop.progress > 0 ? <Hopping /> : <Sitting />}</g>
        <FocusRing cy={-22 * pixel} r={32} pixel={pixel} />
      </g>
      <g className="pointer-events-none">
        <Arrow x1={ZERO_X} y1={LINE_Y} x2={x} y2={LINE_Y} color="var(--accent-blue)" width={4 * pixel} />
      </g>
    </Station>
  );
}
