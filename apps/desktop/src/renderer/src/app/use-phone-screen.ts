import {useCallback, useEffect, useState} from 'react';

import {
  CONTENT,
  INBOX,
  type MobileScreen,
} from '@/features/mobile/mobile-types';
import {
  NEW_THREAD_EVENT,
  OPEN_BOARD_EVENT,
  OPEN_OVERVIEW_EVENT,
  OPEN_THREAD_EVENT,
  type ProjectPageRequest,
} from '@/lib/host';

import {type NavPlace, sameNavPlace} from './nav-location';

/** What each request to the host asks it to open. */
const ASKED: Record<string, (e: Event) => Partial<NavPlace>> = {
  [OPEN_THREAD_EVENT]: e => ({thread: (e as CustomEvent<string>).detail}),
  [NEW_THREAD_EVENT]: e => ({draft: (e as CustomEvent<string>).detail}),
  [OPEN_OVERVIEW_EVENT]: e => ({
    overview: (e as CustomEvent<ProjectPageRequest>).detail.workspaceId,
  }),
  [OPEN_BOARD_EVENT]: e => ({
    board: (e as CustomEvent<ProjectPageRequest>).detail.workspaceId,
  }),
};

/**
 * Which of its screens the phone layout shows, and how to show another. What's opened comes to the front by itself. The
 * wide layout has the lists beside its page, so there it's always the page.
 */
export function usePhoneScreen({
  phone,
  place,
  page,
  workspaces,
}: {
  phone: boolean;
  /** What's open now. */
  place: NavPlace;
  /** The page over that, or null: another one is another object. */
  page: object | null;
  /** The workspaces that have a list of their own. */
  workspaces: readonly {id: string}[] | undefined;
}): [MobileScreen, (screen: MobileScreen) => void] {
  const [screen, setScreen] = useState(phone ? INBOX : CONTENT);
  /** What was asked for in this window, until it's open. */
  const [asked, setAsked] = useState<Partial<NavPlace> | null>(null);
  const [lastPage, setLastPage] = useState(page);

  useEffect(() => {
    const onAsked = (e: Event) => setAsked(ASKED[e.type]?.(e) ?? null);
    for (const name of Object.keys(ASKED))
      window.addEventListener(name, onAsked);

    return () => {
      for (const name of Object.keys(ASKED))
        window.removeEventListener(name, onAsked);
    };
  }, []);

  const show = useCallback((next: MobileScreen) => {
    setAsked(null);
    setScreen(next);
  }, []);

  if (!phone && screen.kind !== 'content') setScreen(CONTENT);

  // Only once it's open: any sooner would show what was open before, and leave a step for that. What another device
  // opens wasn't asked for here, and leaves the list alone.
  if (asked && sameNavPlace({...place, ...asked}, place)) show(CONTENT);

  if (page !== lastPage) {
    setLastPage(page);
    if (page) show(CONTENT);
  }

  // A workspace's list goes with the workspace.
  if (
    screen.kind === 'workspace' &&
    workspaces &&
    !workspaces.some(w => w.id === screen.id)
  )
    setScreen(INBOX);

  return [screen, show];
}
