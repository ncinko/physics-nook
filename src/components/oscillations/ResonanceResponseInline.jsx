import React, { startTransition, useEffect, useEffectEvent, useRef, useState } from 'react';
import { ControlBar, PlayButton, Slider } from '../shared/InlineControls';
import { Readout } from '../shared/Readout';
import { usePlotWidth } from '../shared/usePlotWidth';
import { useAutoplay } from '../shared/useReducedMotion';

const MIN_FREQUENCY = 0.35;
const MAX_FREQUENCY = 1.85;
const NATURAL_FREQUENCY = 1.05;
const MIN_DAMPING = 0.03;
const MAX_DAMPING = 0.42;
const DEFAULT_DAMPING = 0.14;
const DEFAULT_FREQUENCY = 0.92;
const CURVE_SAMPLE_COUNT = 180;

const PLOT_HEIGHT = 280;
const MARGIN = { top: 32, right: 14, bottom: 44, left: 34 };

const STAGE = {
  width: 430,
  height: 330,
  centerX: 215,
  platformY: 272,
  platformWidth: 124,
  platformHeight: 22,
  rodBaseY: 272,
  rodHeight: 196,
};

const BASE_SHAKE_AMPLITUDE = 10;
const MANUAL_MAX_SHIFT = 42;
const BASE_FOLLOW_RATE = 18;
const AUTO_RESUME_DELAY = 2.6;
const AUTO_RESUME_BLEND_DURATION = 0.85;
const ROD_VISUAL_SCALE = 1;
const ROD_SEGMENTS = 28;
const X_TICKS = [0.4, 0.8, 1.2, 1.6];

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function formatNumber(value, digits = 2) {
  const fixed = value.toFixed(digits);
  return fixed === '-0.00' || fixed === '-0.0' ? fixed.slice(1) : fixed;
}

function getResponseFactor(frequency, dampingRatio) {
  const ratio = frequency / NATURAL_FREQUENCY;
  const denominator = Math.sqrt(
    (1 - ratio * ratio) * (1 - ratio * ratio) + (2 * dampingRatio * ratio) * (2 * dampingRatio * ratio),
  );

  return 1 / denominator;
}

function getPhaseLag(frequency, dampingRatio) {
  const ratio = frequency / NATURAL_FREQUENCY;
  return Math.atan2(2 * dampingRatio * ratio, 1 - ratio * ratio);
}

function getAutoTableState(frequency, dampingRatio, timeValue) {
  const responseFactor = getResponseFactor(frequency, dampingRatio);
  const phaseLag = getPhaseLag(frequency, dampingRatio);
  const angularFrequency = 2 * Math.PI * frequency;
  const tipAmplitude = BASE_SHAKE_AMPLITUDE * responseFactor;

  return {
    responseFactor,
    phaseLag,
    angularFrequency,
    baseShift: BASE_SHAKE_AMPLITUDE * Math.sin(angularFrequency * timeValue),
    tipShift: tipAmplitude * Math.sin(angularFrequency * timeValue - phaseLag),
    tipVelocity: angularFrequency * tipAmplitude * Math.cos(angularFrequency * timeValue - phaseLag),
  };
}

function getModeShapeAt(u) {
  const beta = 1.875104068711961;
  const sigma =
    (Math.cosh(beta) + Math.cos(beta)) /
    (Math.sinh(beta) + Math.sin(beta));
  const x = beta * u;
  const raw =
    Math.cosh(x) -
    Math.cos(x) -
    sigma * (Math.sinh(x) - Math.sin(x));
  const normalization =
    Math.cosh(beta) -
    Math.cos(beta) -
    sigma * (Math.sinh(beta) - Math.sin(beta));

  return raw / normalization;
}

function getModeSlopeAt(u) {
  const epsilon = 0.008;
  const before = clamp(u - epsilon, 0, 1);
  const after = clamp(u + epsilon, 0, 1);

  if (after === before) {
    return 0;
  }

  return (getModeShapeAt(after) - getModeShapeAt(before)) / (after - before);
}

function frequencyToPlotX(frequency, width) {
  return (
    MARGIN.left +
    ((frequency - MIN_FREQUENCY) / (MAX_FREQUENCY - MIN_FREQUENCY)) * (width - MARGIN.left - MARGIN.right)
  );
}

const CURVE_SAMPLES = Array.from({ length: CURVE_SAMPLE_COUNT + 1 }, (_, index) => {
  const frequency =
    MIN_FREQUENCY + (index / CURVE_SAMPLE_COUNT) * (MAX_FREQUENCY - MIN_FREQUENCY);

  return {
    frequency,
  };
});

function getYAxisConfig(maxResponse) {
  const paddedMax = Math.max(1, maxResponse * 1.06);
  const roughStep = paddedMax / 5;
  const exponent = 10 ** Math.floor(Math.log10(roughStep || 1));
  const normalized = roughStep / exponent;
  let niceFactor = 10;

  if (normalized <= 1) {
    niceFactor = 1;
  } else if (normalized <= 2) {
    niceFactor = 2;
  } else if (normalized <= 2.5) {
    niceFactor = 2.5;
  } else if (normalized <= 5) {
    niceFactor = 5;
  }

  const step = niceFactor * exponent;
  const yMax = Math.ceil(paddedMax / step) * step;
  const yTicks = [];

  for (let tick = 0; tick <= yMax + step * 0.1; tick += step) {
    yTicks.push(Number(tick.toFixed(6)));
  }

  return { yMax, yTicks };
}

function responseToPlotY(response, yMax) {
  return MARGIN.top + ((yMax - response) / yMax) * (PLOT_HEIGHT - MARGIN.top - MARGIN.bottom);
}

function buildRodGeometry(baseShift, tipBend) {
  const segmentLength = STAGE.rodHeight / ROD_SEGMENTS;
  const points = [
    {
      x: STAGE.centerX + baseShift,
      y: STAGE.rodBaseY,
    },
  ];

  for (let index = 1; index <= ROD_SEGMENTS; index += 1) {
    const uMid = (index - 0.5) / ROD_SEGMENTS;
    const slope =
      ((tipBend * ROD_VISUAL_SCALE) / STAGE.rodHeight) * getModeSlopeAt(uMid);
    const normalization = Math.sqrt(1 + slope * slope);
    const dx = (segmentLength * slope) / normalization;
    const dy = segmentLength / normalization;
    const previous = points[points.length - 1];

    points.push({
      x: previous.x + dx,
      y: previous.y - dy,
    });
  }

  return {
    path: points
      .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
      .join(' '),
    baseX: points[0].x,
    baseY: points[0].y,
    tipX: points[points.length - 1].x,
    tipY: points[points.length - 1].y,
  };
}

function getPointInStage(element, event) {
  const rect = element.getBoundingClientRect();
  const scaleX = STAGE.width / rect.width;
  const scaleY = STAGE.height / rect.height;

  return {
    x: (event.clientX - rect.left) * scaleX,
    y: (event.clientY - rect.top) * scaleY,
  };
}

function getRegimeCopy(frequency, isNearPeak) {
  if (isNearPeak) {
    return "Near resonance: each push arrives in time with the rod's own swing, so the motion builds up.";
  }

  if (frequency < NATURAL_FREQUENCY) {
    return 'Below resonance: the rod mostly follows the table and bends only a little.';
  }

  return 'Above resonance: the table shakes too quickly for the rod to keep up, so the rod lags behind and moves less.';
}

export default function ResonanceResponseInline() {
  const [driveFrequency, setDriveFrequency] = useState(DEFAULT_FREQUENCY);
  const [dampingRatio, setDampingRatio] = useState(DEFAULT_DAMPING);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useAutoplay();
  const playingRef = useRef(playing);
  const [isManualTableControl, setIsManualTableControl] = useState(false);
  const [manualFrame, setManualFrame] = useState({
    baseShift: 0,
    tipShift: 0,
  });
  const [plotRef, plotWidth] = usePlotWidth(260, 640);
  const stageRef = useRef(null);
  const lastTimestampRef = useRef(0);
  const timeRef = useRef(0);
  const driveFrequencyRef = useRef(DEFAULT_FREQUENCY);
  const dampingRatioRef = useRef(DEFAULT_DAMPING);
  const dragRef = useRef({
    active: false,
    pointerId: null,
  });
  const tableDragRef = useRef({
    active: false,
    pointerId: null,
    pointerOffsetX: 0,
  });
  const manualModeRef = useRef(false);
  const manualIdleElapsedRef = useRef(0);
  const handoffRef = useRef({
    active: false,
    elapsed: 0,
    fromBase: 0,
    fromTip: 0,
  });
  const manualMotionRef = useRef({
    baseShift: 0,
    targetShift: 0,
    tipShift: 0,
    tipVelocity: 0,
  });

  const updateFrequencyFromClientX = useEffectEvent((clientX) => {
    if (!plotRef.current) {
      return;
    }

    const rect = plotRef.current.getBoundingClientRect();
    const localX = (clientX - rect.left) * (plotWidth / rect.width);
    const fraction = (localX - MARGIN.left) / (plotWidth - MARGIN.left - MARGIN.right);
    const nextFrequency = MIN_FREQUENCY + fraction * (MAX_FREQUENCY - MIN_FREQUENCY);

    startTransition(() => {
      setDriveFrequency(clamp(nextFrequency, MIN_FREQUENCY, MAX_FREQUENCY));
    });
  });

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    manualModeRef.current = isManualTableControl;
  }, [isManualTableControl]);

  useEffect(() => {
    driveFrequencyRef.current = driveFrequency;
  }, [driveFrequency]);

  useEffect(() => {
    dampingRatioRef.current = dampingRatio;
  }, [dampingRatio]);

  useEffect(() => {
    let frameId = 0;

    const animate = (timestamp) => {
      if (!lastTimestampRef.current) {
        lastTimestampRef.current = timestamp;
      }

      const dt = Math.min((timestamp - lastTimestampRef.current) / 1000, 1 / 24);
      lastTimestampRef.current = timestamp;
      // Pausing stops the drive; the table can still be shaken by hand.
      if (playingRef.current) {
        timeRef.current += dt;
        setTime(timeRef.current);
      }

      if (manualModeRef.current) {
        const manual = manualMotionRef.current;
        const naturalAngularFrequency = 2 * Math.PI * NATURAL_FREQUENCY;
        const dampingCoefficient = 2 * dampingRatioRef.current * naturalAngularFrequency;
        const springCoefficient = naturalAngularFrequency * naturalAngularFrequency;
        const followAmount = clamp(dt * BASE_FOLLOW_RATE, 0, 1);
        manual.baseShift += (manual.targetShift - manual.baseShift) * followAmount;

        const tipAcceleration =
          springCoefficient * (manual.baseShift - manual.tipShift) -
          dampingCoefficient * manual.tipVelocity;
        manual.tipVelocity += tipAcceleration * dt;
        manual.tipShift += manual.tipVelocity * dt;

        setManualFrame({
          baseShift: manual.baseShift,
          tipShift: manual.tipShift,
        });

        if (tableDragRef.current.active) {
          manualIdleElapsedRef.current = 0;
        } else {
          manualIdleElapsedRef.current += dt;

          if (manualIdleElapsedRef.current >= AUTO_RESUME_DELAY) {
            handoffRef.current = {
              active: true,
              elapsed: 0,
              fromBase: manual.baseShift,
              fromTip: manual.tipShift,
            };
            manualIdleElapsedRef.current = 0;
            manualModeRef.current = false;
            setIsManualTableControl(false);
          }
        }
      } else if (handoffRef.current.active) {
        const autoState = getAutoTableState(
          driveFrequencyRef.current,
          dampingRatioRef.current,
          timeRef.current,
        );
        handoffRef.current.elapsed += dt;
        const progress = clamp(
          handoffRef.current.elapsed / AUTO_RESUME_BLEND_DURATION,
          0,
          1,
        );
        const eased = progress * progress * (3 - 2 * progress);

        setManualFrame({
          baseShift:
            handoffRef.current.fromBase +
            (autoState.baseShift - handoffRef.current.fromBase) * eased,
          tipShift:
            handoffRef.current.fromTip +
            (autoState.tipShift - handoffRef.current.fromTip) * eased,
        });

        if (progress >= 1) {
          handoffRef.current.active = false;
        }
      }

      frameId = window.requestAnimationFrame(animate);
    };

    frameId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, []);

  const updateTableTargetFromPointer = useEffectEvent((event) => {
    if (!stageRef.current) {
      return;
    }

    const point = getPointInStage(stageRef.current, event);
    const restPlatformX = STAGE.centerX - STAGE.platformWidth / 2;
    const nextPlatformX = clamp(
      point.x - tableDragRef.current.pointerOffsetX,
      restPlatformX - MANUAL_MAX_SHIFT,
      restPlatformX + MANUAL_MAX_SHIFT,
    );

    manualMotionRef.current.targetShift = nextPlatformX - restPlatformX;
  });

  const handlePointerDown = (event) => {
    event.preventDefault();

    dragRef.current = {
      active: true,
      pointerId: event.pointerId,
    };

    plotRef.current?.setPointerCapture?.(event.pointerId);
    updateFrequencyFromClientX(event.clientX);
  };

  const handlePointerMove = (event) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== event.pointerId) {
      return;
    }

    updateFrequencyFromClientX(event.clientX);
  };

  const finishPointerDrag = (event) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== event.pointerId) {
      return;
    }

    dragRef.current = {
      active: false,
      pointerId: null,
    };

    plotRef.current?.releasePointerCapture?.(event.pointerId);
  };

  const handleKeyDown = (event) => {
    const keySteps = {
      ArrowLeft: -0.02,
      ArrowDown: -0.02,
      ArrowRight: 0.02,
      ArrowUp: 0.02,
      PageDown: -0.08,
      PageUp: 0.08,
    };

    if (event.key === 'Home') {
      event.preventDefault();
      setDriveFrequency(MIN_FREQUENCY);
      return;
    }

    if (event.key === 'End') {
      event.preventDefault();
      setDriveFrequency(MAX_FREQUENCY);
      return;
    }

    const delta = keySteps[event.key];

    if (delta === undefined) {
      return;
    }

    event.preventDefault();
    setDriveFrequency((current) => clamp(current + delta, MIN_FREQUENCY, MAX_FREQUENCY));
  };

  const responseFactor = getResponseFactor(driveFrequency, dampingRatio);
  const phaseLag = getPhaseLag(driveFrequency, dampingRatio);
  const phaseLagDegrees = (phaseLag * 180) / Math.PI;
  const autoState = getAutoTableState(driveFrequency, dampingRatio, time);
  const autoBaseShift = autoState.baseShift;
  const autoTipAbsoluteShift = autoState.tipShift;
  const autoTipVelocity = autoState.tipVelocity;
  const baseShift =
    isManualTableControl || handoffRef.current.active ? manualFrame.baseShift : autoBaseShift;
  const tipAbsoluteShift =
    isManualTableControl || handoffRef.current.active ? manualFrame.tipShift : autoTipAbsoluteShift;
  const tipBend = tipAbsoluteShift - baseShift;
  const relativeBendAmplitude =
    BASE_SHAKE_AMPLITUDE *
    Math.sqrt(
      responseFactor * responseFactor +
        1 -
        2 * responseFactor * Math.cos(phaseLag),
    );
  const maxCurveResponse = Math.max(
    responseFactor,
    ...CURVE_SAMPLES.map((sample) => getResponseFactor(sample.frequency, dampingRatio)),
  );
  const { yMax, yTicks } = getYAxisConfig(maxCurveResponse);
  const toX = (frequency) => frequencyToPlotX(frequency, plotWidth);
  const toY = (response) => responseToPlotY(response, yMax);
  const curvePath = CURVE_SAMPLES.map(({ frequency }, index) =>
    `${index === 0 ? 'M' : 'L'} ${toX(frequency).toFixed(1)} ${toY(getResponseFactor(frequency, dampingRatio)).toFixed(1)}`,
  ).join(' ');
  const pointX = toX(driveFrequency);
  const pointY = toY(responseFactor);
  const naturalX = toX(NATURAL_FREQUENCY);
  const liveRod = buildRodGeometry(baseShift, tipBend);
  const positiveEnvelope = buildRodGeometry(0, relativeBendAmplitude);
  const negativeEnvelope = buildRodGeometry(0, -relativeBendAmplitude);
  const platformX = STAGE.centerX - STAGE.platformWidth / 2 + baseShift;
  const floorY = STAGE.platformY + STAGE.platformHeight + 16;

  const handleTablePointerDown = (event) => {
    if (event.button !== 0 || !stageRef.current) {
      return;
    }

    event.preventDefault();
    handoffRef.current.active = false;
    manualIdleElapsedRef.current = 0;

    const currentBaseShift = manualModeRef.current ? manualMotionRef.current.baseShift : autoBaseShift;
    const currentTipShift = manualModeRef.current ? manualMotionRef.current.tipShift : autoTipAbsoluteShift;
    const currentTipVelocity = manualModeRef.current ? manualMotionRef.current.tipVelocity : autoTipVelocity;
    const point = getPointInStage(stageRef.current, event);
    const currentPlatformX = STAGE.centerX - STAGE.platformWidth / 2 + currentBaseShift;

    manualMotionRef.current = {
      baseShift: currentBaseShift,
      targetShift: currentBaseShift,
      tipShift: currentTipShift,
      tipVelocity: currentTipVelocity,
    };

    setManualFrame({
      baseShift: currentBaseShift,
      tipShift: currentTipShift,
    });
    setIsManualTableControl(true);
    manualModeRef.current = true;

    tableDragRef.current = {
      active: true,
      pointerId: event.pointerId,
      pointerOffsetX: point.x - currentPlatformX,
    };

    stageRef.current.setPointerCapture?.(event.pointerId);
    updateTableTargetFromPointer(event);
  };

  const handleTablePointerMove = (event) => {
    if (!tableDragRef.current.active || tableDragRef.current.pointerId !== event.pointerId) {
      return;
    }

    event.preventDefault();
    updateTableTargetFromPointer(event);
  };

  const finishTablePointerDrag = (event) => {
    if (!tableDragRef.current.active || tableDragRef.current.pointerId !== event.pointerId) {
      return;
    }

    tableDragRef.current = {
      active: false,
      pointerId: null,
      pointerOffsetX: 0,
    };

    manualMotionRef.current.targetShift = 0;
    manualIdleElapsedRef.current = 0;
    stageRef.current?.releasePointerCapture?.(event.pointerId);
  };

  return (
    <section className="not-prose my-8 text-[var(--text-primary)]">
      <div className="grid items-start gap-6 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div
          ref={plotRef}
          role="slider"
          tabIndex={0}
          aria-label="Drive frequency along the resonance curve"
          aria-valuemin={MIN_FREQUENCY}
          aria-valuemax={MAX_FREQUENCY}
          aria-valuenow={Number(formatNumber(driveFrequency))}
          aria-valuetext={`${formatNumber(driveFrequency)} hertz`}
          className="cursor-ew-resize touch-pan-y select-none rounded-[var(--radius-control)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-blue)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)]"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishPointerDrag}
          onPointerCancel={finishPointerDrag}
          onKeyDown={handleKeyDown}
          onDragStart={(event) => event.preventDefault()}
        >
          <svg
            viewBox={`0 0 ${plotWidth} ${PLOT_HEIGHT}`}
            className="pointer-events-none block h-auto w-full rounded-[var(--radius-control)] bg-[var(--surface-plot)]"
            aria-hidden="true"
            fontSize="13"
          >
            {yTicks.map((tick) => (
              <g key={tick}>
                <line
                  x1={MARGIN.left}
                  x2={plotWidth - MARGIN.right}
                  y1={toY(tick)}
                  y2={toY(tick)}
                  stroke={tick === 0 ? 'var(--text-muted)' : 'var(--grid-line)'}
                  opacity={tick === 0 ? 0.8 : 0.6}
                />
                <text x={MARGIN.left - 8} y={toY(tick) + 4} textAnchor="end" fill="var(--text-muted)">
                  {formatNumber(tick, Number.isInteger(tick) ? 0 : 1)}
                </text>
              </g>
            ))}
            {X_TICKS.map((tick) => (
              <text key={tick} x={toX(tick)} y={PLOT_HEIGHT - MARGIN.bottom + 17} textAnchor="middle" fill="var(--text-muted)">
                {formatNumber(tick, 1)}
              </text>
            ))}
            <text x={(MARGIN.left + plotWidth - MARGIN.right) / 2} y={PLOT_HEIGHT - 8} textAnchor="middle" fill="var(--text-muted)">
              Drive frequency <tspan fontStyle="italic">f</tspan> (Hz)
            </text>

            <line x1={naturalX} x2={naturalX} y1={MARGIN.top} y2={toY(0)} stroke="var(--text-muted)" strokeDasharray="5 6" />
            <text x={naturalX + 7} y={toY(0) - 8} fill="var(--text-muted)">natural frequency</text>
            <path d={curvePath} fill="none" stroke="var(--accent-blue)" strokeWidth="3" strokeLinejoin="round" />
            <line x1={pointX} x2={pointX} y1={pointY} y2={toY(0)} stroke="var(--accent-red)" strokeWidth="2" />
            <circle cx={pointX} cy={pointY} r="8" fill="var(--accent-red)" />
            <text x={MARGIN.left} y={MARGIN.top - 12} fill="var(--accent-blue)" fontWeight="600">
              Tip motion ÷ table motion
            </text>
          </svg>
        </div>

        <svg
          ref={stageRef}
          viewBox={`0 0 ${STAGE.width} ${STAGE.height}`}
          className="mx-auto block h-auto w-full max-w-sm select-none"
          role="img"
          aria-label="A flexible rod standing on a table that shakes from side to side"
          onPointerMove={handleTablePointerMove}
          onPointerUp={finishTablePointerDrag}
          onPointerCancel={finishTablePointerDrag}
          onDragStart={(event) => event.preventDefault()}
        >
          <line x1="40" x2={STAGE.width - 40} y1={floorY} y2={floorY} stroke="var(--text-primary)" strokeWidth="3" />
          <g fill="none" stroke="var(--accent-red)" strokeWidth="7" strokeLinecap="round" opacity="0.22">
            <path d={negativeEnvelope.path} />
            <path d={positiveEnvelope.path} />
          </g>
          <g className="cursor-grab touch-none active:cursor-grabbing" onPointerDown={handleTablePointerDown}>
            <circle cx={platformX + 24} cy={floorY - 8} r="7" fill="var(--text-primary)" />
            <circle cx={platformX + STAGE.platformWidth - 24} cy={floorY - 8} r="7" fill="var(--text-primary)" />
            <rect
              x={platformX}
              y={STAGE.platformY}
              width={STAGE.platformWidth}
              height={STAGE.platformHeight}
              rx="4"
              fill="var(--surface-elevated)"
              stroke="var(--text-primary)"
              strokeWidth="2.5"
            />
          </g>
          <path d={liveRod.path} fill="none" stroke="var(--accent-blue)" strokeWidth="8" strokeLinecap="round" />
          <circle cx={liveRod.tipX} cy={liveRod.tipY} r="8" fill="var(--accent-red)" />
        </svg>
      </div>

      <p className="type-supporting mt-3 mb-0">
        {isManualTableControl
          ? 'You are shaking the table. Let go, and the drive takes over again.'
          : getRegimeCopy(driveFrequency, responseFactor > 0.7 * maxCurveResponse)}
      </p>
      <ControlBar align="start" className="mt-3 gap-x-8">
        <PlayButton playing={playing} onToggle={() => setPlaying((current) => !current)} />
        <Slider
          label="Damping"
          min={MIN_DAMPING}
          max={MAX_DAMPING}
          step={0.01}
          value={dampingRatio}
          format={formatNumber}
          onChange={setDampingRatio}
        />
        <Readout variant="inline" className="text-base tabular-nums">
          <Readout.Value label={<>Drive frequency <i>f</i></>} value={formatNumber(driveFrequency)} unit="Hz" />
          <Readout.Value label="Tip motion ÷ table motion" value={formatNumber(responseFactor)} />
          <Readout.Value label="Lag" value={`${formatNumber(phaseLagDegrees, 0)}°`} />
        </Readout>
      </ControlBar>
      <p className="type-supporting mt-2 mb-0">Drag along the curve to change the drive frequency, or drag the table to shake it yourself.</p>
    </section>
  );
}
