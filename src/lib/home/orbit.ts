// Keplerian orbit helpers for the home page's astronomy picture.

export const TAU = Math.PI * 2;

/** Solve M = E - e*sin(E) for the eccentric anomaly E (Newton-Raphson), with M from 0 to 2π. */
export function solveEccentricAnomaly(meanAnomaly: number, e: number): number {
  // Starting at M overshoots on a very stretched orbit; starting at π never does.
  let E = e > 0.8 ? Math.PI : meanAnomaly;
  for (let i = 0; i < 12; i += 1) {
    E -= (E - e * Math.sin(E) - meanAnomaly) / (1 - e * Math.cos(E));
  }
  return E;
}

/** Screen position (y down) of the planet on an ellipse centred at (cx, cy). Sun sits at cx + a*e. */
export function orbitPoint(meanAnomaly: number, e: number, a: number, cx: number, cy: number) {
  const E = solveEccentricAnomaly(meanAnomaly, e);
  return { x: cx + a * Math.cos(E), y: cy - a * Math.sqrt(1 - e * e) * Math.sin(E) };
}

/**
 * Eccentricity of an orbit with semi-major axis a and semi-minor axis b. The picture
 * keeps b fixed, so the orbit always rests on the line and pulling it only makes it longer.
 */
export function eccentricityOf(a: number, b: number): number {
  return Math.sqrt(Math.max(0, 1 - (b * b) / (a * a)));
}

/** Kepler's third law: T² ∝ a³, scaled so a circle of radius b takes `circleSeconds`. */
export function orbitPeriod(a: number, b: number, circleSeconds: number): number {
  return circleSeconds * (a / b) ** 1.5;
}
