import { itemName } from '../core/catalog';
import { ceilHundredths, floorHundredths, formatAmount, MAX_RATE, parseAmount } from '../core/format';
import { solve } from '../core/solver';
import { NOTICEABLE } from '../plan/flows';
import { mergeFields, mergePlan } from '../store/content';
import { isSame } from '../store/fields';
import type { ItemId, Source } from '../types';
import {
  emptyPlan,
  isStoredDraft,
  newId,
  packPlan,
  sourcesOf,
  unpackPlan,
  withSources,
  type PlanContent,
  type SavedPlan,
  withPortion,
} from '../plan/content';
import type { Planner } from './Planner';
import type { Factory } from './PlanNetwork';
import type { SideEffect } from './state';

/** What a source is set to while someone fills in amounts. */
type Portion = Source & { rate: number };

/** Getting parts for the plan on screen from other plans. */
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

  /** @param sources none for not decided, or null to make it here */
  setSources(item: ItemId, sources: Source[] | null) {
    this.planner.change(withSources(this.planner.state, item, sources));
  }

  /** What each source gives now, as far as the other factories leave it. The ones that give nothing are left out. */
  private portions(item: ItemId): Portion[] {
    const { flows, taker } = this;
    return flows
      .supply(taker, item)
      .sources.map(({ from, rate }) => ({ from, rate: floorHundredths(Math.min(rate, flows.free(from, item, taker))) }))
      .filter((s) => s.rate > NOTICEABLE);
  }
  /** What a new plan would have to make, next to what the sources give. */
  missing(item: ItemId, need: number) {
    return need - this.portions(item).reduce((sum, s) => sum + s.rate, 0);
  }

  /**
   * Takes a part from one more factory, or no longer from this one. A new one fills up what is still missing. If nothing
   * is, it takes over a fair share from the one that gives the most, or nothing yet if it has nothing free.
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
    const free = floorHundredths(this.flows.free(from, item, this.taker));
    if (short || !others.length || free <= NOTICEABLE) {
      this.setSources(item, [...others, { from }]);
      return;
    }
    const most = others.reduce((a, b) => (b.rate > a.rate ? b : a));
    const share = Math.min(free, ceilHundredths(need / (others.length + 1)), most.rate);
    this.setSources(item, [...others.map((s) => (s === most ? { from: s.from } : s)), { from, rate: share }]);
  }
  private sourceOf(item: ItemId, from: string): Source {
    const rate = this.planner.state.bring[item]?.find((s) => s.from === from)?.rate;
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
    // What was typed last counts, so the others make room. One that has none left stays, and gives the rest.
    let left = need ? need - (text ? typed : 0) : Infinity;
    const next = sources.map((s): Source => {
      if (s.from === from) return text ? { from, rate: typed } : { from };
      const own = this.sourceOf(item, s.from);
      if (text && !own.rate) return own;
      const rate = floorHundredths(Math.min(own.rate ?? s.rate, left));
      left -= rate;
      return rate > NOTICEABLE ? { from: s.from, rate } : { from: s.from };
    });
    this.setSources(item, next);
  }

  /** Switches between making a part here and importing it. Where it comes from is left open. */
  toggle(item: ItemId) {
    this.setSources(item, this.planner.state.bring[item] ? null : []);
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
      also: { before: [], after: [plan] },
    });
    planner.settle();
  }

  /** The plans that a change started, as long as nobody has worked on them or takes parts from them. */
  private removable({ before, after }: SideEffect, plans: SavedPlan[]) {
    const isOther = ({ id }: SavedPlan) =>
      id !== this.planner.state.planId && ![...before, ...after].some((p) => p.id === id);
    const isSpare = (plan: SavedPlan) =>
      isSame(findIn(plans, plan.id), plan) && !plans.some((p) => isOther(p) && sourcesOf(p).has(plan.id));
    return after.filter((p) => !findIn(before, p.id) && isSpare(p));
  }
  /** Whether the plan that would become part of this one again was changed or deleted since. */
  isOutdated(effect: SideEffect) {
    const { merged } = effect;
    if (!merged || !findIn(effect.after, merged.id)) return false;
    return !findIn(this.removable(effect, this.planner.store.load().plans), merged.id);
  }
  /**
   * Takes back what a change did to other plans, and keeps what was done to them since. A new one that was worked on
   * stays. Returns how to repeat it, or undefined if there was nothing to take back.
   */
  revert(effect: SideEffect): SideEffect | undefined {
    const { store } = this.planner;
    const { before, after, merged } = effect;
    const data = store.load();
    const gone = this.removable(effect, data.plans);
    const back = before.filter((p) => !findIn(after, p.id) && !findIn(data.plans, p.id));
    const changed = after.flatMap((is) => {
      const [was, now] = [findIn(before, is.id), findIn(data.plans, is.id)];
      return was && now ? [{ is, was, now: takeBack(is, was, now) }] : [];
    });
    if (!gone.length && !back.length && !changed.length) return undefined;
    const plans = data.plans
      .filter((p) => !findIn(gone, p.id))
      .map((p) => changed.find((c) => c.is.id === p.id)?.now ?? p);
    this.planner.write({ ...data, plans: plans.toSpliced(merged?.index ?? plans.length, 0, ...back) });
    return {
      before: [...changed.map((c) => c.is), ...gone],
      after: [...changed.map((c) => c.was), ...back],
      ...(merged && { merged }),
    };
  }
}

const findIn = (plans: SavedPlan[], id: string) => plans.find((p) => p.id === id);
/** What was done to a plan since stays, and nothing of it turns into a draft. */
function takeBack(is: SavedPlan, was: SavedPlan, now: SavedPlan): SavedPlan {
  if (isSame(is, now)) return was;
  const plan = mergePlan(is, was, now);
  if (!now.kept) return plan;
  if (!isStoredDraft(now)) return { ...plan, ...packPlan({ ...unpackPlan(plan), kept: null }) };
  return is.kept && was.kept ? { ...plan, kept: mergeFields(is.kept, was.kept, now.kept) } : plan;
}
