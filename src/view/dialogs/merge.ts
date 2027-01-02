import { itemIcon, POWER } from '../../core/catalog';
import { byName, formatAmount, MAX_RATE } from '../../core/format';
import { keptOf, toTargets, unpackPlan, type SavedPlan } from '../../plan/content';
import { NOTICEABLE } from '../../plan/flows';
import { changedRecipes, noLongerImported } from '../../plan/joinPlans';
import { nodeUseOf } from '../../plan/nodeUse';
import type { Factory } from '../../planner/PlanNetwork';
import type { ItemId, Solution } from '../../types';
import { inputRate, label, percent, type ViewContext } from '../context';
import { outputOf } from '../draft';

/** With fewer plans, all of them are seen at once. */
const SEARCH_FROM = 8;

/** Picks the plan that another one becomes part of, and shows what comes of it first. */
export function buildMerge(ctx: ViewContext) {
  const { planner, state } = ctx;
  const { network } = planner;
  const { merging, plans } = state;
  const into = network.find(merging?.into);
  const other = network.find(merging?.id);
  if (!merging || !other) return null;
  const stored = [into?.id, other.id].map((id) => plans.find((p) => p.id === id));
  const isPicked = !!into && !!stored[0] && !!stored[1];
  return {
    title: isPicked ? `${other.name} becomes part of ${into.name}` : `Merge ${other.name} into`,
    choice: isPicked ? null : buildChoice(ctx, other),
    result: isPicked ? buildResult(ctx, stored as [SavedPlan, SavedPlan]) : null,
  };
}

function buildChoice({ planner, state }: ViewContext, merged: Factory) {
  const describe = (factory: Factory) => {
    if (merged.sources.has(factory.id)) return { rank: 0, about: `Supplies ${merged.name}` };
    if (factory.sources.has(merged.id)) return { rank: 0, about: `Takes parts from ${merged.name}` };
    return factory.at ? { rank: 1, about: '' } : { rank: 2, about: 'Quick plan' };
  };
  const all = planner.network.factories().filter((f) => f.id !== merged.id);
  const text = state.query.trim().toLowerCase();
  const rows = all
    .filter((f) => f.name.toLowerCase().includes(text))
    .map((f) => ({ id: f.id, name: f.name, icon: itemIcon(f.products[0]), ...describe(f) }))
    .sort((a, b) => a.rank - b.rank || byName(a.name, b.name))
    .map(({ id, name, icon, about }) => ({
      id,
      name,
      icon,
      about,
      pick: () => {
        planner.setState({ merging: { id: merged.id, into: id }, query: '' });
        planner.focus.rescue();
      },
    }));
  return {
    search:
      all.length < SEARCH_FROM ? null : { text: state.query, type: (query: string) => planner.setState({ query }) },
    rows,
    empty: rows.length ? '' : 'Nothing found',
  };
}

function buildResult({ planner, state }: ViewContext, [into, other]: [SavedPlan, SavedPlan]) {
  const { library, network, cache } = planner;
  // On a page, every factory is shown as it was kept.
  const seen = <T extends ReturnType<typeof unpackPlan>>(plan: T) => (planner.isPlanOpen ? plan : keptOf(plan));
  const solve = (plan: ReturnType<typeof unpackPlan>) => network.solve({ plan, targets: toTargets(plan.goals) });
  const joined = cache.latest('joined', [into.id, other.id, state.plans, state.owned, planner.isPlanOpen], () =>
    seen(library.joined(into, other)),
  );
  const before = [into, other].map((p) => seen(unpackPlan(p)));
  const solutions = before.map(solve);
  const solution = solve(joined);
  const targets = toTargets(joined.goals);

  const rowsOf = (rateOf: (id: ItemId) => number) =>
    [...new Set([...targets.map((t) => t.id), ...solution.order])].flatMap((id) => {
      const rate = rateOf(id);
      return rate > NOTICEABLE ? [{ ...label(id), amount: formatAmount(rate) + (id === POWER ? ' MW' : '') }] : [];
    });
  const recipes = [...changedRecipes(solutions, solution)].map(([id, { now, was }]) => ({
    ...label(id),
    text: `${now} instead of ${was}`,
  }));
  const imports = noLongerImported(before, joined, [into.id, other.id]).map((id) => ({
    ...label(id),
    text: 'Made here, no longer imported',
  }));

  const flows = network.flows();
  const missing = [
    [into, other],
    [other, into],
  ].flatMap(([to, from]) =>
    Object.keys(to.bring).flatMap((id) => {
      const short = flows.supply(to.id, id).sources.find((s) => s.from === from.id)?.short ?? 0;
      const isMade = solution.nodes[id]?.made;
      return isMade && short > NOTICEABLE
        ? [{ ...label(id), text: `Makes the ${formatAmount(short)}/min that were short` }]
        : [];
    }),
  );

  const tooMuch = joined.goals.find((g) => parseFloat(g.text) > MAX_RATE);
  const obstacle = !joined.goals.length
    ? 'Nothing would be left to make'
    : tooMuch
      ? `Would make more than ${formatAmount(MAX_RATE)}/min of ${label(tooMuch.id).name}`
      : '';
  return {
    ins: rowsOf((id) => inputRate(solution, id)),
    outs: rowsOf((id) => outputOf(solution, id, targets)),
    changes: [...missing, ...recipes, ...imports, ...describeMiners(before, solutions, joined)],
    obstacle,
    back: () => {
      planner.setState({ merging: { id: other.id, into: null } });
      planner.focus.rescue();
    },
    run: obstacle ? null : () => library.merge(other.id, into.id),
  };
}

type Plan = ReturnType<typeof unpackPlan>;
/** Miners and speeds are set for a whole plan, so one of the two can get others. */
function describeMiners(before: Plan[], solutions: Solution[], joined: Plan) {
  const minersText = ({ miner, minerSpeed }: Plan) => `Mk.${miner}, ${percent(minerSpeed)}`;
  const miners = before.find(
    (p, i) => nodeUseOf(p, solutions[i]).needs.length > 0 && minersText(p) !== minersText(joined),
  );
  const speed = before.find((p) => p.speed !== joined.speed);
  return [
    ...(miners ? [{ icon: null, name: 'Miners', text: `${minersText(joined)} instead of ${minersText(miners)}` }] : []),
    ...(speed
      ? [{ icon: null, name: 'Machines', text: `Up to ${percent(joined.speed)} instead of ${percent(speed.speed)}` }]
      : []),
  ];
}
