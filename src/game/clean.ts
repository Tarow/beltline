import { hasKey, RECIPE_BY_NAME } from '../core/catalog';
import { MAX_CLOCK } from '../core/solver';
import { MINING_POWER } from '../data/buildCosts';
import { GENERATORS } from '../data/generators';
import { ITEMS } from '../data/recipes';
import { cleanNodes, cleanSite } from '../map/terrain';
import { cleanName } from '../plan/content';
import type { ItemId, Point } from '../types';
import { canBeMined } from './running';
import type { Delivery, End, Game, GameFactory, GeneratorGroup, MachineGroup, MinerGroup } from './types';

const MAX_ID = 60;
const MAX_COUNT = 10_000;
const MAX_LIST = 20_000;
const MAX_TRACKS = 50_000;
const MAX_POINTS = 1000;
const ENDS: unknown[] = ['sink', 'elevator', 'depot', 'storage'] satisfies End[];
const MARK = /^-?\d{1,5},-?\d{1,5},-?\d{1,5}$/;

type Unchecked = Record<string, unknown>;
const isRecord = (v: unknown): v is Unchecked => !!v && typeof v === 'object' && !Array.isArray(v);
const listOf = (v: unknown): Unchecked[] => (Array.isArray(v) ? v.slice(0, MAX_LIST).filter(isRecord) : []);
const isId = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= MAX_ID && v !== '__proto__';
const isItem = (v: unknown): v is ItemId => typeof v === 'string' && hasKey(ITEMS, v);
const isWithin = (v: unknown, low: number, high: number): v is number =>
  Number.isFinite(v) && (v as number) >= low && (v as number) <= high;

const cleanPlace = (v: unknown): Point | null => {
  const site = cleanSite(v);
  return site && { x: site.x, y: site.y };
};

/** What all groups of machines have. Null if it makes no sense. */
function cleanGroup({ count, clock, uptime }: Unchecked) {
  if (!Number.isInteger(count) || !isWithin(count, 1, MAX_COUNT)) return null;
  if (!isWithin(clock, 0, MAX_CLOCK) || !clock) return null;
  return { count, clock, ...(isWithin(uptime, 0, 1) ? { uptime } : {}) };
}
const cleanMachines = (record: Unchecked): MachineGroup[] => {
  const { recipe, boost } = record;
  const group = cleanGroup(record);
  if (!group || typeof recipe !== 'string' || !hasKey(RECIPE_BY_NAME, recipe)) return [];
  return [{ recipe, ...group, ...(isWithin(boost, 1, 2) ? { boost } : {}) }];
};
const cleanMiners = (record: Unchecked): MinerGroup[] => {
  const { item, machine, node } = record;
  const group = cleanGroup(record);
  if (!group || !isItem(item) || typeof machine !== 'string') return [];
  if (!hasKey(MINING_POWER, machine) || !canBeMined(item, machine)) return [];
  const [known] = cleanNodes([node]);
  return [{ item, machine, ...group, ...(known === undefined ? {} : { node: known }) }];
};
const cleanGenerators = (record: Unchecked): GeneratorGroup[] => {
  const { machine, fuel } = record;
  const group = cleanGroup(record);
  if (!group || typeof machine !== 'string' || !hasKey(GENERATORS, machine)) return [];
  const { fuels } = GENERATORS[machine];
  if (!fuels.length) return [{ machine, ...group }];
  return isItem(fuel) && fuels.includes(fuel) ? [{ machine, fuel, ...group }] : [];
};
const cleanEnds = ({ item, to }: Unchecked): Delivery[] =>
  isItem(item) && ENDS.includes(to) ? [{ item, to: to as End }] : [];

function cleanFactory({ id, name, at, running, ends, marks }: Unchecked): GameFactory[] {
  const place = cleanPlace(at);
  if (!isId(id) || !place || !isRecord(running)) return [];
  return [
    {
      id,
      name: cleanName(name) || 'Factory',
      at: place,
      running: {
        groups: listOf(running.groups).flatMap(cleanMachines),
        mining: listOf(running.mining).flatMap(cleanMiners),
        generators: listOf(running.generators).flatMap(cleanGenerators),
      },
      ends: listOf(ends).flatMap(cleanEnds),
      marks: (Array.isArray(marks) ? marks : []).filter((m): m is string => typeof m === 'string' && MARK.test(m)),
    },
  ];
}

const isTrack = (t: unknown): t is number[] =>
  Array.isArray(t) &&
  t.length >= 4 &&
  t.length % 2 === 0 &&
  t.length <= 2 * MAX_POINTS &&
  t.every((n) => isWithin(n, -10_000, 10_000));

/** Reads a game from storage, a file or someone else, and skips what makes no sense. Null if it isn't one at all. */
export function cleanGame(data: unknown): Game | null {
  if (!isRecord(data) || !Array.isArray(data.factories)) return null;
  const factories = listOf(data.factories).flatMap(cleanFactory);
  const ids = new Set(factories.map((f) => f.id));
  return {
    name: cleanName(data.name),
    savedAt: Number.isFinite(data.savedAt) ? (data.savedAt as number) : null,
    factories,
    links: listOf(data.links).flatMap(({ item, from, to }) =>
      isItem(item) && isId(from) && isId(to) && from !== to && ids.has(from) && ids.has(to) ? [{ item, from, to }] : [],
    ),
    stations: listOf(data.stations).flatMap(({ name, at }) => {
      const place = cleanPlace(at);
      return place ? [{ name: cleanName(name), at: place }] : [];
    }),
    lines: listOf(data.lines).map(({ name, path }) => ({
      name: cleanName(name),
      path: listOf(path)
        .slice(0, MAX_POINTS)
        .flatMap((p) => cleanPlace(p) ?? []),
    })),
    tracks: (Array.isArray(data.tracks) ? data.tracks : []).slice(0, MAX_TRACKS).filter(isTrack),
  };
}
