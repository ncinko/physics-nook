import type { ModuleMeta } from './types';

export const mathModule: ModuleMeta = {
  slug: 'math',
  href: '/math/vectors',
  title: 'Math Foundations',
  navLabel: 'Math',
  summary:
    'Vector interpretation, components, and operations for physics problem solving.',
  navVisibility: 'menu',
  cardEyebrow: 'Math tools',
  accent: '#0f766e',
  pages: [
    {
      id: 'math-vectors',
      href: '/math/vectors',
      title: 'Vectors',
      description:
        'Learn to read vectors by their components, magnitude, and direction, and to add them head-to-tail, starting from hops on a number line.',
      seo: {
        title: 'Vectors',
        description:
          'Learn how to read vectors by components, magnitude, and direction, and add them head-to-tail — building up from a bunny hopping on a number line.',
        canonicalPath: '/math/vectors',
      },
    },
    {
      id: 'math-more-vectors',
      href: '/math/more-vectors',
      title: 'More with Vectors',
      shortTitle: 'More Vectors',
      description:
        'Scale and negate vectors, build them from unit vectors, and see how the same formalism carries physical units.',
      seo: {
        title: 'More with Vectors',
        description:
          'Scale and negate vectors, write them with unit vectors, and connect displacement, velocity, and force through the units a vector carries.',
        canonicalPath: '/math/more-vectors',
      },
    },
  ],
};
