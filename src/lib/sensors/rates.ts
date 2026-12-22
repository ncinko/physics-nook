/**
 * How often the lab samples. DOM-free.
 *
 * Between runs the readouts only need to look alive, and a Motion Detector
 * clicks once per sample, so with one plugged in they update once a second.
 * The LabQuest uses one period for every sensor.
 */

export const DEFAULT_RATE_HZ = 20;
export const IDLE_PERIOD_S = 1 / DEFAULT_RATE_HZ;
export const IDLE_MOTION_PERIOD_S = 1;

/** The fastest a Motion Detector is offered; its echoes overlap beyond this. */
export const MAX_MOTION_RATE_HZ = 50;

const RATES_HZ = [1, 2, 5, 10, DEFAULT_RATE_HZ, 50, 100];

export const rateChoices = (hasMotionDetector: boolean): number[] =>
  RATES_HZ.filter((rate) => !hasMotionDetector || rate <= MAX_MOTION_RATE_HZ);

/** The period to run at: the collection rate while collecting, else the idle one. */
export const wantedPeriod = (collecting: number | null, hasMotionDetector: boolean): number =>
  collecting ?? (hasMotionDetector ? IDLE_MOTION_PERIOD_S : IDLE_PERIOD_S);
