import { hasKey, RECIPE_BY_NAME } from '../core/catalog';
import { MAX_CLOCK } from '../core/solver';
import { GENERATOR_CLASSES, ITEM_CLASSES, MACHINE_CLASSES, MINER_CLASSES, RECIPE_CLASSES } from '../data/gameNames';
import { GENERATORS } from '../data/generators';
import { NODES } from '../data/world';
import type { ItemId, Point } from '../types';
import { canBeMined } from '../game/running';
import { traceFeeds } from './trace';
import { nearestOf, WELL_REACH } from './wells';
import type { SavedBuilding, SavedGame, SavedStation, SavedTrain } from './types';

/** What the parser makes of a save, as far as it is used here. */
export interface GameObject {
  typePath: string;
  instanceName: string;
  parentEntityName?: string;
  transform?: { translation: Vector; rotation: Vector & { w: number } };
  properties?: Record<string, unknown>;
}
export interface ParsedSave {
  header?: { sessionName?: string; saveDateTime?: string };
  levels: Record<string, { objects: GameObject[] }>;
}
interface Vector {
  x: number;
  y: number;
  z: number;
}

/** A miner stands less than a metre from its node. */
const NODE_REACH = 12;

// ---- Reading properties, which can be missing or look different in another version

const read = (value: unknown, ...path: (string | number)[]): unknown =>
  path.reduce<unknown>(
    (at, key) => (at !== null && typeof at === 'object' ? (at as Record<string | number, unknown>)[key] : undefined),
    value,
  );
export const property = (o: GameObject, name: string, ...path: (string | number)[]) =>
  read(o.properties, name, 'value', ...path);
const listProperty = (o: GameObject, name: string): unknown[] => {
  const values = read(o.properties, name, 'values');
  return Array.isArray(values) ? values : [];
};
export const pathOf = (value: unknown): string => {
  const path = read(value, 'pathName');
  return typeof path === 'string' ? path : '';
};
/** "Build_SmelterMk1" for ".../Build_SmelterMk1.Build_SmelterMk1_C". */
export const className = (path: string) => path.slice(path.lastIndexOf('.') + 1).replace(/_C$/, '');
const bestTier = (recipes: string[], name: RegExp) =>
  Math.max(
    0,
    ...recipes.map((recipe) => {
      const found = name.exec(recipe);
      return found ? Number(found[1] ?? 1) : 0;
    }),
  );
const numberOr = (value: unknown, other: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : other;
const lookUp = (names: Record<string, string>, key: string): string | undefined =>
  hasKey(names, key) ? names[key] : undefined;
/** A name someone typed. It can also come as an object, depending on the version. */
const textOf = (value: unknown): string => {
  const text = typeof value === 'object' ? read(value, 'value') : value;
  return typeof text === 'string' ? text.slice(0, 60) : '';
};
const itemOf = (path: string) => lookUp(ITEM_CLASSES, className(path));

/** The game counts in centimetres. */
const placeOf = (o: GameObject): Vector | null => {
  const { x, y, z } = o.transform?.translation ?? {};
  return [x, y, z].every(Number.isFinite) ? { x: x! / 100, y: y! / 100, z: z! / 100 } : null;
};
const keyOf = ({ x, y, z }: Vector) => [x, y, z].map(Math.round).join(',');

// ---- What stands

function readBuilding(o: GameObject, objects: Map<string, GameObject>): SavedBuilding | null {
  const name = className(o.typePath);
  const place = placeOf(o);
  if (!place) return null;
  const measured = numberOr(property(o, 'mLastProductivityMeasurementDuration'), 0);
  const busy = numberOr(property(o, 'mLastProductivityMeasurementProduceDuration'), 0);
  const isPaused = property(o, 'mIsProductionPaused') === true;
  const boost = numberOr(property(o, 'mCurrentProductionBoost'), 1);
  const base = {
    key: keyOf(place),
    x: place.x,
    y: place.y,
    clock: Math.min(MAX_CLOCK, Math.max(0.01, numberOr(property(o, 'mCurrentPotential'), 1))),
    uptime: isPaused ? 0 : measured > 0 ? Math.min(1, Math.max(0, busy / measured)) : null,
    ...(boost > 1 ? { boost: Math.min(2, boost) } : {}),
  };
  const machine = lookUp(MACHINE_CLASSES, name);
  if (machine) {
    const path = className(pathOf(property(o, 'mCurrentRecipe'))).replace(/^Recipe_/, '');
    const recipe = lookUp(RECIPE_CLASSES, path);
    return recipe && RECIPE_BY_NAME[recipe]?.machine === machine ? { ...base, kind: 'machine', machine, recipe } : null;
  }
  const miner = lookUp(MINER_CLASSES, name);
  if (miner) {
    const found = findNode(place, miner);
    // A game can have its nodes shuffled, so what is inside counts for more than the map.
    const inside = contentOf(o, objects);
    // The wells that are missing on the map hold water.
    const isWater = miner === 'Water Extractor' || (miner.startsWith('Resource Well') && !found);
    const item = inside ?? (isWater ? 'water' : found?.item);
    if (!item || !canBeMined(item, miner)) return null;
    const node = found && found.item === item && miner !== 'Resource Well Pressurizer' ? { node: found.index } : {};
    return { ...base, kind: 'miner', machine: miner, item, ...node };
  }
  const generator = lookUp(GENERATOR_CLASSES, name);
  if (!generator) return null;
  const { fuels } = GENERATORS[generator];
  const burning = itemOf(pathOf(property(o, 'mCurrentFuelClass')));
  const fuel = burning && fuels.includes(burning) ? burning : fuels[0];
  return { ...base, kind: 'generator', machine: generator, ...(fuel ? { fuel } : {}) };
}

/** The extractors of a well run as fast as its pressurizer is set. */
function setWellSpeeds(buildings: SavedBuilding[]) {
  const pressurizers = buildings.filter((b) => b.machine === 'Resource Well Pressurizer');
  buildings.forEach((b) => {
    if (b.machine !== 'Resource Well Extractor') return;
    const own = nearestOf(b, pressurizers);
    if (own) b.clock = own.clock;
  });
}

function findNode(at: Point, machine: string) {
  const isWell = machine.startsWith('Resource Well');
  let nearest = machine === 'Resource Well Pressurizer' ? WELL_REACH : NODE_REACH;
  let found: (typeof NODES)[number] | null = null;
  if (machine === 'Water Extractor') return null;
  NODES.forEach((node) => {
    const away = Math.hypot(node.x - at.x, node.y - at.y);
    if (away >= nearest || node.well !== isWell || !canBeMined(node.item, machine)) return;
    nearest = away;
    found = node;
  });
  return found as (typeof NODES)[number] | null;
}

/** The item in the output slot. */
function contentOf(o: GameObject, objects: Map<string, GameObject>): ItemId | undefined {
  const inventory = objects.get(pathOf(property(o, 'mOutputInventory')));
  const [stack] = inventory ? listProperty(inventory, 'mInventoryStacks') : [];
  if (!numberOr(read(stack, 'properties', 'NumItems', 'value'), 0)) return undefined;
  return itemOf(pathOf(read(stack, 'properties', 'Item', 'value', 'itemReference')));
}

// ---- Railways

function readRailway(objects: GameObject[], byName: Map<string, GameObject>) {
  const stations: (SavedStation & { id: string; building: string })[] = [];
  objects.forEach((o) => {
    if (className(o.typePath) !== 'FGTrainStationIdentifier') return;
    const building = byName.get(pathOf(property(o, 'mStation')));
    const place = building && placeOf(building);
    if (!place) return;
    const name = textOf(property(o, 'mStationName'));
    stations.push({
      id: o.instanceName,
      building: building.instanceName,
      name,
      x: Math.round(place.x),
      y: Math.round(place.y),
    });
  });
  const trains = objects
    .filter((o) => className(o.typePath) === 'BP_Train')
    .map((o): SavedTrain => {
      const table = byName.get(pathOf(property(o, 'TimeTable')));
      const stops = (table ? listProperty(table, 'mStops') : [])
        .map((stop) => pathOf(read(stop, 'properties', 'Station', 'value')))
        .map((id) => stations.findIndex((s) => s.id === id))
        .filter((i) => i >= 0);
      return {
        name: textOf(property(o, 'mTrainName')),
        stops,
      };
    });
  const tracks = objects.filter((o) => /^Build_RailroadTrack/.test(className(o.typePath))).map(readTrack);
  return { stations, trains, tracks: tracks.filter((t) => t.length > 1) };
}

/** The curve is stored as seen from the piece of track itself, which can be turned any way. */
function readTrack(o: GameObject): Point[] {
  const place = placeOf(o);
  if (!place) return [];
  const { x, y, z, w } = o.transform!.rotation;
  const turn = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
  return listProperty(o, 'mSplineData').flatMap((point) => {
    const at = read(point, 'properties', 'Location', 'value');
    const [dx, dy] = [read(at, 'x'), read(at, 'y')].map((n) => numberOr(n, NaN) / 100);
    if (!Number.isFinite(dx + dy)) return [];
    return [
      {
        x: Math.round(place.x + dx * Math.cos(turn) - dy * Math.sin(turn)),
        y: Math.round(place.y + dx * Math.sin(turn) + dy * Math.cos(turn)),
      },
    ];
  });
}

/** Picks out of a parsed save what the app has a use for. */
export function extractGame(save: ParsedSave): SavedGame {
  const objects = Object.values(save.levels).flatMap((level) => level.objects);
  const byName = new Map(objects.map((o) => [o.instanceName, o]));
  const buildings: SavedBuilding[] = [];
  const names = new Map<string, number>();
  objects.forEach((o) => {
    const name = className(o.typePath);
    if (!hasKey(MACHINE_CLASSES, name) && !hasKey(MINER_CLASSES, name) && !hasKey(GENERATOR_CLASSES, name)) return;
    const building = readBuilding(o, byName);
    if (building) names.set(o.instanceName, buildings.push(building) - 1);
  });
  setWellSpeeds(buildings);
  const { stations, trains, tracks } = readRailway(objects, byName);
  const { feeds, deliveries } = traceFeeds(objects, buildings, names, stations, trains);

  const recipes = objects.find((o) => className(o.typePath) === 'FGRecipeManager');
  const available = (recipes ? listProperty(recipes, 'mAvailableRecipes') : []).map((recipe) =>
    className(pathOf(recipe)).replace(/^Recipe_/, ''),
  );
  const unlocked = available
    .map((recipe) => lookUp(RECIPE_CLASSES, recipe))
    .filter((name): name is string => !!name && RECIPE_BY_NAME[name].alt);
  const savedAt = Number(save.header?.saveDateTime);
  return {
    name: String(save.header?.sessionName ?? '').slice(0, 60),
    savedAt: Number.isFinite(savedAt) && savedAt > 0 ? savedAt : null,
    buildings,
    feeds,
    deliveries,
    unlocked: [...new Set(unlocked)],
    best: {
      belt: bestTier(available, /^ConveyorBeltMk(\d)$/i),
      // The first one has no number.
      pipe: bestTier(available, /^Pipeline(?:Mk(\d))?$/i),
      miner: bestTier(available, /^MinerMk(\d)$/i),
    },
    stations: stations.map(({ name, x, y }) => ({ name, x, y })),
    trains,
    tracks,
  };
}
