import { hasKey, isFluid, RECIPE_BY_NAME } from '../core/catalog';
import { FUEL_WASTE, GENERATORS } from '../data/generators';
import type { ItemId } from '../types';
import type { End } from '../game/types';
import { className, pathOf, property, type GameObject } from './extract';
import type { Delivery, Feed, SavedBuilding, SavedTrain } from './types';

const ENDS: [RegExp, End][] = [
  [/^Build_ResourceSink/, 'sink'],
  [/^Build_SpaceElevator/, 'elevator'],
  [/^Build_CentralStorage/, 'depot'],
];
const DOCK = /^Build_TrainDockingStation/;
const PLATFORM = /^Build_Train(Station|Docking|Platform)/;
const STORAGE = /^Build_(Storage|PipeStorage|Industrial)/;

const ownerOf = (port: string) => port.slice(0, port.lastIndexOf('.'));
const portName = (port: string) => port.slice(port.lastIndexOf('.') + 1);
/** A belt runs one way, from its first end. */
const isWayOut = (port: string) => /^Output/.test(portName(port)) || portName(port) === 'ConveyorAny1';

const madeBy = ({ recipe, item, fuel }: SavedBuilding): ItemId[] => {
  if (item) return [item];
  if (fuel && hasKey(FUEL_WASTE, fuel)) return [FUEL_WASTE[fuel][0]];
  if (!recipe) return [];
  const made = RECIPE_BY_NAME[recipe];
  return [made.item, ...Object.keys(made.by)];
};
const uses = ({ recipe, fuel, machine, kind }: SavedBuilding, item: ItemId) =>
  recipe
    ? item in RECIPE_BY_NAME[recipe].ins
    : kind === 'generator' && (item === fuel || (item === 'water' && GENERATORS[machine].water > 0));

/** Follows every belt and pipe from where something is made to where it is used, sunk or kept. */
export function traceFeeds(
  objects: GameObject[],
  buildings: SavedBuilding[],
  /** The place of each building in the list, by its name in the game. */
  names: Map<string, number>,
  stations: { building: string }[],
  trains: SavedTrain[],
) {
  const joined = new Map<string, string>();
  // What a port is called differs from building to building, so its class says whether it takes a belt or a pipe.
  const pipePorts = new Set<string>();
  const isPipe = (port: string) => pipePorts.has(port);
  const portsOf = new Map<string, Set<string>>();
  const classOf = new Map<string, string>();
  const modes = new Map<string, unknown>();
  const platforms: [string, string][] = [];
  const addPort = (port: string) => {
    const owner = ownerOf(port);
    const ports = portsOf.get(owner);
    if (ports) ports.add(port);
    else portsOf.set(owner, new Set([port]));
  };
  objects.forEach((o) => {
    const name = className(o.typePath);
    if (/FactoryConnection|PipeConnection/.test(name) && !/Hyper/.test(name)) {
      const other = pathOf(property(o, 'mConnectedComponent'));
      if (!other) return;
      if (/PipeConnection/.test(name)) pipePorts.add(o.instanceName).add(other);
      joined.set(o.instanceName, other);
      joined.set(other, o.instanceName);
      addPort(o.instanceName);
      addPort(other);
    } else if (name === 'FGTrainPlatformConnection') {
      const other = pathOf(property(o, 'mConnectedTo'));
      if (other) platforms.push([ownerOf(o.instanceName), ownerOf(other)]);
    } else if (/^Build_/.test(name)) {
      classOf.set(o.instanceName, name);
      if (DOCK.test(name)) modes.set(o.instanceName, property(o, 'mIsInLoadMode'));
    }
  });

  // A save only holds what differs from the usual, so a platform that says nothing does the opposite of one that does.
  const stated = [...modes.values()].find((mode) => typeof mode === 'boolean');
  const isLoading = (dock: string) => modes.get(dock) ?? !(stated ?? false);

  /** Everything one part reaches from these ports. Another machine that has no use for it ends the way. */
  const follow = (starts: string[], item: ItemId) => {
    const reached = { buildings: new Set<number>(), ends: new Set<End>(), docks: new Set<string>() };
    const seen = new Set<string>();
    const queue = [...starts];
    while (queue.length) {
      const port = joined.get(queue.pop()!);
      if (!port || seen.has(port)) continue;
      seen.add(port);
      const owner = ownerOf(port);
      const index = names.get(owner);
      if (index !== undefined) {
        if (uses(buildings[index], item)) reached.buildings.add(index);
        continue;
      }
      const name = classOf.get(owner) ?? '';
      const end = ENDS.find(([pattern]) => pattern.test(name))?.[1];
      if (end) reached.ends.add(end);
      else if (DOCK.test(name)) reached.docks.add(owner);
      else {
        const next = [...(portsOf.get(owner) ?? [])].filter((p) => p !== port && (isPipe(p) || isWayOut(p)));
        if (STORAGE.test(name) && !next.length) reached.ends.add('storage');
        queue.push(...next);
      }
    }
    return reached;
  };
  const waysOut = (owner: string, item: ItemId, anyPipe: boolean) =>
    [...(portsOf.get(owner) ?? [])].filter((p) =>
      isFluid(item) ? isPipe(p) && (anyPipe || /Output/.test(portName(p))) : !isPipe(p) && /^Output/.test(portName(p)),
    );

  const feeds: Feed[] = [];
  const deliveries: Delivery[] = [];
  const loaded: { dock: string; item: ItemId; from: number }[] = [];
  names.forEach((from, owner) => {
    const building = buildings[from];
    madeBy(building).forEach((item) => {
      const reached = follow(waysOut(owner, item, building.kind === 'miner'), item);
      reached.buildings.forEach((to) => feeds.push({ item, from, to }));
      reached.ends.forEach((to) => deliveries.push({ item, from, to }));
      reached.docks.forEach((dock) => loaded.push({ dock, item, from }));
    });
  });

  // What is loaded at one station arrives at every other stop of the train that unloads it.
  const stationOf = findStations(platforms, stations, classOf);
  const unloading = [...modes.keys()].filter((dock) => !isLoading(dock));
  trains.forEach(({ stops }, train) => {
    const items = new Map<ItemId, Set<number>>();
    loaded.forEach(({ dock, item, from }) => {
      if (!isLoading(dock) || !stops.includes(stationOf(dock))) return;
      if (!items.has(item)) items.set(item, new Set());
      items.get(item)!.add(from);
    });
    items.forEach((givers, item) => {
      const starts = unloading.filter((d) => stops.includes(stationOf(d))).flatMap((d) => waysOut(d, item, true));
      const reached = follow(starts, item);
      givers.forEach((from) => {
        reached.buildings.forEach((to) => feeds.push({ item, from, to, train }));
        reached.ends.forEach((to) => deliveries.push({ item, from, to }));
      });
    });
  });
  return { feeds, deliveries };
}

/** Platforms are coupled in a row, with the station at one end. */
function findStations(couplings: [string, string][], stations: { building: string }[], classOf: Map<string, string>) {
  const next = new Map<string, string[]>();
  const couple = (a: string, b: string) => next.set(a, [...(next.get(a) ?? []), b]);
  couplings.forEach(([a, b]) => {
    couple(a, b);
    couple(b, a);
  });
  const found = new Map<string, number>();
  stations.forEach(({ building }, i) => {
    const queue = [building];
    while (queue.length) {
      const platform = queue.pop()!;
      if (found.has(platform) || !PLATFORM.test(classOf.get(platform) ?? '')) continue;
      found.set(platform, i);
      queue.push(...(next.get(platform) ?? []));
    }
  });
  return (platform: string) => found.get(platform) ?? -1;
}
