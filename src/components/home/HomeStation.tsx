import type { ComponentType } from 'react';

import HedgehogBowl from './stations/HedgehogBowl';
import LightClock from './stations/LightClock';
import NumberLine from './stations/NumberLine';
import PluckedString from './stations/PluckedString';
import QuantumPacket from './stations/QuantumPacket';
import ShakenCharge from './stations/ShakenCharge';
import { Station } from './stations/Station';
import StretchedOrbit from './stations/StretchedOrbit';
import WormRuler from './stations/WormRuler';

// The picture for each module on the home page, by the module's id in `src/data/modules`.
const STATIONS: Record<string, ComponentType> = {
  math: NumberLine,
  measurement: WormRuler,
  mechanics: HedgehogBowl,
  astronomy: StretchedOrbit,
  'waves-and-oscillations': PluckedString,
  electromagnetism: ShakenCharge,
  relativity: LightClock,
  quantum: QuantumPacket,
};

/** One stretch of the home page's ink line. A module without a picture gets a plain line. */
export default function HomeStation({ id, name }: { id: string; name: string }) {
  const Picture = STATIONS[id];
  return Picture ? <Picture /> : <Station label={name} />;
}
