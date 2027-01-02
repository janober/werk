import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {flushSync} from 'react-dom';

import {closeFrontLayer} from '@/lib/back-layers';
import {useLatest, useStableCallback} from '@/lib/hooks';
import {ipcErrorMessage} from '@/lib/ipc-error';
import {showNotice} from '@/lib/notify';
import {leaveBlocked} from '@/lib/unsaved-changes';

import {browserHistory} from './browser-history';
import {leavesProject} from './leaves-project';
import {arrive, arriveAt, type InView, stay, type Steps} from './nav-history';
import {
  hidesPlace,
  isNewThread,
  type NavLocation,
  type NavPlace,
  sameNavPlace,
} from './nav-location';
import {openPlace} from './open-place';
import {addressOf, type From, locationAt, visible} from './routes';

/** How long the host may take to show what it said it opened, before the app goes on without it. */
const ARRIVE_MS = 3000;

export interface NavOptions {
  location: NavLocation;
  /** The host has switched threads and the new one is still on its way, so `location` is neither place yet. */
  moving: boolean;
  /** Whether the phone layout is shown. */
  phone: boolean;
  enabled: From['enabled'];
  /** Whether a location still leads somewhere: not to a deleted thread, or a closed tab. */
  exists: (l: NavLocation) => boolean;
  /** Shows the pages and the tab of a location whose place is open. */
  restore: (l: NavLocation) => void;
  /** What each pane of the thread area has in front: the focus moving between them adds no entry. */
  inView: InView;
}

/** A location on its way to the screen. */
interface Arrival {
  want: NavLocation;
  /** Read from an address, which doesn't say everything a location does. */
  read: boolean;
  /** Waiting for the host: what it was asked to open, and what was open then. */
  asked?: {from: NavPlace; to: NavPlace};
  /** Restored, and waiting to be rendered: the steps as they were until then. */
  restoredOver?: Steps<NavLocation>;
}

/**
 * Browser-style Back and Forward over `NavLocation`s. Every change of what's on screen adds a step; going back or
 * forward calls `restore` and adds nothing. Moving to another thread opens it first, then restores the rest once it's
 * shown, since opening a thread resets the page. Steps that no longer `exist` are skipped.
 *
 * On the web the browser's own history follows along: its Back and Forward are these steps, its address is where the
 * user is, and the app starts at the address it's opened with. The browser keeps its entries across a refresh while
 * the ones here start over, so a step that isn't here any more is read from its address.
 */
export function useNavHistory({
  location,
  moving,
  phone,
  enabled,
  exists,
  restore,
  inView,
}: NavOptions) {
  const browser = browserHistory();
  const [entered] = useState(() => browser?.step() ?? 0);
  const [steps, setSteps] = useState<Steps<NavLocation>>({
    stack: [],
    index: -1,
    first: entered,
  });

  const {stack, index, first} = steps;
  const now = first + index;
  const key = visible(location);
  const address = addressOf(location);
  const latest = useLatest(location);
  // What the panes had in front as of the last render, for what a change of tab did to them.
  const wasInView = useRef(inView);

  /** The place at an address, or null for one that leads nowhere. Whether it's still there shows once it's opened. */
  const read = (at: string, current = location) =>
    locationAt(at, {current, phone, enabled});

  const [start] = useState<Arrival | null>(() => {
    const want = browser && read(browser.address());

    return want && {want, read: true};
  });

  const arrival = useRef(start);

  const ask = (want: NavLocation, wasRead: boolean) => {
    const asked = {from: latest.current, to: want};
    arrival.current = {want, read: wasRead, asked};

    /** When it didn't come: on to what's wanted by now, or staying here. */
    const goOn = (err?: unknown) => {
      const wait = arrival.current;
      if (wait?.asked !== asked) return;
      arrival.current = null;

      flushSync(() => {
        if (wait.want !== want) show(wait.want, wait.read);
        // What's on screen takes over the step of what didn't come, and its address.
        else setSteps(s => stay(s, latest.current));
      });

      if (err && wait.want === want)
        showNotice({
          tone: 'error',
          title: "Couldn't open this page",
          lines: [ipcErrorMessage(err)],
        });
    };

    openPlace(want).then(() => setTimeout(goOn, ARRIVE_MS), goOn);
  };

  const show = useStableCallback((want: NavLocation, wasRead: boolean) => {
    const wait = arrival.current;

    // One request at a time, as the host says what's open and not what was asked. The last step wins.
    if (wait?.asked) {
      arrival.current = {...wait, want, read: wasRead};

      return;
    }

    const current = latest.current;
    // What an address leaves out, such as the thread's tab, is taken from where the user is by now.
    const target = (wasRead && read(addressOf(want), current)) || want;

    if (!hidesPlace(target) && !sameNavPlace(target, current))
      return ask(target, wasRead);

    arrival.current = {want: target, read: false, restoredOver: steps};
    restore(target);
    // Always renders, even when nothing else changed, and with that the step is settled below.
    setSteps(s => stay(s, target));
  });

  // Before the browser paints, so starting at an address doesn't flash the page the app was last left on.
  useLayoutEffect(() => {
    if (moving) return;
    const wait = arrival.current;

    if (wait?.restoredOver) {
      if (wait.restoredOver === steps) return;
      arrival.current = null;
      // As it came up, which can differ from what was wanted when part of that is gone.
      setSteps(s => stay(s, location));

      return;
    }

    if (wait?.asked && sameNavPlace(wait.asked.from, location)) return;

    if (wait && (!wait.asked || sameNavPlace(wait.asked.to, location))) {
      arrival.current = null;
      show(wait.want, wait.read);

      return;
    }

    // Opened anywhere else than asked, the user went there meanwhile, and that counts as any other move.
    arrival.current = null;

    // A new thread's page became the thread, or there was nothing on it to come back to.
    const keeps = (l: NavLocation) =>
      exists(l) && !(isNewThread(l) && l.draft !== location.draft);

    const was = wasInView.current;
    setSteps(s => arrive(s, location, {visible, keeps}, was, inView));
    // `key` is the location as far as history cares; the functions are fresh closures each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, moving, steps]);

  useEffect(() => {
    wasInView.current = inView;
  });

  const entry = stack[index];
  const onCurrent = entry !== undefined && visible(entry) === key;

  // Only once the entry is what's on screen: until then the address is that of a place still on its way.
  useEffect(() => {
    if (onCurrent) browser?.write(now, address);
  }, [browser, onCurrent, now, address]);

  const find = (
    from: number,
    by: 1 | -1,
    fits: (l: NavLocation) => boolean = () => true,
  ) => {
    for (let i = from; i >= 0 && i < stack.length; i += by) {
      const l = stack[i];
      if (l && visible(l) !== key && exists(l) && fits(l)) return i;
    }

    return -1;
  };

  /**
   * Takes the user to a location on another step. In one render, so what's on screen and the step never disagree. Unsaved
   * workspace settings can keep the user here; then the step is taken once they let the page go.
   */
  const move = (
    step: number,
    to: NavLocation,
    wasRead: boolean,
    change: (s: Steps<NavLocation>) => Steps<NavLocation>,
  ) => {
    const again = () => move(step, to, wasRead, change);

    if (leavesProject(location.view, to.view) && leaveBlocked(again)) {
      browser?.go(now);

      return;
    }

    browser?.go(step);
    flushSync(() => {
      setSteps(change);
      show(to, wasRead);
    });
  };

  const go = (i: number) => {
    const to = stack[i];
    if (to) move(first + i, to, false, s => ({...s, index: i}));
  };

  const onMove = useStableCallback((to: number | undefined) => {
    if (!browser) return;
    // A link within the page moves the browser without leaving the place.
    if (to === now || (to === undefined && browser.address() === address))
      return;
    // An entry without a number is from before the ones here.
    const step = to ?? now - 1;

    if (to !== undefined && step < now && closeFrontLayer()) {
      browser.go(now);

      return;
    }

    const i = step - first;

    if (stack[i]) {
      const next = find(i, i < index ? -1 : 1);
      if (next >= 0) go(next);
      // Nothing is left to show that way. Taking over the entry keeps the next press from ending up here again.
      else setSteps(stay(steps, location, i));

      return;
    }

    const there = read(browser.address());

    // Steps between a thread's tabs share its address, and would look like a press that did nothing.
    if (there && visible(there) === key && step > 0 && step < now)
      browser.back();
    else if (there) move(step, there, true, s => arriveAt(s, step, there));
    else setSteps(s => arriveAt(s, step, location));
  });

  useEffect(() => browser?.onMove(onMove), [browser, onMove]);

  const backIndex = find(onCurrent ? index - 1 : index, -1);
  const forwardIndex = find(index + 1, 1);
  // The browser has more behind the first entry here, from before a refresh, unless the limit has dropped it since.
  const earlier =
    browser !== null && index === 0 && first > 0 && first <= entered;

  return {
    canGoBack: backIndex >= 0 || earlier,
    canGoForward: forwardIndex >= 0,
    back: () => {
      if (backIndex >= 0) go(backIndex);
      else if (earlier) browser.back();
    },
    forward: () => go(forwardIndex),
    /** Back to the last step that fits. Answers whether there was one. */
    backTo: (fits: (l: NavLocation) => boolean): boolean => {
      const i = find(index - 1, -1, fits);
      go(i);

      return i >= 0;
    },
  };
}
