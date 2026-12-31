import { DEFAULT_RECIPE, hasKey, itemName } from '../core/catalog';
import { ceilHundredths, floorHundredths, formatAmount, MAX_RATE, parseAmount } from '../core/format';
import { solve } from '../core/solver';
import { NOTICEABLE } from '../game/flows';
import type { ItemId, Source } from '../types';
import { distance } from '../map/terrain';
import {
  emptyPlan,
  newId,
  packPlan,
  sourcesIn,
  suppliersIn,
  withMore,
  withSources,
  type Goal,
  type PlanContent,
  type SavedPlan,
  withPortion,
} from '../plan/content';
import type { Planner } from './Planner';
import type { Factory } from './PlanNetwork';
import type { SideEffect } from './state';

const textOf = (goals: Goal[], item: ItemId) => goals.find((g) => g.id === item)?.text ?? '';

/** What a source is set to while someone fills in amounts. */
type Portion = Source & { rate: number };

/** Getting parts for the plan on screen from other plans, and from factories that stand already. */
export class SupplyActions {
  constructor(private readonly planner: Planner) {}

  private get flows() {
    return this.planner.network.flows();
  }
  private get taker() {
    return this.planner.state.planId;
  }

  /** Where a part can come from. */
  candidates(item: ItemId): Factory[] {
    const { network, state } = this.planner;
    if (state.shared) return [];
    return network.factories().filter((f) => f.id !== this.taker && this.flows.output(f.id, item) > NOTICEABLE);
  }

  /** @param sources factories, `true` for somewhere else, or `false` to make it here */
  setSources(item: ItemId, sources: Source[] | boolean) {
    this.planner.change(withSources(this.planner.state, item, sources));
  }
  setSource(item: ItemId, from: string | boolean) {
    this.setSources(item, typeof from === 'string' ? [{ from }] : from);
  }

  /** What each source gives now, as far as it has it. The ones that give nothing are left out. */
  private portions(item: ItemId): Portion[] {
    return this.flows
      .supply(this.taker, item)
      .sources.map(({ from, rate, short }) => ({ from, rate: floorHundredths(rate - short) }))
      .filter((s) => s.rate > NOTICEABLE);
  }

  /**
   * Takes a part from one more factory, or no longer from this one. A new one fills up what is still missing. If nothing
   * is, it takes over a fair share from the one that gives the most.
   */
  toggleSource(item: ItemId, from: string, need: number) {
    const { sources, short } = this.flows.supply(this.taker, item);
    const now = sources.map((s) => this.sourceOf(item, s.from));
    if (now.some((s) => s.from === from)) {
      const left = now.filter((s) => s.from !== from);
      this.setSources(item, left);
      return;
    }
    const others = this.portions(item);
    if (short || !others.length) {
      this.setSources(item, [...others, { from }]);
      return;
    }
    const free = floorHundredths(this.flows.free(from, item, this.taker));
    if (free <= NOTICEABLE) {
      this.planner.say('That factory has nothing free, and the others already cover it.');
      return;
    }
    const most = others.reduce((a, b) => (b.rate > a.rate ? b : a));
    const share = Math.min(free, ceilHundredths(need / (others.length + 1)), most.rate);
    this.setSources(item, [...others.map((s) => (s === most ? { from: s.from } : s)), { from, rate: share }]);
  }
  private sourceOf(item: ItemId, from: string): Source {
    const rate = sourcesIn(this.planner.state, item).find((s) => s.from === from)?.rate;
    return rate ? { from, rate } : { from };
  }

  /** How much of a part comes in, when the rest is made here. All of it if nothing is typed. */
  typePortion(item: ItemId, text: string) {
    this.planner.setState({ typing: { field: `bring:${item}`, text } });
  }
  commitPortion(item: ItemId, need: number) {
    const { planner } = this;
    const { typing, partly } = planner.state;
    if (typing?.field !== `bring:${item}`) return;
    planner.setState({ typing: null });
    const text = typing.text.trim();
    const amount = Math.min(MAX_RATE, parseAmount(text));
    if (text && !(amount > 0)) return;
    const next = text && amount < need - NOTICEABLE ? amount : null;
    if (next === (partly[item] ?? null) || text === formatAmount(partly[item] ?? need)) return;
    planner.change(withPortion(planner.state, item, next));
  }

  typeRate(item: ItemId, from: string, text: string) {
    this.planner.setState({ typing: { field: `take:${item}:${from}`, text } });
  }
  /** Counts the amount that was typed. An empty field means whatever the others leave open. */
  commitRate(item: ItemId, from: string) {
    const { planner } = this;
    const { typing } = planner.state;
    if (typing?.field !== `take:${item}:${from}`) return;
    planner.setState({ typing: null });
    const { sources } = this.flows.supply(this.taker, item);
    const now = this.sourceOf(item, from);
    const shown = sources.find((s) => s.from === from)?.rate ?? 0;
    const text = typing.text.trim();
    // Typing what is shown already changes nothing.
    if (text === formatAmount(shown) || (!text && !now.rate)) return;
    const need = this.flows.party(this.taker)?.need[item] ?? 0;
    const typed = Math.min(MAX_RATE, parseAmount(text), need || MAX_RATE);
    if (typed === 0) {
      this.toggleSource(item, from, need);
      return;
    }
    if (text && !(typed > 0)) return;
    // What was typed last counts, so the others make room. Only one of them can give the rest.
    let left = need ? need - (text ? typed : 0) : Infinity;
    const next = sources.map((s): Source => {
      if (s.from === from) return text ? { from, rate: typed } : { from };
      const own = this.sourceOf(item, s.from);
      if (text && !own.rate) return own;
      const rate = floorHundredths(Math.min(own.rate ?? s.rate, left));
      left -= rate;
      return rate > NOTICEABLE ? { from: s.from, rate } : { from: '' };
    });
    this.setSources(
      item,
      next.filter((s) => s.from),
    );
  }

  /**
   * Switches between making a part here and bringing it in. Starts with as few factories as cover it, those nearby
   * first.
   */
  toggle(item: ItemId, need: number) {
    const { bring } = this.planner.state;
    this.setSources(item, bring[item] ? false : this.suggest(item, need));
  }
  private suggest(item: ItemId, need: number): Source[] | true {
    const { site } = this.planner.state;
    const known = this.candidates(item)
      .map((f) => ({ from: f.id, at: f.at, free: floorHundredths(this.flows.free(f.id, item, this.taker)) }))
      .filter((f) => f.free > NOTICEABLE)
      .sort((a, b) => b.free - a.free);
    let sum = 0;
    const count = known.findIndex((f) => (sum += f.free) >= need - NOTICEABLE) + 1;
    if (!count) return true;
    const away = ({ at }: Pick<Factory, 'at'>) => (site && at ? distance(site, at) : Infinity);
    const chosen = known.slice(0, count).sort((a, b) => (away(a) < away(b) ? -1 : 1));
    return chosen.map(({ from, free }, i) => (i < count - 1 ? { from, rate: free } : { from }));
  }

  /** Starts a plan that makes just what is missing, in the same way and already linked. What is on screen stays open. */
  startFactory(item: ItemId, amount: number) {
    const { planner } = this;
    if (planner.state.shared) return;
    planner.save();
    const data = planner.store.load();
    const names = planner.network.factories().map((f) => f.name);
    let name = itemName(item);
    for (let i = 2; names.includes(name); i++) name = `${itemName(item)} ${i}`;
    const { gear, speed, preset } = planner.state;
    const { nodes } = solve([{ id: item, rate: amount }], planner.state.rec);
    const rec = Object.fromEntries(Object.entries(planner.state.rec).filter(([id]) => nodes[id]));
    const content: PlanContent = {
      ...emptyPlan([{ id: item, text: String(ceilHundredths(amount)) }]),
      miner: gear.miner,
      speed,
      preset: preset === 'custom' && !Object.keys(rec).length ? 'standard' : preset,
      rec,
    };
    const plan: SavedPlan = { id: newId(), name, ...packPlan(content) };
    const sources = [...this.portions(item), { from: plan.id }];
    planner.write({ ...data, plans: [...data.plans, plan] });
    planner.change(withSources(planner.state, item, sources), {
      also: { kind: 'plan', planId: plan.id, plan, add: false },
    });
    planner.settle();
  }

  /** Whether another plan can be told to make more from here. What stands already can't. */
  canOrderFrom({ plan, targets }: Factory, item: ItemId) {
    return !!plan && hasKey(DEFAULT_RECIPE, item) && !targets.some((g) => g.id === item && g.rate >= MAX_RATE);
  }

  /** What a plan has left of a part. It would use that up before it makes more. */
  private spareOf(planId: string, item: ItemId) {
    const plan = this.planner.network.find(planId);
    return (plan && this.planner.network.solve(plan).nodes[item]?.spare) ?? 0;
  }
  /** Has another plan make more of a part, without leaving this one. */
  orderMore(planId: string, item: ItemId, amount: number) {
    const { planner } = this;
    planner.flush();
    const data = planner.store.load();
    const supplier = data.plans.find((p) => p.id === planId);
    if (!supplier) return;
    const goals = withMore(supplier.goals, item, amount + this.spareOf(planId, item));
    planner.write({ ...data, plans: data.plans.map((p) => (p === supplier ? { ...p, goals } : p)) });
    const also: SideEffect = {
      kind: 'goal',
      planId,
      item,
      from: textOf(supplier.goals, item),
      to: textOf(goals, item),
    };
    planner.change({}, { also });
    planner.settle();
  }

  /** Has this plan make more of a part that others take from it. */
  makeMore(item: ItemId, amount: number) {
    const { planner, taker } = this;
    planner.change({ goals: withMore(planner.state.goals, item, amount + this.spareOf(taker, item)) });
    planner.settle();
  }

  /**
   * Takes back what a change did to another plan, unless that plan was worked on since. Returns how to repeat it, or
   * undefined if there was nothing to take back.
   */
  revert(effect: SideEffect): SideEffect | undefined {
    const { store, state } = this.planner;
    const data = store.load();
    const plan = data.plans.find((p) => p.id === effect.planId);
    if (effect.kind === 'goal') {
      if (!plan || textOf(plan.goals, effect.item) !== effect.to || (!effect.from && plan.goals.length < 2))
        return undefined;
      const others = plan.goals.filter((g) => g.id !== effect.item);
      const before = { id: effect.item, text: effect.from };
      const goals = !effect.from
        ? others
        : others.length === plan.goals.length
          ? [...others, before]
          : plan.goals.map((g) => (g.id === effect.item ? before : g));
      this.planner.write({ ...data, plans: data.plans.map((p) => (p === plan ? { ...p, goals } : p)) });
      return { ...effect, from: effect.to, to: effect.from };
    }
    // Another plan may take parts from it by now.
    if (plan && data.plans.some((p) => p.id !== state.planId && suppliersIn(p).some((s) => s.from === effect.planId)))
      return undefined;
    const isUnchanged = effect.add ? !plan : !!plan && JSON.stringify(plan) === JSON.stringify(effect.plan);
    if (!isUnchanged) return undefined;
    const plans = effect.add ? [...data.plans, effect.plan] : data.plans.filter((p) => p !== plan);
    this.planner.write({ ...data, plans });
    return { ...effect, add: !effect.add };
  }
}
