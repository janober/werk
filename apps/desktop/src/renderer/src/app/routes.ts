import type {FeatureFlagId} from '@n8n-werk/protocol';

import type {MobileTab} from '@/features/mobile/mobile-types';
import {SETTINGS_TABS} from '@/features/settings';
import {isTodosView} from '@/features/todos';
import {routeFor, routeTable} from '@/lib/route-table';

import type {NavLocation, NavPlace} from './nav-location';
import {type Cover, frontCover} from './use-view';

/**
 * Every page of the app and its address. To give a page one, add a route here: the web client's address bar, links,
 * refresh, and what Back and Forward stop at all follow from it.
 *
 * Addresses get bookmarked and shared, so one that has shipped keeps working: when it changes, leave the old pattern in
 * with only its `read`. They hold ids, never titles or file names, since they end up in browser histories and server
 * logs. So the tab in front of a thread isn't in its address; the thread's own tabs remember that. A resource or a page
 * goes in the path, and a filter or a selection on it after the `?`.
 */

/** What an address is read against. */
export interface From {
  /** Where the user is, for what an address leaves open: Settings opens over the thread that's there, for one. */
  current: NavLocation;
  /** The phone layout has lists of its own for what the wide one shows as a page, or beside it. */
  phone: boolean;
  /** Whether a feature is on. A page of one that's off has no address. */
  enabled: (feature: FeatureFlagId) => boolean;
}

/** Leads to wherever the user was last, and on a phone to the Inbox. */
const HOME = '/';

const CONVERSATION: NavLocation['view'] = {
  page: {kind: 'conversation'},
  covers: [],
  tab: null,
};

const NO_PLACE: NavPlace = {
  thread: null,
  overview: null,
  board: null,
  draft: null,
};

/** Where the user is before anything is open. */
export const NOWHERE: NavLocation = {
  ...NO_PLACE,
  groupId: null,
  view: CONVERSATION,
  screen: {kind: 'content'},
  settingsTab: 'models',
  settingsProvider: null,
  mod: null,
  memoryView: 'scope:user',
  todosView: 'today',
  task: null,
  pad: 'status-ledger',
  show: null,
};

/* ------------------------------------------------------------------ Writing */

/** The page over what's open, when it's what the screen shows. */
const front = (l: NavLocation): Cover | undefined =>
  l.screen.kind === 'content' ? frontCover(l.view) : undefined;

const onRail = (
  l: NavLocation,
  page: Extract<Cover, {kind: 'rail'}>['page'],
): boolean => {
  const cover = front(l);

  return cover?.kind === 'rail' && cover.page === page;
};

const onList = (l: NavLocation, tab: MobileTab): boolean =>
  l.screen.kind === 'list' && l.screen.tab === tab;

/** What's open, when nothing is over it. */
const openPlace = (l: NavLocation): NavPlace =>
  l.screen.kind === 'content' && !front(l) ? l : NO_PLACE;

/** The thread's page in front of its conversation, if one is. */
const threadPage = ({view}: NavLocation) =>
  view.tab === null && !view.behind ? view.page.kind : 'conversation';

const show = (l: NavLocation) => ({show: l.show ?? undefined});

/* ------------------------------------------------------------------ Reading */

/** A page over what's open now. */
const over = (
  {current}: From,
  cover: Cover,
  rest?: Partial<NavLocation>,
): NavLocation => ({
  ...current,
  show: null,
  ...rest,
  screen: {kind: 'content'},
  view: {...current.view, covers: [cover]},
});

/** A thread or a workspace's page, with nothing over it. */
const open = (
  {current}: From,
  place: Partial<NavPlace>,
  rest?: Partial<NavLocation>,
): NavLocation => ({
  ...current,
  ...NO_PLACE,
  ...place,
  groupId: null,
  show: null,
  view: CONVERSATION,
  ...rest,
  screen: {kind: 'content'},
});

/** One of the phone layout's screens. */
const onPhone = (
  {current}: From,
  screen: NavLocation['screen'],
): NavLocation => ({
  ...current,
  screen,
  show: null,
  view: {...current.view, covers: []},
});

/** The thread that's already open keeps its tab, and its page behind the conversation: its address leaves them out. */
const conversationOf = ({current}: From, thread: string) =>
  thread === current.thread
    ? {
        ...current.view,
        covers: [],
        behind: current.view.page.kind !== 'conversation',
      }
    : CONVERSATION;

/* ------------------------------------------------------------------- Routes */

const page = routeFor<NavLocation, From>();

/** A list only the phone layout has. */
const list = (path: string, tab: MobileTab) =>
  page(path, {
    write: l => (onList(l, tab) ? {} : null),
    read: (_, from) => (from.phone ? onPhone(from, {kind: 'list', tab}) : null),
  });

const SCOPE = 'scope:';

const table = routeTable<NavLocation, From>([
  page(HOME, {
    read: (_, from) =>
      from.phone ? onPhone(from, {kind: 'list', tab: 'inbox'}) : null,
  }),
  list('/inbox', 'inbox'),
  list('/workspaces', 'workspaces'),
  list('/more', 'more'),

  page('/thread/:id', {
    write(l) {
      const {thread} = openPlace(l);
      const shown = threadPage(l);

      return thread && shown !== 'changes' && shown !== 'context'
        ? {id: thread}
        : null;
    },
    read: ({id}, from) =>
      open(from, {thread: id}, {view: conversationOf(from, id)}),
  }),
  page('/thread/:id/changes', {
    write(l) {
      const {thread} = openPlace(l);

      return thread && threadPage(l) === 'changes' ? {id: thread} : null;
    },
    read: ({id}, from) =>
      open(
        from,
        {thread: id},
        {view: {...CONVERSATION, page: {kind: 'changes'}}},
      ),
  }),
  page('/thread/:id/context', {
    write(l) {
      const {thread} = openPlace(l);

      return thread && threadPage(l) === 'context' ? {id: thread} : null;
    },
    read: ({id}, from) =>
      open(
        from,
        {thread: id},
        {view: {...CONVERSATION, page: {kind: 'context'}}},
      ),
  }),
  page('/threads?show', {
    write: l => (onRail(l, 'threads') ? show(l) : null),
    read: (params, from) =>
      over(from, {kind: 'rail', page: 'threads'}, {show: params.show ?? null}),
  }),

  page('/workspace/new', {
    write(l) {
      const cover = front(l);

      return cover?.kind === 'workspace' && !cover.editor.workspaceId
        ? {}
        : null;
    },
    read: (_, from) =>
      over(from, {
        kind: 'workspace',
        editor: {workspaceId: null, tab: 'general'},
      }),
  }),
  // The phone layout shows a workspace's threads as a list, which is what its Overview is in the wide one.
  page('/workspace/:id?show', {
    write(l) {
      if (l.screen.kind === 'workspace') return {id: l.screen.id};
      const {overview} = openPlace(l);

      return overview && !l.groupId ? {id: overview, ...show(l)} : null;
    },
    read: (params, from) =>
      from.phone
        ? onPhone(from, {kind: 'workspace', id: params.id})
        : open(from, {overview: params.id}, {show: params.show ?? null}),
  }),
  page('/workspace/:id/board', {
    write(l) {
      const {board} = openPlace(l);

      return board ? {id: board} : null;
    },
    read: ({id}, from) =>
      from.enabled('board') ? open(from, {board: id}) : null,
  }),
  page('/workspace/:id/new', {
    write(l) {
      const {draft} = openPlace(l);

      return draft ? {id: draft} : null;
    },
    read: ({id}, from) => open(from, {draft: id}),
  }),
  page('/workspace/:id/settings', {
    write(l) {
      const cover = front(l);

      return cover?.kind === 'workspace' && cover.editor.workspaceId
        ? {id: cover.editor.workspaceId}
        : null;
    },
    read: ({id}, from) =>
      over(from, {
        kind: 'workspace',
        editor: {workspaceId: id, tab: 'general'},
      }),
  }),
  page('/workspace/:id/project/:project/:section', {
    write(l) {
      const {overview} = openPlace(l);

      return overview && l.groupId && l.show
        ? {id: overview, project: l.groupId, section: l.show}
        : null;
    },
    read: ({id, project, section}, from) =>
      from.enabled('projects')
        ? open(from, {overview: id}, {groupId: project, show: section})
        : null,
  }),
  page('/workspace/:id/project/:project', {
    write(l) {
      const {overview} = openPlace(l);

      return overview && l.groupId ? {id: overview, project: l.groupId} : null;
    },
    read: ({id, project}, from) =>
      from.enabled('projects')
        ? open(from, {overview: id}, {groupId: project})
        : null,
  }),

  page('/bots?show', {
    write: l => (onRail(l, 'bots') ? show(l) : onList(l, 'bots') ? {} : null),
    read: (params, from) =>
      from.phone
        ? onPhone(from, {kind: 'list', tab: 'bots'})
        : over(from, {kind: 'rail', page: 'bots'}, {show: params.show ?? null}),
  }),
  page('/bots/new', {
    write(l) {
      const cover = front(l);

      return cover?.kind === 'hub' && !cover.hub.id ? {} : null;
    },
    read: (_, from) => over(from, {kind: 'hub', hub: {page: 'bot', id: null}}),
  }),
  page('/bots/:id/settings', {
    write(l) {
      const cover = front(l);

      return cover?.kind === 'hub' && cover.hub.id ? {id: cover.hub.id} : null;
    },
    read: ({id}, from) => over(from, {kind: 'hub', hub: {page: 'bot', id}}),
  }),

  page('/settings', {
    read: (_, from) => over(from, {kind: 'rail', page: 'settings'}),
  }),
  page('/settings/models/:provider', {
    write: l =>
      onRail(l, 'settings') && l.settingsTab === 'models' && l.settingsProvider
        ? {provider: l.settingsProvider}
        : null,
    read: ({provider}, from) =>
      over(
        from,
        {kind: 'rail', page: 'settings'},
        {settingsTab: 'models', settingsProvider: provider},
      ),
  }),
  page('/settings/mods/:mod', {
    write: l =>
      onRail(l, 'settings') && l.settingsTab === 'mods' && l.mod
        ? {mod: l.mod}
        : null,
    read: ({mod}, from) =>
      over(from, {kind: 'rail', page: 'settings'}, {settingsTab: 'mods', mod}),
  }),
  page('/settings/:tab', {
    write: l => (onRail(l, 'settings') ? {tab: l.settingsTab} : null),
    read: ({tab}, from) =>
      SETTINGS_TABS.some(t => t.id === tab)
        ? over(
            from,
            {kind: 'rail', page: 'settings'},
            {settingsTab: tab, settingsProvider: null, mod: null},
          )
        : null,
  }),

  page('/memory', {
    read: (_, from) => over(from, {kind: 'rail', page: 'memory'}),
  }),
  page('/memory/:scope', {
    write: l =>
      onRail(l, 'memory')
        ? {
            scope: l.memoryView.startsWith(SCOPE)
              ? l.memoryView.slice(SCOPE.length)
              : l.memoryView,
          }
        : null,
    read: ({scope}, from) =>
      over(
        from,
        {kind: 'rail', page: 'memory'},
        {memoryView: scope === 'pending' ? scope : SCOPE + scope},
      ),
  }),

  page('/tasks', {
    read: (_, from) =>
      from.enabled('todos') ? over(from, {kind: 'rail', page: 'todos'}) : null,
  }),
  page('/tasks/:view?task', {
    write: l =>
      onRail(l, 'todos')
        ? {view: l.todosView, task: l.task ?? undefined}
        : null,
    read: ({view, task}, from) =>
      from.enabled('todos') && isTodosView(view)
        ? over(
            from,
            {kind: 'rail', page: 'todos'},
            {todosView: view, task: task ?? null},
          )
        : null,
  }),

  page('/scratchpad', {
    read: (_, from) => over(from, {kind: 'rail', page: 'scratchpad'}),
  }),
  page('/scratchpad/:pad', {
    write: l => (onRail(l, 'scratchpad') ? {pad: l.pad} : null),
    read: ({pad}, from) =>
      over(from, {kind: 'rail', page: 'scratchpad'}, {pad}),
  }),

  page('/usage?show', {
    write: l => (front(l)?.kind === 'usage' ? show(l) : null),
    read: (params, from) =>
      over(from, {kind: 'usage'}, {show: params.show ?? null}),
  }),

  page('/mod/:mod/:page', {
    write(l) {
      const cover = front(l);

      return cover?.kind === 'mod'
        ? {mod: cover.modId, page: cover.pageId}
        : null;
    },
    read: ({mod, page: pageId}, from) =>
      over(from, {kind: 'mod', modId: mod, pageId}),
  }),
]);

/** The address of where the user is. */
export const addressOf = (l: NavLocation): string => table.addressOf(l) ?? HOME;

/** Where an address leads, or null for one that leads nowhere in particular. */
export const locationAt = table.placeAt;

/**
 * Names a location by what's on screen, so changing a hidden setting (the settings tab last open, while in a thread)
 * isn't a step for Back. That's its address, and the one thing on screen that an address leaves out: the thread's tab.
 */
export const visible = (l: NavLocation): string =>
  JSON.stringify([
    addressOf(l),
    l.screen.kind,
    openPlace(l) === l ? l.view.tab : null,
  ]);
