import {coverOf, frontCover, type View} from './use-view';

/** What's open under any page: at most one of these, and none before there's a workspace. */
export interface NavPlace {
  thread: string | null;
  /** The project whose Overview is open, with no thread. */
  overview: string | null;
  /** The project whose Board is open, with no thread. */
  board: string | null;
  /** The project whose new thread's page is open, before its first message makes it a thread. */
  draft: string | null;
}

/**
 * Where the user is in the app, as one snapshot: the thread, the tab in front of it, and whichever page covers it
 * (settings and its tab, memory and its view, usage, a project page, code review, context). Back and forward step
 * between these like a browser, so every way of moving around the app is undoable the same way.
 */
export interface NavLocation extends NavPlace {
  /** Details within Overview; null for the workspace overview itself. */
  groupId: string | null;
  view: View;
  settingsTab: string;
  settingsProvider: string | null;
  memoryView: string;
  todosView: string;
}

export const sameNavPlace = (a: NavPlace, b: NavPlace): boolean =>
  a.thread === b.thread &&
  a.overview === b.overview &&
  a.board === b.board &&
  a.draft === b.draft;

/**
 * Only the parts that are on screen count, so changing a hidden setting (e.g. the remembered settings tab while in a
 * thread) adds no entry. The Bots pages hide the thread entirely, so it isn't part of where they are:
 * opening one of their runs and going back lands on the page whatever thread was under it.
 */
export function visible(l: NavLocation): string {
  const front = frontCover(l.view);
  if (front?.kind === 'hub') return JSON.stringify({hub: front.hub});
  // The Overview of every thread hides the thread the same way.
  if (front?.kind === 'rail' && front.page === 'threads')
    return JSON.stringify({threads: true});

  const where = {
    thread: l.thread,
    overview: l.overview,
    groupId: l.groupId,
    board: l.board,
    draft: l.draft,
  };

  if (front?.kind === 'usage') return JSON.stringify({...where, usage: true});

  // A project page stays where it is while settings is open over it.
  const editor = coverOf(l.view, 'workspace')?.editor;

  const page = editor
    ? {editor}
    : front?.kind === 'rail'
      ? front.page === 'todos'
        ? {todos: l.todosView}
        : front.page === 'memory'
          ? {memory: l.memoryView}
          : front.page === 'scratchpad'
            ? {scratchpad: true}
            : front.page === 'bots'
              ? {bots: true}
              : {settings: l.settingsTab, provider: l.settingsProvider}
      : front?.kind === 'mod'
        ? {mod: `${front.modId}:${front.pageId}`}
        : {
            tab: l.view.tab,
            changes: l.view.page.kind === 'changes',
            context: l.view.page.kind === 'context',
          };

  return JSON.stringify({...where, ...page});
}

/**
 * Whether a page that hides the thread entirely (a Bots page, the Overview of every thread) is what's on screen,
 * rather than a page over it. These come back over whatever thread is open.
 */
export function isHubPage(l: NavLocation): boolean {
  const front = frontCover(l.view);

  return (
    front?.kind === 'hub' ||
    (front?.kind === 'rail' && front.page === 'threads')
  );
}
