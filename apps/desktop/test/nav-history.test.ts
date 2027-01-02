import assert from 'node:assert/strict';
import {test} from 'node:test';

import {
  arrive,
  arriveAt,
  stay,
  type Steps,
} from '../src/renderer/src/app/nav-history.ts';

interface Place {
  thread: string;
  view: {tab: string | null};
}

const at = (thread: string, tab: string | null): Place => ({
  thread,
  view: {tab},
});

const visible = (l: Place) => JSON.stringify([l.thread, l.view.tab]);
const tabs = (s: Steps<Place>) => s.stack.map(l => l.view.tab);

/** The chat beside a pane with a terminal in front. */
const split = [null, 'term'];
const onChat: Steps<Place> = {
  stack: [at('a', 'file'), at('b', null)],
  index: 1,
  first: 0,
};

test('a new place is added after the one the user is on, and what was ahead goes', () => {
  const back: Steps<Place> = {...onChat, index: 0};
  const next = arrive(back, at('c', null), visible, [null], [null]);
  assert.deepEqual(next.stack, [at('a', 'file'), at('c', null)]);
  assert.equal(next.index, 1);
});

test('the place the user is already on adds nothing', () => {
  assert.equal(arrive(onChat, at('b', null), visible, split, split), onChat);
});

test('the focus moving to a tab another pane has in front adds no entry', () => {
  let steps = onChat;

  for (const tab of ['term', null, 'term', null, 'term'])
    steps = arrive(steps, at('b', tab), visible, split, split);

  // Kept as it is now, to come back to; Back still leaves for the thread before.
  assert.deepEqual(steps.stack, [at('a', 'file'), at('b', 'term')]);
  assert.equal(steps.index, 1);
});

test('the focus moving between panes keeps what is ahead', () => {
  const back: Steps<Place> = {
    stack: [at('b', null), at('b', 'notes')],
    index: 0,
    first: 0,
  };

  const next = arrive(back, at('b', 'term'), visible, split, split);
  assert.deepEqual(tabs(next), ['term', 'notes']);
  assert.equal(next.index, 0);
});

test('a tab picked in the pane with the focus adds an entry', () => {
  const next = arrive(onChat, at('b', 'notes'), visible, split, [
    'notes',
    'term',
  ]);

  assert.deepEqual(tabs(next), ['file', null, 'notes']);
  assert.equal(next.index, 2);
});

test('a tab picked in a pane without the focus leaves that pane’s tab behind, for Back to bring back', () => {
  const next = arrive(onChat, at('b', 'notes'), visible, split, [
    null,
    'notes',
  ]);

  assert.deepEqual(tabs(next), ['file', 'term', 'notes']);
  assert.equal(next.index, 2);
});

test('a tab in view that moves over the one in focus adds an entry, and Back has the one it covered', () => {
  // The terminal leaves its pane for the chat's, in front of the chat.
  const next = arrive(onChat, at('b', 'term'), visible, split, ['term']);
  assert.deepEqual(tabs(next), ['file', null, 'term']);
  assert.equal(next.index, 2);
});

test('a tab in view that moves over another pane’s leaves that pane’s tab behind', () => {
  const was = [null, 'term', 'notes'];
  // The terminal leaves its pane for the one with the notes; the chat keeps its own.
  const next = arrive(onChat, at('b', 'term'), visible, was, [null, 'term']);
  assert.deepEqual(tabs(next), ['file', 'notes', 'term']);
  assert.equal(next.index, 2);
});

test('the same tab in another thread is another place', () => {
  const next = arrive(onChat, at('c', 'term'), visible, split, split);
  assert.deepEqual(next.stack.at(-1), at('c', 'term'));
  assert.equal(next.stack.length, 3);
});

test('no more places are kept than browsers keep entries', () => {
  let steps: Steps<Place> = {stack: [], index: -1, first: 0};

  for (let i = 0; i < 120; i++)
    steps = arrive(steps, at(`t${i}`, null), visible, [null], [null]);

  assert.equal(steps.stack.length, 50);
  assert.equal(steps.index, 49);
  assert.equal(steps.stack[0]!.thread, 't70');
  // The entries kept still have the numbers the browser knows them by.
  assert.equal(steps.first, 70);
});

test('a new thread’s page gives its entry to the thread its first message starts', () => {
  const draft = {thread: '', draft: 'w', view: {tab: null}};
  const named = (l: Place & {draft?: string | null}) =>
    JSON.stringify([l.thread, l.draft ?? null, l.view.tab]);

  const steps = {stack: [at('a', null), draft], index: 1, first: 4};
  const next = arrive(steps, at('b', null), named, [null], [null]);
  assert.deepEqual(next, {
    stack: [at('a', null), at('b', null)],
    index: 1,
    first: 4,
  });
});

test('staying replaces the entry the user is on and keeps the others', () => {
  const next = stay(onChat, at('c', null), 0);
  assert.deepEqual(next.stack, [at('c', null), at('b', null)]);
  assert.equal(next.index, 0);

  const first = stay({stack: [], index: -1, first: 7}, at('a', null));
  assert.deepEqual(first, {stack: [at('a', null)], index: 0, first: 7});
});

test('steps from before a refresh join the ones they are next to', () => {
  const steps = {stack: [at('c', null)], index: 0, first: 5};

  const back = arriveAt(steps, 4, at('b', null));
  assert.deepEqual(back.stack, [at('b', null), at('c', null)]);
  assert.deepEqual([back.index, back.first], [0, 4]);

  const forward = arriveAt(steps, 6, at('d', null));
  assert.deepEqual(forward.stack, [at('c', null), at('d', null)]);
  assert.deepEqual([forward.index, forward.first], [1, 5]);
});

test('a jump further than that starts over, rather than leave a gap', () => {
  const steps = {stack: [at('e', null)], index: 0, first: 5};
  assert.deepEqual(arriveAt(steps, 2, at('b', null)), {
    stack: [at('b', null)],
    index: 0,
    first: 2,
  });
});
