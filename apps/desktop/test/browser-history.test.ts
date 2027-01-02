import assert from 'node:assert/strict';
import {before, mock, test} from 'node:test';

mock.module('@/lib/host', {exports: {host: {platform: 'web'}}});

// Loaded through a variable so tsconfig.node.json doesn't pull renderer aliases into its program.
const historyModule = '../src/renderer/src/app/browser-history.ts';

interface History {
  step: () => number | undefined;
  write: (step: number, path: string) => void;
  rename: (path: string) => void;
  go: (step: number) => Promise<void>;
  onMove: (listener: (step: number | undefined) => void) => () => void;
}

let createBrowserHistory: (win: unknown) => History;

before(async () => {
  ({createBrowserHistory} = await import(historyModule));
});

/** A browser tab: its entries, and `popstate` arriving after the move, as in a real one. */
function tab(path = '/') {
  const entries: {state: unknown; path: string}[] = [{state: null, path}];
  let at = 0;

  let onPop: (e: {state: unknown}) => void = () => {};

  const win = {
    location: {
      get pathname() {
        return entries[at]!.path;
      },
    },
    history: {
      get state() {
        return entries[at]!.state;
      },
      pushState(state: unknown, _: string, to: string) {
        entries.splice(++at, Infinity, {state, path: to});
      },
      replaceState(state: unknown, _: string, to: string) {
        entries[at] = {state, path: to};
      },
      go(delta: number) {
        setImmediate(() => {
          if (!entries[at + delta]) return;
          at += delta;
          onPop({state: entries[at]!.state});
        });
      },
      back() {
        win.history.go(-1);
      },
    },
    addEventListener(_: string, listener: typeof onPop) {
      onPop = listener;
    },
  };

  return {win, paths: () => entries.map(e => e.path), at: () => at};
}

const settled = () => new Promise(resolve => setTimeout(resolve, 5));

test('a later step adds an entry, and the same one has its address corrected', () => {
  const {win, paths} = tab();
  const history = createBrowserHistory(win);
  history.write(0, '/thread/a');
  history.write(1, '/thread/b');
  history.write(1, '/thread/b/changes');
  assert.deepEqual(paths(), ['/thread/a', '/thread/b/changes']);
  assert.equal(history.step(), 1);
});

test('a new step after going back drops the ones that were ahead', async () => {
  const {win, paths} = tab();
  const history = createBrowserHistory(win);
  for (const [step, path] of ['/a', '/b', '/c'].entries())
    history.write(step, path);
  await history.go(0);
  history.write(1, '/d');
  assert.deepEqual(paths(), ['/a', '/d']);
});

test('the user’s moves are heard, and the ones asked for are not', async () => {
  const {win} = tab();
  const history = createBrowserHistory(win);
  for (const [step, path] of ['/a', '/b', '/c'].entries())
    history.write(step, path);
  const heard: (number | undefined)[] = [];
  const stop = history.onMove(step => heard.push(step));

  await history.go(1);
  assert.deepEqual(heard, []);

  win.history.back();
  await settled();
  assert.deepEqual(heard, [0]);

  stop();
  win.history.go(1);
  await settled();
  assert.deepEqual(heard, [0]);
});

test('a move the browser drops does not swallow the user’s next one', async () => {
  const {win} = tab();
  const history = createBrowserHistory(win);
  for (const [step, path] of ['/a', '/b'].entries()) history.write(step, path);
  const heard: (number | undefined)[] = [];
  history.onMove(step => heard.push(step));

  void history.go(9);
  await settled();
  win.history.back();
  await settled();
  assert.deepEqual(heard, [0]);
});

test('renaming keeps what another layout stored in the entry', () => {
  const {win, paths} = tab();
  win.history.pushState({loopMobileScreen: 'content'}, '', '/');
  createBrowserHistory(win).rename('/thread/a');
  assert.deepEqual(paths(), ['/', '/thread/a']);
  assert.deepEqual(win.history.state, {loopMobileScreen: 'content'});
});

test('a browser that refuses a change is left as it was', () => {
  const {win, paths} = tab();
  const warn = mock.method(console, 'warn', () => {});

  win.history.replaceState = () => {
    throw new Error('SecurityError');
  };

  createBrowserHistory(win).write(0, '/thread/a');
  assert.deepEqual(paths(), ['/']);
  assert.equal(warn.mock.callCount(), 1);
  warn.mock.restore();
});
