import assert from 'node:assert/strict';
import {before, mock, test} from 'node:test';

mock.module('@/features/settings', {
  exports: {
    SETTINGS_TABS: ['agent', 'editor', 'models', 'mods'].map(id => ({id})),
  },
});

mock.module('@/features/todos', {
  exports: {
    isTodosView: (v: string) => v === 'today' || v === 'source:linear',
  },
});

mock.module('@/features/hub', {exports: {isHubView: () => true}});
mock.module('@/features/workspaces', {exports: {PROJECT_TABS: []}});
mock.module('@/lib/hooks', {
  exports: {useStableCallback: (fn: unknown) => fn},
});

mock.module('@/lib/unsaved-changes', {
  exports: {leaveBlocked: () => false},
});

// Loaded through a variable so tsconfig.node.json doesn't pull renderer aliases into its program.
const routesModule = '../src/renderer/src/app/routes.ts';

interface View {
  page: {kind: string};
  covers: {kind: string}[];
  tab: string | null;
  behind?: boolean;
}

interface Location {
  thread: string | null;
  view: View;
  screen: {kind: string; tab?: string; id?: string};
  settingsTab: string;
  settingsProvider: string | null;
  todosView: string;
  show: string | null;
}

interface From {
  current: Location;
  phone: boolean;
  enabled: () => boolean;
}

let addressOf: (l: Location) => string;
let locationAt: (address: string, from: From) => Location | null;
let visible: (l: Location) => string;
/** With a thread open on a tab, over which pages open. */
let inThread: Location;
let wide: From;
let phone: From;

before(async () => {
  const routes = await import(routesModule);
  ({addressOf, locationAt, visible} = routes);
  const {NOWHERE} = routes as {NOWHERE: Location};
  inThread = {
    ...NOWHERE,
    thread: 't1',
    view: {...NOWHERE.view, tab: 'file:notes.md'},
  };

  wide = {current: inThread, phone: false, enabled: () => true};
  phone = {
    current: {...inThread, screen: {kind: 'list', tab: 'inbox'}},
    phone: true,
    enabled: () => true,
  };
});

const ANYWHERE = [
  '/thread/t1',
  '/thread/t2',
  '/thread/t2/changes',
  '/thread/t2/context',
  '/threads',
  '/threads?show=archived',
  '/workspace/new',
  '/workspace/w1/board',
  '/workspace/w1/new',
  '/workspace/w1/settings',
  '/workspace/w1/project/g1',
  '/workspace/w1/project/g1/memory',
  '/bots/new',
  '/bots/b1/settings',
  '/settings/editor',
  '/settings/models',
  '/settings/models/p1',
  '/settings/mods',
  '/settings/mods/my-mod',
  '/memory/pending',
  '/memory/user',
  '/memory/group:w1:g1',
  '/memory/repo:github.com%2Fn8n-io%2Fwerk',
  '/tasks/today',
  '/tasks/source:linear?task=linear:1',
  '/scratchpad/status-ledger',
  '/usage',
  '/usage?show=90',
  '/mod/my-mod/page',
];

const WIDE = [
  ...ANYWHERE,
  '/workspace/w1',
  '/workspace/w1?show=archived',
  '/bots',
  '/bots?show=waiting',
];

const PHONE = [
  ...ANYWHERE,
  '/inbox',
  '/workspaces',
  '/workspace/w1',
  '/bots',
  '/more',
];

test('every address leads to a place with that address', () => {
  for (const [from, addresses] of [
    [wide, WIDE],
    [phone, PHONE],
  ] as const)
    for (const address of addresses) {
      const place = locationAt(address, from);
      assert.ok(place, address);
      assert.equal(addressOf(place), address);
    }
});

test('no two addresses are the same step', () => {
  const names = WIDE.map(a => visible(locationAt(a, wide)!));
  assert.equal(new Set(names).size, WIDE.length);
});

test('an address that names nothing leads nowhere', () => {
  for (const address of [
    '/',
    '/nowhere',
    '/thread',
    '/thread/t1/nowhere',
    '/workspace/w1/project',
    '/bots/b1',
    '/settings/nowhere',
    '/settings/editor/more',
    '/tasks/nowhere',
    '/inbox',
    '/more',
  ])
    assert.equal(locationAt(address, wide), null, address);
});

test('the phone layout opens home on its Inbox, and a workspace on its list', () => {
  assert.deepEqual(locationAt('/', phone)?.screen, {
    kind: 'list',
    tab: 'inbox',
  });

  assert.deepEqual(locationAt('/workspace/w1', phone)?.screen, {
    kind: 'workspace',
    id: 'w1',
  });
});

test('a page opens over the thread that is there, as it was last left', () => {
  const current = {
    ...inThread,
    settingsTab: 'agent',
    todosView: 'source:linear',
  };

  const settings = locationAt('/settings', {...wide, current});
  assert.equal(settings?.thread, 't1');
  assert.equal(settings?.settingsTab, 'agent');
  assert.equal(
    locationAt('/tasks', {...wide, current})?.todosView,
    'source:linear',
  );
});

test('the open thread keeps its tab, loses what covers it, and another starts afresh', () => {
  const covered = locationAt('/usage', wide);
  assert.ok(covered);
  const back = locationAt('/thread/t1', {...wide, current: covered});
  assert.deepEqual(back?.view.covers, []);
  assert.equal(back?.view.tab, 'file:notes.md');
  assert.equal(locationAt('/thread/t2', wide)?.view.tab, null);
});

test('a page behind the conversation or a tab is not in the address', () => {
  const review: View = {...inThread.view, tab: null, page: {kind: 'changes'}};
  const address = (view: View) => addressOf({...inThread, view});
  assert.equal(address(review), '/thread/t1/changes');
  assert.equal(address({...review, behind: true}), '/thread/t1');
  assert.equal(address({...review, tab: 'term'}), '/thread/t1');
});

test('only what is on screen makes a step', () => {
  const name = visible(inThread);
  assert.equal(visible({...inThread, settingsTab: 'agent'}), name);
  assert.notEqual(
    visible({...inThread, view: {...inThread.view, tab: null}}),
    name,
  );
});

test('a page whose feature is off has no address', () => {
  const off = {...wide, enabled: () => false};

  for (const address of [
    '/workspace/w1/board',
    '/workspace/w1/project/g1',
    '/workspace/w1/project/g1/memory',
    '/tasks',
    '/tasks/today',
  ])
    assert.equal(locationAt(address, off), null, address);

  assert.ok(locationAt('/workspace/w1', off));
});
