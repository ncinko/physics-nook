import React, { useEffect, useMemo, useRef, useState } from 'react';
import { wavelengthToHex } from '../../lib/aurora/spectrum';
import { Button, ControlBar, PlayButton, Segmented, Slider } from '../shared/InlineControls';
import { Readout } from '../shared/Readout';
import { usePlotWidth } from '../shared/usePlotWidth';
import { useAutoplay } from '../shared/useReducedMotion';

const H_EV_PHZ = 4.135667696;
const MIN_FREQUENCY = 0.35;
const MAX_FREQUENCY = 1.85;
const MAX_VISIBLE_PHOTONS = 28;
const MAX_VISIBLE_ELECTRONS = 40;

// The particles move in these units. Across, the scene stretches to the width it is shown at.
const STAGE = {
  width: 640,
  height: 300,
  sourceX: 52,
  beamY: 118,
  cathodeX: 226,
  collectorX: 560,
  plateTop: 48,
  plateBottom: 188,
  wireY: 250,
  meterX: 480,
  batteryX: 320,
};

const LIGHT_SPEED_NM_PHZ = 299.79;

const MATERIALS = [
  { id: 'sodium', label: 'Sodium', symbol: 'Na', workFunction: 2.28 },
  { id: 'calcium', label: 'Calcium', symbol: 'Ca', workFunction: 2.9 },
  { id: 'zinc', label: 'Zinc', symbol: 'Zn', workFunction: 4.3 },
];

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

const formatNumber = (value, digits = 2) => {
  const fixed = value.toFixed(digits);
  return fixed === '-0.00' || fixed === '-0.0' ? fixed.slice(1) : fixed;
};

/** What the eye would call this light, and a color to draw it in. Light we cannot see borrows the nearest one we can. */
const describeLight = (frequency) => {
  const wavelength = LIGHT_SPEED_NM_PHZ / frequency;
  const name =
    wavelength > 700 ? 'infrared'
      : wavelength > 620 ? 'red'
        : wavelength > 590 ? 'orange'
          : wavelength > 565 ? 'yellow'
            : wavelength > 495 ? 'green'
              : wavelength > 450 ? 'blue'
                : wavelength > 400 ? 'violet'
                  : 'ultraviolet';
  const pure = wavelengthToHex(clamp(wavelength, 410, 680));
  return { name, color: `color-mix(in srgb, ${pure} 78%, var(--text-primary))` };
};

const buildSnapshot = (photons, electrons, totals) => ({
  photons: photons.map((photon) => ({ ...photon })),
  electrons: electrons.map((electron) => ({ ...electron })),
  cathodeFlash: totals.cathodeFlash,
  collectedTotal: totals.collectedTotal,
  emittedTotal: totals.emittedTotal,
  meterLevel: totals.meterLevel,
});

const getStatusSummary = ({
  aboveThreshold,
  collectorVoltage,
  maxKineticEnergy,
  materialLabel,
  photonEnergy,
  workFunction,
}) => {
  if (!aboveThreshold) {
    return `Each photon carries ${formatNumber(photonEnergy)} eV, but ${materialLabel.toLowerCase()} needs ${formatNumber(workFunction)} eV to release an electron. Brighter light only brings more photons that are too weak.`;
  }
  if (-collectorVoltage >= maxKineticEnergy) {
    return 'Electrons still leave the metal, but the voltage turns even the fastest ones back. The current is zero.';
  }
  if (collectorVoltage < 0) {
    return 'The negative voltage turns the slower electrons back, so only the faster ones reach the collector.';
  }
  return 'Every photon has enough energy to release an electron. Brighter light releases more of them, but no faster.';
};

export default function PhotoelectricInlineLab() {
  const [materialId, setMaterialId] = useState('sodium');
  const [frequency, setFrequency] = useState(0.72);
  const [intensity, setIntensity] = useState(0.95);
  const [collectorVoltage, setCollectorVoltage] = useState(0);
  const [isPlaying, setIsPlaying] = useAutoplay();
  const [stageRef, stageWidth] = usePlotWidth(300, STAGE.width);
  const [snapshot, setSnapshot] = useState({
    photons: [],
    electrons: [],
    cathodeFlash: 0,
    collectedTotal: 0,
    emittedTotal: 0,
    meterLevel: 0,
  });

  const frameRef = useRef();
  const lastTimeRef = useRef();
  const photonCarryRef = useRef(0);
  const particleIdRef = useRef(0);
  const photonsRef = useRef([]);
  const electronsRef = useRef([]);
  const totalsRef = useRef({
    cathodeFlash: 0,
    collectedTotal: 0,
    emittedTotal: 0,
    meterLevel: 0,
  });

  const material = useMemo(
    () => MATERIALS.find((entry) => entry.id === materialId) ?? MATERIALS[0],
    [materialId],
  );

  const metrics = useMemo(() => {
    const photonEnergy = frequency * H_EV_PHZ;
    const maxKineticEnergy = Math.max(0, photonEnergy - material.workFunction);
    return { photonEnergy, maxKineticEnergy, aboveThreshold: maxKineticEnergy > 0 };
  }, [frequency, material.workFunction]);

  const light = describeLight(frequency);
  const toX = (x) => (x / STAGE.width) * stageWidth;
  const statusSummary = getStatusSummary({
    aboveThreshold: metrics.aboveThreshold,
    collectorVoltage,
    maxKineticEnergy: metrics.maxKineticEnergy,
    materialLabel: material.label,
    photonEnergy: metrics.photonEnergy,
    workFunction: material.workFunction,
  });
  // The needle sweeps from upper left to upper right.
  const needleAngle = (-150 + snapshot.meterLevel * 120) * (Math.PI / 180);

  const resetLab = () => {
    photonsRef.current = [];
    electronsRef.current = [];
    totalsRef.current = {
      cathodeFlash: 0,
      collectedTotal: 0,
      emittedTotal: 0,
      meterLevel: 0,
    };
    photonCarryRef.current = 0;
    particleIdRef.current = 0;
    lastTimeRef.current = undefined;
    setSnapshot(buildSnapshot(photonsRef.current, electronsRef.current, totalsRef.current));
  };

  useEffect(() => {
    resetLab();
  }, [materialId]);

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
      const spawnRate = 3 + intensity * 12;
      const rawBatch = photonCarryRef.current + spawnRate * dt;
      const batchSize = Math.floor(rawBatch);
      photonCarryRef.current = rawBatch - batchSize;

      if (batchSize > 0) {
        const newPhotons = Array.from({ length: batchSize }, () => ({
          id: particleIdRef.current++,
          x: STAGE.sourceX + 18 + Math.random() * 10,
          y: STAGE.beamY + (Math.random() - 0.5) * (40 + intensity * 24),
          speed: 150,
        }));
        photonsRef.current = [...photonsRef.current, ...newPhotons].slice(-MAX_VISIBLE_PHOTONS);
      }

      const nextPhotons = [];
      const nextElectrons = [];

      photonsRef.current.forEach((photon) => {
        const nextX = photon.x + photon.speed * dt;

        if (nextX < STAGE.cathodeX - 4) {
          nextPhotons.push({ ...photon, x: nextX });
          return;
        }

        totalsRef.current.cathodeFlash = 1;

        if (!metrics.aboveThreshold) {
          return;
        }

        totalsRef.current.emittedTotal += 1;
        const retardingVoltage = Math.max(0, -collectorVoltage);
        const sampledEnergy = metrics.maxKineticEnergy * (0.18 + 0.82 * Math.random());
        const reachesCollector = collectorVoltage >= 0 || sampledEnergy > retardingVoltage;

        nextElectrons.push({
          id: particleIdRef.current++,
          x: STAGE.cathodeX + 14,
          y: STAGE.beamY + (Math.random() - 0.5) * 60,
          vx: 82 + metrics.maxKineticEnergy * 42 + Math.max(collectorVoltage, 0) * 18,
          vy: (Math.random() - 0.5) * 18,
          ax: reachesCollector
            ? Math.max(collectorVoltage, 0) * 28
            : -(125 + retardingVoltage * 56),
          drift: (Math.random() - 0.5) * 0.8,
          fate: reachesCollector ? 'collect' : 'return',
        });
      });

      let collectedThisFrame = 0;

      electronsRef.current = [...electronsRef.current, ...nextElectrons]
        .map((electron) => {
          const vx = electron.vx + electron.ax * dt;
          const x = electron.x + vx * dt;
          const vy = electron.vy * 0.98 + (STAGE.beamY - electron.y) * 0.03 * dt;
          const y = electron.y + vy * dt * 10 + electron.drift;

          return {
            ...electron,
            x,
            y,
            vx,
            vy,
          };
        })
        .filter((electron) => {
          if (electron.fate === 'collect' && electron.x >= STAGE.collectorX - 4) {
            totalsRef.current.collectedTotal += 1;
            collectedThisFrame += 1;
            return false;
          }

          if (electron.fate === 'return' && electron.x <= STAGE.cathodeX + 12 && electron.vx < 0) {
            return false;
          }

          return (
            electron.x > STAGE.cathodeX - 8 &&
            electron.x < STAGE.collectorX + 24 &&
            electron.y > STAGE.plateTop + 10 &&
            electron.y < STAGE.plateBottom - 10
          );
        })
        .slice(-MAX_VISIBLE_ELECTRONS);

      photonsRef.current = nextPhotons.slice(-MAX_VISIBLE_PHOTONS);
      totalsRef.current.cathodeFlash = Math.max(0, totalsRef.current.cathodeFlash - dt * 3.6);
      totalsRef.current.meterLevel = clamp(
        totalsRef.current.meterLevel * Math.exp(-dt * 2) + collectedThisFrame * 0.08,
        0,
        1,
      );
      setSnapshot(buildSnapshot(photonsRef.current, electronsRef.current, totalsRef.current));
      frameRef.current = requestAnimationFrame(animate);
    };

    frameRef.current = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(frameRef.current);
      lastTimeRef.current = undefined;
    };
  }, [collectorVoltage, frequency, intensity, isPlaying, metrics.aboveThreshold, metrics.maxKineticEnergy]);

  return (
    <section className="not-prose my-8 text-[var(--text-primary)]">
      <div ref={stageRef}>
        <svg
          viewBox={`0 0 ${stageWidth} ${STAGE.height}`}
          className="mx-auto block h-auto w-full max-w-[52rem]"
          role="img"
          aria-label={`A lamp shines ${light.name} light on a ${material.label.toLowerCase()} plate inside a glass tube, and a meter shows the current of released electrons`}
          fontSize="14"
          fill="var(--text-primary)"
        >
          {/* The circuit: battery and meter complete the loop outside the tube. */}
          <g fill="none" stroke="var(--text-primary)" strokeWidth="2.5" strokeLinejoin="round">
            <path d={`M${toX(STAGE.cathodeX)} ${STAGE.plateBottom}V${STAGE.wireY}H${toX(STAGE.batteryX) - 6}`} />
            <path d={`M${toX(STAGE.batteryX) + 6} ${STAGE.wireY}H${toX(STAGE.collectorX)}V${STAGE.plateBottom}`} />
            <line x1={toX(STAGE.batteryX) - 6} x2={toX(STAGE.batteryX) - 6} y1={STAGE.wireY - 18} y2={STAGE.wireY + 18} />
            <line x1={toX(STAGE.batteryX) + 6} x2={toX(STAGE.batteryX) + 6} y1={STAGE.wireY - 10} y2={STAGE.wireY + 10} strokeWidth="5" />
            <rect
              x={toX(STAGE.cathodeX) - 26}
              y={STAGE.plateTop - 18}
              width={toX(STAGE.collectorX) - toX(STAGE.cathodeX) + 52}
              height={STAGE.plateBottom - STAGE.plateTop + 36}
              rx="24"
              stroke="var(--text-muted)"
              strokeWidth="1.5"
            />
          </g>
          <text x={toX(STAGE.batteryX)} y={STAGE.wireY + 38} textAnchor="middle">{formatNumber(collectorVoltage, 1).replace('-', '−')} V</text>

          <g transform={`translate(${toX(STAGE.meterX)} ${STAGE.wireY})`}>
            <circle r="26" fill="var(--surface-elevated)" stroke="var(--text-primary)" strokeWidth="2.5" />
            <line x2={Math.cos(needleAngle) * 20} y2={Math.sin(needleAngle) * 20} stroke="var(--accent-red)" strokeWidth="2.5" strokeLinecap="round" />
            <circle r="3" />
            <text y="43" textAnchor="middle">Current</text>
          </g>

          {intensity > 0 ? (
            <path
              d={`M${toX(STAGE.sourceX)} ${STAGE.beamY - 12}L${toX(STAGE.cathodeX)} ${STAGE.beamY - 34}V${STAGE.beamY + 34}L${toX(STAGE.sourceX)} ${STAGE.beamY + 12}Z`}
              fill={light.color}
              opacity={0.06 + intensity * 0.18}
            />
          ) : null}
          <g transform={`translate(${toX(STAGE.sourceX)} ${STAGE.beamY})`} stroke="var(--text-primary)" strokeWidth="2.5">
            <line y1="20" y2="70" />
            <line x1="-18" x2="18" y1="70" y2="70" />
            <circle r="20" fill="var(--surface-elevated)" />
            <circle r="10" fill={light.color} stroke="none" opacity={0.25 + intensity * 0.75} />
          </g>
          <text x={Math.max(38, toX(STAGE.sourceX))} y={STAGE.beamY - 32} textAnchor="middle">{light.name[0].toUpperCase() + light.name.slice(1)}</text>

          <g fill="var(--surface-elevated)" stroke="var(--text-primary)" strokeWidth="2.5">
            <rect x={toX(STAGE.cathodeX) - 5} y={STAGE.plateTop} width="10" height={STAGE.plateBottom - STAGE.plateTop} rx="2" />
            <rect x={toX(STAGE.collectorX) - 5} y={STAGE.plateTop} width="10" height={STAGE.plateBottom - STAGE.plateTop} rx="2" />
          </g>
          <text x={toX(STAGE.cathodeX)} y="20" textAnchor="middle">{material.label}</text>
          <text x={toX(STAGE.collectorX)} y="20" textAnchor="middle">Collector</text>

          <g fill={light.color}>
            {snapshot.photons.map((photon) => (
              <circle key={photon.id} cx={toX(photon.x)} cy={photon.y} r="4.5" />
            ))}
          </g>
          <g fill="var(--accent-blue)">
            {snapshot.electrons.map((electron) => (
              <circle key={electron.id} cx={toX(electron.x)} cy={electron.y} r="4" />
            ))}
          </g>
        </svg>
      </div>

      <p className="type-supporting mt-2 mb-0">{statusSummary}</p>
      <ControlBar align="start" className="mt-3">
        <Segmented
          label="Metal"
          value={materialId}
          onChange={setMaterialId}
          options={MATERIALS.map(({ id, label }) => ({ value: id, label }))}
        />
        <PlayButton playing={isPlaying} onToggle={() => setIsPlaying((current) => !current)} />
        <Button type="button" variant="secondary" onClick={resetLab}>Reset</Button>
      </ControlBar>
      <ControlBar align="start" className="mt-3 gap-x-8">
        <Slider
          label={<>Frequency <i>f</i></>}
          unit={<>10<sup>14</sup> Hz</>}
          min={MIN_FREQUENCY}
          max={MAX_FREQUENCY}
          step={0.01}
          value={frequency}
          format={(value) => formatNumber(value * 10, 1)}
          onChange={setFrequency}
        />
        <Slider label="Intensity" min={0} max={1} step={0.01} value={intensity} format={(value) => `${Math.round(value * 100)}%`} onChange={setIntensity} />
        <Slider
          label="Collector voltage"
          unit="V"
          min={-6}
          max={0}
          step={0.1}
          value={collectorVoltage}
          format={(value) => formatNumber(value, 1).replace('-', '−')}
          onChange={setCollectorVoltage}
        />
      </ControlBar>
      <Readout variant="inline" className="mt-3 text-base tabular-nums">
        <Readout.Value label={<>Photon energy <i>hf</i></>} value={formatNumber(metrics.photonEnergy)} unit="eV" />
        <Readout.Value label={<>Work function <i>Φ</i></>} value={formatNumber(material.workFunction)} unit="eV" />
        {metrics.aboveThreshold ? (
          <>
            <Readout.Value label={<><i>K</i><sub>max</sub></>} value={formatNumber(metrics.maxKineticEnergy)} unit="eV" />
            <Readout.Value label="Stopping potential" value={formatNumber(metrics.maxKineticEnergy)} unit="V" />
          </>
        ) : null}
      </Readout>
    </section>
  );
}
