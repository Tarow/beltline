import { buildView } from '../src/view';
import { expect } from 'vitest';
import type { ItemId } from '../src/types';
import type { SavedPlan, UncheckedPlan } from '../src/plan/content';
import { encodePlan, decode } from '../src/plan/shareCode';
import { Planner } from '../src/planner/Planner';
import type { PlannerState } from '../src/planner/state';
import { FIRST_NAME, INDEX_KEY, worldKey } from '../src/store/WorldIndex';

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

/** Leaves a world in the browser, for the next planner that starts. */
export const keepWorld = (
  storage: Storage,
  { cur = null, plans }: { cur?: string | null; plans: unknown[] },
  id = 'w',
) => {
  const worlds = [{ id, name: FIRST_NAME, plan: cur, shared: null }];
  storage.setItem(INDEX_KEY, JSON.stringify({ last: id, worlds }));
  storage.setItem(worldKey(id), JSON.stringify({ plans }));
};

export const newPlanner = (state: Partial<PlannerState> = {}, storage: Storage | null = null) => {
  const planner = new Planner(() => {}, storage);
  // Someone who has products is looking at their plan.
  planner.setState({ ...(state.goals ? { page: null } : {}), ...state });
  return planner;
};

export const goal = (id: ItemId, text: string | number) => ({ id, text: String(text) });

/** A plan with some of everything: 4 Heavy Modular Frames and 10 Motors a minute. */
export const BIG_PLAN = { goals: [goal('heavymodularframe', 4), goal('motor', 10)] };
/** Leaves it in this browser, for the next planner that starts. */
export const keepBigPlan = () => keepWorld(localStorage, { plans: [{ id: 'big', name: '', ...BIG_PLAN }] });

/** A planner that holds these plans, with the first one open. */
export const plannerWith = (...plans: UncheckedPlan[]) => {
  const planner = newPlanner();
  planner.library.add(plans);
  planner.openPlan(planner.state.plans[0].id);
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
  planner.setState({ page: null, open: id });
  return buildView(planner).details!;
};
export const mapOf = (planner: Planner) => {
  planner.setState({ page: null, tab: 'map' });
  return buildView(planner).map!;
};
/** The panel of the plan, next to the map. */
export const factoryOf = (planner: Planner) => {
  planner.setState({ page: null, tab: 'map' });
  return buildView(planner).setup;
};
/** Gives a factory the nearest free nodes, as one step to undo. */
export const takeNearest = (planner: Planner) => planner.change({ nodes: planner.map.nearestNodes()! });
export const listOf = (planner: Planner) => {
  planner.setState({ page: null, tab: 'list' });
  return buildView(planner).list!;
};
export const alertsOf = (planner: Planner) => buildView(planner).setup.alerts;
export const alertTexts = (planner: Planner) => alertsOf(planner).map((a) => a.text);

export const decodePlan = async (text: string) => {
  const shared = await decode(text);
  if (!('plan' in shared)) throw new Error('Not a single plan');
  return shared.plan;
};
/** Sends the plan on screen through a link and opens it in another planner. */
export const shareWithOther = async (planner: Planner) => {
  const other = newPlanner();
  other.visit(await decodePlan(await encodePlan(planner.library.portable())));
  return other;
};

/** Everything on screen as text, to look for numbers that went wrong. */
export const expectSaneView = (planner: Planner) => {
  const { panel, rootRef, ...view } = buildView(planner);
  expect([panel, rootRef]).not.toContain(undefined);
  expect(JSON.stringify(view)).not.toMatch(/NaN|Infinity|undefined/);
};
