import { POWER } from '../core/catalog';
import { countOf, formatAmount } from '../core/format';
import { NOTICEABLE } from '../plan/flows';
import type { ItemId, Solution, Target } from '../types';
import { distance, formatDistance } from '../map/terrain';
import { inputAvailable } from './available';
import { inputRate, label, overLimit, wasText, type ViewContext } from './context';
import { coverageOf } from './nodes';

/** What can be done with changes to a factory that aren't kept yet. Null without any. */
export const buildDraft = ({ planner, before }: ViewContext) =>
  before && { keep: () => planner.keepDraft(), discard: () => planner.discardDraft() };

export const outputOf = ({ nodes }: Solution, id: ItemId, targets: Target[]) =>
  targets.filter((t) => t.id === id).reduce((sum, t) => sum + t.rate, 0) + (nodes[id]?.spare ?? 0);

/** Everything that goes in and out, with how it was before the draft. */
export function buildInOut(ctx: ViewContext, selectPart: (id: ItemId) => void) {
  const { planner, solution, targets, before, narrow, detailsBeside, ore } = ctx;
  const { isOnMap } = planner;
  const rowsOf = (rateOf: (s: Solution, id: ItemId, t: Target[]) => number, describe: (id: ItemId) => Note) => {
    const ids = [
      ...targets.map((t) => t.id),
      ...solution.order,
      ...(before?.targets ?? []).map((t) => t.id),
      ...(before?.solution.order ?? []),
    ];
    return [...new Set(ids)].flatMap((id) => {
      const now = rateOf(solution, id, targets);
      const was = before ? rateOf(before.solution, id, before.targets) : 0;
      if (now <= NOTICEABLE && was <= NOTICEABLE) return [];
      const unit = id === POWER ? ' MW' : '';
      const amount = formatAmount(now) + unit;
      const coverage = rateOf === inputRate ? coverageOf(ctx, id) : null;
      const available =
        rateOf === inputRate && !ctx.state.shared && now > NOTICEABLE ? inputAvailable(ctx, id) : Infinity;
      const isOre = isOnMap && rateOf === inputRate && ctx.nodeUse.needs.some((n) => n.id === id);
      const open = solution.nodes[id] ? () => selectPart(id) : null;
      /** Lets its nodes stand out on the map. */
      const showNodes = isOre ? () => planner.setState({ ore: ore === id ? null : id, open: null }) : null;
      return {
        ...label(id),
        amount,
        /** How much there is of it. Empty if nothing holds it back. */
        available: available < Infinity ? formatAmount(available) : '',
        was: wasText(ctx, amount, () => formatAmount(was) + unit),
        ...(now > NOTICEABLE ? describe(id) : { note: '', shortage: '' }),
        coverage,
        isOn: isOre && ore === id,
        showNodes,
        // Where the details would cover the map, the nodes are what counts.
        open: showNodes && !narrow && !detailsBeside ? showNodes : open,
      };
    });
  };
  return {
    ins: rowsOf(inputRate, (id) => describeInput(ctx, id)),
    outs: rowsOf(outputOf, (id) => describeOutput(ctx, id)),
  };
}

interface Note {
  note: string;
  shortage: string;
}

function describeInput(ctx: ViewContext, id: ItemId): Note {
  const { planner, state, supplies } = ctx;
  const supply = supplies[id];
  const coverage = coverageOf(ctx, id);
  const short = supply?.short || overLimit(ctx, id) || coverage?.short || 0;
  const shortage = short > NOTICEABLE ? `${formatAmount(short)} short` : '';
  if (!supply) {
    const origin = state.bring[id] ? (state.shared ? 'Imported' : 'Not decided') : '';
    const water = id === 'water' && ctx.mining.items.find((m) => m.id === id);
    const extractors = water ? countOf(water.machines[0].count, 'water extractor') : '';
    return { note: [origin, coverage?.note, extractors].filter(Boolean).join(', '), shortage };
  }
  const flows = planner.network.flows();
  const left = supply.suppliers.reduce((sum, s) => sum + Math.max(0, flows.free(s.id, id, state.planId) - s.rate), 0);
  const [only, ...more] = supply.suppliers;
  const from = only?.factory?.at;
  const way = state.site && from && !more.length ? formatDistance(distance(state.site, from)) : '';
  const rest = shortage ? '' : `${formatAmount(left)} left`;
  return { note: [supply.name, way, rest, coverage?.note].filter(Boolean).join(', '), shortage };
}

function describeOutput({ planner, state, nodes, targets }: ViewContext, id: ItemId): Note {
  const { network } = planner;
  const takers = state.shared ? [] : network.takers(id, state.planId);
  const isProduct = targets.some((t) => t.id === id);
  if (!takers.length) return { note: isProduct || !nodes[id]?.spare ? '' : 'Left over', shortage: '' };
  const flows = network.flows();
  const lack = flows.shortage(state.planId, id);
  const free = flows.free(state.planId, id);
  const names = takers.length > 1 ? `${takers.length} factories` : takers[0].factory.name;
  const taken = `${formatAmount(flows.taken(state.planId, id))} to ${names}`;
  return {
    note: lack > NOTICEABLE ? taken : `${taken}, ${formatAmount(free)} free`,
    shortage: lack > NOTICEABLE ? `${formatAmount(lack)} short` : '',
  };
}
