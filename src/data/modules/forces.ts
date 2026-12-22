import type { ModuleMeta } from './types';

export const forcesModule: ModuleMeta = {
  slug: 'forces',
  href: '/forces',
  title: 'Forces',
  navLabel: 'Forces',
  summary:
    'Build force intuition with Newt the physics frog, from spring-like contacts to gravity and friction.',
  navVisibility: 'hidden',
  cardEyebrow: 'Mechanics',
  accent: '#16a34a',
  pages: [
    {
      id: 'forces-core',
      href: '/forces',
      title: 'Forces',
      shortTitle: 'Forces',
      description:
        'Explore common mechanics forces with Newt the physics frog, from spring-like contact forces to gravity and friction.',
      seo: {
        title: 'Forces',
        description:
          'Learn common mechanics forces with inline interactives featuring Newt the physics frog, including spring force, normal force, tension, gravity, and friction.',
        canonicalPath: '/forces',
      },
    },
    {
      id: 'forces-free-body-diagrams',
      href: '/forces/free-body-diagrams',
      title: 'Free-Body Diagrams',
      shortTitle: 'Free-Body Diagrams',
      description:
        "Map every interaction, draw a boundary around one system, and turn its free-body diagram into equations with Newton's three laws.",
      seo: {
        title: 'Free-Body Diagrams',
        description:
          "Draw interaction diagrams, choose a system boundary, build free-body diagrams interactively, and apply Newton's three laws to elevators, pushes, and pulleys.",
        canonicalPath: '/forces/free-body-diagrams',
      },
    },
    {
      id: 'forces-friction',
      href: '/forces/friction',
      title: 'Friction',
      shortTitle: 'Friction',
      description:
        'Why friction is proportional to the normal force and what the coefficients of friction say about the surfaces, from touching tips to atomic bonds.',
      seo: {
        title: 'Friction',
        description:
          'Learn static and kinetic friction, then see why friction scales with the normal force: real contact at the tips of surface asperities, atomic bonds that stick and slip, and what the coefficient of friction measures.',
        canonicalPath: '/forces/friction',
      },
    },
    {
      id: 'forces-cart-lab',
      href: '/forces/cart-lab',
      title: 'Cart Lab',
      shortTitle: 'Cart Lab',
      description:
        'Record a cart rolling down a ramp with a Vernier motion detector and fit its velocity graph to find the acceleration.',
      seo: {
        title: 'Cart Lab',
        description:
          'Record a cart on a ramp with a Vernier motion detector, fit a straight line to its velocity-time graph, adjust the fit window, and save the plots or copy the data for a spreadsheet.',
        canonicalPath: '/forces/cart-lab',
      },
    },
  ],
};
