import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { checkNumericAnswer, parseQuantity, parseUnit, type NumericAnswer } from '../../src/lib/shared/numericAnswer.ts';

const status = (text: string, answer: NumericAnswer) => checkNumericAnswer(text, answer).status;

test('numbers are read the ways people type them', () => {
  const cases: [string, number, string][] = [
    ['4', 4, ''],
    ['-4.0 m/s', -4, 'm/s'],
    ['−4.0m/s', -4, 'm/s'],
    ['- 4 m/s', -4, 'm/s'],
    ['.5 kg', 0.5, 'kg'],
    ['1.35e5 J', 135000, 'J'],
    ['1.35 x 10^5 J', 135000, 'J'],
    ['1.35×10⁵ J', 135000, 'J'],
    ['2.1 × 10⁻³ s', 0.0021, 's'],
    ['2 * 10^(-3) s', 0.002, 's'],
    ['135,000 J', 135000, 'J'],
    ['3,5 m', 3.5, 'm'],
    ['v = 9.9 m/s', 9.9, 'm/s'],
    ['5 eV', 5, 'eV'],
  ];
  for (const [text, value, unit] of cases) {
    const read = parseQuantity(text);
    assert.ok(read, text);
    assert.ok(Math.abs(read.value - value) <= 1e-9 * Math.abs(value), `${text} read as ${read.value}`);
    assert.equal(read.unit, unit, text);
  }
  for (const text of ['m/s', 'four', '12/3 m', '3 + 4', '--4']) assert.equal(parseQuantity(text), null, text);
});

test('units combine, convert and name the same thing', () => {
  const same: [string, string][] = [
    ['N', 'kg m/s^2'], ['N·m', 'J'], ['J/s', 'W'], ['m/s²', 'm/s/s'], ['m s^-2', 'm/s2'], ['V/m', 'N/C'],
    ['meters per second', 'm/s'], ['Joules', 'J'], ['T', 'N/(A m)'], ['s^-1', 'Hz'], ['μs', 'us'], ['µs', 'μs'],
  ];
  for (const [a, b] of same) {
    const [ua, ub] = [parseUnit(a), parseUnit(b)];
    assert.ok(ua && ub, `${a} and ${b}`);
    assert.deepEqual(ua.dims, ub.dims, `${a} and ${b}`);
    assert.ok(Math.abs(ua.factor / ub.factor - 1) < 1e-12, `${a} and ${b}`);
  }
  assert.ok(Math.abs(parseUnit('km/h')!.factor - 1 / 3.6) < 1e-12);
  assert.equal(parseUnit('ms')!.factor, 1e-3);
  assert.equal(parseUnit('min')!.factor, 60);
  for (const text of ['', 'foo', 'm/', '/', 'm)', '(m', 'm//s', 'km!']) assert.equal(parseUnit(text), null, text);
});

test('an answer in any matching unit is right within the tolerance', () => {
  const car: NumericAnswer = { value: 135000, unit: 'J' };
  for (const text of ['135000 J', '135 kJ', '1.35e5 N m', '0.135 MJ', '136 kJ']) assert.equal(status(text, car), 'correct', text);
  assert.equal(status('140 kJ', car), 'incorrect');
  assert.equal(status('36 km/h', { value: 10, unit: 'm/s' }), 'correct');
  assert.equal(status('30 degrees', { value: 30, unit: '°' }), 'correct');
  assert.equal(status('1.25', { value: 1.25 }), 'correct');
  assert.equal(status('0 m', { value: 0, unit: 'm' }), 'correct');
  assert.equal(status('0.5 m', { value: 0, unit: 'm' }), 'incorrect');
  assert.equal(status('0 m', { value: 3, unit: 'm' }), 'incorrect');
});

test('a wrong answer gets the most useful message', () => {
  const run: NumericAnswer = {
    value: -4,
    unit: 'm/s',
    mistakes: [{ value: 4, explanation: 'That is the speed.' }],
  };
  assert.equal(status('', run), 'empty');
  assert.equal(status('fast', run), 'unreadable');
  assert.equal(status('-4', run), 'missing-unit');
  assert.equal(status('-4 furlongs', run), 'unknown-unit');
  assert.equal(status('-4 m', run), 'wrong-unit');
  assert.deepEqual(checkNumericAnswer('4 m/s', run), { status: 'mistake', message: 'That is the speed.' });
  assert.equal(status('4 m/s', { value: -4, unit: 'm/s' }), 'sign');
  assert.equal(status('-0.4 m/s', run), 'power');
  assert.equal(status('1.25 s', { value: 1.25 }), 'wrong-unit');
});

test('every typed-answer question in a lesson uses a unit the checker knows', () => {
  let found = 0;
  for (const file of readdirSync('src/pages', { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.mdx'))) {
    const page = readFileSync(`src/pages/${file}`, 'utf8');
    for (const [, value, unit] of page.matchAll(/answer: \{\s*value: ([^,\s]+),(?:\s*unit: '([^']+)')?/g)) {
      found += 1;
      assert.ok(Number.isFinite(Number(value)), `${file}: ${value}`);
      if (unit) assert.equal(status(`${value} ${unit}`, { value: Number(value), unit }), 'correct', `${file}: ${unit}`);
    }
  }
  assert.ok(found > 0);
});
