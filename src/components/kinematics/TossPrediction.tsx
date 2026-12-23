import {
  TOSS_DURATION, TOSS_ENERGY, TOSS_TIMES,
  describeKineticSketch, describeVelocitySketch,
  tossHeight, tossKinetic, tossPotential, tossVelocity,
} from '../../lib/kinematics/toss';
import { PREDICT_BOTTOM, PREDICT_HEIGHT, PREDICT_TOP, PredictGraph } from '../interactive/PredictGraph';
import { Arrow } from '../shared/Arrow';

const ENERGY_MAX = 30;
// The ball's height scale lines up with the energy scale, since U = mgh.
const SCENE_MAX = (tossHeight(TOSS_DURATION / 2) * ENERGY_MAX) / TOSS_ENERGY;
const SCENE_WIDTH = 100;
const BALL = 9;
const BALL_X = 62;

const toY = (height: number) => PREDICT_BOTTOM - (height / SCENE_MAX) * (PREDICT_BOTTOM - PREDICT_TOP);

function Scene({ time, showVelocity }: { time: number; showVelocity: boolean }) {
  const y = toY(tossHeight(time));
  return (
    <svg
      viewBox={`0 0 ${SCENE_WIDTH} ${PREDICT_HEIGHT}`}
      className="block h-auto w-full"
      role="img"
      aria-label={`The ball is ${tossHeight(time).toFixed(1)} meters above the hand`}
      fontSize="13"
    >
      {[0, 1, 2, 3, 4, 5].map((height) => (
        <g key={height}>
          <line x1="26" x2={SCENE_WIDTH - 4} y1={toY(height)} y2={toY(height)} stroke={height === 0 ? 'var(--text-muted)' : 'var(--grid-line)'} />
          <text x="19" y={toY(height) + 4.5} textAnchor="end" fill="var(--text-muted)">{height}</text>
        </g>
      ))}
      <text x="4" y="14" fill="var(--text-muted)">height (m)</text>
      <circle cx={BALL_X} cy={y} r={BALL} fill="var(--accent-amber)" />
      {showVelocity ? <Arrow x1={BALL_X} y1={y} x2={BALL_X} y2={y - tossVelocity(time) * 3.6} color="var(--accent-green)" width={3.5} /> : null}
    </svg>
  );
}

const shared = { duration: TOSS_DURATION, slowdown: 2, times: TOSS_TIMES, tTicks: [0, 0.5, 1, 1.5, 2] };

/** Sketch the velocity or kinetic energy of a ball thrown straight up, then watch the throw. */
export default function TossPrediction({ quantity }: { quantity: 'velocity' | 'kinetic' }) {
  if (quantity === 'velocity') {
    return (
      <PredictGraph
        {...shared}
        name="Velocity"
        symbol={<tspan fontStyle="italic">v</tspan>}
        unit="m/s"
        yMin={-12}
        yMax={12}
        yTicks={[-10, -5, 0, 5, 10]}
        yStep={0.5}
        actual={{ label: 'actual velocity', color: 'var(--accent-green)', value: tossVelocity }}
        describe={describeVelocitySketch}
        scene={(time, running) => <Scene time={time} showVelocity={running} />}
      />
    );
  }
  return (
    <PredictGraph
      {...shared}
      name="Kinetic energy"
      symbol="Energy"
      unit="J"
      yMin={0}
      yMax={ENERGY_MAX}
      yTicks={[0, 10, 20, 30]}
      yStep={1}
      actual={{ label: 'actual kinetic energy', color: 'var(--accent-green)', value: tossKinetic }}
      given={{ label: 'potential energy', color: 'var(--accent-purple)', value: tossPotential }}
      describe={describeKineticSketch}
      scene={(time) => <Scene time={time} showVelocity={false} />}
    />
  );
}
