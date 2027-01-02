import assert from 'node:assert/strict';
import {test} from 'node:test';

import {routeFor, routeTable} from '../src/renderer/src/lib/route-table.ts';

interface Item {
  shelf: string;
  id?: string;
  note?: string;
}

const page = routeFor<Item, string>();

const {addressOf, placeAt} = routeTable<Item, string>([
  page('/shelf/new', {read: () => ({shelf: 'made'})}),
  page('/shelf/:shelf/item/:id?note&mark', {
    write: ({shelf, id, note}) => (id ? {shelf, id, note} : null),
    read: ({shelf, id, note}) => ({shelf, id, note}),
  }),
  page('/shelf/:shelf', {
    write: ({shelf}) => ({shelf}),
    read: ({shelf}) => (shelf === 'none' ? null : {shelf}),
  }),
  // An old address that still has to work.
  page('/rack/:shelf', {read: ({shelf}) => ({shelf})}),
  page('/here', {read: (_, from) => ({shelf: from})}),
]);

const at = (address: string) => placeAt(address, 'mine');

test('the first route that fits names a place', () => {
  assert.equal(addressOf({shelf: 'a'}), '/shelf/a');
  assert.equal(addressOf({shelf: 'a', id: 'b'}), '/shelf/a/item/b');
});

test('the first route that fits reads an address', () => {
  assert.deepEqual(at('/shelf/new'), {shelf: 'made'});
  assert.deepEqual(at('/shelf/a'), {shelf: 'a'});
  assert.deepEqual(at('/rack/a'), {shelf: 'a'});
  assert.deepEqual(at('/here'), {shelf: 'mine'});
});

test('any text survives being in an address', () => {
  for (const text of ['a/b', 'a?b&c=d', '100%', 'é ü', 'scope:x', '..', '#'])
    assert.deepEqual(at(addressOf({shelf: text, id: text, note: text}) ?? ''), {
      shelf: text,
      id: text,
      note: text,
    });
});

test('what may be missing is left out, and what is unknown ignored', () => {
  assert.equal(addressOf({shelf: 'a', id: 'b', note: ''}), '/shelf/a/item/b');
  assert.deepEqual(at('/shelf/a/item/b?note=&utm=x'), {
    shelf: 'a',
    id: 'b',
    note: undefined,
  });
});

test('an address no route fits leads nowhere', () => {
  for (const address of [
    '/',
    '/shelf',
    '/shelf/none',
    '/shelf/a/item',
    '/shelf/a/item/b/more',
    '/shelf/%E0%A4%A',
  ])
    assert.equal(at(address), null, address);
});

test('slashes too many make no difference', () => {
  assert.deepEqual(at('//shelf//a/'), {shelf: 'a'});
});
