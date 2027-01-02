/** As many as Chrome and Firefox keep for a tab: a step they dropped can't be gone back to on the web. */
const LIMIT = 50;

/** The part of a location these steps read: the tab the view has in front, or null for the conversation. */
interface Place {
  view: {tab: string | null};
}

export interface Steps<L> {
  stack: L[];
  index: number;
  /** The number of the stack's first entry. The browser's entries carry these numbers, and outlive the stack. */
  first: number;
}

/** What each pane of the thread area has in front (null for the conversation). */
export type InView = readonly (string | null)[];

/** What the steps need to know of a location. */
interface Reading<L> {
  /** Names what's on screen: two locations with the same name are one step. */
  visible: (l: L) => string;
  /** Whether a location that's left is worth coming back to. One that isn't gives its entry to the next. */
  keeps: (l: L) => boolean;
}

const onTab = <L extends Place>(l: L, tab: string | null): L => ({
  ...l,
  view: {...l.view, tab},
});

/**
 * The history once the location on screen has changed: it's added after the entry the user was on, and what was ahead
 * of that goes. Two moves between panes differ, told by what the panes had in front before (`was`) and have now:
 * - A tab that was already in view, in front of another pane, with every pane still showing what it did, only took
 *   the focus. Nothing on screen moved, so no entry is added: the one the user is on is kept as the location is
 *   now, and Back leaves for the place before.
 * - A tab that came to the front of a pane took the place of that pane's tab, which need not be the one that had
 *   the focus (a pick in another pane's strip, a tab moved onto another pane). That's the tab the entry left is
 *   kept on, so Back brings it back where it was.
 */
export function arrive<L extends Place>(
  steps: Steps<L>,
  location: L,
  {visible, keeps}: Reading<L>,
  was: InView,
  now: InView,
): Steps<L> {
  const {stack, index, first} = steps;
  let left = stack[index];
  if (left && visible(left) === visible(location)) return steps;

  if (left && visible(onTab(left, null)) === visible(onTab(location, null))) {
    const covered = was.filter(tab => !now.includes(tab));

    if (covered.length === 0 && was.includes(location.view.tab))
      return stay(steps, location);

    if (covered.length === 1) left = onTab(left, covered[0]!);
  }

  const next = [
    ...stack.slice(0, Math.max(index, 0)),
    ...(left && keeps(left) ? [left] : []),
    location,
  ];

  const dropped = Math.max(next.length - LIMIT, 0);

  return {
    stack: next.slice(dropped),
    index: next.length - dropped - 1,
    first: first + dropped,
  };
}

/** The history with `location` as the entry at `index`, which the user is then on. */
export function stay<L>(
  steps: Steps<L>,
  location: L,
  index = Math.max(steps.index, 0),
): Steps<L> {
  const stack = [...steps.stack];
  stack[index] = location;

  return {...steps, stack, index};
}

/**
 * The history once the browser is on a step the stack has no entry for, as it is after a refresh. Entries next to that
 * step stay around it; any others would leave a gap, and can be read from their addresses again.
 */
export function arriveAt<L>(
  steps: Steps<L>,
  step: number,
  location: L,
): Steps<L> {
  const {stack, first} = steps;
  if (step === first - 1)
    return {stack: [location, ...stack], index: 0, first: step};
  if (step === first + stack.length) return stay(steps, location, stack.length);

  return {stack: [location], index: 0, first: step};
}
