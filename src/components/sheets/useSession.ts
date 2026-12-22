import { useSyncExternalStore } from 'react';
import type { Session } from '../../lib/sheets/session';

/** Redraws the component whenever anything in the session changes. */
export const useSession = (session: Session): number =>
  useSyncExternalStore(session.subscribe, () => session.version, () => 0);

export const isMac = (): boolean => /Mac|iPhone|iPad/.test(navigator.platform);
