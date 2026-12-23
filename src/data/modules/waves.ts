import type { ModuleMeta } from './types';

export const wavesModule: ModuleMeta = {
  slug: 'waves',
  href: '/waves',
  title: 'Waves',
  navLabel: 'Waves',
  summary:
    'Compare traveling waves, boundary reflections, standing waves, harmonics, musical pitch, and the spectrogram view of sound.',
  navVisibility: 'menu',
  cardEyebrow: 'Core module',
  accent: '#2563eb',
  pages: [
    {
      id: 'waves-core',
      href: '/waves',
      title: 'Waves',
      description:
        'Build intuition for wave propagation by comparing what the pattern does with what the medium does.',
      seo: {
        title: 'Waves',
        description:
          'Explore wave propagation with interactive transverse and longitudinal wave comparisons.',
        canonicalPath: '/waves',
      },
    },
    {
      id: 'waves-reflection-transmission',
      href: '/waves/reflection-transmission',
      title: 'Superposition and Reflection',
      shortTitle: 'Reflection',
      description:
        'See how incident, reflected, and transmitted waves combine at fixed, free, closed, and open boundaries.',
      seo: {
        title: 'Reflection, Transmission, and Superposition',
        description:
          'Learn wave superposition, reflection, transmission, and why open pipe ends still reflect sound with an interactive boundary explorer.',
        canonicalPath: '/waves/reflection-transmission',
      },
    },
    {
      id: 'waves-standing-waves',
      href: '/waves/standing-waves',
      title: 'Standing Waves and Harmonics',
      shortTitle: 'Standing Waves',
      description:
        'Connect reflected waves, nodes, antinodes, harmonics, and musical pitch on strings and air columns.',
      seo: {
        title: 'Standing Waves and Harmonics',
        description:
          'Learn standing waves, harmonics, strings, air columns, and musical pitch with an interactive node-and-antinode explorer.',
        canonicalPath: '/waves/standing-waves',
      },
    },
    {
      id: 'waves-spectrograms',
      href: '/waves/spectrograms',
      title: 'Spectrograms',
      shortTitle: 'Spectrograms',
      description:
        'Read sound as a picture of frequency against time, and meet the window-length tradeoff every analyzer lives with.',
      seo: {
        title: 'Spectrograms',
        description:
          'Learn to read a spectrogram with a live microphone display, example sounds, frequency and decibel measurements, and the time-frequency tradeoff.',
        canonicalPath: '/waves/spectrograms',
      },
    },
    {
      id: 'waves-sound-synthesis',
      href: '/waves/sound-synthesis',
      title: 'Sound Synthesis',
      shortTitle: 'Sound Synthesis',
      description:
        'Shape harmonic amplitudes, play a piano keyboard, and watch sound as a waveform or spectrogram.',
      seo: {
        title: 'Sound Synthesis',
        description:
          'Learn how additive synthesis builds musical timbre from harmonics with a playable piano keyboard, waveform display, and live spectrogram.',
        canonicalPath: '/waves/sound-synthesis',
      },
    },
  ],
};
