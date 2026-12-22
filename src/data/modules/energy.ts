import type { ModuleMeta } from './types';

export const energyModule: ModuleMeta = {
  slug: 'energy',
  href: '/energy',
  title: 'Energy',
  navLabel: 'Energy',
  summary:
    'Track kinetic, gravitational, and thermal energy with a cart moving along a curved track.',
  navVisibility: 'hidden',
  cardEyebrow: 'Next module',
  accent: '#7c3aed',
  pages: [
    {
      id: 'energy-core',
      href: '/energy',
      title: 'Energy',
      description:
        'Build a 3D roller coaster and watch kinetic, potential, and thermal energy trade as the train runs.',
      seo: {
        title: 'Energy',
        description:
          'Explore the work-energy theorem, conservation, g-forces, and friction by building a 3D roller coaster and reading its live energy ledger.',
        canonicalPath: '/energy',
      },
    },
  ],
};
