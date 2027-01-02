import type {
  Workspace,
  WorkspaceGroup,
  AppState,
} from '@n8n-werk/protocol/host-api/types';
import {useEffect, useSyncExternalStore} from 'react';

import {host, OPEN_OVERVIEW_EVENT, OPEN_BOARD_EVENT} from '@/lib/host';
import {projectPage, setPageShow} from '@/lib/page-show';
import {viewState} from '@/lib/view-state';

export const defaultGroup: WorkspaceGroup = {
  id: 'default',
  name: 'No project',
  description: '',
  notes: '',
  issueIds: [],
  linearProjectIds: [],
  worktreeIds: [],
};
const listeners = new Set<() => void>();

function subscribe(fn: () => void) {
  listeners.add(fn);

  return () => {
    listeners.delete(fn);
  };
}

function notify() {
  for (const fn of listeners) fn();
}

const key = 'workspaceGroups';

export function visitKey(workspaceId: string, groupId: string): string {
  return 'visit.' + workspaceId + '.' + groupId;
}

/** Last conversation the user opened, not whichever agent finished most recently. */
export function lastThreadKey(workspaceId: string, groupId: string): string {
  return 'last.' + workspaceId + '.' + groupId;
}

function choices() {
  return (viewState.get(key) ?? {}) as Record<string, string>;
}

export function selectGroup(workspaceId: string, groupId: string): void {
  if (choices()[workspaceId] === groupId) return;
  viewState.set(key, {...choices(), [workspaceId]: groupId});
  notify();
}

export function forgetGroup(workspaceId: string, groupId: string): void {
  if (choices()[workspaceId] === groupId) selectGroup(workspaceId, 'default');
  viewState.set(visitKey(workspaceId, groupId), undefined);
  viewState.set(lastThreadKey(workspaceId, groupId), undefined);
}

/** The project selected in a workspace, read now: for a handler. A component uses `useWorkspaceGroup`. */
export function selectedGroup(project: Workspace): WorkspaceGroup {
  const id = choices()[project.id] ?? 'default';

  return project.groups?.find(g => g.id === id) ?? defaultGroup;
}

export function useWorkspaceGroup(project?: Workspace): WorkspaceGroup {
  return useSyncExternalStore(subscribe, () =>
    project ? selectedGroup(project) : defaultGroup,
  );
}

// Project details are a subpage of the workspace overview, not a second checkout or a thread.
let page: {workspaceId: string; create: boolean} | null = null;

/** A project's sections, and `all`: the list of every project in the workspace. */
export const PROJECT_SECTIONS = [
  'overview',
  'tasks',
  'worktrees',
  'threads',
  'memory',
  'resources',
  'all',
] as const;
export type ProjectSection = (typeof PROJECT_SECTIONS)[number];

export function useGroupPage(workspaceId?: string): typeof page {
  return useSyncExternalStore(subscribe, () =>
    page?.workspaceId === workspaceId ? page : null,
  );
}

/** Opens the selected project's page, on the section it starts on or the one asked for. */
export function openGroupPage(
  workspaceId: string,
  {create = false, section}: {create?: boolean; section?: ProjectSection} = {},
): void {
  const groupId = choices()[workspaceId] ?? 'default';
  setPageShow(projectPage(workspaceId, groupId), section ?? null);
  void host.openOverview(workspaceId);
  page = {workspaceId, create};
  notify();
}

/** History has already opened the workspace overview, or is moving within it. */
export function restoreGroupPage(
  workspaceId: string,
  groupId: string | null,
): void {
  if (groupId) selectGroup(workspaceId, groupId);
  page = groupId ? {workspaceId, create: false} : null;
  notify();
}

export function useGroupNavigation(
  workspace: AppState | null | undefined,
  enabled = true,
): void {
  useEffect(() => {
    const clear = () => {
      page = null;
      notify();
    };

    const stop = viewState.subscribe(key, notify);
    window.addEventListener(OPEN_OVERVIEW_EVENT, clear);
    window.addEventListener(OPEN_BOARD_EVENT, clear);

    return () => {
      stop();
      window.removeEventListener(OPEN_OVERVIEW_EVENT, clear);
      window.removeEventListener(OPEN_BOARD_EVENT, clear);
    };
  }, []);

  const project = workspace?.workspaces.find(
    p => p.id === workspace.activeWorkspaceId,
  );

  const thread = workspace?.activeThreadId
    ? workspace.threads.find(t => t.id === workspace.activeThreadId)
    : undefined;

  const tree = thread ? thread.worktreeId : workspace?.activeWorktreeId;

  const owner =
    thread?.workspaceGroupId ??
    (!thread ? workspace?.activeDraftGroupId : undefined) ??
    project?.groups?.find(g => tree && g.worktreeIds.includes(tree))?.id ??
    'default';

  const inThread = workspace && !workspace.overview && !workspace.board;
  const id = project?.id;
  useEffect(() => {
    if (!enabled) {
      if (page) {
        page = null;
        notify();
      }

      return;
    }

    if (id && inThread) {
      selectGroup(id, owner);

      if (workspace.activeThreadId) {
        const last = lastThreadKey(id, owner);
        if (viewState.get(last) !== workspace.activeThreadId)
          viewState.set(last, workspace.activeThreadId);
      }

      page = null;
      notify();
    }
  }, [enabled, id, owner, inThread, tree, workspace?.activeThreadId]);
}

export async function assignWorktree(
  workspaceId: string,
  groupId: string,
  worktreeId: string,
): Promise<void> {
  await host.moveWorktreesToGroup(workspaceId, groupId, [worktreeId]);
}
