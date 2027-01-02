import {host} from '@/lib/host';
import {matchesMobile} from '@/lib/use-is-mobile';

import {browserHistory} from './browser-history';
import type {NavPlace} from './nav-location';
import {locationAt, NOWHERE} from './routes';

/** Has the host open a place. Rejects when it can't, as for a thread deleted meanwhile. */
export async function openPlace(place: NavPlace): Promise<void> {
  if (place.thread) await host.openThread(place.thread);
  else if (place.overview) await host.openOverview(place.overview);
  else if (place.board) await host.openBoard(place.board);
  else if (place.draft) await host.newThread(place.draft);
}

/**
 * Opens the thread or workspace page the address names before the app asks the host what's open, so it starts there
 * instead of showing what was open last for a moment.
 */
export async function openAddress(): Promise<void> {
  const address = browserHistory()?.address();
  const from = {
    current: NOWHERE,
    phone: matchesMobile(),
    // Not known yet. The host opens what it can, and the app goes by the address once it knows.
    enabled: () => true,
  };
  const place = address && locationAt(address, from);
  // A new thread's page may still be open with the checkout picked for it, which opening it again would lose.
  if (!place || place.draft) return;

  // The app tries once more when it finds itself somewhere else, and tells the user if there's nothing there.
  await openPlace(place).catch(() => {});
}
