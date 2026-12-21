/**
 * Vernier sensor identities and their conversion to physical units.
 *
 * An NGIO interface reports a numeric sensor ID per channel (the auto-ID
 * resistor / DDS memory on the sensor cable). That ID is what tells us a
 * Motion Detector is plugged into DIG1 rather than, say, a photogate — the two
 * are wired identically and differ only in how their samples must be read.
 *
 * Adding a future Vernier activity should mean adding an entry here plus a
 * unit conversion, and nothing in the transport or session layers.
 */

import { NGIO_CHANNEL_ID, NGIO_EDGE_TICK_SECONDS, NGIO_SAMPLING_MODE } from './ngioPackets.ts';

export type SensorKind = 'motion' | 'photogate' | 'analog' | 'digital-count' | 'unsupported';

export interface VernierSensor {
  sensorId: number;
  name: string;
  kind: SensorKind;
  /** Physical unit of the value `toPhysical` returns. */
  unit: string;
  /** Channels this sensor is legal on. */
  channels: readonly number[];
  /** Sampling mode the interface must be put into for this sensor. */
  samplingMode: number;
  /**
   * Raw device counts to physical units. For the sonar the raw value is the
   * ping-to-echo round trip in capture-clock ticks, so distance is half the
   * round trip times the speed of sound.
   */
  toPhysical: (raw: number, context: SensorContext) => number;
}

export interface SensorContext {
  /** Ambient air temperature in Celsius. */
  airTemperatureC: number;
  /**
   * One-point installation correction, applied after the physics. 1 means the
   * detector is trusted as it reads. The calibrate screen sets it when the
   * number on screen does not match a tape measure; see `lib/vernier/calibration`.
   *
   * Required rather than optional on purpose: an optional field defaulted with
   * `?? 1` at each use is how a default quietly goes missing.
   */
  distanceScale: number;
}

export const DEFAULT_SENSOR_CONTEXT: SensorContext = { airTemperatureC: 20, distanceScale: 1 };

/**
 * Speed of sound in dry air. The temperature term matters more than it looks:
 * between a cold and a warm room the speed shifts about 2%, which is 4 cm at
 * 2 m — bigger than the detector's own 1 mm resolution and big enough to bias
 * a graph-matching score. Exposed rather than hardcoded so an activity that
 * has a temperature probe attached can feed the real value in.
 */
export const speedOfSound = (airTemperatureC: number): number =>
  331.3 * Math.sqrt(1 + airTemperatureC / 273.15);

/**
 * Motion Detector (MD-BTD) and the older MD-DIN, which share a sensor ID
 * family. Range 0.15-6.0 m, resolution about 1 mm, 20 Hz optimum and 30 Hz
 * maximum per the sensor manual.
 */
export const MOTION_DETECTOR_SENSOR_IDS = [2, 69] as const;

export const MOTION_DETECTOR_RANGE = { minMeters: 0.15, maxMeters: 6.0 } as const;

/**
 * Photogate (VPG-BTD). UNVERIFIED: 4 is the ID Vernier's sensor map gives the
 * Photogate, but unlike the Motion Detector's 2 and 69 it has not yet been read
 * back from real hardware. If a gate is reported as "Unrecognised sensor (ID n)",
 * n is the number to put here.
 */
export const PHOTOGATE_SENSOR_IDS = [4] as const;

/**
 * Force Plate (FP-BTA), ID read from real hardware. These constants are for the
 * -800 / +3500 N range; the other range is not supported.
 *
 * PROVISIONAL, from a few captures of one plate: the empty reading wandered
 * between about 13086 and 13118, and the slope comes from a person of roughly
 * known weight (a 1 kg step agreed within 4%). Zero and the known-weight
 * calibration in Sensor Lab correct both.
 */
export const FORCE_PLATE_SENSOR_ID = 51;
export const FORCE_PLATE_EMPTY_RAW = 13100;
export const FORCE_PLATE_NEWTONS_PER_COUNT = 0.0748;

export const isForceSensor = (sensorId: number): boolean => sensorId === FORCE_PLATE_SENSOR_ID;

const motionToMeters = (raw: number, context: SensorContext): number =>
  ((raw * NGIO_EDGE_TICK_SECONDS * speedOfSound(context.airTemperatureC)) / 2) *
  context.distanceScale;

export const VERNIER_SENSORS: readonly VernierSensor[] = [
  {
    sensorId: FORCE_PLATE_SENSOR_ID,
    name: 'Force Plate',
    kind: 'analog',
    unit: 'N',
    channels: [NGIO_CHANNEL_ID.ANALOG1, NGIO_CHANNEL_ID.ANALOG2],
    samplingMode: NGIO_SAMPLING_MODE.PERIODIC_LEVEL_SNAPSHOT,
    toPhysical: (raw) => (raw - FORCE_PLATE_EMPTY_RAW) * FORCE_PLATE_NEWTONS_PER_COUNT,
  },
  {
    sensorId: 2,
    name: 'Motion Detector',
    kind: 'motion',
    unit: 'm',
    channels: [NGIO_CHANNEL_ID.DIGITAL1, NGIO_CHANNEL_ID.DIGITAL2],
    samplingMode: NGIO_SAMPLING_MODE.PERIODIC_MOTION_DETECT,
    toPhysical: motionToMeters,
  },
  {
    sensorId: 69,
    name: 'Motion Detector 2',
    kind: 'motion',
    unit: 'm',
    channels: [NGIO_CHANNEL_ID.DIGITAL1, NGIO_CHANNEL_ID.DIGITAL2],
    samplingMode: NGIO_SAMPLING_MODE.PERIODIC_MOTION_DETECT,
    toPhysical: motionToMeters,
  },
  {
    sensorId: 4,
    name: 'Photogate',
    kind: 'photogate',
    unit: 's',
    channels: [NGIO_CHANNEL_ID.DIGITAL1, NGIO_CHANNEL_ID.DIGITAL2],
    samplingMode: NGIO_SAMPLING_MODE.APERIODIC_EDGE_DETECT,
    // A photogate has no reading of its own, only the moments its beam is cut
    // and restored; see `photogateTiming.ts`.
    toPhysical: (raw) => raw * NGIO_EDGE_TICK_SECONDS,
  },
];

export const findSensor = (sensorId: number): VernierSensor | null =>
  VERNIER_SENSORS.find((sensor) => sensor.sensorId === sensorId) ?? null;

export const isMotionSensor = (sensorId: number): boolean =>
  (MOTION_DETECTOR_SENSOR_IDS as readonly number[]).includes(sensorId);

export const isPhotogateSensor = (sensorId: number): boolean =>
  (PHOTOGATE_SENSOR_IDS as readonly number[]).includes(sensorId);

/**
 * Sensor ID 0 means "nothing plugged in" on every Vernier channel. Separating
 * it from "plugged in but unrecognised" matters for the connect panel: one is
 * a cable to plug in, the other is the wrong sensor.
 */
export const describeSensor = (sensorId: number): string => {
  if (sensorId === 0) return 'No sensor';
  const sensor = findSensor(sensorId);
  return sensor ? sensor.name : `Unrecognised sensor (ID ${sensorId})`;
};

/** Distances outside the detector's stated range are echoes, not positions. */
export const isPlausibleDistance = (meters: number): boolean =>
  Number.isFinite(meters) &&
  meters >= MOTION_DETECTOR_RANGE.minMeters &&
  meters <= MOTION_DETECTOR_RANGE.maxMeters;
