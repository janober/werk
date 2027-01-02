import {host} from '@/lib/host';

/**
 * The browser tab's own history. Each of its entries is numbered by the step it's for, so wherever the browser says it
 * is can be told from the number, rather than guessed from counting events: moving through history is asynchronous, and
 * a jump over several entries arrives as one event.
 */
export interface BrowserHistory {
  path: () => string;
  /** The step of the entry the browser is on, or undefined for one that wasn't numbered here. */
  step: () => number | undefined;
  /** Puts the browser on `step` at `path`: a later step adds an entry, the same one has its address corrected. */
  write: (step: number, path: string) => void;
  /** Corrects the address and leaves the entry as it is, for a layout that keeps entries of its own. */
  rename: (path: string) => void;
  /** Moves to the entry of a step, settling once the browser is there. Listeners aren't told of it. */
  go: (step: number) => Promise<void>;
  /** One entry back, as the browser's own button: listeners are told. */
  back: () => void;
  /** Hears every move that wasn't asked for through `go`. Returns how to stop. */
  onMove: (listener: (step: number | undefined) => void) => () => void;
}

const STEP_KEY = 'werkStep';

function stepOf(state: unknown): number | undefined {
  if (typeof state !== 'object' || state === null) return undefined;
  const step = (state as Record<string, unknown>)[STEP_KEY];

  return typeof step === 'number' ? step : undefined;
}

export function createBrowserHistory(
  win: Pick<Window, 'history' | 'location' | 'addEventListener'>,
): BrowserHistory {
  const listeners = new Set<(step: number | undefined) => void>();
  let asked: {step: number; arrived: () => void} | null = null;

  win.addEventListener('popstate', e => {
    const step = stepOf(e.state);
    const own = asked;
    asked = null;

    // Told by where it ended up: a move the browser dropped must not swallow the user's next one.
    if (own?.step === step) own?.arrived();
    else for (const listener of listeners) listener(step);
  });

  const step = () => stepOf(win.history.state);

  /** Browsers limit how often the address may change, and sandboxed previews forbid it. The app works without it. */
  const attempt = (change: () => void) => {
    try {
      change();
    } catch (err) {
      console.warn("Couldn't update the address:", err);
    }
  };

  return {
    path: () => win.location.pathname,
    step,

    write(next, path) {
      const now = step();
      const state = {[STEP_KEY]: next};

      if (now !== undefined && next > now)
        attempt(() => win.history.pushState(state, '', path));
      else if (next !== now || path !== win.location.pathname)
        attempt(() => win.history.replaceState(state, '', path));
    },

    rename(path) {
      if (path !== win.location.pathname)
        attempt(() => win.history.replaceState(win.history.state, '', path));
    },

    go(to) {
      const now = step();
      if (now === undefined || now === to) return Promise.resolve();

      return new Promise(arrived => {
        asked = {step: to, arrived};
        win.history.go(to - now);
      });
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
