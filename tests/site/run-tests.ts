import assert from 'node:assert/strict';
import test from 'node:test';

import { astronomyModule } from '../../src/data/modules/astronomy.ts';
import { mathModule } from '../../src/data/modules/math.ts';
import { mechanicsPath } from '../../src/data/modules/mechanicsPath.ts';
import { createProgression } from '../../src/data/modules/progression.ts';
import { findLab, findUnit, labPages, lessonPages } from '../../src/data/modules/units.ts';
import type { ModuleMeta, ModulePathGroup } from '../../src/data/modules/types.ts';

const asGroup = (module: ModuleMeta): ModulePathGroup => ({ ...module, id: module.slug });
const { getLessonNeighbors, getProgressByPath } = createProgression([
  asGroup(mathModule),
  mechanicsPath,
  asGroup(astronomyModule),
]);
const labs = labPages(mechanicsPath);

test('mechanics lessons follow the units in order, with no page listed twice', () => {
  assert.deepEqual(
    mechanicsPath.pages.map((page) => page.href),
    [
      '/kinematics',
      '/kinematics/two-dimensional',
      '/forces',
      '/forces/free-body-diagrams',
      '/forces/friction',
      '/energy',
    ],
  );
  assert.deepEqual(mechanicsPath.pages, lessonPages(mechanicsPath.units));
  const hrefs = [...mechanicsPath.pages, ...labs].map((page) => page.href);
  assert.equal(new Set(hrefs).size, hrefs.length);
});

test('no draft page is listed in a unit', () => {
  for (const page of [...mechanicsPath.pages, ...labs]) assert.notEqual(page.seo.noindex, true, page.href);
});

test('Next walks from the first mechanics lesson to astronomy without meeting a lab', () => {
  const labHrefs = new Set(labs.map((page) => page.href));
  const visited = ['/kinematics'];
  while (!visited.at(-1)!.startsWith('/astronomy')) {
    const next = getLessonNeighbors(visited.at(-1)!).next;
    assert.ok(next, `${visited.at(-1)} has no next lesson`);
    assert.ok(!labHrefs.has(next.href), `${next.href} is a lab`);
    visited.push(next.href);
    assert.ok(visited.length < 20, 'the sequence loops');
  }
  assert.equal(visited.length, mechanicsPath.pages.length + 1);
  assert.equal(getLessonNeighbors('/energy').next?.eyebrow, 'Next module: Astronomy');
});

test('Previous is the reverse of Next', () => {
  for (const page of mechanicsPath.pages) {
    const { next } = getLessonNeighbors(page.href);
    assert.equal(getLessonNeighbors(next!.href).previous?.href, page.href);
  }
});

test('a lab leads back to its lesson, or on to the lesson after it', () => {
  const photogate = getLessonNeighbors('/kinematics/photogate-launch/');
  assert.equal(photogate.previous?.href, '/kinematics/two-dimensional');
  assert.equal(photogate.previous?.eyebrow, 'Back to lesson');
  assert.equal(photogate.next?.href, '/forces');
  for (const page of labs) {
    const unit = findUnit(mechanicsPath, page.href)!;
    assert.ok(unit.pages.includes(findLab(mechanicsPath, page.href)!.lesson), `${page.href} is in another unit`);
    assert.equal(getProgressByPath(page.href), undefined);
  }
});

test('a module without units has no units or labs to find', () => {
  const math = asGroup(mathModule);
  assert.equal(findUnit(math, mathModule.href), undefined);
  assert.deepEqual(labPages(math), []);
});

test('a page outside the progression uses its own module for neighbors', () => {
  const [first, second] = astronomyModule.pages;
  const drafts = [first, second].map((page) => ({ ...page, href: `/draft${page.href}` }));
  assert.equal(getLessonNeighbors(drafts[0].href, drafts).next?.href, drafts[1].href);
  assert.deepEqual(getLessonNeighbors('/nowhere', drafts), {});
});
