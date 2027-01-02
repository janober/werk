import {type RefObject, useEffect} from 'react';

import {createBackSteps} from './back-steps';
import {useLatest} from './hooks';

type Close = () => void;

/** The phone layout's screens and pages, from the bottom up; null while another layout is shown. */
let screens: RefObject<readonly Close[]> | null = null;
/** The open sheets and dialogs, which are always over the screens, in the order they opened. */
let overlays: RefObject<Close>[] = [];

/** Everything Back can close, from the bottom up. Only the phone layout gives Back this job. */
const openLayers = (): Close[] =>
  screens ? [...screens.current, ...overlays.map(o => () => o.current())] : [];

let shared: ReturnType<typeof createBackSteps> | undefined;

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
    for (const close of openLayers().slice(keep).toReversed()) close();
    // What was asked to close can refuse, as a page with unsaved changes does. Once React has settled, it gets its
    // step back.
    setTimeout(() => steps.sync(openLayers().length));
  });

  shared = steps;

  return steps;
}

let syncing = false;

/** Matches history to what's open once the current round of effects is done, so a sheet giving way to a page is one change. */
function syncSoon() {
  // Dialogs open in every layout; history is left alone until the phone layout has been shown.
  if (syncing || (!screens && !shared)) return;
  syncing = true;

  queueMicrotask(() => {
    syncing = false;
    backSteps().sync(openLayers().length);
  });
}

/**
 * Makes the system's Back (button, swipe or key) close what's open one at a time, the front one first.
 * `layers` holds how to close each screen and page, from the bottom up.
 */
export function useBackSteps(layers: readonly Close[]): void {
  const latest = useLatest(layers);

  useEffect(() => {
    screens = latest;

    return () => {
      screens = null;
      syncSoon();
    };
  }, [latest]);

  useEffect(syncSoon, [layers.length]);
}

/** Gives an open sheet or dialog its own step, so Back closes it and leaves what's under it. */
export function useOverlayBackStep(open: boolean, onClose: Close): void {
  const close = useLatest(onClose);

  useEffect(() => {
    if (!open) return;
    overlays = [...overlays, close];
    syncSoon();

    return () => {
      overlays = overlays.filter(o => o !== close);
      syncSoon();
    };
  }, [open, close]);
}
