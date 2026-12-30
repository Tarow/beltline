import { findBestRecipes } from '../core/optimizer';
import { solve, TINY } from '../core/solver';
import { claimsOf } from '../game/claims';
import { Flows, missingFrom, plannedRates, type Party } from '../game/flows';
import { nodesInUse, productsOf, runningRates } from '../game/running';
import type { GameFactory, Running } from '../game/types';
import { freeAt, nodeNeeds, pickNodes, type NodeClaims } from '../map/siting';
import { NODES } from '../data/world';
import {
  automaticName,
  packPlan,
  toTargets,
  unpackPlan,
  type PlanContent,
  type SavedPlan,
  suppliersIn,
  incomingOf,
} from '../plan/content';
import { recipesFor } from '../plan/recipesFor';
import type { ItemId, Objective, Point, Recipe, Solution, Source, Target, Unlocked } from '../types';
import type { Cache } from './cache';
import type { PlannerState, Savings } from './state';

/** A plan, or a factory from the save. */
export interface Factory {
  id: string;
  name: string;
  /** Null for a factory from the save. */
  plan: PlanContent | null;
  targets: Target[];
  /** What stands of a factory from the save. */
  running: Running | null;
  at: Point | null;
  nodes: number[];
  /** What it makes, for its pictures. */
  products: ItemId[];
}
export interface Supplier {
  id: string;
  /** Null if it isn't there any more. */
  factory: Factory | null;
  name: string;
  rate: number;
  short: number;
}
export interface Supply {
  suppliers: Supplier[];
  /** "Plates", or "Plates and 2 more". */
  name: string;
  short: number;
}

/** All plans and the factories from the save together, and the parts that travel between them. */
export class PlanNetwork {
  private listed: { key: unknown[]; factories: Factory[] } | null = null;
  private known: { key: unknown[]; flows: Flows } | null = null;
  private claimed: { key: unknown[]; claims: NodeClaims } | null = null;
  /** Saved records are replaced and never changed, so what was read from one stays right. */
  private readonly read = new WeakMap<object, Factory>();

  constructor(
    private readonly state: () => PlannerState,
    private readonly cache: Cache,
  ) {}

  private describePlan(id: string, title: string, plan: PlanContent): Factory {
    const { goals, site, nodes } = plan;
    return {
      id,
      name: title || automaticName(goals),
      plan,
      targets: toTargets(goals),
      running: null,
      at: site,
      nodes: site ? nodes : [],
      products: goals.map((g) => g.id),
    };
  }
  private describeSaved(plan: SavedPlan): Factory {
    return this.remember(plan, () => this.describePlan(plan.id, plan.name, unpackPlan(plan)));
  }
  private describeStanding(factory: GameFactory): Factory {
    return this.remember(factory, () => {
      const { id, name, running, at } = factory;
      const nodes = nodesInUse(running);
      return { id, name, plan: null, targets: [], running, at, nodes, products: productsOf(running) };
    });
  }
  private remember(record: object, make: () => Factory) {
    const known = this.read.get(record) ?? make();
    this.read.set(record, known);
    return known;
  }

  /** The plan on screen as it is right now, saved or not. */
  current(): Factory {
    const s = this.state();
    return this.describePlan(s.planId, s.title, s);
  }

  /** Every plan with the one on screen as it is right now, and what stands in the game. A plan from a link is alone. */
  factories(): Factory[] {
    const s = this.state();
    const { goals, rec, bring, split, partly, pace, preset, speed, planId, title, shared, nodes, site } = s;
    const { miner, minerSpeed } = s;
    const plan = [goals, rec, bring, split, partly, pace, preset, speed, planId, title, shared, nodes, site];
    const key = [s.plans, s.game, ...plan, miner, minerSpeed];
    if (this.listed && key.every((k, i) => k === this.listed!.key[i])) return this.listed.factories;
    const isOpen = (id: string) => id === planId && !shared;
    const factories = [
      ...s.plans.map((p) => (isOpen(p.id) ? this.current() : this.describeSaved(p))),
      ...(s.game?.factories ?? []).map((f) => this.describeStanding(f)),
    ];
    if (!shared && !factories.some((f) => f.id === planId)) factories.unshift(this.current());
    this.listed = { key, factories };
    return factories;
  }
  /** What stands in the game. */
  standing() {
    return this.factories().filter((f) => f.running);
  }
  find(id: unknown) {
    return this.factories().find((f) => f.id === id);
  }

  // ---- Who uses which node

  /** The factory in the game that this plan has become: it makes the same, with most of the nodes. */
  builtAs({ plan, nodes, products }: Factory): Factory | null {
    if (!plan?.site || !nodes.length) return null;
    const isSame = (f: Factory) =>
      nodes.filter((i) => f.nodes.includes(i)).length * 2 >= nodes.length &&
      products.every((id) => (runningRates(f.running!).make[id] ?? 0) > TINY);
    return this.standing().find(isSame) ?? null;
  }

  /** What all others take from the nodes, for the plan with this id. */
  claims(id = this.state().planId): NodeClaims {
    const factories = this.factories();
    const { owned, shared, gear } = this.state();
    // Its own nodes say nothing about the others, and change while they are being chosen.
    const others = factories.filter((f) => f.id !== id);
    const me = shared ? undefined : factories.find((f) => f.id === id);
    const mine = (me && this.builtAs(me)?.id) ?? null;
    const key = [owned, mine, gear.overlap, ...others];
    if (this.claimed?.key.length === key.length && key.every((k, i) => k === this.claimed!.key[i]))
      return this.claimed.claims;
    const claims = claimsOf(
      others.flatMap(({ id: other, name, running }) => (running && other !== mine ? [{ name, running }] : [])),
    );
    const inGame = { ...claims };
    others.forEach((f) => {
      if (!f.plan?.site || gear.overlap) return;
      const { plan, name, nodes } = f;
      const built = new Set(this.builtAs(f)?.nodes);
      nodeNeeds(this.solve(f), incomingOf(plan)).forEach(({ id: item, rate }) => {
        const own = nodes
          .filter((i) => NODES[i].item === item)
          .map((i) => ({ i, free: freeAt(NODES[i], inGame, plan.miner, plan.minerSpeed) }));
        const total = own.reduce((sum, n) => sum + n.free, 0);
        own.forEach(({ i, free }) => {
          if (!free || built.has(i)) return;
          const { names, used, most } = claims[i] ?? { names: [], used: 0, most: 0 };
          claims[i] = { names: [...names, name], used: used + free * Math.min(1, rate / total), most };
        });
      });
    });
    this.claimed = { key, claims };
    return claims;
  }

  /** Whether nodes that follow the pin of a plan would be others now. */
  wouldMove(id: string) {
    const factory = this.find(id);
    if (!factory?.plan?.site?.auto || !factory.nodes.length) return false;
    const { plan, nodes } = factory;
    const needs = nodeNeeds(this.solve(factory), incomingOf(plan));
    const picked = pickNodes(needs, plan.site!, this.claims(id), plan.miner, plan.minerSpeed).nodes;
    return JSON.stringify(picked) !== JSON.stringify(nodes);
  }

  solve({ targets, plan }: Pick<Factory, 'targets' | 'plan'>): Solution {
    if (!plan) return solve([]);
    const { preset, speed, pace } = plan;
    const imports = incomingOf(plan);
    const automatic = preset === 'machines' || preset === 'ore';
    const { rec } = packPlan(plan);
    const { owned } = this.state();
    const key = ['solution', targets, rec, imports, pace, preset, speed, automatic ? owned : 0];
    return this.cache.get(key, () => solve(targets, recipesFor(plan, targets, owned), imports, pace, speed));
  }

  // ---- Parts that travel

  private partyOf(factory: Factory): Party {
    const { id, plan, targets, running } = factory;
    const sources: Record<ItemId, Source[]> = {};
    if (!running) {
      suppliersIn(plan ?? {}).forEach(({ item, from, rate }) => (sources[item] ??= []).push({ from, rate }));
      return { id, sources, ...plannedRates(this.solve(factory), targets) };
    }
    this.state().game?.links.forEach(({ item, from, to }) => {
      if (to === id) (sources[item] ??= []).push({ from });
    });
    const { make, use } = runningRates(running);
    return { id, sources, make, use, need: missingFrom(make, use) };
  }

  /** Everything that goes in and out of the plans once they are built, and of what stands already. */
  flows(): Flows {
    const { game, owned } = this.state();
    const key = [this.factories(), game?.links, owned];
    if (this.known && key.every((k, i) => k === this.known!.key[i])) return this.known.flows;
    const flows = new Flows(this.factories().map((f) => this.partyOf(f)));
    this.known = { key, flows };
    return flows;
  }

  /** Which factories take a part from this one, and how much. */
  takers(item: ItemId, fromId: string) {
    return this.flows()
      .takers(fromId, item)
      .flatMap(({ to, rate }) => {
        const factory = this.find(to);
        return factory ? [{ factory, rate }] : [];
      });
  }
  /** How much more of a part the others take than this factory gives. Negative if some is left. */
  shortage(factory: Factory, item: ItemId) {
    return this.flows().shortage(factory.id, item);
  }
  /** Parts that others bring in from this one. */
  requested(id: string): ItemId[] {
    return this.flows().requested(id);
  }
  /** Where a part comes from, for the plan on screen or another one. Null if it isn't one of the factories. */
  supply(item: ItemId, taker = this.state().planId): Supply | null {
    if (this.state().shared) return null;
    const { sources, short } = this.flows().supply(taker, item);
    if (!sources.length) return null;
    const suppliers = sources.map((s): Supplier => {
      const factory = this.find(s.from) ?? null;
      return { id: s.from, factory, name: factory?.name ?? 'one that is gone', rate: s.rate, short: s.short };
    });
    const [first, ...more] = suppliers;
    return { suppliers, name: first.name + (more.length ? ` and ${more.length} more` : ''), short };
  }

  /** What an alternate recipe would save if each plan used its best recipes. A plan from a link is looked at alone. */
  savings(recipe: Recipe): Savings {
    const { owned, shared } = this.state();
    const total: Savings = { machines: 0, ore: 0, cost: 0, plans: 0 };
    (shared ? [this.current()] : this.factories()).forEach(({ targets, plan }) => {
      if (!plan) return;
      const { speed } = plan;
      const imports = incomingOf(plan);
      const totalsWith = (unlocked: Unlocked, objective: Objective) =>
        this.cache.get(
          ['savings', objective, targets, imports, speed, Object.keys(unlocked).filter((n) => unlocked[n])],
          () => {
            const { machines, ore } = solve(
              targets,
              findBestRecipes(targets, imports, unlocked, objective, speed),
              imports,
              {},
              speed,
            );
            return { machines, ore };
          },
        );
      const compare = (objective: Objective, noticeable: number) => {
        const without = totalsWith(owned, objective);
        const with_ = totalsWith({ ...owned, [recipe.name]: 1 }, objective);
        const saved = without[objective] - with_[objective];
        if (saved <= noticeable) return false;
        total[objective] += saved;
        if (objective === 'ore') total.cost += with_.machines - without.machines;
        return true;
      };
      const helps = [compare('machines', TINY), compare('ore', 0.5)];
      if (helps.some(Boolean)) total.plans++;
    });
    return total;
  }
}
