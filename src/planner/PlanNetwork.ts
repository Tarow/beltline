import { itemName } from '../core/catalog';
import { findBestRecipes } from '../core/optimizer';
import { solve, TINY } from '../core/solver';
import { claimsOf } from '../game/claims';
import { Flows, missingFrom, plannedRates, type Party } from '../game/flows';
import { nodesInUse, productsOf, runningRates } from '../game/running';
import type { GameFactory, Running } from '../game/types';
import { freeAt, minerAt, nodeNeeds, pickNodes, type NodeClaims } from '../map/siting';
import { NODES } from '../data/world';
import {
  automaticName,
  contentOf,
  minedNodes,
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
    const { planId, title, shared } = s;
    const key = [s.plans, s.game, planId, title, shared, ...(Object.values(contentOf(s)) as unknown[])];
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

  /**
   * What all others take from the nodes, for the plan with this id. Each uses up the nodes it has for itself before the
   * ones it shares, and those of this plan last, because it was only given what was left of them.
   */
  claims(id = this.state().planId): NodeClaims {
    const factories = this.factories();
    const { owned, gear, plans } = this.state();
    const others = factories.filter((f) => f.id !== id);
    const me = factories.find((f) => f.id === id);
    const mine = (me && this.builtAs(me)?.id) ?? null;
    // As they are stored, because the ones on screen are chosen from what comes out here.
    const stored = plans.find((p) => p.id === id);
    // A miner that stands keeps its node, even if the plan does without it for now.
    const nodesHere = stored?.site ? [...stored.nodes, ...minedNodes(stored)] : [];
    const key = [owned, mine, gear.overlap, String(nodesHere), ...others];
    if (this.claimed?.key.length === key.length && key.every((k, i) => k === this.claimed!.key[i]))
      return this.claimed.claims;
    const claims = claimsOf(
      others.flatMap(({ id: other, name, running }) => (running && other !== mine ? [{ name, running }] : [])),
    );
    const inGame = { ...claims };
    others.forEach((f) => {
      if (!f.plan?.site || gear.overlap) return;
      const { plan, name, nodes } = f;
      const built = this.builtAs(f)?.nodes ?? [];
      const order = (i: number) => {
        if (built.includes(i)) return 0;
        if (nodesHere.includes(i)) return 3;
        return others.some((o) => o !== f && o.plan?.site && o.nodes.includes(i)) ? 2 : 1;
      };
      nodeNeeds(this.solve(f), incomingOf(plan)).forEach(({ id: item, rate }) => {
        const own = nodes.filter((i) => NODES[i].item === item).sort((x, y) => order(x) - order(y));
        const freeOn = (i: number, taken: NodeClaims) => freeAt(NODES[i], taken, plan.miner, plan.minerSpeed);
        let left = rate;
        const take = (free: number) => {
          const taken = Math.min(free, left);
          left -= taken;
          return taken;
        };
        own.forEach((i) => {
          const claim = claims[i] ?? { names: [], used: 0, miner: plan.miner, most: 0, isMined: false };
          if (built.includes(i)) {
            // The factory in the game is named already, but may still give less than it was planned for.
            const more = take(freeOn(i, {})) - (inGame[i]?.used ?? 0);
            if (inGame[i]) claims[i] = { ...claim, used: claim.used + Math.max(0, more) };
          } else if (freeOn(i, inGame)) {
            const most = Math.max(claim.most, freeOn(i, {}));
            const used = claim.used + take(freeOn(i, claims));
            claims[i] = {
              ...claim,
              names: [...claim.names, name],
              used,
              miner: minerAt(NODES[i], claims, plan.miner),
              most,
            };
          }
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
    const picked = pickNodes(needs, plan.site!, this.claims(id), plan.miner, plan.minerSpeed, minedNodes(plan)).nodes;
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
      if (plan) suppliersIn(plan).forEach(({ item, from, rate }) => (sources[item] ??= []).push({ from, rate }));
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
    // Called after the part like most plans, its name would say nothing.
    const name = first.factory?.plan && first.name === itemName(item) ? 'another plan' : first.name;
    return { suppliers, name: name + (more.length ? ` and ${more.length} more` : ''), short };
  }

  /** What an alternate recipe would save if each plan used its best recipes: the open one, or from the settings all of them. */
  savings(recipe: Recipe): Savings {
    const { owned, page } = this.state();
    const total: Savings = { machines: 0, ore: 0, cost: 0, plans: 0 };
    (page ? this.factories() : [this.current()]).forEach(({ targets, plan }) => {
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
