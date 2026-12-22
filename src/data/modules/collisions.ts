import type { ModuleMeta } from './types';

export const collisionsModule: ModuleMeta = {
  slug: 'collisions',
  href: '/collisions',
  title: 'Collisions',
  navLabel: 'Collisions',
  summary:
    'Use one-dimensional collisions to compare momentum conservation with changing kinetic energy.',
  navVisibility: 'hidden',
  cardEyebrow: 'Core module',
  accent: '#dc2626',
  pages: [
    {
      id: 'collisions-core',
      href: '/collisions',
      title: 'Collisions',
      description:
        'Compare elastic and inelastic collisions while keeping momentum and energy bookkeeping straight.',
      seo: {
        title: 'Collisions',
        description:
          'Learn elastic and inelastic collisions through worked examples and a one-dimensional collision explorer.',
        canonicalPath: '/collisions',
        noindex: true,
      },
    },
  ],
};
