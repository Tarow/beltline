import { buildView } from '../src/view';
import { expect } from 'vitest';
import { NODES } from '../src/data/world';
import type { Game, GameFactory, MinerGroup } from '../src/game/types';
import type { ItemId } from '../src/types';
import type { SavedPlan, UncheckedPlan } from '../src/plan/content';
import { encodePlan, decodePlans } from '../src/plan/shareCode';
import { Planner } from '../src/planner/Planner';
import type { PlannerState } from '../src/planner/state';

/** Browser storage in memory. `limit` is how many characters fit. */
export class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  constructor(public limit = Infinity) {}

  get length() {
    return this.values.size;
  }
  key = (i: number) => [...this.values.keys()][i] ?? null;
  getItem = (key: string) => this.values.get(key) ?? null;
  removeItem = (key: string) => void this.values.delete(key);
  clear = () => this.values.clear();
  setItem = (key: string, value: string) => {
    if (value.length > this.limit) throw new DOMException('Full', 'QuotaExceededError');
    this.values.set(key, value);
  };
}

export const newPlanner = (state: Partial<PlannerState> = {}, storage: Storage | null = null) => {
  const planner = new Planner(() => {}, storage);
  planner.setState(state);
  return planner;
};

export const goal = (id: ItemId, text: string | number) => ({ id, text: String(text) });

/** A planner that holds these plans, with the first one open. */
export const plannerWith = (...plans: UncheckedPlan[]) => {
  const planner = newPlanner();
  planner.library.add(plans, undefined);
  planner.setState({ page: null, note: '' });
  return planner;
};

export const planById = (planner: Planner, id: string) => planner.state.plans.find((p) => p.id === id)!;
export const editPlan = (planner: Planner, id: string, edit: (plan: SavedPlan) => SavedPlan) => {
  const data = planner.store.load();
  planner.write({ ...data, plans: data.plans.map((p) => (p.id === id ? edit(p) : p)) });
};
export const deletePlan = (planner: Planner, id: string) => {
  const data = planner.store.load();
  planner.write({ ...data, plans: data.plans.filter((p) => p.id !== id) });
};

export const nodeOf = (planner: Planner, id: ItemId) => planner.derive().solution.nodes[id];
export const detailsOf = (planner: Planner, id: ItemId) => {
  planner.setState({ open: id });
  return buildView(planner).details!;
};
export const mapOf = (planner: Planner) => {
  planner.setState({ tab: 'map' });
  return buildView(planner).map!;
};
export const listOf = (planner: Planner) => {
  planner.setState({ tab: 'list' });
  return buildView(planner).list!;
};
export const alertsOf = (planner: Planner) => buildView(planner).setup.alerts;
export const alertTexts = (planner: Planner) => alertsOf(planner).map((a) => a.text);

/** Sends the plan on screen through a link and opens it in another planner. */
export const shareWithOther = async (planner: Planner) => {
  const { plans } = await decodePlans(await encodePlan(planner.library.portable()));
  const other = newPlanner();
  other.visit(plans[0]);
  return other;
};

/** Everything on screen as text, to look for numbers that went wrong. */
export const expectSaneView = (planner: Planner) => {
  const { panel, rootRef, ...view } = buildView(planner);
  expect([panel, rootRef]).not.toContain(undefined);
  expect(JSON.stringify(view)).not.toMatch(/NaN|Infinity|undefined/);
};

/** A factory as a save would describe it. */
export const standing = (id: string, name: string, patch: Partial<GameFactory> = {}): GameFactory => ({
  id,
  name,
  at: { x: 0, y: 0 },
  running: { groups: [], mining: [], generators: [] },
  ends: [],
  marks: [],
  ...patch,
});
export const gameWith = (factories: GameFactory[], patch: Partial<Game> = {}): Game => ({
  name: 'My game',
  savedAt: null,
  factories,
  links: [],
  stations: [],
  lines: [],
  tracks: [],
  ...patch,
});
/** A miner on this node, which gives all it can at this speed. */
export const minerOn = (index: number, clock = 1, machine = 'Miner Mk.2'): MinerGroup => ({
  item: NODES[index].item,
  machine,
  node: index,
  count: 1,
  clock,
});
export const nodesFor = (item: ItemId, count: number) =>
  NODES.filter((n) => n.item === item && !n.well)
    .slice(0, count)
    .map((n) => n.index);
