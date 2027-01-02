import assert from 'node:assert/strict';
import {before, mock, test} from 'node:test';

mock.module('@/features/hub', {exports: {isHubView: () => true}});
mock.module('@/features/workspaces', {exports: {PROJECT_TABS: []}});
mock.module('@/lib/hooks', {
  exports: {useStableCallback: (fn: unknown) => fn},
});

mock.module('@/lib/unsaved-changes', {
  exports: {leaveBlocked: () => false},
});

// Loaded through a variable so tsconfig.node.json doesn't pull renderer aliases into its program.
const canGoToModule = '../src/renderer/src/app/can-go-to.ts';
let canGoTo: (l: object, known: object) => boolean;

before(async () => {
  ({canGoTo} = await import(canGoToModule));
});

const HERE = {
  thread: 't1',
  overview: null,
  board: null,
  draft: null,
  groupId: null,
  view: {page: {kind: 'conversation'}, covers: [], tab: null},
  screen: {kind: 'content'},
  settingsTab: 'models',
  settingsProvider: null,
  mod: null,
  task: null,
  pad: 'p1',
};

const KNOWN = {
  here: HERE,
  phone: false,
  workspaces: [{id: 'w1', groups: [{id: 'g1'}]}],
  threads: [{id: 't1'}, {id: 't2'}],
  enabled: () => true,
  tabOpen: (tab: string) => tab === 'open',
  bots: [{id: 'b1'}],
  modPages: [{modId: 'm1', id: 'page'}],
  providers: [{id: 'c1'}],
  tasks: [{id: 'k1'}],
  pads: [{id: 'p1'}],
};

const over = (...covers: object[]) => ({
  view: {...HERE.view, covers},
});

const open = (place: object) => ({thread: null, ...place});
const rail = (page: string) => over({kind: 'rail', page});

const can = (change: object, known: object = {}) =>
  canGoTo({...HERE, ...change}, {...KNOWN, ...known});

test('a thread, page or workspace has to be there still', () => {
  for (const [there, gone] of [
    [{thread: 't2'}, {thread: 'x'}],
    [open({overview: 'w1'}), open({overview: 'x'})],
    [open({board: 'w1'}), open({board: 'x'})],
    [open({draft: 'w1'}), open({draft: 'x'})],
    [
      open({overview: 'w1', groupId: 'g1'}),
      open({overview: 'w1', groupId: 'x'}),
    ],
    [over({kind: 'hub', hub: {id: 'b1'}}), over({kind: 'hub', hub: {id: 'x'}})],
    [
      over({kind: 'workspace', editor: {workspaceId: 'w1'}}),
      over({kind: 'workspace', editor: {workspaceId: 'x'}}),
    ],
    [
      over({kind: 'mod', modId: 'm1', pageId: 'page'}),
      over({kind: 'mod', modId: 'm1', pageId: 'x'}),
    ],
    [
      {...rail('settings'), settingsProvider: 'c1'},
      {...rail('settings'), settingsProvider: 'x'},
    ],
    [
      {...rail('todos'), task: 'k1'},
      {...rail('todos'), task: 'x'},
    ],
    [
      {...rail('scratchpad'), pad: 'p1'},
      {...rail('scratchpad'), pad: 'x'},
    ],
  ] as const) {
    assert.equal(can(there), true, JSON.stringify(there));
    assert.equal(can(gone), false, JSON.stringify(gone));
  }
});

test('a list that has not loaded may hold anything', () => {
  const unknown = {
    threads: undefined,
    bots: undefined,
    tasks: undefined,
    pads: undefined,
    modPages: undefined,
  };

  assert.ok(can({thread: 'x'}, unknown));
  assert.ok(can(over({kind: 'hub', hub: {id: 'x'}}), unknown));
  assert.ok(can({...rail('todos'), task: 'x'}, unknown));
  assert.ok(can({...rail('scratchpad'), pad: 'x'}, unknown));
  assert.ok(can(over({kind: 'mod', modId: 'x', pageId: 'x'}), unknown));
});

test('a page whose feature is off is not there', () => {
  const off = {enabled: () => false};
  assert.equal(can(open({board: 'w1'}), off), false);
  assert.equal(can(open({overview: 'w1', groupId: 'g1'}), off), false);
  assert.equal(can(rail('todos'), off), false);
  assert.equal(can({}, off), true);
});

test('a tab only counts for the thread it is known for', () => {
  const onTab = (tab: string) => ({view: {...HERE.view, tab}});
  assert.equal(can(onTab('open')), true);
  assert.equal(can(onTab('closed')), false);
  assert.equal(can({...onTab('closed'), thread: 't2'}), true);
});

test('a page that hides the thread does not need it', () => {
  assert.ok(can({...rail('threads'), thread: 'x'}));
});

test('the phone layout’s lists are only there in the phone layout', () => {
  const inbox = {screen: {kind: 'list', tab: 'inbox'}, thread: 'x'};
  assert.equal(can(inbox), false);
  assert.equal(can(inbox, {phone: true}), true);
  const gone = {screen: {kind: 'workspace', id: 'x'}};
  assert.equal(can(gone, {phone: true}), false);
});
