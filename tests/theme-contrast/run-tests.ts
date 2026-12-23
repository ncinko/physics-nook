// Every theme's text and accent colors must stay readable on that theme's own
// surfaces. 4.5:1 is the WCAG AA minimum for body text, and the accents color
// text as well as lines, so they are held to it too.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const MINIMUM = 4.5;
const SURFACES = ['--bg-primary', '--sim-bg', '--surface-plot'];
const css = readFileSync(new URL('../../src/styles/global.css', import.meta.url), 'utf8');

const tokensOf = (selector: string): Record<string, string> => {
  const start = css.indexOf(selector);
  assert.ok(start >= 0, `global.css has no "${selector}" block`);
  const block = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  return Object.fromEntries([...block.matchAll(/(--[a-z-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
};

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const shared = tokensOf(':root {');
const themes = {
  light: '[data-theme="light"] {',
  dark: '[data-theme="dark"] {',
  paper: ':root:not([data-theme]), [data-theme="paper"] {',
};

let checked = 0;
for (const [theme, selector] of Object.entries(themes)) {
  const tokens = { ...shared, ...tokensOf(selector) };
  const accents = Object.keys(tokens).filter((name) => /^--accent-[a-z]+$/.test(name));
  assert.ok(accents.length >= 7, `${theme}: expected the full set of accents, found ${accents.join(', ')}`);

  const check = (front: string, back: string) => {
    for (const name of [front, back]) {
      assert.match(tokens[name] ?? '', /^#[0-9a-f]{6}$/i, `${theme}: ${name} should be a six-digit hex color`);
    }
    const ratio = contrast(tokens[front], tokens[back]);
    assert.ok(ratio >= MINIMUM, `${theme}: ${front} on ${back} is ${ratio.toFixed(2)}, below ${MINIMUM}`);
    checked += 1;
  };

  for (const surface of SURFACES) {
    for (const name of ['--text-primary', '--text-muted', ...accents]) check(name, surface);
  }
  check('--on-accent', '--accent-blue');
}

console.log(`theme contrast: ${checked} color pairs at ${MINIMUM}:1 or better`);
