import assert from 'node:assert/strict';
import {before, test} from 'node:test';

// Loaded through a variable so tsconfig.node.json doesn't pull renderer aliases into its program.
const addressModule = '../src/renderer/src/app/address.ts';

interface Location {
  thread: string | null;
  view: {page: {kind: string}; covers: unknown[]; tab: string | null};
  settingsTab: string;
  todosView: string;
}

let NOWHERE: Location;
let locationAt: (path: string, current: Location) => Location | null;
let pathOf: (l: Location & Record<string, unknown>) => string;
/** With a thread open on a tab, over which pages open and from which addresses are read. */
let inThread: Location;

before(async () => {
  ({NOWHERE, locationAt, pathOf} = await import(addressModule));
  inThread = {
    ...NOWHERE,
    thread: 't1',
    view: {...NOWHERE.view, tab: 'file:notes.md'},
  };
});

const PATHS = [
  '/thread/t1',
  '/thread/t2',
  '/thread/t2/changes',
  '/thread/t2/context',
  '/workspace/w1',
  '/workspace/w1/board',
  '/workspace/w1/new',
  '/workspace/w1/project/g1',
  '/workspace/w1/settings',
  '/workspace/new',
  '/bots',
  '/bots/new',
  '/bots/b1/settings',
  '/mod/my-mod/page',
  '/settings/editor',
  '/settings/models',
  '/settings/models/anthropic',
  '/memory/pending',
  '/memory/user',
  '/memory/group:w1:g1',
  '/memory/repo:github.com%2Fn8n-io%2Fwerk',
  '/tasks/today',
  '/tasks/source:linear',
  '/scratchpad',
  '/threads',
  '/usage',
];

for (const path of PATHS)
  test(`${path} leads to a place with that address`, () => {
    const place = locationAt(path, inThread);
    assert.ok(place);
    assert.equal(pathOf({...place}), path);
  });

for (const path of [
  '/',
  '/nowhere',
  '/thread',
  '/thread/t1/nowhere',
  '/thread/t1/changes/more',
  '/workspace/w1/project',
  '/workspace/w1/board/more',
  '/bots/b1',
  '/mod/my-mod',
  '/settings/editor/more',
  '/usage/more',
  '/memory/user/more',
  '/thread/%E0%A4%A',
])
  test(`${path} names no place`, () => {
    assert.equal(locationAt(path, inThread), null);
  });

test('with nothing open, the address is home', () => {
  assert.equal(pathOf({...NOWHERE}), '/');
});

test('a page opens over the thread that is there, on the tab it was last on', () => {
  const current = {...inThread, settingsTab: 'agent', todosView: 'week'};
  const settings = locationAt('/settings', current);
  assert.equal(settings?.thread, 't1');
  assert.equal(settings?.settingsTab, 'agent');
  assert.equal(locationAt('/tasks', current)?.todosView, 'week');
});

test('the address of the open thread keeps its tab, and of another thread does not', () => {
  assert.equal(locationAt('/thread/t1', inThread)?.view.tab, 'file:notes.md');
  assert.equal(locationAt('/thread/t2', inThread)?.view.tab, null);
});

test('the address of the open thread closes what covers it', () => {
  const covered = locationAt('/usage', inThread);
  assert.ok(covered);
  assert.deepEqual(locationAt('/thread/t1', covered)?.view.covers, []);
});

test('a page behind the conversation or a tab is not in the address', () => {
  const review = {...NOWHERE.view, page: {kind: 'changes'}};
  const path = (view: Location['view'] & {behind?: boolean}) =>
    pathOf({...inThread, view});

  assert.equal(path(review), '/thread/t1/changes');
  assert.equal(path({...review, behind: true}), '/thread/t1');
  assert.equal(path({...review, tab: 'term'}), '/thread/t1');
});

test('a provider is only part of the address on Models', () => {
  const settings = locationAt('/settings/agent', inThread);
  assert.ok(settings);
  assert.equal(
    pathOf({...settings, settingsProvider: 'anthropic'}),
    '/settings/agent',
  );
});
