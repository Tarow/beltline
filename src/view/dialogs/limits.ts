import { itemName, POWER } from '../../core/catalog';
import { formatAmount, joinNames } from '../../core/format';
import { scaleToSupply, type ScaleResult } from '../../core/optimizer';
import type { Rates, Target } from '../../types';
import type { Planner } from '../../planner/Planner';
import { recipesFor } from '../../plan/recipesFor';
import { label, overLimit, ownRate, RATE_COLOR, type ViewContext } from '../context';
import { freeFor } from '../draft';

const RECALCULATE_AFTER_MS = 300;
const exact = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 5 });

interface Search {
  latest: { key: string; result: ScaleResult | null } | null;
  timer?: ReturnType<typeof setTimeout>;
  /** The mix of products that amounts were last scaled from, so that scaling again starts there and not from rounded amounts. */
  scaledFrom: { goals: string; targets: Target[] } | null;
}
const searches = new WeakMap<Planner, Search>();
const searchOf = (planner: Planner) => {
  const search = searches.get(planner) ?? { latest: null, scaledFrom: null };
  searches.set(planner, search);
  return search;
};

/** The raw materials and imports the player has, and the most that can be made from them. */
export function buildLimits(ctx: ViewContext) {
  const { planner, state, targets, nodes, limited, limits } = ctx;
  const { preset, speed, owned, rec, typed } = state;
  const search = searchOf(planner);
  const start = search.scaledFrom?.goals === JSON.stringify(state.goals) ? search.scaledFrom.targets : targets;
  const recipeNames = Object.entries(rec).map(([id, r]) => [id, r?.name]);
  const key = JSON.stringify([start, limits, ctx.imports, preset, speed, owned, recipeNames]);

  const calculate = () => {
    const find = () =>
      Object.keys(limits).length
        ? scaleToSupply({
            goals: start,
            have: limits,
            imports: ctx.imports,
            maxClock: speed,
            recipesFor: (goals) => recipesFor(state, goals, owned),
            adaptive: preset === 'machines' || preset === 'ore',
          })
        : null;
    search.latest = { key, result: planner.cache.get(['scale', key], find) };
    return search.latest.result;
  };
  // On big plans this takes a moment, so while someone is typing it waits for a pause.
  clearTimeout(search.timer);
  const isStale = !!typed && !!search.latest && search.latest.key !== key;
  if (isStale)
    search.timer = setTimeout(() => {
      if (planner.state.dialog !== 'limits') return;
      calculate();
      planner.setState({});
    }, RECALCULATE_AFTER_MS);
  const result = isStale ? search.latest!.result : calculate();

  const isSame = (to: Target[]) => to.every((g, i) => Math.abs(g.rate - targets[i].rate) < 0.005);
  const apply = () => {
    const to = calculate()?.to;
    if (!to) {
      planner.commitLimit();
      return;
    }
    const goals = state.goals.map((g, i) => ({ ...g, text: String(to[i].rate) }));
    search.scaledFrom = { goals: JSON.stringify(goals), targets: start };
    planner.setState({ typed: null });
    planner.change({ goals, have: limitsToKeep(ctx) });
    planner.close();
    planner.settle();
  };

  return {
    rows: limited.map((id) => {
      const over = overLimit(ctx, id);
      const need = formatAmount(ownRate(nodes[id]));
      const supply = ctx.supplies[id];
      const free = supply ? `. ${supply.name} has ${formatAmount(freeFor(ctx, id))} free` : '';
      const limit = limits[id];
      return {
        ...label(id),
        note: (over ? `${formatAmount(over)} short of ${need}` : `Needs ${need}`) + free,
        color: over ? RATE_COLOR.bad : RATE_COLOR.quiet,
        text: typed?.id === id ? typed.text : limit === undefined ? '' : String(limit),
        type: (text: string) => planner.setState({ typed: { id, text } }),
        commit: () => planner.commitLimit(),
      };
    }),
    text: describe(result),
    isStale,
    apply,
    canApply: isStale || (!!result?.to && !isSame(result.to)),
  };
}

function describe(result: ScaleResult | null) {
  if (!result) return '';
  const { to, by } = result;
  if (!to) return `There isn't enough ${by ? itemName(by) : 'material'} to make anything.`;
  const isPower = (g: Target) => g.id === POWER;
  const names = [...to.filter(isPower), ...to.filter((g) => !isPower(g))].map(
    (g) => `${exact(g.rate)} ${isPower(g) ? 'MW' : itemName(g.id)}`,
  );
  return `Enough for ${joinNames(names)}${to.every(isPower) ? '' : ' /min'}.${by ? ` ${itemName(by)} runs out first.` : ''}`;
}

/** Amounts that came from nodes on the map are not kept as limits, only what was typed over them. */
function limitsToKeep({ state: { trial, have }, limited, limits }: ViewContext): Rates {
  if (!trial) return limits;
  const kept = { ...have };
  limited.forEach((id) => {
    if (limits[id] === undefined) delete kept[id];
    else if (limits[id] !== trial.offered[id]) kept[id] = limits[id];
  });
  return kept;
}
