import { DEFAULT_RECIPE, isFluid, isRaw, itemName, RECIPE_BY_NAME } from '../core/catalog';
import { countOf, joinNames } from '../core/format';
import { shardsFor, solve } from '../core/solver';
import { NODES } from '../data/world';
import type { Machines } from '../map/mining';
import { covers, nodeOutput } from '../map/siting';
import {
  cleanPlan,
  DEFAULT_MINER,
  emptyPlan,
  incomingOf,
  isProduct,
  newId,
  packPlan,
  SPEEDS,
  toTargets,
  type PlanContent,
  type SavedPlan,
} from '../plan/content';
import { miningOf } from '../plan/nodeUse';
import { isMix } from '../plan/recipesFor';
import { remaining, stepsOf, type Built } from '../plan/progress';
import type { ItemId, MinerTier, Recipe } from '../types';
import { middleOf, nodesOf, type FoundFactory } from './found';
import { minerTier, NOTICEABLE_SURPLUS, productsOf, ratesOf } from './rates';
import type { SavedBuilding, SavedGame } from './types';

export interface ImportedPlan {
  plan: SavedPlan;
  /** What the plan can't show the way it is in the game. */
  differences: string[];
}

const groupBy = <T>(list: T[], keyOf: (value: T) => string) => {
  const groups: Record<string, T[]> = {};
  list.forEach((value) => (groups[keyOf(value)] ??= []).push(value));
  return groups;
};
/** What travels between groups, by the one that receives it. */
function linksBetween({ buildings, feeds }: SavedGame, groups: number[][]) {
  const groupOf = new Map(groups.flatMap((group, g) => group.map((i) => [i, g] as const)));
  const rates = groups.map((group) => ratesOf(group.map((i) => buildings[i])));
  const leaves = (g: number, item: ItemId) =>
    (rates[g].make[item] ?? 0) - (rates[g].use[item] ?? 0) > NOTICEABLE_SURPLUS;
  const givers = groups.map((): Record<ItemId, Set<number>> => ({}));
  const exports = groups.map(() => new Set<ItemId>());
  feeds.forEach(({ item, from, to }) => {
    const [giver, taker] = [groupOf.get(from), groupOf.get(to)];
    if (giver === undefined || taker === undefined || giver === taker || !isProduct(item) || !leaves(giver, item))
      return;
    (givers[taker][item] ??= new Set()).add(giver);
    exports[giver].add(item);
  });
  return { givers, exports };
}

/** The recipe that makes the most of each part, and the others that are used for it. */
function recipesIn(buildings: SavedBuilding[]) {
  const machines = buildings.filter((b) => b.kind === 'machine');
  return Object.values(groupBy(machines, (b) => RECIPE_BY_NAME[b.recipe!].item)).map((makers) => {
    const amount = (recipe: Recipe) =>
      makers.reduce((sum, b) => sum + (b.recipe === recipe.name ? recipe.out * b.clock : 0), 0);
    const [main, ...others] = [...new Set(makers.map((b) => b.recipe!))]
      .map((name) => RECIPE_BY_NAME[name])
      .sort((a, b) => amount(b) - amount(a));
    return { main, others, makers: makers.filter((b) => b.recipe === main.name) };
  });
}

const shardsIn = ({ machine, clock }: SavedBuilding) => (machine === 'Resource Well Extractor' ? 0 : shardsFor(clock));
const standing = (buildings: SavedBuilding[]): Machines[] =>
  Object.values(groupBy(buildings, (b) => `${b.machine} ${shardsIn(b)}`)).map((same) => ({
    machine: same[0].machine,
    count: same.length,
    shards: shardsIn(same[0]),
  }));

/** The best level for all miners, and the lowest speed at which the nodes give at least what they do now. */
function miningIn(buildings: SavedBuilding[], best: number) {
  const { make } = ratesOf(buildings.filter((b) => b.node !== undefined));
  const tiers = buildings.filter((b) => b.machine.startsWith('Miner')).map((b) => minerTier(b.machine));
  const miner = (tiers.length ? Math.max(...tiers) : best || DEFAULT_MINER) as MinerTier;
  const nodes = nodesOf(buildings);
  const output = (item: ItemId, speed: number) =>
    nodes.reduce((sum, i) => sum + (NODES[i].item === item ? nodeOutput(NODES[i], miner, speed) : 0), 0);
  const minerSpeed =
    SPEEDS.find((speed) => Object.entries(make).every(([item, rate]) => covers(output(item, speed), rate))) ??
    SPEEDS.at(-1)!;
  return { nodes, miner, minerSpeed, isMixed: new Set(tiers).size > 1 };
}

/** What stands in a save and what the plan needs for the same, where the two aren't the same. */
function compareMachines(plan: PlanContent, buildings: SavedBuilding[]) {
  const solution = solve(toTargets(plan.goals), plan.rec, incomingOf(plan), plan.pace);
  if (solution.loops) return ['Recipe loop: amounts are wrong'];
  const count = (machines: Machines[] = []) => machines.reduce((sum, m) => sum + m.count, 0);
  const planned = Object.fromEntries(stepsOf(solution, miningOf(plan, solution)).map((s) => [s.id, s]));
  const items = new Set([...Object.keys(planned), ...Object.keys(plan.built)]);
  return [...items].flatMap((id) => {
    const stands = count(plan.built[id]?.machines);
    const needed = count(planned[id]?.machines);
    const isMined = buildings.some((b) => b.kind === 'miner' && b.item === id);
    // Raw materials that come from elsewhere are not decided in the plan, which is no difference.
    if (isRaw(id) && !stands) return [];
    if (stands === needed) {
      const { shards } = remaining(plan.built, planned[id]);
      return shards ? [`${itemName(id)}: plan needs ${countOf(shards, 'more power shard')}`] : [];
    }
    const machine = isMined
      ? isFluid(id)
        ? 'extractor'
        : 'miner'
      : (plan.built[id]?.machines ?? planned[id].machines)[0].machine;
    const [have, need] = [stands ? countOf(stands, machine) : `no ${machine}`, needed || 'none'];
    return `${itemName(id)}: ${have} built, plan needs ${need}`;
  });
}

/**
 * Makes a plan of each factory in a save, for what it makes at the speed that is set. What one sends to another becomes
 * a link.
 *
 * @param usedNodes nodes that other factories have, which they keep
 */
export function toPlans(game: SavedGame, chosen: FoundFactory[], usedNodes: ReadonlySet<number>): ImportedPlan[] {
  const groups = chosen.map((f) => f.parts.flat());
  const ids = groups.map(newId);
  const { givers, exports } = linksBetween(game, groups);
  return groups.map((group, g) => {
    const buildings = group.map((i) => game.buildings[i]);
    const { make, use } = ratesOf(buildings);
    const recipes = recipesIn(buildings);
    const { nodes, miner, minerSpeed, isMixed } = miningIn(buildings, game.best.miner);

    const plan = emptyPlan(
      [...new Set([...productsOf(buildings), ...exports[g]])].map((id) => ({
        id,
        // A little less than there is, because a little more could take another machine.
        text: String(Math.floor((make[id] - (use[id] ?? 0)) * 100 + 0.01) / 100),
      })),
    );
    Object.assign(plan, {
      site: middleOf(buildings),
      nodes: nodes.filter((n) => !usedNodes.has(n)),
      miner,
      minerSpeed,
    });

    recipes.forEach(({ main, makers }) => {
      const { item } = main;
      if (main !== DEFAULT_RECIPE[item]) plan.rec[item] = main;
      const clocks = makers.map((b) => b.clock);
      const atFullSpeed = Math.ceil(clocks.reduce((a, b) => a + b) - 1e-3);
      // Rounded up, because a little less could take another machine.
      if (atFullSpeed !== clocks.length) plan.pace[item] = Math.ceil(Math.max(...clocks) * 1e4 - 0.01) / 1e4;
    });
    if (isMix(plan.rec)) plan.preset = 'custom';

    const isMadeHere = (id: ItemId) =>
      recipes.some((r) => r.main.item === id) || buildings.some((b) => b.kind === 'miner' && b.item === id);
    Object.keys(use).forEach((id) => {
      const lacks = use[id] - (make[id] ?? 0);
      const from = [...(givers[g][id] ?? [])].map((giver) => ({ from: ids[giver] }));
      // Raw materials without a source are for nodes to give, and water comes from any shore.
      if (lacks < NOTICEABLE_SURPLUS || id === 'water' || (isRaw(id) && !from.length && !isMadeHere(id))) return;
      plan.bring[id] = from;
      if (isMadeHere(id)) plan.partly[id] = lacks;
    });

    const built: Built = Object.fromEntries(
      recipes.map(({ main, makers }) => [main.item, { recipe: main.name, machines: standing(makers) }]),
    );
    const mined = groupBy(
      buildings.filter((b) => b.kind === 'miner'),
      (b) => b.item!,
    );
    Object.entries(mined).forEach(([id, miners]) => (built[id] ??= { machines: standing(miners) }));
    plan.built = built;

    const taken = nodes.length - plan.nodes.length;
    const differences = [
      ...compareMachines(plan, buildings),
      ...recipes
        .filter((r) => r.others.length)
        .map(
          ({ main, others }) =>
            `${itemName(main.item)}: only ${main.name}, not ${joinNames(others.map((r) => r.name))}`,
        ),
      buildings.some((b) => b.boost) && 'Somersloops are left out',
      isMixed && `All miners are Mk.${miner}`,
      taken && `${countOf(taken, 'node')} left out, already used here`,
    ].filter((text): text is string => !!text);
    return { plan: cleanPlan(ids[g], { name: chosen[g].name, ...packPlan(plan) }), differences };
  });
}
