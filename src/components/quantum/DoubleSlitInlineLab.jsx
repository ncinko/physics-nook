import React, { useEffect, useMemo, useRef, useState } from 'react';
import { wavelengthToHex } from '../../lib/aurora/spectrum';
import { Button, ControlBar, PlayButton, Segmented, Slider } from '../shared/InlineControls';
import { PlotLegend } from '../shared/PlotLegend';
import { Readout } from '../shared/Readout';
import { usePlotWidth } from '../shared/usePlotWidth';
import { useAutoplay } from '../shared/useReducedMotion';

const STAGE_HEIGHT = 318;
const SCREEN_TOP = 30;
const SCREEN_BOTTOM = 306;
const MIDDLE_Y = (SCREEN_TOP + SCREEN_BOTTOM) / 2;
const SCREEN_STRIP_WIDTH = 30;
const SCREEN_HEIGHT = SCREEN_BOTTOM - SCREEN_TOP;
const BIN_COUNT = 72;
const PREDICTION_SAMPLE_COUNT = 360;
const MAX_HITS = 1800;
const MIN_WAVELENGTH_NM = 380;
const MAX_WAVELENGTH_NM = 780;
const DEFAULT_WAVELENGTH_NM = 620;
const MIN_DE_BROGLIE_WAVELENGTH_PM = 20;
const MAX_DE_BROGLIE_WAVELENGTH_PM = 160;
const DEFAULT_DE_BROGLIE_WAVELENGTH_PM = 70;
const LIGHT_TWO_SLIT_WIDTH_UM = 12;
const LIGHT_WIDTH_SCALE_UM = 10;
const LIGHT_SEPARATION_SCALE_UM = 24;
const ELECTRON_TWO_SLIT_WIDTH_NM = 1.3;
const ELECTRON_WIDTH_SCALE_NM = 1.0;
const ELECTRON_SEPARATION_SCALE_NM = 3.0;
const ELECTRON_MARKER_TRAVEL_TIME_S = 1;
const SCREEN_ANGLE_SCALE = 0.04;

const MODES = [
  { value: 'one_slit', label: '1 slit' },
  { value: 'two_slits', label: '2 slits' },
];

const SOURCES = [
  { value: 'light', label: 'Light' },
  { value: 'electron', label: 'Electrons' },
];

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

const formatNumber = (value, digits = 2) => {
  const fixed = value.toFixed(digits);
  return fixed === '-0.00' || fixed === '-0.0' ? fixed.slice(1) : fixed;
};

const sincSquared = (value) => {
  if (Math.abs(value) < 1e-6) {
    return 1;
  }

  const sinc = Math.sin(value) / value;
  return sinc * sinc;
};

const sourceColor = (sourceType, wavelengthNm) =>
  sourceType === 'electron'
    ? 'var(--accent-blue)'
    : `color-mix(in srgb, ${wavelengthToHex(clamp(wavelengthNm, 410, 680))} 78%, var(--text-primary))`;

const buildCdf = (weights) => {
  const total = weights.reduce((sum, value) => sum + value, 0);
  let running = 0;

  return weights.map((value, index) => {
    running += value / total;
    return index === weights.length - 1 ? 1 : running;
  });
};

const sampleIndexFromCdf = (cdf) => {
  const target = Math.random();

  for (let index = 0; index < cdf.length; index += 1) {
    if (target <= cdf[index]) {
      return index;
    }
  }

  return cdf.length - 1;
};

const sampleCurveY = (sampleIndex, sampleCount) => {
  const step = SCREEN_HEIGHT / sampleCount;
  return SCREEN_TOP + sampleIndex * step + Math.random() * step;
};

const getNarrative = ({ mode, sourceType }) => {
  if (mode === 'one_slit') {
    return sourceType === 'electron'
      ? 'Each electron lands in one place, but together they spread far wider than the slit.'
      : 'Each photon lands in one place. Together they fill in the spread that wave theory predicts for one slit.';
  }
  return sourceType === 'electron'
    ? 'Electrons arrive one at a time and still build up stripes. Ordinary particles would pile up in two bands, one behind each slit.'
    : 'Each photon lands in one place. Together they fill in the stripes that wave theory predicts.';
};

export default function DoubleSlitInlineLab() {
  const [mode, setMode] = useState('two_slits');
  const [sourceType, setSourceType] = useState('light');
  const [lightWavelengthNm, setLightWavelengthNm] = useState(DEFAULT_WAVELENGTH_NM);
  const [electronWavelengthPm, setElectronWavelengthPm] = useState(
    DEFAULT_DE_BROGLIE_WAVELENGTH_PM,
  );
  const [slitSeparation, setSlitSeparation] = useState(1.35);
  const [slitWidth, setSlitWidth] = useState(1.0);
  const [detectionRate, setDetectionRate] = useState(5);
  const [isPlaying, setIsPlaying] = useAutoplay();
  const [stageRef, stageWidth] = usePlotWidth(300, 700);
  const [detectorState, setDetectorState] = useState(() => ({
    hits: [],
    counts: Array(BIN_COUNT).fill(0),
    total: 0,
  }));
  const [wavePhase, setWavePhase] = useState(0);

  const frameRef = useRef();
  const lastTimeRef = useRef();
  const carryRef = useRef(0);
  const nextIdRef = useRef(0);
  const displayedWavelength =
    sourceType === 'light' ? lightWavelengthNm : electronWavelengthPm;
  const wavelengthUm =
    sourceType === 'light' ? lightWavelengthNm / 1000 : electronWavelengthPm / 1_000_000;
  const slitWidthMetric =
    sourceType === 'light'
      ? mode === 'one_slit'
        ? slitWidth * LIGHT_WIDTH_SCALE_UM
        : LIGHT_TWO_SLIT_WIDTH_UM
      : mode === 'one_slit'
        ? slitWidth * ELECTRON_WIDTH_SCALE_NM
        : ELECTRON_TWO_SLIT_WIDTH_NM;
  const slitSeparationMetric =
    sourceType === 'light'
      ? slitSeparation * LIGHT_SEPARATION_SCALE_UM
      : slitSeparation * ELECTRON_SEPARATION_SCALE_NM;
  const slitMetricUnit = sourceType === 'light' ? 'µm' : 'nm';
  const slitWidthUm =
    sourceType === 'light' ? slitWidthMetric : slitWidthMetric / 1000;
  const slitSeparationUm =
    sourceType === 'light' ? slitSeparationMetric : slitSeparationMetric / 1000;
  const barrierMidY = MIDDLE_Y;
  const visualSlitWidthControl = mode === 'one_slit' ? slitWidth : 1;
  const slitPixelHeight = clamp(18 + visualSlitWidthControl * 12, 18, 42);
  const slitCenterGapPx = clamp(38 + slitSeparation * 24, 54, 112);
  const upperSlitY = Math.round(barrierMidY - slitCenterGapPx / 2 - slitPixelHeight / 2);
  const lowerSlitY = Math.round(barrierMidY + slitCenterGapPx / 2 - slitPixelHeight / 2);
  const upperSlitCenter = upperSlitY + slitPixelHeight / 2;
  const lowerSlitCenter = lowerSlitY + slitPixelHeight / 2;
  const centerSlitY = Math.round(barrierMidY - slitPixelHeight / 2);
  const centerSlitCenter = centerSlitY + slitPixelHeight / 2;
  const openingHalfHeight = slitPixelHeight / SCREEN_HEIGHT;
  const openingCenters = useMemo(
    () =>
      mode === 'one_slit'
        ? [((centerSlitCenter - SCREEN_TOP) / SCREEN_HEIGHT) * 2 - 1]
        : [
            ((upperSlitCenter - SCREEN_TOP) / SCREEN_HEIGHT) * 2 - 1,
            ((lowerSlitCenter - SCREEN_TOP) / SCREEN_HEIGHT) * 2 - 1,
          ],
    [centerSlitCenter, lowerSlitCenter, mode, upperSlitCenter],
  );

  const distribution = useMemo(() => {
    const activeVisibility = mode === 'two_slits' ? 1 : 0;

    const evaluateAtPosition = (position) => {
      const sinTheta = position * SCREEN_ANGLE_SCALE;
      const diffractionPhase = Math.PI * slitWidthUm * sinTheta / wavelengthUm;
      const envelope = sincSquared(diffractionPhase);
      const interferencePhase = Math.PI * slitSeparationUm * sinTheta / wavelengthUm;
      const twoSlit = envelope * (1 + activeVisibility * Math.cos(2 * interferencePhase)) * 0.5;
      const active = mode === 'one_slit' ? envelope : twoSlit;
      const classicalParticle =
        sourceType === 'electron' &&
        openingCenters.some((center) => Math.abs(position - center) <= openingHalfHeight)
          ? 1
          : 0;

      return {
        active,
        classicalParticle,
      };
    };

    const curveSamples = Array.from({ length: PREDICTION_SAMPLE_COUNT }, (_, index) =>
      evaluateAtPosition(-1 + (index / (PREDICTION_SAMPLE_COUNT - 1)) * 2),
    );

    const activeCurveWeights = curveSamples.map((sample) => sample.active);
    const referenceCurveWeights =
      sourceType === 'electron'
        ? curveSamples.map((sample) => sample.classicalParticle)
        : null;
    const maxCurveActive = Math.max(...activeCurveWeights, 1);
    const maxReference = referenceCurveWeights ? Math.max(...referenceCurveWeights, 1) : 1;

    return {
      cdf: buildCdf(activeCurveWeights),
      predictionCurve: activeCurveWeights.map((value) => value / maxCurveActive),
      referenceCurve: referenceCurveWeights
        ? referenceCurveWeights.map((value) => value / maxReference)
        : null,
      fringeSpacing:
        mode === 'two_slits'
          ? Math.asin(wavelengthUm / slitSeparationUm) * (180 / Math.PI)
          : null,
    };
  }, [
    mode,
    openingCenters,
    openingHalfHeight,
    slitSeparationUm,
    slitWidthUm,
    sourceType,
    wavelengthUm,
  ]);

  const resetDetections = () => {
    setDetectorState({
      hits: [],
      counts: Array(BIN_COUNT).fill(0),
      total: 0,
    });
    carryRef.current = 0;
    nextIdRef.current = 0;
  };

  const handleWavelengthChange = (value) => {
    if (sourceType === 'light') {
      setLightWavelengthNm(value);
      return;
    }

    setElectronWavelengthPm(value);
  };

  const appendHits = (sampleCount) => {
    if (sampleCount <= 0) {
      return;
    }

    const sampledIndices = Array.from({ length: sampleCount }, () =>
      sampleIndexFromCdf(distribution.cdf),
    );

    setDetectorState((previous) => {
      const nextCounts = [...previous.counts];
      const newHits = sampledIndices.map((sampleIndex) => {
        const y = sampleCurveY(sampleIndex, PREDICTION_SAMPLE_COUNT);
        const binIndex = clamp(
          Math.floor(((y - SCREEN_TOP) / SCREEN_HEIGHT) * BIN_COUNT),
          0,
          BIN_COUNT - 1,
        );
        nextCounts[binIndex] += 1;

        return {
          id: nextIdRef.current++,
          x: 5 + Math.random() * (SCREEN_STRIP_WIDTH - 10),
          y,
        };
      });

      return {
        counts: nextCounts,
        hits: [...previous.hits, ...newHits].slice(-MAX_HITS),
        total: previous.total + sampleCount,
      };
    });
  };

  useEffect(() => {
    resetDetections();
  }, [distribution]);

  useEffect(() => {
    if (!isPlaying) {
      cancelAnimationFrame(frameRef.current);
      lastTimeRef.current = undefined;
      return undefined;
    }

    const animate = (time) => {
      if (lastTimeRef.current == undefined) {
        lastTimeRef.current = time;
        frameRef.current = requestAnimationFrame(animate);
        return;
      }

      const dt = Math.min((time - lastTimeRef.current) / 1000, 0.05);
      lastTimeRef.current = time;
      const rawBatch = carryRef.current + detectionRate * dt;
      const batchSize = Math.floor(rawBatch);
      carryRef.current = rawBatch - batchSize;

      const phaseStep =
        sourceType === 'light'
          ? (dt * 92) / (14 + wavelengthUm * 44)
          : dt / ELECTRON_MARKER_TRAVEL_TIME_S;
      setWavePhase((current) => (current + phaseStep) % 1);
      appendHits(batchSize);
      frameRef.current = requestAnimationFrame(animate);
    };

    frameRef.current = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(frameRef.current);
      lastTimeRef.current = undefined;
    };
  }, [detectionRate, distribution.cdf, isPlaying, sourceType, wavelengthUm]);

  const measuredPeak = Math.max(...detectorState.counts, 0);
  const waveColor = sourceColor(sourceType, lightWavelengthNm);
  const sourceX = stageWidth * 0.08;
  const barrierX = stageWidth * 0.4;
  const stripX = stageWidth * 0.62;
  const histogramX = stripX + SCREEN_STRIP_WIDTH + 8;
  const histogramWidth = stageWidth - histogramX - 4;
  const openings =
    mode === 'one_slit'
      ? [[centerSlitY, centerSlitY + slitPixelHeight]]
      : [
          [upperSlitY, upperSlitY + slitPixelHeight],
          [lowerSlitY, lowerSlitY + slitPixelHeight],
        ];
  const solidParts = [SCREEN_TOP, ...openings.flat(), SCREEN_BOTTOM];

  const waveSpacing = 10 + wavelengthUm * 24;
  const waveReach = barrierX - sourceX - 6;
  const waveRadii = Array.from({ length: Math.ceil(waveReach / waveSpacing) + 1 }, (_, index) => (index + wavePhase) * waveSpacing).filter(
    (radius) => radius > 24 && radius < waveReach,
  );
  const electronCount = Math.min(12, detectionRate);
  const travellingElectrons = Array.from({ length: electronCount }, (_, index) => {
    const progress = (wavePhase + index / electronCount) % 1;
    return { x: sourceX + 30 + progress * (waveReach - 38), y: MIDDLE_Y + 6 + ((index % 3) - 1) * 24 };
  });

  // Thousands of dots, so redraw them only when a new one lands.
  const hitMarks = useMemo(
    () => detectorState.hits.map((hit) => <circle key={hit.id} cx={hit.x} cy={hit.y} r="1.8" />),
    [detectorState.hits],
  );

  const renderProfilePath = (values, xStart, xScale) =>
    values
      .map((value, index) => {
        const x = xStart + value * xScale;
        const y = SCREEN_TOP + (index / (values.length - 1)) * SCREEN_HEIGHT;
        return `${index === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`;
      })
      .join(' ');

  return (
    <section className="not-prose my-8 text-[var(--text-primary)]">
      <div ref={stageRef}>
        <svg
          viewBox={`0 0 ${stageWidth} ${STAGE_HEIGHT}`}
          className="mx-auto block h-auto w-full max-w-[56rem]"
          role="img"
          aria-label={`${sourceType === 'light' ? 'Light' : 'Electrons'} passing through ${mode === 'one_slit' ? 'one slit' : 'two slits'} to a screen, with ${detectorState.total} hits so far`}
          fontSize="14"
          fill="var(--text-primary)"
        >
          <text x={barrierX} y="16" textAnchor="middle">Barrier</text>
          <text x={stripX + SCREEN_STRIP_WIDTH / 2} y="16" textAnchor="middle">Screen</text>
          <text x={sourceX} y={MIDDLE_Y - 34} textAnchor="middle">Source</text>

          {sourceType === 'light' ? (
            <g fill="none" stroke={waveColor} strokeWidth="2">
              {waveRadii.map((radius) => {
                const across = radius * Math.cos(0.42);
                const up = radius * Math.sin(0.42);
                return (
                  <path
                    key={Math.round(radius / waveSpacing)}
                    d={`M${sourceX + across} ${MIDDLE_Y - up}A${radius} ${radius} 0 0 1 ${sourceX + across} ${MIDDLE_Y + up}`}
                    opacity={0.35 + (0.6 * detectionRate) / 30}
                  />
                );
              })}
            </g>
          ) : (
            <g fill={waveColor} fontSize="20" fontWeight="700" textAnchor="middle">
              {travellingElectrons.map(({ x, y }, index) => <text key={index} x={x} y={y}>?</text>)}
            </g>
          )}
          <circle cx={sourceX} cy={MIDDLE_Y} r="18" fill="var(--surface-elevated)" stroke="var(--text-primary)" strokeWidth="2.5" />
          <circle cx={sourceX} cy={MIDDLE_Y} r="8" fill={waveColor} />

          {Array.from({ length: solidParts.length / 2 }, (_, index) => (
            <rect key={index} x={barrierX - 5} width="10" y={solidParts[2 * index]} height={solidParts[2 * index + 1] - solidParts[2 * index]} />
          ))}

          <rect x={stripX} y={SCREEN_TOP} width={SCREEN_STRIP_WIDTH} height={SCREEN_HEIGHT} fill="var(--surface-plot)" stroke="var(--text-muted)" />
          <g transform={`translate(${stripX} 0)`} fill={waveColor}>{hitMarks}</g>

          <g fill={waveColor} opacity="0.4">
            {detectorState.counts.map((count, index) =>
              count > 0 ? (
                <rect
                  key={index}
                  x={histogramX}
                  y={SCREEN_TOP + index * (SCREEN_HEIGHT / BIN_COUNT) + 0.5}
                  width={(count / measuredPeak) * histogramWidth}
                  height={SCREEN_HEIGHT / BIN_COUNT - 1}
                />
              ) : null,
            )}
          </g>
          {distribution.referenceCurve ? (
            <path
              d={renderProfilePath(distribution.referenceCurve, histogramX, histogramWidth)}
              fill="none"
              stroke="var(--text-muted)"
              strokeWidth="2"
              strokeDasharray="6 5"
            />
          ) : null}
          <path
            d={renderProfilePath(distribution.predictionCurve, histogramX, histogramWidth)}
            fill="none"
            stroke="var(--text-primary)"
            strokeWidth="2"
          />
        </svg>
      </div>

      <PlotLegend
        className="mt-2"
        items={[
          { label: 'hits counted in each strip', color: waveColor, thick: true },
          { label: 'quantum prediction', color: 'var(--text-primary)' },
          ...(distribution.referenceCurve ? [{ label: 'ordinary particles', color: 'var(--text-muted)', dashed: true }] : []),
        ]}
      />
      <p className="type-supporting mt-2 mb-0">{getNarrative({ mode, sourceType })}</p>
      <ControlBar align="start" className="mt-3">
        <Segmented label="Source" value={sourceType} onChange={setSourceType} options={SOURCES} />
        <Segmented label="Openings" value={mode} onChange={setMode} options={MODES} />
        <PlayButton playing={isPlaying} onToggle={() => setIsPlaying((current) => !current)} />
        <Button type="button" variant="secondary" onClick={() => appendHits(100)}>Add 100 hits</Button>
        <Button type="button" variant="secondary" onClick={resetDetections}>Reset</Button>
      </ControlBar>
      <ControlBar align="start" className="mt-3 gap-x-8">
        <Slider
          label={<>Wavelength <i>λ</i></>}
          unit={sourceType === 'light' ? 'nm' : 'pm'}
          min={sourceType === 'light' ? MIN_WAVELENGTH_NM : MIN_DE_BROGLIE_WAVELENGTH_PM}
          max={sourceType === 'light' ? MAX_WAVELENGTH_NM : MAX_DE_BROGLIE_WAVELENGTH_PM}
          step={sourceType === 'light' ? 5 : 1}
          value={displayedWavelength}
          onChange={handleWavelengthChange}
        />
        {mode === 'one_slit' ? (
          <Slider
            label="Slit width"
            unit={slitMetricUnit}
            min={0.5}
            max={1.8}
            step={0.01}
            value={slitWidth}
            format={() => formatNumber(slitWidthMetric, 1)}
            onChange={setSlitWidth}
          />
        ) : (
          <Slider
            label={<>Slit separation <i>d</i></>}
            unit={slitMetricUnit}
            min={0.7}
            max={2.2}
            step={0.01}
            value={slitSeparation}
            format={() => formatNumber(slitSeparationMetric, 1)}
            onChange={setSlitSeparation}
          />
        )}
        <Slider label={sourceType === 'light' ? 'Photons per second' : 'Electrons per second'} min={1} max={30} value={detectionRate} onChange={setDetectionRate} />
      </ControlBar>
      <Readout variant="inline" className="mt-3 text-base tabular-nums">
        <Readout.Value label="Hits" value={detectorState.total.toLocaleString()} />
        {distribution.fringeSpacing === null ? null : (
          <Readout.Value label="Angle between bright stripes" value={`${distribution.fringeSpacing.toFixed(2)}°`} />
        )}
      </Readout>
    </section>
  );
}
