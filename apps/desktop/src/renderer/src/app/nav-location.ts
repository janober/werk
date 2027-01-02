import type {MobileScreen} from '@/features/mobile/mobile-types';
import {
  BOTS_PAGE,
  projectPage,
  THREADS_PAGE,
  USAGE_PAGE,
  workspacePage,
} from '@/lib/page-show';

import {frontCover, type View} from './use-view';

/** What's open under any page: at most one of these, and none before there's a workspace. */
export interface NavPlace {
  thread: string | null;
  /** The workspace whose Overview is open, with no thread. */
  overview: string | null;
  /** The workspace whose Board is open, with no thread. */
  board: string | null;
  /** The workspace whose new thread's page is open, before its first message makes it a thread. */
  draft: string | null;
}

/**
 * Where the user is in the app, as one snapshot: what's open, the page covering it and what that page is on. Back and
 * Forward step between these, and each has an address (see `routes.ts`).
 *
 * To give a page something more to come back to, add it here, to the app's `here` and `restore`, and to its route.
 */
export interface NavLocation extends NavPlace {
  /** The project open within Overview; null for the workspace's own Overview. */
  groupId: string | null;
  view: View;
  /** The phone layout's screen; always `content` in the wide one, which shows its lists beside it. */
  screen: MobileScreen;
  settingsTab: string;
  /** The provider's page open under Models, by credential id. */
  settingsProvider: string | null;
  /** The mod whose details are open under Mods. */
  mod: string | null;
  memoryView: string;
  todosView: string;
  /** The task whose details are open on Tasks. */
  task: string | null;
  /** The pad open on Scratchpad. */
  pad: string;
  /** The filter or section the page in front is on (see `page-show.ts`); null for the one it starts on. */
  show: string | null;
}

export const sameNavPlace = (a: NavPlace, b: NavPlace): boolean =>
  a.thread === b.thread &&
  a.overview === b.overview &&
  a.board === b.board &&
  a.draft === b.draft;

/**
 * Whether what's on screen hides the open thread entirely (a Bots page, the Overview of every thread, a phone's list),
 * rather than being about it or a page over it. These come back over whatever is open.
 */
export function hidesPlace(l: NavLocation): boolean {
  const front = frontCover(l.view);

  return (
    l.screen.kind !== 'content' ||
    front?.kind === 'hub' ||
    (front?.kind === 'rail' && front.page === 'threads')
  );
}

/** Whether a new thread's page is on screen, with nothing over it. */
export const isNewThread = ({draft, screen, view}: NavLocation): boolean =>
  draft !== null &&
  screen.kind === 'content' &&
  view.covers.length === 0 &&
  view.tab === null;

/** The name of the page in front for its filter or section, or null for a page that has none. */
export function showKeyOf({
  view,
  overview,
  groupId,
}: Pick<NavLocation, 'view' | 'overview' | 'groupId'>): string | null {
  const front = frontCover(view);
  if (front?.kind === 'usage') return USAGE_PAGE;
  if (front?.kind === 'rail' && front.page === 'bots') return BOTS_PAGE;
  if (front?.kind === 'rail' && front.page === 'threads') return THREADS_PAGE;
  if (front || !overview) return null;

  return groupId ? projectPage(overview, groupId) : workspacePage(overview);
}
