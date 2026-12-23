import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  cloneComplexField,
  createQuantum2DPreset,
  probabilityByPredicate2D,
  splitStep2D,
} from '../../lib/quantum/timeEvolution';
import { Button, ControlBar, PlayButton, Segmented, Slider } from '../shared/InlineControls';
import { Readout } from '../shared/Readout';
import { cssColorToRgb, getCssColor, mixRgb, onThemeChange } from '../shared/themeColors';

const PRESETS = [
  { value: 'double-slit', label: 'Double slit' },
  { value: 'single-slit', label: 'Single slit' },
  { value: 'free-packet', label: 'Free packet' },
  { value: 'finite-barrier', label: 'Finite barrier' },
];

const VIEW_MODES = [
  { value: 'probability', label: 'Probability' },
  { value: 'phase', label: 'Phase' },
  { value: 'real', label: 'Real part' },
];

const VIEW_NOTES = {
  probability: 'Stronger color means the particle is more likely to be found there.',
  phase: 'Color shows the phase, and its strength shows the probability. One full cycle of colors is one wavelength.',
  real: 'Red is positive and blue is negative. One red and one blue band together make one wavelength.',
};

const PRESET_DEFAULTS = {
  'double-slit': {
    wavelength: 1.55,
    packetWidth: 0.72,
    potentialStrength: 90,
    slitSeparation: 2.05,
    slitWidth: 0.82,
  },
  'single-slit': {
    wavelength: 1.45,
    packetWidth: 0.72,
    potentialStrength: 90,
    slitSeparation: 2.05,
    slitWidth: 0.9,
  },
  'free-packet': {
    wavelength: 1.65,
    packetWidth: 0.78,
    potentialStrength: 0,
    slitSeparation: 2.05,
    slitWidth: 0.82,
  },
  'finite-barrier': {
    wavelength: 1.48,
    packetWidth: 0.74,
    potentialStrength: 7.6,
    slitSeparation: 2.05,
    slitWidth: 0.82,
  },
};

const getInitialGridSize = () => {
  if (typeof window !== 'undefined' && window.innerWidth < 720) {
    return 64;
  }

  return 128;
};

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

const hslToRgb = (h, s, l) => {
  const hue = h / 360;
  const saturation = s / 100;
  const lightness = l / 100;

  if (saturation === 0) {
    const gray = Math.round(lightness * 255);
    return [gray, gray, gray];
  }

  const hueToRgb = (p, q, tValue) => {
    let t = tValue;

    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;

    return p;
  };

  const q =
    lightness < 0.5
      ? lightness * (1 + saturation)
      : lightness + saturation - lightness * saturation;
  const p = 2 * lightness - q;

  return [
    Math.round(hueToRgb(p, q, hue + 1 / 3) * 255),
    Math.round(hueToRgb(p, q, hue) * 255),
    Math.round(hueToRgb(p, q, hue - 1 / 3) * 255),
  ];
};

const readColors = () => {
  const background = cssColorToRgb(getCssColor('--surface-plot', '#ffffff'), [255, 255, 255]);
  const ink = cssColorToRgb(getCssColor('--text-primary', '#111827'), [17, 24, 39]);
  const blue = cssColorToRgb(getCssColor('--accent-blue', '#2563eb'), [37, 99, 235]);
  const red = cssColorToRgb(getCssColor('--accent-red', '#dc2626'), [220, 38, 38]);
  return { background, ink, blue, red, peak: mixRgb(blue, ink, 0.55) };
};

const drawField = (canvas, field, potential, viewMode, colors) => {
  if (!canvas || !field) {
    return;
  }

  const ctx = canvas.getContext('2d');

  if (!ctx) {
    return;
  }

  if (canvas.width !== field.width || canvas.height !== field.height) {
    canvas.width = field.width;
    canvas.height = field.height;
  }

  const image = ctx.createImageData(field.width, field.height);
  let maxProbability = 0;
  let maxAbsReal = 0;
  let maxPotential = 0;

  for (let index = 0; index < field.re.length; index += 1) {
    const probability = field.re[index] * field.re[index] + field.im[index] * field.im[index];
    maxProbability = Math.max(maxProbability, probability);
    maxAbsReal = Math.max(maxAbsReal, Math.abs(field.re[index]));
    maxPotential = Math.max(maxPotential, potential[index]);
  }

  const probabilityScale = Math.max(maxProbability * 0.82, 1e-8);
  const realScale = Math.max(maxAbsReal, 1e-8);
  const potentialScale = Math.max(maxPotential, 1e-8);

  for (let index = 0; index < field.re.length; index += 1) {
    const probability = field.re[index] * field.re[index] + field.im[index] * field.im[index];
    const intensity = clamp(Math.sqrt(probability / probabilityScale), 0, 1);
    const potentialIntensity = clamp(potential[index] / potentialScale, 0, 1);
    const pixel = index * 4;
    let color;

    if (viewMode === 'phase') {
      const phase = Math.atan2(field.im[index], field.re[index]);
      const hue = ((phase + Math.PI) / (Math.PI * 2)) * 360;
      color = mixRgb(colors.background, hslToRgb(hue, 78, 52), intensity);
    } else if (viewMode === 'real') {
      const signed = clamp(field.re[index] / realScale, -1, 1);
      color = mixRgb(colors.background, signed >= 0 ? colors.red : colors.blue, Math.abs(signed));
    } else {
      color =
        intensity < 0.6
          ? mixRgb(colors.background, colors.blue, intensity / 0.6)
          : mixRgb(colors.blue, colors.peak, (intensity - 0.6) / 0.4);
    }

    if (potentialIntensity > 0) {
      color = mixRgb(color, colors.ink, 0.85 * potentialIntensity);
    }

    [image.data[pixel], image.data[pixel + 1], image.data[pixel + 2]] = color;
    image.data[pixel + 3] = 255;
  }

  ctx.putImageData(image, 0, 0);
};

const PAST_BARRIER_MARGIN = 0.45;
const probabilityPastBarrier = (field, preset) =>
  preset.barrierX === null ? null : probabilityByPredicate2D(field, (x) => x > preset.barrierX + PAST_BARRIER_MARGIN);

export default function QuantumTimeEvolution2DSimulator() {
  const [presetId, setPresetId] = useState('double-slit');
  const [viewMode, setViewMode] = useState('probability');
  const [gridSize, setGridSize] = useState(getInitialGridSize);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const defaults = PRESET_DEFAULTS[presetId];
  const [wavelength, setWavelength] = useState(defaults.wavelength);
  const [packetWidth, setPacketWidth] = useState(defaults.packetWidth);
  const [potentialStrength, setPotentialStrength] = useState(defaults.potentialStrength);
  const [slitSeparation, setSlitSeparation] = useState(defaults.slitSeparation);
  const [slitWidth, setSlitWidth] = useState(defaults.slitWidth);
  const [pastBarrier, setPastBarrier] = useState(0);
  const [description, setDescription] = useState('');
  const canvasRef = useRef();
  const frameRef = useRef();
  const lastTimeRef = useRef();
  const metricFrameRef = useRef(0);
  const slowFrameCountRef = useRef(0);
  const presetRef = useRef();
  const fieldRef = useRef();
  const viewModeRef = useRef(viewMode);
  const colorsRef = useRef();

  const redraw = useCallback(() => {
    if (!fieldRef.current || !presetRef.current) return;
    colorsRef.current ??= readColors();
    drawField(canvasRef.current, fieldRef.current, presetRef.current.potential, viewModeRef.current, colorsRef.current);
  }, []);

  useEffect(
    () =>
      onThemeChange(() => {
        colorsRef.current = undefined;
        redraw();
      }),
    [redraw],
  );

  const initialize = useCallback(() => {
    const preset = createQuantum2DPreset(presetId, {
      size: gridSize,
      wavelength,
      packetWidth,
      potentialStrength,
      slitSeparation,
      slitWidth,
    });

    presetRef.current = preset;
    fieldRef.current = cloneComplexField(preset.field);
    metricFrameRef.current = 0;
    setDescription(preset.description);
    setPastBarrier(probabilityPastBarrier(fieldRef.current, preset));
    redraw();
  }, [gridSize, packetWidth, potentialStrength, presetId, redraw, slitSeparation, slitWidth, wavelength]);

  useEffect(() => {
    initialize();
  }, [initialize]);

  useEffect(() => {
    viewModeRef.current = viewMode;
    redraw();
  }, [redraw, viewMode]);

  const stepSimulation = useCallback(
    (steps = 1) => {
      const preset = presetRef.current;
      const field = fieldRef.current;

      if (!preset || !field) {
        return;
      }

      for (let index = 0; index < steps; index += 1) {
        splitStep2D(field, preset.potential, {
          absorber: preset.absorber,
          dt: preset.dt,
        });
      }

      redraw();
      metricFrameRef.current += 1;
      if (metricFrameRef.current % 3 === 0) setPastBarrier(probabilityPastBarrier(field, preset));
    },
    [redraw],
  );

  useEffect(() => {
    if (!isPlaying) {
      cancelAnimationFrame(frameRef.current);
      lastTimeRef.current = undefined;
      return undefined;
    }

    const animate = (now) => {
      if (lastTimeRef.current == null) {
        lastTimeRef.current = now;
        frameRef.current = requestAnimationFrame(animate);
        return;
      }

      if (now - lastTimeRef.current < 56) {
        frameRef.current = requestAnimationFrame(animate);
        return;
      }

      const start = performance.now();
      lastTimeRef.current = now;
      stepSimulation(speed);
      const cost = performance.now() - start;

      if (cost > 80 && gridSize > 64) {
        slowFrameCountRef.current += 1;
      } else {
        slowFrameCountRef.current = Math.max(0, slowFrameCountRef.current - 1);
      }

      if (slowFrameCountRef.current > 5) {
        slowFrameCountRef.current = 0;
        setGridSize(64);
      }

      frameRef.current = requestAnimationFrame(animate);
    };

    frameRef.current = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(frameRef.current);
      lastTimeRef.current = undefined;
    };
  }, [gridSize, isPlaying, speed, stepSimulation]);

  const setPreset = (nextPresetId) => {
    const nextDefaults = PRESET_DEFAULTS[nextPresetId];
    setPresetId(nextPresetId);
    setWavelength(nextDefaults.wavelength);
    setPacketWidth(nextDefaults.packetWidth);
    setPotentialStrength(nextDefaults.potentialStrength);
    setSlitSeparation(nextDefaults.slitSeparation);
    setSlitWidth(nextDefaults.slitWidth);
    setIsPlaying(false);
  };

  const hasSlits = presetId === 'double-slit' || presetId === 'single-slit';
  const hasPacketWidth = presetId === 'free-packet' || presetId === 'finite-barrier';

  return (
    <div className="space-y-4 p-4 text-[var(--text-primary)] sm:p-6">
      <ControlBar align="start">
        <Segmented label="Scenario" value={presetId} onChange={setPreset} options={PRESETS} />
        <PlayButton playing={isPlaying} onToggle={() => setIsPlaying((current) => !current)} />
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            setIsPlaying(false);
            stepSimulation(4);
          }}
        >
          Step
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            setIsPlaying(false);
            initialize();
          }}
        >
          Reset
        </Button>
      </ControlBar>

      <div>
        <canvas
          ref={canvasRef}
          className="block h-auto w-full rounded-[var(--radius-control)] bg-[var(--surface-plot)]"
          aria-label={`${description} Seen from above.`}
          role="img"
        />
        <p className="type-supporting mt-2 mb-0">{description} {VIEW_NOTES[viewMode]}</p>
      </div>

      <ControlBar align="start" className="gap-x-6">
        <Segmented label="What to show" value={viewMode} onChange={setViewMode} options={VIEW_MODES} />
        {pastBarrier === null ? null : (
          <Readout variant="inline" className="text-base tabular-nums">
            <Readout.Value label="Chance the particle is past the barrier now" value={`${(100 * pastBarrier).toFixed(0)}%`} />
          </Readout>
        )}
      </ControlBar>

      <ControlBar align="start" className="gap-x-8">
        <Slider label={<>Wavelength <i>λ</i></>} min={1.05} max={2.4} step={0.01} value={wavelength} format={(value) => value.toFixed(2)} onChange={setWavelength} />
        {hasPacketWidth ? (
          <Slider label="Packet width" min={0.42} max={1.25} step={0.01} value={packetWidth} format={(value) => value.toFixed(2)} onChange={setPacketWidth} />
        ) : null}
        {presetId === 'finite-barrier' ? (
          <Slider label={<>Barrier height <i>V</i><sub>0</sub></>} min={1} max={10} step={0.1} value={potentialStrength} format={(value) => value.toFixed(1)} onChange={setPotentialStrength} />
        ) : null}
        {hasSlits ? (
          <Slider label="Slit width" min={0.4} max={1.45} step={0.01} value={slitWidth} format={(value) => value.toFixed(2)} onChange={setSlitWidth} />
        ) : null}
        {presetId === 'double-slit' ? (
          <Slider label="Slit separation" min={1.2} max={3.2} step={0.01} value={slitSeparation} format={(value) => value.toFixed(2)} onChange={setSlitSeparation} />
        ) : null}
        <Slider label="Speed" min={1} max={5} value={speed} format={(value) => `${value}×`} onChange={setSpeed} />
      </ControlBar>
    </div>
  );
}
