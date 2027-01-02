import type {NavLocation, NavPlace} from './nav-location';
import type {Cover} from './use-view';

/**
 * The address of each place in the web client, and the place each address leads to. Addresses get bookmarked and
 * shared, so one that has shipped keeps working: change what's written here, and go on reading the old form.
 *
 * They hold ids, never titles or file names, since they end up in browser histories and server logs. So the tab in
 * front of a thread isn't part of its address; the thread's own tabs remember that.
 */

/** Leads to wherever the user was last: the phone layout's lists, and what a bare link to the server opens. */
export const HOME = '/';

const NO_PLACE: NavPlace = {
  thread: null,
  overview: null,
  board: null,
  draft: null,
};

/** Where an address is read from when nothing is open yet. */
export const NOWHERE: NavLocation = {
  ...NO_PLACE,
  groupId: null,
  view: {page: {kind: 'conversation'}, covers: [], tab: null},
  settingsTab: 'models',
  settingsProvider: null,
  memoryView: 'scope:user',
  todosView: 'today',
};

const MEMORY_SCOPE = 'scope:';

/** A colon is fine in a path, and memory's scopes and task sources read better with it. */
const encode = (part: string) =>
  encodeURIComponent(part).replaceAll('%3A', ':');

const join = (...parts: string[]) => `/${parts.map(encode).join('/')}`;

function coverPath(cover: Cover, l: NavLocation): string {
  switch (cover.kind) {
    case 'usage':
      return join('usage');
    case 'hub':
      return cover.hub.id
        ? join('bots', cover.hub.id, 'settings')
        : join('bots', 'new');
    case 'workspace':
      return cover.editor.workspaceId
        ? join('workspace', cover.editor.workspaceId, 'settings')
        : join('workspace', 'new');
    case 'mod':
      return join('mod', cover.modId, cover.pageId);
    case 'rail':
      break;
  }

  switch (cover.page) {
    case 'settings':
      // A provider's page is part of Models; the other tabs leave the last one open behind them.
      return l.settingsTab === 'models' && l.settingsProvider
        ? join('settings', 'models', l.settingsProvider)
        : join('settings', l.settingsTab);
    case 'memory':
      return join(
        'memory',
        l.memoryView.startsWith(MEMORY_SCOPE)
          ? l.memoryView.slice(MEMORY_SCOPE.length)
          : l.memoryView,
      );
    case 'todos':
      return join('tasks', l.todosView);
    case 'scratchpad':
    case 'bots':
    case 'threads':
      return join(cover.page);
  }
}

/** The address of a place. */
export function pathOf(l: NavLocation): string {
  const cover = l.view.covers.at(-1);
  if (cover) return coverPath(cover, l);

  if (l.thread) {
    const {page, tab, behind} = l.view;
    const inFront = tab === null && !behind;

    return inFront && (page.kind === 'changes' || page.kind === 'context')
      ? join('thread', l.thread, page.kind)
      : join('thread', l.thread);
  }

  if (l.overview)
    return l.groupId
      ? join('workspace', l.overview, 'project', l.groupId)
      : join('workspace', l.overview);

  if (l.board) return join('workspace', l.board, 'board');
  if (l.draft) return join('workspace', l.draft, 'new');

  return HOME;
}

/** The parts of a path, or null for one that isn't properly encoded. */
function split(path: string): string[] | null {
  try {
    return path.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return null;
  }
}

/** `cover` over what's open now. */
const over = (
  current: NavLocation,
  cover: Cover,
  rest?: Partial<NavLocation>,
): NavLocation => ({
  ...current,
  ...rest,
  view: {...current.view, covers: [cover]},
});

/** A thread or a workspace's page, with nothing over it. */
const at = (
  current: NavLocation,
  place: Partial<NavPlace>,
  groupId: string | null = null,
): NavLocation => ({
  ...current,
  ...NO_PLACE,
  ...place,
  groupId,
  view: NOWHERE.view,
});

/** Reads what follows the first part of a path; null when no place has that address. */
type Reader = (rest: string[], current: NavLocation) => NavLocation | null;

/** For a page with nothing under it. */
const page =
  (cover: Cover): Reader =>
  (rest, current) =>
    rest.length === 0 ? over(current, cover) : null;

const readThread: Reader = ([id, shows, ...more], current) => {
  if (!id || more.length) return null;
  const thread = at(current, {thread: id});

  if (shows === 'changes' || shows === 'context')
    return {...thread, view: {...thread.view, page: {kind: shows}}};
  if (shows) return null;
  if (id !== current.thread) return thread;

  // The thread that's already open keeps its tab, and its page behind the conversation: its address leaves them out.
  const behind = current.view.page.kind !== 'conversation';

  return {...thread, view: {...current.view, covers: [], behind}};
};

const readWorkspace: Reader = ([id, shows, group, ...more], current) => {
  if (!id || more.length) return null;
  if (shows === 'project' && group) return at(current, {overview: id}, group);
  if (group) return null;

  const settingsOf = (workspaceId: string | null) =>
    over(current, {
      kind: 'workspace',
      editor: {workspaceId, tab: 'general'},
    });

  switch (shows) {
    case undefined:
      return id === 'new' ? settingsOf(null) : at(current, {overview: id});
    case 'board':
      return at(current, {board: id});
    case 'new':
      return at(current, {draft: id});
    case 'settings':
      return settingsOf(id);
    default:
      return null;
  }
};

const readBots: Reader = ([id, shows, ...more], current) => {
  if (!id) return over(current, {kind: 'rail', page: 'bots'});
  if (more.length) return null;
  const settingsOf = (bot: string | null) =>
    over(current, {kind: 'hub', hub: {page: 'bot', id: bot}});

  if (shows === 'settings') return settingsOf(id);

  return id === 'new' && !shows ? settingsOf(null) : null;
};

const readMod: Reader = ([modId, pageId, ...more], current) =>
  modId && pageId && !more.length
    ? over(current, {kind: 'mod', modId, pageId})
    : null;

const readSettings: Reader = ([tab, provider, ...more], current) => {
  if (more.length || (provider && tab !== 'models')) return null;

  return over(
    current,
    {kind: 'rail', page: 'settings'},
    tab ? {settingsTab: tab, settingsProvider: provider ?? null} : {},
  );
};

const readMemory: Reader = ([scope, ...more], current) => {
  if (more.length) return null;
  const memoryView = scope === 'pending' ? scope : `${MEMORY_SCOPE}${scope}`;

  return over(
    current,
    {kind: 'rail', page: 'memory'},
    scope ? {memoryView} : {},
  );
};

const readTasks: Reader = ([todosView, ...more], current) =>
  more.length
    ? null
    : over(
        current,
        {kind: 'rail', page: 'todos'},
        todosView ? {todosView} : {},
      );

const READERS = new Map<string, Reader>([
  ['thread', readThread],
  ['workspace', readWorkspace],
  ['bots', readBots],
  ['mod', readMod],
  ['settings', readSettings],
  ['memory', readMemory],
  ['tasks', readTasks],
  ['scratchpad', page({kind: 'rail', page: 'scratchpad'})],
  ['threads', page({kind: 'rail', page: 'threads'})],
  ['usage', page({kind: 'usage'})],
]);

/**
 * The place at an address, or null for home and for an address no place has. What the address leaves open is taken from
 * `current`: a page such as Settings opens over the thread that's there, on the tab it was last on when none is named.
 */
export function locationAt(
  path: string,
  current: NavLocation,
): NavLocation | null {
  const [root, ...rest] = split(path) ?? [];

  return (root && READERS.get(root)?.(rest, current)) || null;
}
