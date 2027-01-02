import {useEffect, useLayoutEffect, useRef, useState} from 'react';

import {SETTINGS_TABS} from '@/features/settings';
import {isTodosView} from '@/features/todos';
import {useLatest, useStableCallback} from '@/lib/hooks';
import {ipcErrorMessage} from '@/lib/ipc-error';
import {showNotice} from '@/lib/notify';
import {leaveBlocked} from '@/lib/unsaved-changes';

import {locationAt, pathOf} from './address';
import {browserHistory} from './browser-history';
import {leavesProject} from './leaves-project';
import {arrive, arriveAt, type InView, stay, type Steps} from './nav-history';
import {
  isHubPage,
  type NavLocation,
  type NavPlace,
  sameNavPlace,
  visible,
} from './nav-location';
import {openPlace} from './open-place';

export interface NavOptions {
  location: NavLocation;
  /** The host has switched threads and the new one is still on its way, so `location` is neither place yet. */
  moving: boolean;
  /** Whether an entry can still be gone back to: not a deleted thread, or a closed tab. */
  exists: (l: NavLocation) => boolean;
  /** Shows the pages and the tab of a location whose place is open. */
  restore: (l: NavLocation) => void;
  /** What each pane of the thread area has in front: the focus moving between them adds no entry. */
  inView: InView;
  /** Gives each entry one in the browser too. Off in the phone layout, which keeps entries for its own screens. */
  inBrowser: boolean;
}

/** A location on its way to the screen. */
interface Pending {
  want: NavLocation;
  /** Read from an address, which doesn't say everything a location does. */
  read: boolean;
  /** What the host was asked to open, and what was open then; null before it's asked. */
  request: {from: NavPlace; to: NavPlace} | null;
}

/** The place at an address, or null when there's none, or it names a tab or view the app doesn't have. */
function readAddress(path: string, current: NavLocation): NavLocation | null {
  const l = locationAt(path, current);

  return l &&
    SETTINGS_TABS.some(t => t.id === l.settingsTab) &&
    isTodosView(l.todosView)
    ? l
    : null;
}

/**
 * Browser-style back and forward over `NavLocation`s. Every change of the visible location adds an entry; stepping
 * back or forward calls `restore` and adds nothing. Moving to another thread opens it first, then restores the rest
 * once it's shown, since opening a thread resets the page. Entries `exists` rejects are skipped.
 *
 * On the web the browser's own history follows along: its Back and Forward are these steps, its address is where the
 * user is, and the app starts at the address it's opened with. The browser keeps its entries across a refresh while
 * the ones here start over, so a step that isn't here any more is read from its address.
 */
export function useNavHistory({
  location,
  moving,
  exists,
  restore,
  inView,
  inBrowser,
}: NavOptions) {
  const browser = inBrowser ? browserHistory() : null;
  const [entered] = useState(() => browserHistory()?.step() ?? 0);
  const [steps, setSteps] = useState<Steps<NavLocation>>({
    stack: [],
    index: -1,
    first: entered,
  });

  const {stack, index, first} = steps;

  // The phone layout starts at its address too, though it keeps the entries itself.
  const [start] = useState<Pending | null>(() => {
    const path = browserHistory()?.path();
    const want = path ? readAddress(path, location) : null;

    return want && {want, read: true, request: null};
  });

  const pending = useRef(start);
  const latest = useLatest(location);
  // What the panes had in front as of the last render, for what a change of tab did to them.
  const wasInView = useRef(inView);
  const key = visible(location);
  const path = pathOf(location);

  const show = useStableCallback((want: NavLocation, read: boolean) => {
    const wait = pending.current;

    // One request at a time, as the host's answers say what's open and not what was asked. The last step wins.
    if (wait?.request) {
      pending.current = {...wait, want, read};

      return;
    }

    const from = latest.current;
    // A hub page covers whatever thread is open, so it comes back over the current one.
    if (isHubPage(want) || sameNavPlace(want, from)) return restore(want);

    const request = {from, to: want};
    pending.current = {want, read, request};

    openPlace(want).catch((err: unknown) => {
      const now = pending.current;
      if (now?.request !== request) return;
      pending.current = null;
      if (now.want !== want) return show(now.want, now.read);

      // What's on screen takes over the entry of what couldn't be opened, and its address.
      setSteps(s => stay(s, latest.current));
      showNotice({
        tone: 'error',
        title: "Couldn't open this page",
        lines: [ipcErrorMessage(err)],
      });
    });
  });

  // Before the browser paints, so starting at an address doesn't flash the page the app was last left on.
  useLayoutEffect(() => {
    if (moving) return;
    const wait = pending.current;
    if (wait?.request && sameNavPlace(wait.request.from, location)) return;
    pending.current = null;

    // Opened anywhere else than asked, the user went there meanwhile, and that counts as any other move.
    if (wait && (!wait.request || sameNavPlace(wait.request.to, location))) {
      if (!isHubPage(wait.want) && !sameNavPlace(wait.want, location)) {
        show(wait.want, wait.read);

        return;
      }

      // Read again now its thread is open, to keep what the address leaves out, such as the thread's tab.
      const want = wait.read
        ? (readAddress(pathOf(wait.want), location) ?? wait.want)
        : wait.want;

      if (wait.read) setSteps(s => stay(s, want));

      if (visible(want) !== key || pathOf(want) !== path) {
        restore(want);

        return;
      }
    }

    const was = wasInView.current;
    setSteps(s => arrive(s, location, visible, was, inView));
    // `key` and `path` are the location as far as history cares; the functions are fresh closures each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, path, moving]);

  useEffect(() => {
    wasInView.current = inView;
  });

  const entry = stack[index];
  const onCurrent = entry !== undefined && visible(entry) === key;

  // Only once the entry is what's on screen: until then the address is that of a place still on its way.
  useEffect(() => {
    if (onCurrent) browser?.write(first + index, path);
  }, [browser, onCurrent, first, index, path]);

  const find = (from: number, step: 1 | -1) => {
    for (let i = from; i >= 0 && i < stack.length; i += step)
      if (visible(stack[i]!) !== key && exists(stack[i]!)) return i;

    return -1;
  };

  /** Runs `then` once the browser is on `step`. */
  const moveTo = (step: number, then: () => void) => {
    if (browser) void browser.go(step).then(then);
    else then();
  };

  /** Whether unsaved workspace settings keep the user here; the step is taken once they let the page go. */
  const held = (to: NavLocation, proceed: () => void) => {
    if (!leavesProject(location.view, to.view) || !leaveBlocked(proceed))
      return false;
    void browser?.go(first + index);

    return true;
  };

  const go = (i: number) => {
    const to = stack[i];
    if (!to || held(to, () => go(i))) return;

    moveTo(first + i, () => {
      setSteps(s => ({...s, index: i}));
      show(to, false);
    });
  };

  /** Goes to a step that isn't in the stack, by the location read from its address. */
  const visit = (step: number, to: NavLocation) => {
    if (held(to, () => visit(step, to))) return;

    moveTo(step, () => {
      setSteps(s => arriveAt(s, step, to));
      show(to, true);
    });
  };

  const onMove = useStableCallback((step: number | undefined) => {
    if (!browser) return;
    const now = first + index;
    // A link within the page moves the browser without leaving the place.
    if (step === now || (step === undefined && browser.path() === path)) return;
    const i = step === undefined ? -1 : step - first;

    if (stack[i]) {
      const next = find(i, i < index ? -1 : 1);
      if (next >= 0) go(next);
      // Nothing left to show that way. Taking over the entry keeps the next press from ending up here again.
      else setSteps(stay(steps, location, i));

      return;
    }

    const to = readAddress(browser.path(), location);
    // Entries the phone layout kept have no number. They're from before the ones here.
    const at = step ?? now - 1;

    // Steps between a thread's tabs share its address, and would look like a press that did nothing.
    if (to && visible(to) === key && at > 0 && at < now) browser.back();
    else visit(at, to ?? location);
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
  };
}
