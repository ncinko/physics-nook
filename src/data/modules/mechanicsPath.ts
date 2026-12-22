import type { ModuleMeta, ModulePage, ModulePathGroup, ModuleUnit } from './types';

import { energyModule } from './energy.ts';
import { forcesModule } from './forces.ts';
import { kinematicsModule } from './kinematics.ts';
import { lessonPages } from './units.ts';

const page = (module: ModuleMeta, id: string): ModulePage => {
  const match = module.pages.find((candidate) => candidate.id === id);
  if (!match) throw new Error(`Mechanics lists "${id}", but the ${module.slug} module has no such page.`);
  return match;
};

const oneDimensional = page(kinematicsModule, 'kinematics-core');
const twoDimensional = page(kinematicsModule, 'kinematics-2d');
const forces = page(forcesModule, 'forces-core');

// Add a lesson to a unit's `pages`, or a hands-on activity to its `labs`. A new
// unit goes in this list in teaching order; leave it out until its first page
// is ready to publish. Circular motion belongs in Motion; Momentum (including
// collisionsModule, which is being reworked) and Rotation follow Energy.
const units: ModuleUnit[] = [
  {
    id: 'motion',
    label: 'Motion',
    pages: [oneDimensional, twoDimensional],
    labs: [
      { page: page(kinematicsModule, 'kinematics-motion-game'), lesson: oneDimensional },
      { page: page(kinematicsModule, 'kinematics-video-analysis'), lesson: oneDimensional },
      { page: page(kinematicsModule, 'kinematics-photogate-launch'), lesson: twoDimensional },
    ],
  },
  {
    id: 'forces',
    label: 'Forces',
    pages: [
      forces,
      page(forcesModule, 'forces-free-body-diagrams'),
      page(forcesModule, 'forces-friction'),
    ],
    labs: [{ page: page(forcesModule, 'forces-cart-lab'), lesson: forces }],
  },
  {
    id: 'energy',
    label: 'Energy',
    pages: [page(energyModule, 'energy-core')],
  },
];

export const mechanicsPath = {
  id: 'mechanics',
  href: kinematicsModule.href,
  navLabel: 'Mechanics',
  summary:
    'One- and two-dimensional motion, forces, free-body diagrams, friction, and energy conservation.',
  cardEyebrow: 'Mechanics',
  navVisibility: 'menu',
  units,
  pages: lessonPages(units),
} satisfies ModulePathGroup;
