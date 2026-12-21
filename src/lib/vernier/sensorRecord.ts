/**
 * The 128-byte memory record an analog Vernier sensor carries: what it is, and
 * how its voltage becomes physical units. DOM-free.
 *
 * Read with READ_NV_MEM on the sensor's channel. Measured from Graphical
 * Analysis reading a Force Plate and a magnetic field sensor; the fixtures in
 * `tests/vernier` are those two records.
 */

/**
 * Volts for one count of an analog reading. An empty Force Plate reading about
 * 13100 comes to -0.5 N by its own calibration with this, which is what
 * confirms it. Only 0-5 V sensors have been checked.
 */
export const NGIO_VOLTS_PER_COUNT = 5 / 65536;

export const SENSOR_RECORD_LENGTH = 128;

/** One calibration: value = a + b * volts. */
export interface UnitScale {
  unit: string;
  a: number;
  b: number;
}

export interface SensorRecord {
  sensorNumber: number;
  longName: string;
  /** Linear calibrations, the sensor's active one first. Never empty. */
  scales: UnitScale[];
}

const UNIT_NAMES: Record<string, string> = { MT: 'mT', LB: 'lb' };

const text = (bytes: Uint8Array): string => {
  const end = bytes.indexOf(0);
  return String.fromCharCode(...bytes.subarray(0, end === -1 ? bytes.length : end)).trim();
};

/**
 * Null when the bytes are not a record this can use: wrong length, failed
 * checksum (XOR of the first 127 bytes), or a calibration that is not linear.
 */
export const parseSensorRecord = (bytes: Uint8Array): SensorRecord | null => {
  if (bytes.length !== SENSOR_RECORD_LENGTH) return null;
  if (bytes.subarray(0, 127).reduce((sum, byte) => sum ^ byte, 0) !== bytes[127]) return null;
  const equation = bytes[58];
  if (equation !== 1) return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const highest = Math.min(bytes[68], 2);
  const pages = Array.from({ length: highest + 1 }, (_, index) => {
    const at = 70 + index * 19;
    const raw = text(bytes.subarray(at + 12, at + 19)).replace(/[()]/g, '');
    return { unit: UNIT_NAMES[raw] ?? raw, a: view.getFloat32(at, true), b: view.getFloat32(at + 4, true) };
  });
  const active = bytes[69] <= highest ? bytes[69] : 0;
  const scales = [pages[active], ...pages.filter((_, index) => index !== active)].filter(
    (scale) => Number.isFinite(scale.a) && Number.isFinite(scale.b) && scale.b !== 0,
  );
  if (scales.length === 0) return null;

  return { sensorNumber: bytes[1], longName: text(bytes.subarray(8, 28)), scales };
};

const KNOWN_NAMES: Record<number, string> = { 45: 'Magnetic Field', 51: 'Force Plate' };

/** What to call an analog sensor, with or without a readable record. */
export const analogSensorName = (sensorId: number, record: SensorRecord | null): string =>
  KNOWN_NAMES[sensorId] ??
  (record?.longName
    ? record.longName.toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
    : `Sensor ${sensorId}`);
