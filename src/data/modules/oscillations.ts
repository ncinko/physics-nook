import type { ModuleMeta } from './types';

export const oscillationsModule: ModuleMeta = {
  slug: 'oscillations',
  href: '/oscillations',
  title: 'Oscillations',
  navLabel: 'Oscillations',
  summary:
    'Explore springs, pendulums, and coupled resonance through sinusoidal motion, restoring forces, and energy exchange.',
  navVisibility: 'menu',
  cardEyebrow: 'Core module',
  accent: '#0f766e',
  pages: [
    {
      id: 'oscillations-core',
      href: '/oscillations',
      title: 'Oscillations',
      description:
        'Use springs and pendulums to connect equilibrium, sinusoidal motion, and energy exchange.',
      seo: {
        title: 'Oscillations',
        description:
          'Learn simple harmonic motion through restoring forces, sinusoidal motion, and a spring-mass explorer.',
        canonicalPath: '/oscillations',
      },
    },
    {
      id: 'oscillations-resonance',
      href: '/oscillations/resonance',
      title: 'Resonance',
      description:
        'Use coupled oscillators to connect driven resonance, normal modes, and the first hints of wave motion.',
      seo: {
        title: 'Resonance',
        description:
          'Explore driven resonance, coupled oscillators, and normal modes as a bridge from oscillations to waves.',
        canonicalPath: '/oscillations/resonance',
      },
    },
  ],
};
