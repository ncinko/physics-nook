/**
 * Pre-built labs for the sensor lab. DOM-free.
 *
 * A lab is a recipe, not a new tool: it says what to plug in and how to set the
 * recording up, using only features the lab already has. Loading one fills in
 * the settings; the student still presses Collect. To add a lab, add an entry to
 * `SENSOR_LABS`, and its equipment and steps in a `LabNotes` on the page.
 */

import type { FitKind } from './analysis.ts';
import type { TriggerMode } from './recording.ts';
import type { SensorChannel } from './types.ts';

/** Same values the "Record for" menu offers; 'manual' means until Stop. */
export type LabDuration = 'manual' | '2' | '5' | '10' | '30';

export interface SensorLabPreset {
  id: string;
  title: string;
  /** One line, shown under the title in the Labs menu. */
  summary: string;
  /**
   * What must be connected, by channel quantity ("Position", "Beam", "Force").
   * A quantity listed twice needs two channels, e.g. two photogates.
   */
  needs: string[];
  recording: {
    duration: LabDuration;
    trigger: { mode: TriggerMode; level: number };
    /** Channel quantity to graph; the first connected channel of it is chosen. */
    graph: string;
  };
  /** Fit to start the analysis with. */
  fit: FitKind;
}

export const SENSOR_LABS: readonly SensorLabPreset[] = [
  {
    id: 'marble-drop',
    title: 'Marble drop',
    summary: 'Time a marble falling between two photogates.',
    needs: ['Beam', 'Beam'],
    recording: { duration: '2', trigger: { mode: 'rising', level: 0.5 }, graph: 'Beam' },
    fit: 'none',
  },
  {
    id: 'impact-force',
    title: 'Impact force',
    summary: 'Catch a short force pulse and find its impulse.',
    needs: ['Force'],
    recording: { duration: '5', trigger: { mode: 'rising', level: 2 }, graph: 'Force' },
    fit: 'none',
  },
];

export const findLab = (id: string): SensorLabPreset | null =>
  SENSOR_LABS.find((lab) => lab.id === id) ?? null;

export interface LabSetup {
  duration: LabDuration;
  triggerMode: TriggerMode;
  triggerLevel: string;
  /** The channel to graph, or null when none of the connected ones fits. */
  channelId: string | null;
  fit: FitKind;
  /** Needs the connected channels cannot meet, in plain words. Empty when ready. */
  missing: string[];
}

/** Count how many of each quantity the connected channels provide. */
const countByQuantity = (channels: readonly SensorChannel[]): Map<string, number> => {
  const counts = new Map<string, number>();
  channels.forEach((channel) => counts.set(channel.quantity, (counts.get(channel.quantity) ?? 0) + 1));
  return counts;
};

/**
 * Turns a lab into concrete settings for what is connected right now. A lab
 * loads even when its sensors are missing: the settings still apply, and
 * `missing` says what to plug in, so a student can read the lab before wiring.
 */
export const resolveLab = (lab: SensorLabPreset, channels: readonly SensorChannel[]): LabSetup => {
  const available = countByQuantity(channels);
  const needed = new Map<string, number>();
  lab.needs.forEach((quantity) => needed.set(quantity, (needed.get(quantity) ?? 0) + 1));

  const missing: string[] = [];
  needed.forEach((count, quantity) => {
    const have = available.get(quantity) ?? 0;
    if (have < count) {
      const short = count - have;
      missing.push(short === 1 ? `a ${quantity} sensor` : `${short} more ${quantity} sensors`);
    }
  });

  return {
    duration: lab.recording.duration,
    triggerMode: lab.recording.trigger.mode,
    triggerLevel: String(lab.recording.trigger.level),
    channelId: channels.find((channel) => channel.quantity === lab.recording.graph)?.id ?? null,
    fit: lab.fit,
    missing,
  };
};
