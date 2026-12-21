/** Switching a reading between a sensor's calibrations. DOM-free. */

export interface Scale {
  unit: string;
  a: number;
  b: number;
}

/** Both scales are linear in the same voltage, so go back through it. */
export const convertValue = (value: number, from: Scale, to: Scale): number =>
  to.a + (to.b * (value - from.a)) / from.b;
