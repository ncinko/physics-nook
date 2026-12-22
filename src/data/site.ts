import { normalizePath } from '../utils/paths';

export interface PageMeta {
  title: string;
  description: string;
  canonicalPath: string;
  image?: string;
  noindex?: boolean;
}

export const siteMeta = {
  name: 'Physics Nook',
  description:
    'Interactive guided physics modules that pair simulations, worked examples, and checkpoint questions.',
  defaultSocialImage: '/social/physics-nook-card.png',
};

export const homePageMeta: PageMeta = {
  title: 'Interactive Guided Physics Modules',
  description:
    'Explore physics through interactive modules that connect simulations, intuition, and math.',
  canonicalPath: '/',
};

export const standalonePages: PageMeta[] = [
  {
    title: 'Interactives',
    description:
      'Open Physics Nook inline demos, standalone labs, and immersive physics sandboxes from one compact catalog.',
    canonicalPath: '/interactives',
  },
  {
    title: 'Resources',
    description:
      'Available modules, curated external resources, and how to use Physics Nook effectively.',
    canonicalPath: '/resources',
  },
  {
    title: 'Moon Phase Explorer',
    description:
      'Explore the Earth-Moon-Sun system in 3D, advance time, and walk on Earth or the Moon.',
    canonicalPath: '/moon-phases',
  },
  {
    title: 'Aurora',
    description:
      'Watch auroral curtains form along dipole field lines, and use an in-scene spectrometer and altitude probe to see why collisional quenching puts red above green.',
    canonicalPath: '/aurora',
    noindex: true,
  },
  {
    title: 'Wave Pool',
    description:
      'Place sources, barriers and shoals in a flat pool and watch waves reflect, refract, diffract and interfere.',
    canonicalPath: '/waves/wave-pool',
    noindex: true,
  },
  {
    title: 'Solar System Explorer',
    description:
      'Fly through a Sun-centered 3D solar system, advance time, and land on solid worlds.',
    canonicalPath: '/solar-system',
  },
  {
    title: 'Pendulum Peg Challenge',
    description:
      'A hidden pendulum game about timing, wrapping a string around a peg, and cutting for the closest landing.',
    canonicalPath: '/oscillations/pendulum-peg',
    noindex: true,
  },
  {
    title: "Hamlet's Wheel",
    description:
      'A communal pixel hamster who runs his wheel by day and sleeps by night on Pacific time. Feed, water, and pet him — everyone shares the same hamster.',
    canonicalPath: '/hamlet',
    noindex: true,
  },
  {
    title: 'Connection Check',
    description: "Check whether this browser and network can run Physics Nook's interactives.",
    canonicalPath: '/diagnostics',
    noindex: true,
  },
  {
    title: 'Page not found',
    description: 'This page does not exist on Physics Nook.',
    canonicalPath: '/404',
    noindex: true,
  },
];

export const buildDocumentTitle = (pageMeta: PageMeta) =>
  normalizePath(pageMeta.canonicalPath) === '/'
    ? `${siteMeta.name} | ${pageMeta.title}`
    : `${pageMeta.title} | ${siteMeta.name}`;
