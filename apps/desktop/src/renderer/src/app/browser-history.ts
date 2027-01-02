import {host} from '@/lib/host';

/**
 * The browser tab's own history. Each of its entries carries the number of the step it's for, so where the browser is
 * can always be told, and never has to be guessed by counting events: moving through history is asynchronous, and a
 * jump over several entries arrives as one event.
 */
export interface BrowserHistory {
  /** The path and query of the entry the browser is on. */
  address: () => string;
  /** The step of that entry, or undefined for one that wasn't numbered here. */
  step: () => number | undefined;
  /** Puts an address on a step: a later step adds an entry, the one the browser is on has its address corrected. */
  write: (step: number, address: string) => void;
  /** Moves to the entry of a step. What's written meanwhile waits for it, and listeners aren't told. */
  go: (step: number) => void;
  /** One entry back, as the browser's own button: listeners are told. */
  back: () => void;
  /** Hears of every move not made with `go`, and the step it led to. Returns how to stop. */
  onMove: (listener: (step: number | undefined) => void) => () => void;
}

const STEP_KEY = 'werkStep';

/** A move that hasn't happened by now isn't going to, e.g. when a page in a frame added entries of its own. */
const GIVE_UP_MS = 1000;

function stepOf(state: unknown): number | undefined {
  if (typeof state !== 'object' || state === null) return undefined;
  const step = (state as Record<string, unknown>)[STEP_KEY];

  return typeof step === 'number' ? step : undefined;
}

export function createBrowserHistory(
  win: Pick<Window, 'history' | 'location' | 'addEventListener'>,
): BrowserHistory {
  const listeners = new Set<(step: number | undefined) => void>();
  /** The move under way: where it leads, and where to go on to if that has changed since. */
  let move: {
    to: number;
    goal: number;
    giveUp: ReturnType<typeof setTimeout>;
  } | null = null;

  /** What to write once the move is over. */
  let waiting: (() => void) | null = null;

  const step = () => stepOf(win.history.state);
  const address = () => win.location.pathname + win.location.search;

  /** Browsers limit how often an address may change, and sandboxed previews forbid it. The app works without. */
  const attempt = (change: () => void) => {
    try {
      change();
    } catch (err) {
      console.warn("Couldn't update the address:", err);
    }
  };

  const finish = () => {
    clearTimeout(move?.giveUp);
    move = null;
    const write = waiting;
    waiting = null;
    write?.();
  };

  const start = (to: number) => {
    clearTimeout(move?.giveUp);
    const now = step();
    if (now === undefined || now === to) return finish();
    move = {to, goal: to, giveUp: setTimeout(finish, GIVE_UP_MS)};
    win.history.go(to - now);
  };

  const write = (next: number, to: string) => {
    if (move) {
      waiting = () => write(next, to);

      return;
    }

    const now = step();
    const state = {[STEP_KEY]: next};

    if (now !== undefined && next > now)
      attempt(() => win.history.pushState(state, '', to));
    else if (next !== now || to !== address())
      attempt(() => win.history.replaceState(state, '', to));
  };

  win.addEventListener('popstate', e => {
    const now = stepOf(e.state);
    if (move && move.to === now) return start(move.goal);

    // The user went somewhere else meanwhile, so neither the move nor what was to be written there matters now.
    clearTimeout(move?.giveUp);
    move = null;
    waiting = null;
    for (const listener of listeners) listener(now);
  });

  return {
    address,
    step,
    write,
    go(to) {
      if (move) move.goal = to;
      else start(to);
    },
    back: () => win.history.back(),
    onMove(listener) {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  };
}

let shared: BrowserHistory | undefined;

/** The tab's history on the web; null in the desktop app, whose windows have no address. */
export function browserHistory(): BrowserHistory | null {
  if (host.platform !== 'web') return null;

  return (shared ??= createBrowserHistory(window));
}
