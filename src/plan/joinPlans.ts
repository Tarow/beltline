import { isRaw, POWER } from '../core/catalog';
import { ceilHundredths, floorHundredths, MAX_SUPPLY, toRate } from '../core/format';
import type { ItemId, Rates, RecipeChoice, Solution, Source } from '../types';
import {
  designOf,
  isDraft,
  isPlaced,
  keptOf,
  type BuiltStep,
  type Goal,
  type PlanContent,
  type SavedPlan,
  type StoredPlan,
} from './content';
import { NOTICEABLE } from './flows';
import { nodeUseOf } from './nodeUse';
import { fuelOf, isMix, paceWith, swappedIn } from './recipesFor';

interface Party {
  id: string;
  plan: PlanContent;
}
/** What the plans come to, before they are joined. */
export interface JoinFacts {
  solve: (plan: PlanContent) => Solution;
  recipesOf: (plan: PlanContent) => RecipeChoice;
  /** How much of a part one plan takes from another, and how much of that there isn't. */
  flowOf: (item: ItemId, from: string, to: string) => { rate: number; short: number };
  /** Whether no other factory uses a node. */
  isFree: (node: number) => boolean;
}
interface Side extends Party {
  solution: Solution;
  recipes: RecipeChoice;
}

const isAutomatic = ({ preset }: PlanContent) => preset === 'machines' || preset === 'ore';
/** Whether it makes a part, and not only imports it. */
const makes = ({ solution }: Side, id: ItemId) => !!solution.nodes[id]?.made;
const sidesOf = (parties: [Party, Party], { solve, recipesOf }: JoinFacts) =>
  parties.map((p): Side => ({ ...p, solution: solve(p.plan), recipes: recipesOf(p.plan) })) as [Side, Side];

/**
 * Makes one plan of two. What one gave to the other is made and used inside from then on. Name, place and settings stay
 * those of the first one, and so does the recipe of a part that both make. Changes that aren't kept yet stay a draft.
 */
export function joinPlans(into: Party, other: Party, facts: JoinFacts): PlanContent {
  const [a, b] = [into.plan, other.plan];
  const joined = joinVersion([into, other], facts);
  if (!isPlaced(joined)) return joined;
  const kept =
    isDraft(a) || isDraft(b)
      ? joinVersion(
          [
            { ...into, plan: keptOf(a) },
            { ...other, plan: keptOf(b) },
          ],
          facts,
        )
      : joined;
  return { ...joined, kept: designOf(kept) };
}

/** What one side takes of a part from the other one, and from elsewhere. Null if it imports none. */
function importOf(side: Side, other: Side, id: ItemId, { flowOf }: JoinFacts) {
  const all = side.plan.bring[id];
  const node = side.solution.nodes[id];
  if (!all || !node) return null;
  const isLinked = all.some((s) => s.from === other.id);
  const sources = all.filter((s) => s.from !== other.id);
  const inside = !isLinked
    ? 0
    : sources.length
      ? Math.min(node.brought, flowOf(id, other.id, side.id).rate)
      : node.brought;
  return {
    isLinked,
    inside,
    outside: isLinked && !sources.length ? 0 : node.brought - inside,
    sources,
    isWhole: !isLinked && side.plan.partly[id] === undefined,
  };
}

function joinVersion(parties: [Party, Party], facts: JoinFacts): PlanContent {
  const [a, b] = sidesOf(parties, facts);
  const goals = joinGoals(a, b, facts);
  const choice = joinRecipes(a, b);
  const joined: PlanContent = {
    ...a.plan,
    ...joinPlaces(a, b, facts),
    ...joinImports(a, b, goals, facts),
    ...choice,
    goals,
    built: joinBuilt(a.plan.built, b.plan.built),
    kept: null,
  };
  const recipes = facts.recipesOf(joined);
  const paceOfB = Object.fromEntries(Object.entries(b.plan.pace).filter(([id]) => makes(b, id) && !makes(a, id)));
  joined.pace = { ...paceWith(recipes, b.recipes, paceOfB), ...paceWith(recipes, a.recipes, a.plan.pace) };
  joined.have = joinLimits(a, b, joined);
  // With another recipe, some of what went into the old one isn't used any more.
  const { nodes } = facts.solve(joined);
  Object.keys(joined.bring).forEach((id) => {
    if (nodes[id] || a.plan.bring[id]) return;
    delete joined.bring[id];
    delete joined.partly[id];
  });
  return joined;
}

/** What both make for others. What one made for the other isn't a product any more. */
function joinGoals(a: Side, b: Side, facts: JoinFacts): Goal[] {
  const left = (side: Side, other: Side): Goal[] =>
    side.plan.goals.flatMap((goal) => {
      const rate = toRate(goal.text);
      const taken = importOf(other, side, goal.id, facts)?.inside;
      // Where it was short, the others still get their share.
      const given = taken ? Math.min(rate, taken - facts.flowOf(goal.id, side.id, other.id).short) : 0;
      if (given <= NOTICEABLE) return [goal];
      const rest = ceilHundredths(rate - given);
      return rest > NOTICEABLE ? [{ ...goal, text: String(rest) }] : [];
    });
  const more = left(b, a);
  const both = left(a, b).map((goal) => {
    const same = more.find((g) => g.id === goal.id);
    return same ? { ...goal, text: String(ceilHundredths(toRate(goal.text) + toRate(same.text))) } : goal;
  });
  return [...both, ...more.filter((g) => !both.some((o) => o.id === g.id))];
}

function joinImports(a: Side, b: Side, goals: Goal[], facts: JoinFacts): Pick<PlanContent, 'bring' | 'partly'> {
  const bring: PlanContent['bring'] = {};
  const partly: Rates = {};
  const ids = new Set([...Object.keys(a.plan.bring), ...Object.keys(b.plan.bring)]);
  ids.forEach((id) => {
    // A product can't be imported as well.
    if (goals.some((g) => g.id === id)) return;
    const [inA, inB] = [importOf(a, b, id, facts), importOf(b, a, id, facts)];
    const copy = ({ plan }: Side) => {
      bring[id] = plan.bring[id];
      if (plan.partly[id] !== undefined) partly[id] = plan.partly[id];
    };
    if (!inA && !inB) {
      // What it doesn't need right now, it may need again.
      if (!b.solution.nodes[id] && a.plan.bring[id]?.every((s) => s.from !== b.id)) copy(a);
      return;
    }
    if (inA && !inA.isLinked && !b.solution.nodes[id]) return copy(a);
    if (inB && !inB.isLinked && !a.solution.nodes[id]) return copy(b);
    const outside = (inA?.outside ?? 0) + (inB?.outside ?? 0);
    if (outside <= NOTICEABLE) return;
    const sourcesOf = (side: Side, part: typeof inA) =>
      (part?.sources ?? []).map((s) => ({
        from: s.from,
        rate: facts.flowOf(id, s.from, side.id).rate,
        isOpen: s.rate === undefined,
      }));
    bring[id] = joinSources([...sourcesOf(a, inA), ...sourcesOf(b, inB)]);
    const isWhole = [a, b].every((side, i) => !side.solution.nodes[id] || [inA, inB][i]?.isWhole);
    if (!isWhole) partly[id] = outside;
  });
  return { bring, partly };
}

/** Each goes on giving as much as before. One of them stays open, and gives whatever changes later. */
function joinSources(parts: { from: string; rate: number; isOpen: boolean }[]): Source[] {
  const byId = new Map<string, { rate: number; isOpen: boolean }>();
  parts.forEach(({ from, rate, isOpen }) => {
    const known = byId.get(from);
    byId.set(from, { rate: (known?.rate ?? 0) + rate, isOpen: isOpen || !!known?.isOpen });
  });
  const all = [...byId].map(([from, s]) => ({ from, ...s, rate: floorHundredths(s.rate) }));
  const used = all.filter((s) => s.rate > NOTICEABLE);
  const list = used.length ? used : all.slice(0, 1);
  const open = list.length === 1 ? list[0] : list.find((s) => s.isOpen);
  return list.map((s) => (s === open ? { from: s.from } : { from: s.from, rate: s.rate }));
}

function joinRecipes(a: Side, b: Side): Pick<PlanContent, 'preset' | 'rec'> {
  const { preset } = a.plan;
  // An automatic choice goes on choosing.
  if (isAutomatic(a.plan)) return { preset, rec: { ...fuelOf(b.recipes), ...a.plan.rec } };
  const rec = preset === 'custom' ? { ...a.plan.rec } : fuelOf(a.plan.rec);
  const added = swappedIn(b.recipes);
  Object.keys(b.solution.nodes).forEach((id) => {
    if (!makes(b, id) || makes(a, id)) return;
    delete rec[id];
    if (added[id]) rec[id] = added[id];
  });
  return { preset: preset === 'standard' && isMix(rec) ? 'custom' : preset, rec };
}

function joinPlaces(a: Side, b: Side, { isFree }: JoinFacts) {
  const host = isPlaced(a.plan) ? a : isPlaced(b.plan) ? b : a.plan.site ? a : b;
  const { site, isTrial, autoNodes } = host.plan;
  // What a quick plan only tries out can belong to a factory by now.
  const nodesOf = ({ plan }: Side) => plan.nodes.filter((i) => isPlaced(plan) || isTrial || isFree(i));
  const miners = nodeUseOf(a.plan, a.solution).needs.length ? a.plan : b.plan;
  return {
    site,
    isTrial,
    autoNodes,
    nodes: [...new Set([...nodesOf(a), ...nodesOf(b)])].sort((x, y) => x - y),
    miner: miners.miner,
    minerSpeed: miners.minerSpeed,
  };
}

/** Of a raw material that only one of them had a limit for, the other one goes on taking what it took. */
function joinLimits(a: Side, b: Side, { bring }: PlanContent): Rates {
  const shareOf = ({ plan, solution }: Side, id: ItemId) => {
    const node = solution.nodes[id];
    return plan.have[id] ?? (node ? Math.max(node.made ? 0 : node.rate, node.brought) : 0);
  };
  const ids = [...new Set([...Object.keys(a.plan.have), ...Object.keys(b.plan.have)])];
  return Object.fromEntries(
    ids
      .filter((id) => isRaw(id) || bring[id])
      .map((id) => [id, Math.min(MAX_SUPPLY, ceilHundredths(shareOf(a, id) + shareOf(b, id)))]),
  );
}

function joinBuilt(a: PlanContent['built'], b: PlanContent['built']): PlanContent['built'] {
  const built = { ...a };
  Object.entries(b).forEach(([id, step]) => {
    const own: BuiltStep | undefined = a[id];
    if (!own) built[id] = step;
    else if (own.recipe === step.recipe) {
      const machines = own.machines.map((m) => ({ ...m }));
      step.machines.forEach((more) => {
        const same = machines.find((m) => m.machine === more.machine && m.shards === more.shards);
        if (same) same.count += more.count;
        else machines.push(more);
      });
      built[id] = { ...own, machines };
    }
  });
  return built;
}

/** The same plan with everything that came from one plan coming from another, in what is kept as well as in its draft. */
export function relink(plan: SavedPlan, from: string, to: string): SavedPlan {
  const swap = <T extends Pick<StoredPlan, 'bring'>>(part: T): T => {
    const linked = Object.entries(part.bring).filter(([, sources]) => sources.some((s) => s.from === from));
    if (!linked.length) return part;
    const bring = { ...part.bring };
    linked.forEach(([id, sources]) => {
      const moved = sources.find((s) => s.from === from)!;
      const own = sources.find((s) => s.from === to);
      const rate = own ? (own.rate && moved.rate ? own.rate + moved.rate : undefined) : moved.rate;
      const list = sources.filter((s) => s !== own).map((s) => (s === moved ? { from: to, ...(rate && { rate }) } : s));
      bring[id] = list.length === 1 ? [{ from: to }] : list;
    });
    return { ...part, bring };
  };
  const now = swap(plan);
  const kept = plan.kept && swap(plan.kept);
  return now === plan && kept === plan.kept ? plan : { ...now, kept };
}

/** Parts that are made in another way than in one of the plans before, with both recipes. */
export function changedRecipes(before: Solution[], after: Solution) {
  const changed = new Map<ItemId, { now: string; was: string }>();
  before.forEach(({ nodes }) =>
    Object.values(nodes).forEach(({ id, made }) => {
      const now = after.nodes[id]?.made;
      if (id !== POWER && made && now && now.recipe !== made.recipe)
        changed.set(id, { now: now.recipe.name, was: made.recipe.name });
    }),
  );
  return changed;
}
/** Parts that came from other plans before, and can't any more because they are products now. */
export const noLongerImported = (before: PlanContent[], after: PlanContent, ids: [string, string]) =>
  [...new Set(before.flatMap((p) => Object.keys(p.bring)))].filter(
    (id) => after.goals.some((g) => g.id === id) && before.some((p) => p.bring[id]?.some((s) => !ids.includes(s.from))),
  );
