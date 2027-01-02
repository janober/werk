import {type RefObject, useEffect, useState} from 'react';

import {useLatest} from '@/lib/hooks';

import {createBackSteps} from './back-steps';

type Close = () => void;

/** The phone layout's screens and pages, from the bottom up; null while another layout is shown. */
let screens: RefObject<readonly Close[]> | null = null;
/** The open sheets, which are always over the screens, in the order they opened. */
let sheets: RefObject<Close>[] = [];
let onBack: Close | null = null;

let shared: ReturnType<typeof createBackSteps> | undefined;
let syncing = false;

/** One tracker for the page: history outlives the phone layout, which comes and goes as a foldable opens and closes. */
function backSteps() {
  if (shared) return shared;

  const steps = createBackSteps({
    state: () => window.history.state as unknown,
    push: state => window.history.pushState(state, ''),
    go: delta => window.history.go(delta),
  });

  window.addEventListener('popstate', e => {
    const keep = steps.popped(e.state);
    if (keep === null) return;
    const open = [
      ...(screens?.current ?? []),
      ...sheets.map(sheet => () => sheet.current()),
    ];

    for (const close of open.slice(keep).toReversed()) close();
    onBack?.();
  });

  shared = steps;

  return steps;
}

/** Matches history to what's open once the current round of effects is done, so a sheet giving way to a page is one change. */
function syncSoon() {
  if (syncing) return;
  syncing = true;

  queueMicrotask(() => {
    syncing = false;
    backSteps().sync((screens?.current.length ?? 0) + sheets.length);
  });
}

/**
 * Makes the system's Back (button, swipe or key) close what's open one at a time, the front one first.
 * `layers` holds how to close each screen and page, from the bottom up.
 */
export function useBackSteps(layers: readonly Close[]): void {
  const latest = useLatest(layers);
  const [backs, setBacks] = useState(0);

  useEffect(() => {
    screens = latest;
    // What was asked to close can refuse, as a page with unsaved changes does. Counting the press syncs its step again.
    onBack = () => setBacks(n => n + 1);

    return () => {
      screens = null;
      onBack = null;
      syncSoon();
    };
  }, [latest]);

  useEffect(syncSoon, [layers.length, backs]);
}

/** Gives an open sheet its own step, so Back closes it and leaves what's under it. */
export function useSheetBackStep(open: boolean, close: RefObject<Close>): void {
  useEffect(() => {
    if (!open) return;
    sheets = [...sheets, close];
    syncSoon();

    return () => {
      sheets = sheets.filter(sheet => sheet !== close);
      syncSoon();
    };
  }, [open, close]);
}
