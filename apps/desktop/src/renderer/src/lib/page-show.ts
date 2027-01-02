import {useCallback, useEffect, useRef, useSyncExternalStore} from 'react';

/**
 * The filter or section a page is on, such as Archived in an Overview. It's kept here rather than in the page, so the
 * page's address can hold it and Back can return to it. Pages are named by the functions below.
 */
const shown = new Map<string, string>();
const listeners = new Set<() => void>();

export const BOTS_PAGE = 'bots';
export const THREADS_PAGE = 'threads';
export const USAGE_PAGE = 'usage';
export const workspacePage = (id: string): string => `workspace:${id}`;
export const projectPage = (workspaceId: string, id: string): string =>
  `project:${workspaceId}:${id}`;

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

/** Puts a page on a filter or section; null for the one it starts on. */
export function setPageShow(page: string, value: string | null): void {
  if ((shown.get(page) ?? null) === value) return;
  if (value === null) shown.delete(page);
  else shown.set(page, value);
  for (const listener of listeners) listener();
}

/** For a page: which of `options` it's on, `start` unless another was picked, and how to pick one. */
export function usePageShow<T extends string>(
  page: string,
  options: readonly T[],
  start: T,
): [T, (value: T) => void] {
  const value = useSyncExternalStore(subscribe, () => shown.get(page));
  const known = options.find(option => option === value);

  // From an address someone mistyped, or one from before the option went.
  useEffect(() => {
    if (value !== undefined && known === undefined) setPageShow(page, null);
  }, [page, value, known]);

  const pick = useCallback(
    (next: T) => setPageShow(page, next === start ? null : next),
    [page, start],
  );

  return [known ?? start, pick];
}

/** For the app: what the page in front is on, or null for where it starts. A page that's left starts over next time. */
export function useShownOn(page: string | null): string | null {
  const last = useRef(page);

  useEffect(() => {
    if (last.current && last.current !== page) setPageShow(last.current, null);
    last.current = page;
  }, [page]);

  return useSyncExternalStore(subscribe, () =>
    page ? (shown.get(page) ?? null) : null,
  );
}
