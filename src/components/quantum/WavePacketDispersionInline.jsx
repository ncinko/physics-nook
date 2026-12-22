import React, { useEffect, useMemo, useState } from 'react';
import { analyticFreeGaussianSigma, freeGaussianAt } from '../../lib/quantum/timeEvolution';
import { Button, ControlBar, PlayButton, Slider } from '../shared/InlineControls';
import { Readout } from '../shared/Readout';
import { StackedPlot } from '../shared/StackedPlot';
import { WavefunctionParts, wavefunctionPanes } from './WavefunctionPanes';
import { useAutoplay } from '../shared/useReducedMotion';

const SAMPLE_COUNT = 560;
const MAX_TIME = 10;
const X_MIN = -12;
const X_MAX = 30;
const X_START = -6.4;
const TIME_RATE = 0.55;
const TICKS = [-10, 0, 10, 20, 30].map((value) => ({ value, label: String(value).replace('-', '−') }));

export default function WavePacketDispersionInline() {
  const [time, setTime] = useState(0);
  const [sigma0, setSigma0] = useState(0.78);
  const [momentum, setMomentum] = useState(2.35);
  const [isPlaying, setIsPlaying] = useAutoplay();
  const [parts, setParts] = useState({ re: true, im: false });

  useEffect(() => {
    if (!isPlaying) return undefined;
    let last;
    let frame = requestAnimationFrame(function animate(now) {
      const dt = Math.min((now - (last ?? now)) / 1000, 0.05);
      last = now;
      setTime((current) => (current + dt * TIME_RATE) % MAX_TIME);
      frame = requestAnimationFrame(animate);
    });
    return () => cancelAnimationFrame(frame);
  }, [isPlaying]);

  const samples = useMemo(
    () =>
      Array.from({ length: SAMPLE_COUNT }, (_, index) => {
        const x = X_MIN + ((X_MAX - X_MIN) * index) / (SAMPLE_COUNT - 1);
        const { re, im } = freeGaussianAt(x, time, { x0: X_START, sigma: sigma0, k0: momentum });
        return { x, re, im, probability: re * re + im * im };
      }),
    [momentum, sigma0, time],
  );

  // The packet is tallest at the start, so its first height sets the scale.
  const maxProbability = 1 / (Math.sqrt(2 * Math.PI) * sigma0);
  const sigma = analyticFreeGaussianSigma(sigma0, time);
  const center = X_START + momentum * time;

  return (
    <section className="not-prose my-8 text-[var(--text-primary)]">
      <StackedPlot
        xMin={X_MIN}
        xMax={X_MAX}
        ticks={TICKS}
        xLabel={<>Position <tspan fontStyle="italic">x</tspan></>}
        ariaLabel="A free wave packet moving to the right and spreading out"
        panes={wavefunctionPanes({
          samples,
          parts,
          maxAmplitude: Math.sqrt(maxProbability),
          maxProbability,
          behind: ({ toX, top, bottom }) => (
            <line x1={toX(center)} x2={toX(center)} y1={top} y2={bottom} stroke="var(--text-muted)" strokeDasharray="5 6" />
          ),
        })}
      />
      <p className="type-supporting mt-2 mb-0">
        The dashed line marks the center. Once the packet has spread, look for short waves at the front and long waves at the back.
      </p>
      <ControlBar align="start" className="mt-3">
        <PlayButton playing={isPlaying} onToggle={() => setIsPlaying((current) => !current)} />
        <Button type="button" variant="secondary" onClick={() => setTime(0)}>Reset</Button>
        <WavefunctionParts parts={parts} onChange={setParts} />
      </ControlBar>
      <ControlBar align="start" className="mt-3 gap-x-8">
        <Slider
          label={<>Time <i>t</i></>}
          min={0}
          max={MAX_TIME}
          step={0.01}
          value={time}
          format={(value) => value.toFixed(2)}
          onChange={(value) => {
            setIsPlaying(false);
            setTime(value);
          }}
        />
        <Slider label={<>Starting width <i>σ</i><sub>0</sub></>} min={0.35} max={1.5} step={0.01} value={sigma0} format={(value) => value.toFixed(2)} onChange={setSigma0} />
        <Slider label="Average momentum" min={1.2} max={3.4} step={0.01} value={momentum} format={(value) => value.toFixed(2)} onChange={setMomentum} />
      </ControlBar>
      <Readout variant="inline" className="mt-3 text-base tabular-nums">
        <Readout.Value label={<>Width now <i>σ</i></>} value={sigma.toFixed(2)} />
        <Readout.Value label={<><i>σ</i>/<i>σ</i><sub>0</sub></>} value={(sigma / sigma0).toFixed(1)} />
        <Readout.Value label="Momentum spread" value={(1 / (2 * sigma0)).toFixed(2)} />
      </Readout>
    </section>
  );
}
