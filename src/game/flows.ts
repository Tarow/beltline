import { TINY } from '../core/solver';
import type { ItemId, Rates, Solution, Source, Target } from '../types';
import { addRates } from './running';

/** Smaller shortages than this would show as zero. */
export const NOTICEABLE = 0.005;

/** What parts go in and out of a plan or a factory of the game a minute. */
export interface Party {
  id: string;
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

/** What the machines that stand can't make themselves. */
export const missingFrom = (make: Rates, use: Rates): Rates =>
  Object.fromEntries(
    Object.entries(use)
      .map(([id, rate]): [ItemId, number] => [id, rate - (make[id] ?? 0)])
      .filter(([, rate]) => rate > NOTICEABLE),
  );

/** All parts that travel between factories and plans, and what that leaves of each. */
export class Flows {
  private readonly parties = new Map<string, Party>();
  private readonly byGiver = new Map<string, Flow[]>();
  /** What is taken of a part in amounts that someone set, by `item:giver`. */
  private readonly promised = new Map<string, number>();

  constructor(parties: Party[]) {
    parties.forEach((p) => this.parties.set(p.id, p));
    parties.forEach((p) =>
      Object.keys(p.sources).forEach((item) =>
        this.fixedRates(p, item).rates.forEach((rate, i) => {
          const { from } = p.sources[item][i];
          const key = `${item}:${from}`;
          if (rate) this.promised.set(key, (this.promised.get(key) ?? 0) + rate);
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
  /** Who takes a part from it, and how much. */
  takers(id: string, item: ItemId): Flow[] {
    return (this.byGiver.get(`${item}:${id}`) ?? []).filter((f) => f.rate > TINY);
  }
  /** What the others take of a part, without counting `except`. */
  taken(id: string, item: ItemId, except?: string) {
    return this.takers(id, item)
      .filter((f) => f.to !== except)
      .reduce((sum, f) => sum + f.rate, 0);
  }
  /** What is left for `except`, or for anyone else. */
  free(id: string, item: ItemId, except?: string) {
    return Math.max(0, this.output(id, item) - this.taken(id, item, except));
  }
  /** How much more of a part the others take than there is. Negative if some is left. */
  shortage(id: string, item: ItemId) {
    return this.taken(id, item) - this.output(id, item);
  }
  /** Parts that others take from it. */
  requested(id: string): ItemId[] {
    return [...this.byGiver.values()]
      .filter(([f]) => f.from === id && this.takers(id, f.item).length)
      .map(([f]) => f.item);
  }
  /** Where a part comes from for one party, with what each source falls short of, and what no source covers. */
  supply(to: string, item: ItemId): { sources: (Flow & { short: number })[]; short: number } {
    const party = this.parties.get(to);
    const sources = (party ? this.shares(party, item) : []).map((flow) => {
      const short = flow.rate - this.free(flow.from, item, to);
      return { ...flow, short: short > NOTICEABLE ? short : 0 };
    });
    const taken = sources.reduce((sum, s) => sum + s.rate, 0);
    const lacks = sources.reduce((sum, s) => sum + s.short, 0);
    const short = Math.max(0, (party?.need[item] ?? 0) - taken) + lacks;
    return { sources, short: short > NOTICEABLE ? short : 0 };
  }
}
