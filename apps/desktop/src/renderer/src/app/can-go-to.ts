import type {FeatureFlagId} from '@n8n-werk/protocol';
import type {Workspace} from '@n8n-werk/protocol/host-api/types';

import {hidesPlace, type NavLocation, sameNavPlace} from './nav-location';
import {frontCover} from './use-view';

interface WithId {
  id: string;
}

/** What there is to go to. A list that's undefined hasn't loaded, and may hold anything. */
export interface Known {
  /** Where the user is now. */
  here: NavLocation;
  phone: boolean;
  workspaces: readonly Pick<Workspace, 'id' | 'groups'>[];
  /** The threads, or undefined when the host left some out. */
  threads: readonly WithId[] | undefined;
  enabled: (feature: FeatureFlagId) => boolean;
  /** Whether a tab of the open thread is still open. */
  tabOpen: (tab: string) => boolean;
  bots: readonly WithId[] | undefined;
  modPages: readonly {modId: string; id: string}[] | undefined;
  providers: readonly WithId[];
  tasks: readonly WithId[] | undefined;
  pads: readonly WithId[] | undefined;
}

const has = (list: readonly WithId[] | undefined, id: string | null) =>
  !id || !list || list.some(item => item.id === id);

/** What's open under any page, which has to be opened again first. */
function placeIsThere(l: NavLocation, known: Known): boolean {
  const {workspaces} = known;

  if (l.screen.kind !== 'content')
    return (
      known.phone && (l.screen.kind === 'list' || has(workspaces, l.screen.id))
    );

  if (hidesPlace(l)) return true;
  if (l.thread) return has(known.threads, l.thread);
  if (l.board) return known.enabled('board') && has(workspaces, l.board);
  if (l.draft) return has(workspaces, l.draft);
  // Nothing open at all, as before the first workspace, can't be asked for.
  if (!l.overview) return sameNavPlace(l, known.here);

  const workspace = workspaces.find(w => w.id === l.overview);
  if (!workspace || !l.groupId) return Boolean(workspace);

  return (
    known.enabled('projects') &&
    (l.groupId === 'default' || has(workspace.groups ?? [], l.groupId))
  );
}

/** The page in front of that, and what it's about. */
function pageIsThere(l: NavLocation, known: Known): boolean {
  const front = frontCover(l.view);

  switch (front?.kind) {
    case undefined:
      return (
        l.view.tab === null ||
        l.thread !== known.here.thread ||
        known.tabOpen(l.view.tab)
      );
    case 'hub':
      return has(known.bots, front.hub.id);
    case 'workspace':
      return has(known.workspaces, front.editor.workspaceId);
    case 'mod':
      return (
        !known.modPages ||
        known.modPages.some(
          p => p.modId === front.modId && p.id === front.pageId,
        )
      );
    case 'usage':
      return true;
    case 'rail':
      break;
  }

  switch (front.page) {
    case 'settings':
      return (
        l.settingsTab !== 'models' || has(known.providers, l.settingsProvider)
      );
    case 'todos':
      return known.enabled('todos') && has(known.tasks, l.task);
    case 'scratchpad':
      return has(known.pads, l.pad);
    default:
      return true;
  }
}

/** Whether a location still leads somewhere: not to a deleted thread or a closed tab. */
export const canGoTo = (l: NavLocation, known: Known): boolean =>
  placeIsThere(l, known) && pageIsThere(l, known);
