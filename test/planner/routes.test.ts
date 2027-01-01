import { expect, test } from 'vitest';
import { readRoute, writeRoute, type Route } from '../../src/planner/routes';

const ROUTES: [string, Route][] = [
  ['#/plans', { at: 'plans', group: null }],
  ['#/shared/abc', { at: 'plans', group: 'abc' }],
  ['#/settings', { at: 'settings' }],
  ['#/map', { at: 'map', group: null }],
  ['#/shared/abc/map', { at: 'map', group: 'abc' }],
  ['#/plans/p1/map', { at: 'plan', group: null, id: 'p1', tab: 'map', part: null }],
  ['#/shared/abc/p1/map', { at: 'plan', group: 'abc', id: 'p1', tab: 'map', part: null }],
  ['#/plans/p1/flowchart?part=ironplate', { at: 'plan', group: null, id: 'p1', tab: 'flow', part: 'ironplate' }],
  ['#/plans/a%2Fb/list', { at: 'plan', group: null, id: 'a/b', tab: 'list', part: null }],
  ['#/shared/abc/p1/list', { at: 'plan', group: 'abc', id: 'p1', tab: 'list', part: null }],
];

test.each(ROUTES)('%s is read and written the same', (address, route) => {
  expect(readRoute(address)).toEqual(route);
  expect(writeRoute(route)).toBe(address);
});

test.each([
  ['#/map/p1', '#/plans/p1/map'],
  ['#/shared/abc/map/p1', '#/shared/abc/p1/map'],
])('the older address %s still works', (older, address) => {
  expect(readRoute(older)).toEqual(readRoute(address));
});

test('an address that means nothing says so', () => {
  for (const address of ['#/', '#/nothing', '#/world', '#/shared', '#/%E0%A4%A'])
    expect(readRoute(address)).toEqual({ at: 'missing' });
});

test('links to a plan or a group are left to others', () => {
  for (const address of ['', '#plan=abc', '#join=abc.def']) expect(readRoute(address)).toBeNull();
});
