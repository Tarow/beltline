import { TINY } from '../core/solver';
import type { ItemId, Rates, Solution, Source, Target } from '../types';
import { addRates } from '../core/rates';

/** Smaller shortages than this would show as zero. */
export const NOTICEABLE = 0.005;

/** What parts go in and out of a plan a minute. */
export interface Party {
  id: string;
  /** Whether it is on the map. What the others take reserves nothing. */
  isPlaced: boolean;
  make: Rates;
  /** What its own machines use of that. */
  use: Rates;
  /** What has to come from outside. */
  need: Rates;
  sources: Record<ItemId, Source[]>;
}
/** One part on its way from one party to another. */
export interface Flow {
  item: ItemId;
  from: string;
  to: string;
  rate: number;
}

/** What a plan makes and uses once it is built. */
export function plannedRates({ nodes }: Solution, targets: Target[]) {
  const make: Rates = {};
  const use: Rates = {};
  const need: Rates = {};
  const goals: Rates = {};
  targets.forEach(({ id, rate }) => addRates(goals, { [id]: rate }));
  Object.values(nodes).forEach(({ id, want, spare, brought }) => {
    const own = want - (goals[id] ?? 0);
    if (own > TINY) use[id] = own;
    if (brought > TINY) need[id] = brought;
    const made = want + spare - brought;
    if (made > TINY) make[id] = made;
  });
  return { make, use, need };
}

/** All parts that travel between plans, and what the factories among them leave of each. */
export class Flows {
  private readonly parties = new Map<string, Party>();
  private readonly byGiver = new Map<string, Flow[]>();
  /** What factories take of a part in amounts that someone set, by `item:giver`. */
  private readonly promised = new Map<string, number>();

  constructor(parties: Party[]) {
    parties.forEach((p) => this.parties.set(p.id, p));
    parties.forEach((p) =>
      Object.keys(p.sources).forEach((item) =>
        this.fixedRates(p, item).rates.forEach((rate, i) => {
          const { from } = p.sources[item][i];
          const key = `${item}:${from}`;
          if (rate && p.isPlaced) this.promised.set(key, (this.promised.get(key) ?? 0) + rate);
        }),
      ),
    );
    parties.forEach((p) =>
      Object.keys(p.sources).forEach((item) => this.shares(p, item).forEach((flow) => this.addFlow(flow))),
    );
  }

  private addFlow(flow: Flow) {
    const key = `${flow.item}:${flow.from}`;
    const list = this.byGiver.get(key);
    if (list) list.push(flow);
    else this.byGiver.set(key, [flow]);
  }

  /** The amounts that are set for its sources, and what they leave open. Nobody takes more than they need. */
  private fixedRates({ need, sources }: Party, item: ItemId) {
    let left = need[item] ?? 0;
    const rates = (sources[item] ?? []).map(({ rate }) => {
      if (rate === undefined) return undefined;
      const taken = Math.min(rate, left);
      left -= taken;
      return taken;
    });
    return { rates, left };
  }

  /** How much a party takes from each source. */
  private shares(party: Party, item: ItemId): Flow[] {
    const { id: to, sources } = party;
    const list = sources[item] ?? [];
    const { rates: fixed, left } = this.fixedRates(party, item);
    // The rest is split by what the set amounts leave at each of the others, or by all they have if that is nothing.
    const open = (from: string) => Math.max(0, this.output(from, item) - (this.promised.get(`${item}:${from}`) ?? 0));
    const weigh = (amount: (from: string) => number) =>
      list.map((s, i) => (fixed[i] === undefined ? amount(s.from) : 0));
    const byOpen = weigh(open);
    const weights = byOpen.some((w) => w > NOTICEABLE) ? byOpen : weigh((from) => this.output(from, item));
    const total = weights.reduce((a, b) => a + b, 0);
    const count = fixed.filter((rate) => rate === undefined).length;
    return list.map(({ from }, i) => ({
      item,
      from,
      to,
      rate: fixed[i] ?? left * (total ? weights[i] / total : 1 / count),
    }));
  }

  all(): Flow[] {
    return [...this.byGiver.values()].flat();
  }
  party(id: string) {
    return this.parties.get(id);
  }
  /** How much of a part it has to give away. */
  output(id: string, item: ItemId) {
    const party = this.parties.get(id);
    return Math.max(0, (party?.make[item] ?? 0) - (party?.use[item] ?? 0));
  }
  /** Which factories take a part from it, and how much. */
  takers(id: string, item: ItemId): Flow[] {
    return (this.byGiver.get(`${item}:${id}`) ?? []).filter((f) => f.rate > TINY && this.party(f.to)!.isPlaced);
  }
  /** What the factories take of a part, without counting `except`. */
  taken(id: string, item: ItemId, except?: string) {
    return this.takers(id, item)
      .filter((f) => f.to !== except)
      .reduce((sum, f) => sum + f.rate, 0);
  }
  /** What is left for `except`, or for anyone else. */
  free(id: string, item: ItemId, except?: string) {
    return Math.max(0, this.output(id, item) - this.taken(id, item, except));
  }
  /** How much more of a part the factories take than there is. Negative if some is left. */
  shortage(id: string, item: ItemId) {
    return this.taken(id, item) - this.output(id, item);
  }
  /** Parts that factories take from it. */
  requested(id: string): ItemId[] {
    return [...this.byGiver.values()]
      .filter(([f]) => f.from === id && this.takers(id, f.item).length)
      .map(([f]) => f.item);
  }
  /** What a flow misses. Factories that take too much together all miss the same share of it. */
  private shortfall({ item, from, to, rate }: Flow, isPlaced: boolean) {
    if (!isPlaced) return rate - this.free(from, item, to);
    const taken = this.taken(from, item);
    return taken > TINY ? (rate * this.shortage(from, item)) / taken : 0;
  }
  /** Where a part comes from for one party, with what each source falls short of, and what no source covers. */
  supply(to: string, item: ItemId): { sources: (Flow & { short: number })[]; short: number } {
    const party = this.parties.get(to);
    const sources = (party ? this.shares(party, item) : []).map((flow) => {
      const short = this.shortfall(flow, !!party?.isPlaced);
      return { ...flow, short: short > NOTICEABLE ? short : 0 };
    });
    const taken = sources.reduce((sum, s) => sum + s.rate, 0);
    const lacks = sources.reduce((sum, s) => sum + s.short, 0);
    const short = Math.max(0, (party?.need[item] ?? 0) - taken) + lacks;
    return { sources, short: short > NOTICEABLE ? short : 0 };
  }
}
