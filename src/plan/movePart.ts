import { ceilHundredths, MAX_RATE, toRate } from '../core/format';
import { DEFAULT_RECIPE, POWER } from '../core/catalog';
import { TINY } from '../core/solver';
import { NODES } from '../data/world';
import { covers, nodeNeeds, nodeOutput } from '../map/siting';
import { distance } from '../map/terrain';
import type { ItemId, Point, Rates, RecipeChoice, Solution, Source, Target } from '../types';
import {
  emptyPlan,
  incomingOf,
  isPlaced,
  isProduct,
  packPlan,
  toTargets,
  unpackPlan,
  type BuiltStep,
  type Goal,
  type PlanContent,
  type SavedPlan,
  type StoredPlan,
} from './content';
import { NOTICEABLE } from './flows';
import { miningOf } from './nodeUse';
import { stepsOf } from './progress';
import { fuelOf, isMix, swappedIn } from './recipesFor';

export interface Move {
  item: ItemId;
  /** The plan that makes it now. */
  from: string;
  /** The plan that makes it from now on, or what to start a new one with. */
  to: string | { id: string; name: string; site: Point | null };
}
/** What the plans come to, before the move. */
export interface MoveFacts {
  plans: SavedPlan[];
  solve: (plan: PlanContent, targets: Target[]) => Solution;
  recipesOf: (plan: PlanContent) => RecipeChoice;
  /** How much of a part one plan gives to another. */
  rateOf: (item: ItemId, from: string, to: string) => number;
}

const isAutomatic = ({ preset }: PlanContent) => preset === 'machines' || preset === 'ore';
const withGoal = (goals: Goal[], id: ItemId, more: number): Goal[] => {
  const now = goals.find((g) => g.id === id);
  const rate = ceilHundredths((now ? toRate(now.text) : 0) + more);
  if (rate <= NOTICEABLE) return goals.filter((g) => g !== now);
  const goal = { id, text: String(rate) };
  return now ? goals.map((g) => (g === now ? goal : g)) : [...goals, goal];
};
const store = (plan: Pick<SavedPlan, 'id' | 'name'>, content: PlanContent): SavedPlan => ({
  id: plan.id,
  name: plan.name,
  // It counts right away, so there is no draft.
  ...packPlan({ ...content, kept: null }),
});

/**
 * Lets another plan make a part, and links the two. It makes its own ingredients, in the same way. Returns every plan
 * that is different after it, the one that gives the part away first.
 */
export function movePart({ item, from, to }: Move, { plans, solve, recipesOf, rateOf }: MoveFacts): SavedPlan[] {
  const giver = plans.find((p) => p.id === from)!;
  const old = unpackPlan(giver);
  const solutionOf = (plan: PlanContent) => solve(plan, toTargets(plan.goals));
  const solution = solutionOf(old);
  const isNew = typeof to !== 'string';
  const toId = isNew ? to.id : to;
  const taker = plans.find((p) => p.id === toId);

  const node = solution.nodes[item];
  const sold = old.goals.filter((g) => g.id === item).reduce((sum, g) => sum + toRate(g.text), 0);
  // By-products of other steps stay, and are used up there first.
  const needed = Math.max(0, node.want - sold - node.from.reduce((sum, { q }) => sum + q, 0));
  const taken = isNew ? 0 : Math.min(sold, rateOf(item, from, toId));
  const amount = sold - taken + needed;
  /** Everything that making it takes, the way it is made now. */
  const recipes = recipesOf(old);
  const shares: Rates = {};
  const chainWith = () =>
    solve(
      {
        ...old,
        preset: 'custom',
        rec: recipes,
        bring: Object.fromEntries(
          Object.entries(old.bring).filter(([id]) => old.partly[id] === undefined || shares[id] !== undefined),
        ),
        partly: shares,
      },
      [{ id: item, rate: sold + needed }],
    );
  let chain = chainWith();
  // What is imported in part is shared out by who uses it. Less of one part takes less of its ingredients, so those come after it.
  solution.order.toReversed().forEach((id) => {
    if (id === item || old.partly[id] === undefined || !chain.nodes[id]) return;
    shares[id] = Math.min(1, chain.nodes[id].want / solution.nodes[id].want) * old.partly[id];
    chain = chainWith();
  });

  const left: PlanContent = {
    ...old,
    goals: old.goals.filter((g) => g.id !== item),
    bring: { ...old.bring, ...(needed > NOTICEABLE ? { [item]: [{ from: toId }] } : {}) },
    partly: { ...old.partly },
    pace: { ...old.pace },
    built: { ...old.built },
  };
  delete left.pace[item];

  const before: PlanContent = isNew
    ? {
        ...emptyPlan([]),
        site: isPlaced(old) ? to.site : null,
        miner: old.miner,
        minerSpeed: old.minerSpeed,
        speed: old.speed,
        preset: isAutomatic(old) ? old.preset : 'standard',
        rec: fuelOf(old.rec),
      }
    : unpackPlan(taker!);
  const known = isNew ? null : solutionOf(before);
  const next: PlanContent = {
    ...before,
    goals: amount > NOTICEABLE ? withGoal(before.goals, item, amount) : before.goals,
    bring: { ...before.bring },
    partly: { ...before.partly },
    pace: { ...before.pace },
    rec: { ...before.rec },
    built: { ...before.built },
  };
  delete next.bring[item];
  delete next.partly[item];

  const added: RecipeChoice = {};
  const gained = new Set<ItemId>();
  const isGoal = (id: ItemId) => next.goals.some((g) => g.id === id);
  const makesIt = known?.nodes[item]?.made;
  const isSameWay = !makesIt || makesIt.recipe === node.made?.recipe;
  // Made in another way there, it takes other ingredients, which that factory has to know about already.
  if (isSameWay) chain.order.forEach(bringAlong);

  function bringAlong(id: ItemId) {
    const isPart = id !== item;
    const has = known?.nodes[id];
    const own = before.bring[id];
    const sources = isPart ? old.bring[id] : undefined;
    const isProductThere = isGoal(id);
    // What it gave to the other one until now, it uses itself.
    const given = sources?.some((s) => s.from === toId) ? Math.min(chain.nodes[id].want, rateOf(id, toId, from)) : 0;
    if (isProductThere && given) next.goals = withGoal(next.goals, id, -given);
    const others = sources?.filter((s) => s.from !== toId) ?? [];
    const isImported = !!sources && (!sources.length || !!others.length);
    const isImportedWhole = isImported && old.partly[id] === undefined;
    const imported = isImported ? Math.max(0, (shares[id] ?? chain.nodes[id].brought) - given) : 0;

    if (!has || (own && before.partly[id] === undefined)) {
      gained.add(id);
      delete next.rec[id];
      if (recipes[id]) added[id] = recipes[id];
      if (old.pace[id]) next.pace[id] = old.pace[id];
    }
    // A product can't be imported as well.
    if (!isPart || (has && isGoal(id)) || (given && imported <= NOTICEABLE)) return;
    if (!has) {
      if (!isImported) return;
      next.bring[id] = others.map((s) => ({ from: s.from }));
      if (!isImportedWhole) next.partly[id] = imported;
    } else {
      if (isImported) next.bring[id] = own ? joinSources(id, own, others) : others.map((s) => ({ from: s.from }));
      // It goes on importing and making as much as before.
      const isStillWhole = own && before.partly[id] === undefined && isImportedWhole;
      if ((own || isImported) && !isStillWhole) next.partly[id] = (own ? has.brought : 0) + imported;
    }
    if (shares[id] === undefined || !isImported) return;
    left.partly[id] = old.partly[id] - shares[id];
    if (left.partly[id] > NOTICEABLE) return;
    delete left.partly[id];
    delete left.bring[id];
  }
  function joinSources(id: ItemId, own: Source[], more: Source[]): Source[] {
    const extra = more.filter((s) => !own.some((o) => o.from === s.from));
    if (!extra.length) return own;
    // What it takes already stays as it is, so the added ones give what is new.
    const fixed = own.map((s) => ({ from: s.from, rate: s.rate ?? rateOf(id, s.from, toId) }));
    return [...fixed.filter((s) => s.rate > NOTICEABLE), ...extra.map((s) => ({ from: s.from }))];
  }

  // An automatic choice goes on choosing.
  if (!isAutomatic(next)) {
    // Recipes that were picked once and are off now stay off.
    const rec = { ...swappedIn(added), ...(next.preset === 'custom' ? next.rec : fuelOf(next.rec)) };
    if (isMix(rec)) Object.assign(next, { rec, preset: 'custom' });
  }
  const after = solutionOf(next);
  gained.forEach((id) => {
    if (after.nodes[id]) return;
    delete next.bring[id];
    delete next.partly[id];
    delete next.pace[id];
    delete next.rec[id];
  });
  const rest = solutionOf(left);
  Object.keys(left.bring).forEach((id) => {
    if (rest.nodes[id] || !solution.nodes[id]) return;
    delete left.bring[id];
    delete left.partly[id];
  });

  moveNodes(left, rest, next, after);
  moveBuilt(left, rest, next, after);

  const changed = [store(giver, left), store(isNew ? to : taker!, next)];
  const customers = sold
    ? plans.filter((p) => p !== giver && p !== taker).map((p) => ({ p, now: relink(p, item, from, toId) }))
    : [];
  return [...changed, ...customers.filter(({ p, now }) => p !== now).map(({ now }) => now)];
}

/** Gives the nodes that are no longer needed to the plan that needs them now, the nearest first. */
function moveNodes(left: PlanContent, rest: Solution, next: PlanContent, after: Solution) {
  const { site } = next;
  if (!site || !isPlaced(left)) return;
  const needOf = (plan: PlanContent, solution: Solution) =>
    Object.fromEntries(nodeNeeds(solution, incomingOf(plan)).map((n) => [n.id, n.rate]));
  const [kept, wanted] = [needOf(left, rest), needOf(next, after)];
  const outputOf = ({ nodes, miner, minerSpeed }: PlanContent, item: ItemId) =>
    nodes.reduce((sum, i) => sum + (NODES[i].item === item ? nodeOutput(NODES[i], miner, minerSpeed) : 0), 0);
  left.nodes
    .toSorted((a, b) => distance(NODES[a], site) - distance(NODES[b], site))
    .forEach((i) => {
      const { item } = NODES[i];
      if (!wanted[item] || covers(outputOf(next, item), wanted[item])) return;
      const others = { ...left, nodes: left.nodes.filter((n) => n !== i) };
      if (kept[item] && !covers(outputOf(others, item), kept[item])) return;
      left.nodes = others.nodes;
      next.nodes = [...next.nodes, i].sort((a, b) => a - b);
    });
}

/** What stands for steps that are gone here belongs to the other plan. */
function moveBuilt(left: PlanContent, rest: Solution, next: PlanContent, after: Solution) {
  const stepIds = (plan: PlanContent, solution: Solution) =>
    new Set(stepsOf(solution, miningOf(plan, solution)).map((s) => s.id));
  const [stays, goes] = [stepIds(left, rest), stepIds(next, after)];
  Object.entries(left.built).forEach(([id, step]) => {
    if (stays.has(id) || !goes.has(id)) return;
    delete left.built[id];
    const own: BuiltStep | undefined = next.built[id];
    if (!own) next.built[id] = step;
    else if (own.recipe === step.recipe) next.built[id] = { ...own, machines: [...own.machines, ...step.machines] };
  });
}

/** The same plan with a part coming from another one, in what is kept as well as in its draft. */
function relink(plan: SavedPlan, item: ItemId, from: string, to: string): SavedPlan {
  const swap = <T extends Pick<StoredPlan, 'bring'>>(part: T): T => {
    const sources = part.bring[item];
    const moved = sources?.find((s) => s.from === from);
    if (!sources || !moved) return part;
    const own = sources.find((s) => s.from === to);
    const rate = own ? (own.rate && moved.rate ? own.rate + moved.rate : undefined) : moved.rate;
    const source: Source = rate ? { from: to, rate } : { from: to };
    const list = sources.filter((s) => s !== own).map((s) => (s === moved ? source : s));
    return { ...part, bring: { ...part.bring, [item]: list } };
  };
  const now = swap(plan);
  const kept = plan.kept && swap(plan.kept);
  return now === plan && kept === plan.kept ? plan : { ...now, kept };
}

/** Whether a part can be made somewhere else, and leave something to make here. */
export const canMove = ({ goals, bring }: PlanContent, { nodes }: Solution, item: ItemId) =>
  item !== POWER &&
  isProduct(item) &&
  !bring[item] &&
  (nodes[item]?.rate ?? 0) > TINY &&
  nodes[item].rate <= MAX_RATE &&
  goals.some((g) => g.id !== item) &&
  (!!nodes[item].made || !DEFAULT_RECIPE[item]);
