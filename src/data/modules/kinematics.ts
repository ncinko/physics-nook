import type { ModuleMeta } from './types';

export const kinematicsModule: ModuleMeta = {
  slug: 'kinematics',
  href: '/kinematics',
  title: '1D Kinematics',
  navLabel: 'Kinematics',
  summary:
    'Position, velocity, acceleration, graph slopes, vector components, and motion challenges.',
  navVisibility: 'hidden',
  cardEyebrow: 'Mechanics',
  accent: '#0f766e',
  pages: [
    {
      id: 'kinematics-core',
      href: '/kinematics',
      title: '1D Kinematics',
      shortTitle: '1D Motion',
      description:
        'Learn position, velocity, and acceleration through graph slopes, signed areas, free fall, and a stop-in-zones challenge.',
      seo: {
        title: '1D Kinematics',
        description:
          'Learn one-dimensional kinematics with interactive position, velocity, and acceleration graphs, signed areas, free fall, and a stop-in-zones challenge.',
        canonicalPath: '/kinematics',
      },
    },
    {
      id: 'kinematics-motion-game',
      href: '/kinematics/motion-game',
      title: 'Motion Match',
      shortTitle: 'Motion Match',
      description:
        'Match three target graphs by walking in front of a Vernier motion detector, scored live.',
      seo: {
        title: 'Motion Match',
        description:
          'Walk the shape of a position or velocity graph in front of a Vernier motion detector and see how close you get.',
        canonicalPath: '/kinematics/motion-game',
      },
    },
    {
      id: 'kinematics-2d',
      href: '/kinematics/two-dimensional',
      title: '2D Kinematics',
      shortTitle: '2D Motion',
      description:
        'Extend kinematics into vector components, projectile motion, and two-dimensional acceleration.',
      seo: {
        title: '2D Kinematics',
        description:
          'Learn two-dimensional kinematics with vector components, projectile motion, and interactive acceleration sandboxes.',
        canonicalPath: '/kinematics/two-dimensional',
      },
    },
    {
      id: 'kinematics-photogate-launch',
      href: '/kinematics/photogate-launch',
      title: 'Photogate Launch',
      shortTitle: 'Photogate Launch',
      description:
        'Time a rolling ball with two Vernier photogates, predict where it lands, then test it.',
      seo: {
        title: 'Photogate Launch',
        description:
          'Time a rolling ball with two Vernier photogates, predict where it lands after leaving the table, then test your prediction.',
        canonicalPath: '/kinematics/photogate-launch',
      },
    },
    {
      id: 'kinematics-video-analysis',
      href: '/kinematics/video-analysis',
      title: 'Video Analysis',
      shortTitle: 'Video Analysis',
      description:
        'Measure real motion from a phone video: mark the object frame by frame, set a scale, and fit the position data.',
      seo: {
        title: 'Video Analysis',
        description:
          'Measure real motion from a phone video. Mark the moving object frame by frame, set a distance scale and frame rate, plot position and velocity, and fit a quadratic to find the acceleration.',
        canonicalPath: '/kinematics/video-analysis',
      },
    },
  ],
};
