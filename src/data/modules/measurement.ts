import type { ModuleMeta } from './types';

export const measurementModule: ModuleMeta = {
  slug: 'measurement',
  href: '/measurement/si-units-scientific-notation',
  title: 'Measurement & Uncertainty',
  navLabel: 'Measurement',
  summary:
    'SI units, scientific notation, measurement uncertainty, error propagation, and fitting data.',
  navVisibility: 'menu',
  cardEyebrow: 'Lab skills',
  accent: '#b45309',
  pages: [
    {
      id: 'measurement-si-units-scientific-notation',
      href: '/measurement/si-units-scientific-notation',
      title: 'Measurement',
      shortTitle: 'Units & Notation',
      description:
        'Build the measurement language for lab work: SI units, metric prefixes, and scientific notation.',
      seo: {
        title: 'Measurement',
        description:
          'Learn SI units, common metric prefixes, scientific notation, and how significant figures work when measured values are written as powers of ten.',
        canonicalPath: '/measurement/si-units-scientific-notation',
      },
    },
    {
      id: 'measurement-uncertainty',
      href: '/measurement/uncertainty',
      title: 'Uncertainty',
      shortTitle: 'Uncertainty',
      description:
        'Explore the concept of measurement uncertainty and how it affects the reliability of experimental results.',
      seo: {
        title: 'Uncertainty',
        description:
          'An algebra-level introduction to measurement uncertainty, propagation by the high–low method, and comparing an experiment to theory — by trying to measure π with everyday round objects.',
        canonicalPath: '/measurement/uncertainty',
      },
    },
    {
      id: 'measurement-curve-fitting',
      href: '/measurement/curve-fitting',
      title: 'Fitting Data',
      shortTitle: 'Fitting Data',
      description:
        'Compare a straight-line fit with a functional fit, read the residuals, and estimate the uncertainty in a best-fit parameter.',
      seo: {
        title: 'Fitting Data',
        description:
          'Fit a charging RC circuit to find its time constant: straight-line versus exponential fits, reading residuals, estimating parameter uncertainty by hand, and a first look at chi-square.',
        canonicalPath: '/measurement/curve-fitting',
      },
    },
    {
      id: 'measurement-sensor-lab',
      href: '/measurement/sensor-lab',
      title: 'Sensor Lab',
      shortTitle: 'Sensor Lab',
      description:
        'Follow a guided lab with a Motion Detector and a cart, or record and graph any Vernier sensor.',
      seo: {
        title: 'Sensor Lab',
        description:
          'Follow a guided lab: connect a Motion Detector, record a cart on a ramp, and find its acceleration. Or record, graph, fit and export data from other Vernier sensors.',
        canonicalPath: '/measurement/sensor-lab',
      },
    },
  ],
};
