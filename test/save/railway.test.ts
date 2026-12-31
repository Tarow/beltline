import { expect, test } from 'vitest';
import { readRailway, simplify } from '../../src/save/railway';
import type { SavedGame } from '../../src/save/types';
import type { Point } from '../../src/types';
import { buildView } from '../../src/view';
import { BIG_PLAN, newPlanner } from '../helpers';

const at = (x: number, y: number): Point => ({ x, y });
const machine = (x: number, makes: string, inputs: object) =>
  ({ key: `m${x}`, kind: 'machine', recipe: makes, x, y: 0, clock: 1, uptime: null, ...inputs }) as never;

/** Two stations with a detour and a dead end between them. */
const game = (more: Partial<SavedGame> = {}): SavedGame => ({
  name: 'Test',
  savedAt: null,
  deliveries: [],
  buildings: [],
  feeds: [],
  unlocked: [],
  best: { belt: 0, pipe: 0, miner: 0 },
  stations: [
    { name: 'Steel', x: 0, y: 5 },
    { name: 'Base', x: 1000, y: 5 },
  ],
  tracks: [
    [at(0, 0), at(500, 0)],
    // Rounded the other way than its neighbour.
    [at(501, 1), at(1000, 0)],
    [at(500, 0), at(500, 900)],
    [at(500, 900), at(1000, 0)],
  ],
  trains: [{ name: '', stops: [0, 1] }],
  ...more,
});

test('a train takes the shortest way along the tracks', () => {
  const { lines, stations, tracks } = readRailway(game());
  const [line] = lines;
  expect(line.name).toBe('Steel to Base');
  expect(line.path[0]).toEqual({ x: 0, y: 0 });
  expect(line.path.at(-1)).toEqual({ x: 1000, y: 0 });
  expect(Math.max(...line.path.map((p) => p.y))).toBeLessThan(5);
  expect(stations.map((s) => s.name)).toEqual(['Steel', 'Base']);
  expect(tracks).toHaveLength(4);
});

test('trains with the same timetable are one line', () => {
  const { lines } = readRailway(game({ trains: [0, 1].map(() => ({ name: 'Plates', stops: [0, 1] })) }));
  expect(lines.map((l) => l.name)).toEqual(['Plates']);
});

test('without tracks between them the stations are joined straight, and parked trains are no line', () => {
  expect(readRailway(game({ tracks: [] })).lines[0].path).toEqual([at(0, 5), at(1000, 5)]);
  expect(readRailway(game({ trains: [{ name: '', stops: [0] }] })).lines).toEqual([]);
});

test('a line keeps its bends and loses the rest', () => {
  expect(simplify([at(0, 0), at(100, 1), at(200, 0), at(200, 100)])).toEqual([at(0, 0), at(200, 0), at(200, 100)]);
});

test('the railway of a save is on the map, behind the plan', async () => {
  const planner = newPlanner({ ...BIG_PLAN, tab: 'map' });
  const buildings = [{ ...(machine(20, 'Iron Plate', {}) as object), machine: 'Constructor' }] as never;
  planner.saveImport.read = () => Promise.resolve(game({ buildings }));
  await planner.saveImport.open(new File([''], 'a.sav'));
  const { railway } = buildView(planner).map!;
  expect(railway!.lines).toHaveLength(1);
  expect(railway!.stations.map((s) => s.name)).toEqual(['Steel', 'Base']);
  expect(railway!.tracks.match(/M/g)).toHaveLength(4);
});
