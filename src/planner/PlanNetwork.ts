import { itemName, POWER } from '../core/catalog';
import { findBestRecipes } from '../core/optimizer';
import { solve, TINY } from '../core/solver';
import { Flows, plannedRates, type Party } from '../plan/flows';
import type { NodeOwners } from '../map/siting';
import {
  automaticName,
  contentOf,
  isDraft,
  isPlaced,
  keptOf,
  packPlan,
  sourcesOf,
  toTargets,
  unpackPlan,
  type PlanContent,
  type SavedPlan,
  incomingOf,
} from '../plan/content';
import { miningOf } from '../plan/nodeUse';
import { progressOf, stepsOf, type Progress } from '../plan/progress';
import { fuelOf, recipesFor } from '../plan/recipesFor';
import type { ItemId, Objective, Point, Recipe, Solution, Target, Unlocked } from '../types';
import type { Cache } from './cache';
import { isViewing, type PlannerState, type Savings } from './state';

/** A plan as the others see it. */
export interface Factory {
  id: string;
  name: string;
  plan: PlanContent;
  targets: Target[];
  /** Null for a quick plan. */
  at: Point | null;
  nodes: number[];
  /** What it makes, for its pictures. */
  products: ItemId[];
  /** Whether it has changes that aren't kept yet. */
  isDraft: boolean;
  /** The plans that it takes parts from, kept or not. */
  sources: Set<string>;
}
interface Supplier {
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

/** In MW. */
interface PowerTotal {
  made: number;
  used: number;
}

/** All plans together, and the parts that travel between them. */
export class PlanNetwork {
  private listed: { key: unknown[]; factories: Factory[] } | null = null;
  private known: { key: unknown[]; flows: Flows; progress: Map<string, Progress>; power: PowerTotal } | null = null;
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
      at: isPlaced(plan) ? site : null,
      nodes: isPlaced(plan) ? nodes : [],
      products: goals.map((g) => g.id),
      isDraft: isDraft(plan),
      sources: sourcesOf(plan),
    };
  }
  /** As it was kept, which is all that counts as long as nobody looks at the draft. */
  private describeKept(id: string, title: string, plan: PlanContent): Factory {
    const { isDraft, sources } = this.describePlan(id, title, plan);
    return { ...this.describePlan(id, title, isDraft ? keptOf(plan) : plan), isDraft, sources };
  }
  private describeSaved(plan: SavedPlan): Factory {
    const known = this.read.get(plan) ?? this.describeKept(plan.id, plan.name, unpackPlan(plan));
    this.read.set(plan, known);
    return known;
  }

  /** The plan on screen as it is right now, saved or not. */
  current(): Factory {
    const s = this.state();
    return this.describePlan(s.planId, s.title, s);
  }

  /**
   * Every plan, with the one on screen as it is right now and all others as they were kept. A plan from a link is alone.
   */
  factories(): Factory[] {
    const s = this.state();
    const { planId, title, shared } = s;
    const isSeen = isViewing(s);
    const key = [s.plans, planId, title, shared, isSeen, ...(Object.values(contentOf(s)) as unknown[])];
    if (this.listed && key.every((k, i) => k === this.listed!.key[i])) return this.listed.factories;
    const isOpen = (id: string) => id === planId && !shared;
    const open = () => (isSeen ? this.current() : this.describeKept(planId, title, contentOf(s)));
    const factories = s.plans.map((p) => (isOpen(p.id) ? open() : this.describeSaved(p)));
    if (!shared && !factories.some((f) => f.id === planId)) factories.unshift(this.current());
    this.listed = { key, factories };
    return factories;
  }
  find(id: unknown) {
    return this.factories().find((f) => f.id === id);
  }

  /** Which plan uses each node, apart from this one. */
  nodeOwners(planId: string): NodeOwners {
    return Object.fromEntries(
      this.factories().flatMap(({ id, nodes }) => (id === planId ? [] : nodes.map((i) => [i, id]))),
    );
  }

  solve({ targets, plan }: Pick<Factory, 'targets' | 'plan'>): Solution {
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
    const { id, plan, targets, at } = factory;
    return { id, isPlaced: !!at, sources: plan.bring, ...plannedRates(this.solve(factory), targets) };
  }

  /** What follows from all plans together. It is asked for on every redraw. */
  private get totals() {
    const factories = this.factories();
    const key = [factories, this.state().owned];
    if (this.known && key.every((k, i) => k === this.known!.key[i])) return this.known;
    const progress = new Map<string, Progress>();
    const power: PowerTotal = { made: 0, used: 0 };
    factories.forEach((factory) => {
      const { id, plan, targets, at } = factory;
      const solution = this.solve(factory);
      const mining = miningOf(plan, solution);
      progress.set(id, progressOf(plan.built, stepsOf(solution, mining)));
      if (!at) return;
      power.made += targets.reduce((sum, t) => sum + (t.id === POWER ? t.rate : 0), 0);
      power.used += solution.power + mining.power;
    });
    this.known = { key, flows: new Flows(factories.map((f) => this.partyOf(f))), progress, power };
    return this.known;
  }

  /** Everything that goes in and out of the plans once they are built. */
  flows(): Flows {
    return this.totals.flows;
  }
  /** How many steps of a plan are built. */
  progress(id: string): Progress {
    return this.totals.progress.get(id)!;
  }

  /** What all factories on the map make and use once they are built. */
  power(): PowerTotal {
    return this.totals.power;
  }

  /** Which factories take a part from this plan, and how much. */
  takers(item: ItemId, fromId: string) {
    return this.flows()
      .takers(fromId, item)
      .flatMap(({ to, rate }) => {
        const factory = this.find(to);
        return factory ? [{ factory, rate }] : [];
      });
  }
  /** Where a part comes from, for the plan on screen or another one. Null if it isn't one of the plans. */
  supply(item: ItemId, taker = this.state().planId): Supply | null {
    if (this.state().shared) return null;
    const { sources, short } = this.flows().supply(taker, item);
    if (!sources.length) return null;
    const suppliers = sources.map((s): Supplier => {
      const factory = this.find(s.from) ?? null;
      return { id: s.from, factory, name: factory?.name ?? 'a deleted plan', rate: s.rate, short: s.short };
    });
    const [first, ...more] = suppliers;
    // Called after the part like most plans, its name would say nothing.
    const name = first.factory && first.name === itemName(item) ? 'another plan' : first.name;
    return { suppliers, name: name + (more.length ? ` and ${more.length} more` : ''), short };
  }

  /** What an alternate recipe would save if each plan used its best recipes: the open one, or from the settings all of them. */
  savings(recipe: Recipe): Savings {
    const { owned, page } = this.state();
    const total: Savings = { machines: 0, ore: 0, cost: 0, plans: 0 };
    (page ? this.factories() : [this.current()]).forEach(({ targets, plan }) => {
      const { speed } = plan;
      const imports = incomingOf(plan);
      const fuel = fuelOf(plan.rec);
      const totalsWith = (unlocked: Unlocked, objective: Objective) =>
        this.cache.get(
          [
            'savings',
            objective,
            targets,
            imports,
            speed,
            fuel[POWER]?.name,
            Object.keys(unlocked).filter((n) => unlocked[n]),
          ],
          () => {
            const { machines, ore } = solve(
              targets,
              findBestRecipes(targets, imports, unlocked, objective, speed, fuel),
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
