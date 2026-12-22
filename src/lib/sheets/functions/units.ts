/** Unit names CONVERT accepts, with sizes in SI units. */

export const UNIT_KINDS = {
  mass: 'mass', length: 'length', time: 'time', pressure: 'pressure', force: 'force', energy: 'energy',
  power: 'power', magnetism: 'magnetic field', temperature: 'temperature', volume: 'volume', area: 'area',
  information: 'information', speed: 'speed',
} as const;
export type UnitKind = keyof typeof UNIT_KINDS;

export interface Unit {
  kind: UnitKind;
  factor: number;
  /** Added before scaling; only temperatures use it. */
  offset: number;
}

const TABLES: Partial<Record<UnitKind, Record<string, number>>> = {
  mass: {
    g: 1e-3, u: 1.6605390666e-27, grain: 6.479891e-5, ozm: 0.028349523125, lbm: 0.45359237, stone: 6.35029318,
    sg: 14.593902937206364, cwt: 45.359237, shweight: 45.359237, uk_cwt: 50.80234544, lcwt: 50.80234544, hweight: 50.80234544,
    ton: 907.18474, uk_ton: 1016.0469088, LTON: 1016.0469088, brton: 1016.0469088,
  },
  length: {
    m: 1, ang: 1e-10, Picapt: 0.0254 / 72, Pica: 0.0254 / 72, pica: 0.0254 / 6, in: 0.0254, ft: 0.3048, yd: 0.9144, ell: 1.143,
    mi: 1609.344, survey_mi: 6336000 / 3937, Nmi: 1852, ly: 9.4607304725808e15, parsec: 3.0856775814913673e16, pc: 3.0856775814913673e16,
  },
  time: { sec: 1, s: 1, min: 60, mn: 60, hr: 3600, day: 86400, d: 86400, yr: 31557600 },
  pressure: { Pa: 1, p: 1, mmHg: 133.322387415, Torr: 101325 / 760, psi: 6894.757293168361, atm: 101325, at: 101325 },
  force: { N: 1, dyn: 1e-5, dy: 1e-5, pond: 0.00980665, lbf: 4.4482216152605 },
  energy: {
    J: 1, e: 1e-7, eV: 1.602176634e-19, ev: 1.602176634e-19, flb: 1.3558179483314004, c: 4.184, cal: 4.1868,
    BTU: 1055.05585262, btu: 1055.05585262, Wh: 3600, wh: 3600, HPh: 2684519.5376961729, hh: 2684519.5376961729,
  },
  power: { W: 1, w: 1, PS: 735.49875, HP: 745.6998715822702, h: 745.6998715822702 },
  magnetism: { T: 1, ga: 1e-4 },
  volume: {
    tsp: 4.92892159375e-6, tspm: 5e-6, tbs: 1.478676478125e-5, oz: 2.95735295625e-5, cup: 2.365882365e-4, pt: 4.73176473e-4,
    us_pt: 4.73176473e-4, uk_pt: 5.6826125e-4, qt: 9.46352946e-4, uk_qt: 1.1365225e-3, gal: 3.785411784e-3, uk_gal: 4.54609e-3,
    l: 1e-3, L: 1e-3, lt: 1e-3, bushel: 0.03523907016688, barrel: 0.158987294928, MTON: 1.13267386368, GRT: 2.8316846592, regton: 2.8316846592,
  },
  area: { ar: 100, Morgen: 2500, uk_acre: 4046.8564224, us_acre: 62726400000 / 15499969, ha: 10000 },
  information: { bit: 1, byte: 8 },
  speed: { 'm/s': 1, 'm/sec': 1, 'm/h': 1 / 3600, 'm/hr': 1 / 3600, mph: 0.44704, kn: 1852 / 3600, admkn: 6080 * 0.3048 / 3600 },
};

const PREFIXES: Record<string, number> = {
  Y: 24, Z: 21, E: 18, P: 15, T: 12, G: 9, M: 6, k: 3, h: 2, da: 1, e: 1, d: -1, c: -2, m: -3, u: -6, n: -9, p: -12, f: -15, a: -18, z: -21, y: -24,
};
const BINARY: Record<string, number> = { ki: 10, Mi: 20, Gi: 30, Ti: 40, Pi: 50, Ei: 60, Zi: 70, Yi: 80 };
const PREFIXABLE = new Set([
  'g', 'u', 'm', 'ang', 'ly', 'parsec', 'pc', 'sec', 's', 'Pa', 'p', 'mmHg', 'Torr', 'atm', 'N', 'dyn', 'pond', 'J', 'e', 'eV', 'c', 'cal', 'Wh',
  'W', 'T', 'ga', 'l', 'L', 'lt', 'bit', 'byte', 'm/s', 'm/sec', 'm/hr', 'm/h', 'm^2', 'm2', 'm^3', 'm3', 'K',
]);

const units = new Map<string, Unit>();
for (const [kind, table] of Object.entries(TABLES)) {
  for (const [name, factor] of Object.entries(table)) units.set(name, { kind: kind as UnitKind, factor, offset: 0 });
}
for (const [name, factor] of Object.entries(TABLES.length!)) {
  for (const [power, kind] of [[2, 'area'], [3, 'volume']] as const) {
    for (const key of [`${name}^${power}`, `${name}${power}`]) units.set(key, { kind, factor: factor ** power, offset: 0 });
  }
}
const temperature = (names: string[], factor: number, offset: number): void =>
  names.forEach((name) => units.set(name, { kind: 'temperature', factor, offset }));
temperature(['K', 'kel'], 1, 0);
temperature(['C', 'cel'], 1, 273.15);
temperature(['F', 'fah'], 5 / 9, 459.67);
temperature(['Rank'], 5 / 9, 0);
temperature(['Reau'], 5 / 4, 218.52);

export const findUnit = (name: string): Unit | null => {
  const direct = units.get(name);
  if (direct) return direct;
  for (const length of [2, 1]) {
    const prefix = name.slice(0, length);
    const rest = name.slice(length);
    if (!PREFIXABLE.has(rest)) continue;
    const unit = units.get(rest)!;
    if (unit.kind === 'information' && Object.hasOwn(BINARY, prefix)) return { ...unit, factor: unit.factor * 2 ** BINARY[prefix] };
    if (!Object.hasOwn(PREFIXES, prefix)) continue;
    const power = unit.kind === 'area' ? 2 : unit.kind === 'volume' && rest.startsWith('m') ? 3 : 1;
    return { ...unit, factor: Number(`${unit.factor}e${PREFIXES[prefix] * power}`) || unit.factor * 10 ** (PREFIXES[prefix] * power) };
  }
  return null;
};
