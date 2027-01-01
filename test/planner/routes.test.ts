import { expect, test } from 'vitest';
import { readRoute, writeRoute, type Route } from '../../src/planner/routes';

const ROUTES: [string, Route][] = [
  ['#/w/abc', { at: 'plans', world: 'abc' }],
  ['#/settings', { at: 'settings' }],
  ['#/w/abc/map', { at: 'map', world: 'abc' }],
  ['#/w/abc/p1/map', { at: 'plan', world: 'abc', id: 'p1', tab: 'map', part: null }],
  ['#/w/abc/p1/flowchart?part=ironplate', { at: 'plan', world: 'abc', id: 'p1', tab: 'flow', part: 'ironplate' }],
  ['#/w/abc/a%2Fb/list', { at: 'plan', world: 'abc', id: 'a/b', tab: 'list', part: null }],
];

test.each(ROUTES)('%s is read and written the same', (address, route) => {
  expect(readRoute(address)).toEqual(route);
  expect(writeRoute(route)).toBe(address);
});

test('an address that means nothing says so', () => {
  for (const address of ['#/', '#/nothing', '#/world', '#/w', '#/%E0%A4%A'])
    expect(readRoute(address)).toEqual({ at: 'missing' });
});

test('links to a plan or a group are left to others', () => {
  for (const address of ['', '#plan=abc', '#join=abc.def']) expect(readRoute(address)).toBeNull();
});
