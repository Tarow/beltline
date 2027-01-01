import { POWER } from '../core/catalog';
import { formatAmount } from '../core/format';
import { NOTICEABLE } from '../plan/flows';
import type { ItemId, Solution, Target } from '../types';
import { inputRate, label, overLimit, wasText, type ViewContext } from './context';

/** What can be done with changes to a factory that aren't kept yet. Null without any. */
export const buildDraft = ({ planner, before }: ViewContext) =>
  before && { keep: () => planner.keepDraft(), discard: () => planner.discardDraft() };

const outputOf = ({ nodes }: Solution, targets: Target[], id: ItemId) =>
  targets.filter((t) => t.id === id).reduce((sum, t) => sum + t.rate, 0) + (nodes[id]?.spare ?? 0);

/** Everything that goes in and out, with how it was before the draft. */
export function buildInOut(ctx: ViewContext, selectPart: (id: ItemId) => void) {
  const { solution, targets, before } = ctx;
  const rowsOf = (rateOf: (s: Solution, t: Target[], id: ItemId) => number, describe: (id: ItemId) => Note) => {
    const ids = [
      ...targets.map((t) => t.id),
      ...solution.order,
      ...(before?.targets ?? []).map((t) => t.id),
      ...(before?.solution.order ?? []),
    ];
    return [...new Set(ids)].flatMap((id) => {
      const now = rateOf(solution, targets, id);
      const was = before ? rateOf(before.solution, before.targets, id) : 0;
      if (now <= NOTICEABLE && was <= NOTICEABLE) return [];
      const unit = id === POWER ? ' MW' : '';
      const amount = formatAmount(now) + unit;
      return {
        ...label(id),
        amount,
        was: wasText(ctx, amount, () => formatAmount(was) + unit),
        ...(now > NOTICEABLE ? describe(id) : { note: '', shortage: '' }),
        open: solution.nodes[id] ? () => selectPart(id) : null,
      };
    });
  };
  return {
    ins: rowsOf(
      (s, _, id) => inputRate(s, id),
      (id) => describeInput(ctx, id),
    ),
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
  const short = supply?.short || overLimit(ctx, id);
  const shortage = short ? `${formatAmount(short)} short` : '';
  if (!supply) return { note: state.bring[id] ? (state.shared ? 'Imported' : 'Not decided') : '', shortage };
  const flows = planner.network.flows();
  const left = supply.suppliers.reduce((sum, s) => sum + Math.max(0, flows.free(s.id, id, state.planId) - s.rate), 0);
  return { note: supply.name + (shortage ? '' : `, ${formatAmount(left)} left`), shortage };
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

/** What the suppliers of a part have free for this plan. */
export const freeFor = ({ planner, state, supplies }: ViewContext, id: ItemId) =>
  (supplies[id]?.suppliers ?? []).reduce((sum, s) => sum + planner.network.flows().free(s.id, id, state.planId), 0);
