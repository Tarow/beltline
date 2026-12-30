import { expect, test } from 'vitest';
import { NODES } from '../../src/data/world';
import { freeAt, nodeOutput, pickNodes, suggestSites } from '../../src/map/siting';
import { cleanNodes, cleanSite, formatDistance, isDry } from '../../src/map/terrain';

const NEEDS = [
  { id: 'ironore', rate: 750 },
  { id: 'coal', rate: 360 },
  { id: 'limestone', rate: 360 },
];

test('suggested places stand on land and cover the plan', () => {
  const sites = suggestSites({ needs: NEEDS, claims: {}, miner: 2, current: null });
  expect(sites).toHaveLength(3);
  for (const site of sites) {
    expect(isDry(site.at)).toBe(true);
    for (const { id, rate } of NEEDS) {
      const output = site.nodes
        .filter((i) => NODES[i].item === id)
        .reduce((sum, i) => sum + nodeOutput(NODES[i], 2), 0);
      expect(output, id).toBeGreaterThanOrEqual(rate);
    }
  }
});

test('nodes of other factories are left alone', () => {
  const [site] = suggestSites({ needs: NEEDS, claims: {}, miner: 2, current: null });
  const claims = Object.fromEntries(
    site.nodes.map((i) => [i, { names: ['Other'], used: nodeOutput(NODES[i], 2), most: 0 }]),
  );
  const { nodes } = pickNodes(NEEDS, site.at, claims, 2);
  expect(nodes.filter((i) => site.nodes.includes(i))).toEqual([]);
});

test('what a miner leaves of a node is still there for others', () => {
  const node = NODES.find((n) => n.item === 'ironore' && !n.well)!;
  const whole = nodeOutput(node, 2);
  const claimed = (part: number) => ({ [node.index]: { names: ['Other'], used: whole * part, most: 0 } });
  expect(freeAt(node, {}, 2)).toBe(whole);
  expect(freeAt(node, claimed(0.25), 2)).toBeCloseTo(whole * 0.75, 6);
  expect(freeAt(node, claimed(0.95), 2), 'a rest that is not worth it').toBe(0);
  expect(freeAt(node, claimed(2), 2)).toBe(0);
});

test('more than the whole map has is reported as short', () => {
  expect(pickNodes([{ id: 'uranium', rate: 1e6 }], { x: 0, y: 0 }, {}, 3).short).toBeTruthy();
});

test('places and nodes from a file or link are checked', () => {
  expect(cleanSite({ x: 'no', y: 1 })).toBeNull();
  expect(cleanSite(null)).toBeNull();
  expect(cleanSite({ x: 12486, y: 0 })).toEqual({ x: 4253, y: 0, auto: true });
  expect(cleanNodes([1, 1, -4, 2.5, 'x', 99999])).toEqual([1]);
  expect(cleanNodes('x')).toEqual([]);
});

test('distances read naturally', () => {
  expect([3, 254, 996, 1549].map(formatDistance)).toEqual(['10 m', '250 m', '1.0 km', '1.5 km']);
});
