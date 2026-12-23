import { useRef, useState } from 'react';

import { FROM, SPREAD_SECONDS, TO, chanceAt, foundAt, measure, type Measured } from '../../../lib/home/freeParticle';
import { LINE_Y, STAGE_H, STAGE_W } from '../../../lib/home/stage';
import { svgPoint, useSimLoop } from '../homeSimHooks';
import { INK, Station, lineAround } from './Station';

// Quantum: the line is the chance of finding a particle at each place. Point somewhere and
// the particle is found there; then the chance spreads out again. The keyboard has no place
// to point at, so it measures at random, with the chances the line shows.

const LEVEL = lineAround(FROM, TO);
const HEIGHT = 1500; // units of height for a chance of 1 per unit length
const FLASH_SECONDS = 1.2;
const START: Measured = { at: 132, age: 0.7 };

function curve(state: Measured): string {
  let d = `M${FROM} ${LINE_Y}`;
  for (let x = FROM + 1.5; x < TO; x += 1.5) d += `L${x} ${(LINE_Y - HEIGHT * chanceAt(state, x)).toFixed(1)}`;
  return `${d}L${TO} ${LINE_Y}`;
}

export default function QuantumPacket() {
  const stage = useRef<SVGSVGElement>(null);
  const [particle, setParticle] = useState(START);

  const wake = useSimLoop(stage, (dt) => {
    if (particle.age >= SPREAD_SECONDS) return false;
    setParticle({ ...particle, age: particle.age + dt });
    return true;
  });

  const find = (found: Measured) => {
    setParticle(found);
    wake();
  };

  const d = curve(particle);
  return (
    <Station
      stage={stage}
      line={LEVEL}
      label="Quantum. The chance of finding a particle at each place; a measurement finds it in one place, and then the chance spreads out again."
    >
      <g
        role="button"
        tabIndex={0}
        aria-label="Measure where the particle is"
        className="group cursor-pointer outline-none"
        onClick={(event) => {
          if (stage.current) find(foundAt(svgPoint(stage.current, event.clientX, event.clientY).x));
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          find(measure(particle));
        }}
      >
        <path
          d={d}
          fill="none"
          stroke="var(--accent-blue)"
          strokeWidth={8}
          strokeOpacity={0.35}
          vectorEffect="non-scaling-stroke"
          className="opacity-0 group-focus-visible:opacity-100"
        />
        <path d={d} fill="var(--accent-purple)" fillOpacity={0.22} />
        <path d={d} {...INK} />
        <circle
          cx={particle.at}
          cy={LINE_Y}
          r={5}
          fill="var(--accent-purple)"
          opacity={Math.max(0, 1 - particle.age / FLASH_SECONDS)}
        />
        <rect width={STAGE_W} height={STAGE_H} fill="transparent" />
      </g>
    </Station>
  );
}
