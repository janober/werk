import assert from 'node:assert/strict';
import {before, mock, test} from 'node:test';

mock.module('@/lib/host', {exports: {host: {platform: 'web'}}});

// Loaded through a variable so tsconfig.node.json doesn't pull renderer aliases into its program.
const historyModule = '../src/renderer/src/app/browser-history.ts';

interface History {
  address: () => string;
  step: () => number | undefined;
  write: (step: number, address: string) => void;
  go: (step: number) => void;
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
        return entries[at]!.path.split('?')[0];
      },
      get search() {
        const [, search] = entries[at]!.path.split('?');

        return search ? `?${search}` : '';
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

/** Long enough for the moves asked for to be made, and any that follow from them. */
async function settled() {
  for (let i = 0; i < 5; i++)
    await new Promise(resolve => setImmediate(resolve));
}

/** A history with a step for each address, on the last of them, and the moves it was told of. */
function visited(...addresses: string[]) {
  const browser = tab();
  const history = createBrowserHistory(browser.win);
  for (const [step, address] of addresses.entries())
    history.write(step, address);
  const heard: (number | undefined)[] = [];
  const stop = history.onMove(step => heard.push(step));

  return {...browser, history, heard, stop};
}

test('a later step adds an entry, and the same one has its address corrected', () => {
  const {history, paths} = visited('/thread/a', '/thread/b');
  history.write(1, '/thread/b/changes');
  assert.deepEqual(paths(), ['/thread/a', '/thread/b/changes']);
  assert.equal(history.step(), 1);
});

test('what follows the path is part of the address', () => {
  const {history, paths} = visited('/bots', '/bots?show=waiting');
  assert.equal(history.address(), '/bots?show=waiting');
  history.write(1, '/bots?show=routines');
  assert.deepEqual(paths(), ['/bots', '/bots?show=routines']);
});

test('the user’s moves are heard, and the ones asked for are not', async () => {
  const {win, history, heard, stop} = visited('/a', '/b', '/c');
  history.go(1);
  await settled();
  assert.deepEqual([history.step(), heard], [1, []]);

  win.history.back();
  await settled();
  assert.deepEqual(heard, [0]);

  stop();
  win.history.go(1);
  await settled();
  assert.deepEqual(heard, [0]);
});

test('a move to an entry without a number is heard', async () => {
  const {win} = tab();
  win.history.pushState(null, '', '/thread/b');
  const history = createBrowserHistory(win);
  history.write(5, '/thread/b');
  const heard: (number | undefined)[] = [];
  history.onMove(step => heard.push(step));
  win.history.back();
  await settled();
  assert.deepEqual(heard, [undefined]);
});

test('what is written during a move lands on the entry it leads to', async () => {
  const {history, paths} = visited('/a', '/b', '/c');
  history.go(0);
  history.write(0, '/a/changes');
  assert.deepEqual(paths(), ['/a', '/b', '/c']);
  await settled();
  assert.deepEqual(paths(), ['/a/changes', '/b', '/c']);
});

test('a new step after going back drops the ones that were ahead', async () => {
  const {history, paths} = visited('/a', '/b', '/c');
  history.go(0);
  history.write(1, '/d');
  await settled();
  assert.deepEqual(paths(), ['/a', '/d']);
});

test('a move asked for during another is made after it', async () => {
  const {history, heard} = visited('/a', '/b', '/c');
  history.go(1);
  history.go(0);
  await settled();
  assert.deepEqual([history.step(), heard], [0, []]);
});

test('a move the browser drops is given up, and does not swallow the user’s next one', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const {win, history, heard, paths} = visited('/a', '/b');
  history.go(9);
  history.write(1, '/b/changes');
  await settled();
  assert.deepEqual(paths(), ['/a', '/b']);
  t.mock.timers.tick(1000);
  assert.deepEqual(paths(), ['/a', '/b/changes']);

  win.history.back();
  await settled();
  assert.deepEqual(heard, [0]);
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
