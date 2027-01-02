import { formatAmount } from '../../core/format';
import type { ScaleResult } from '../../core/optimizer';
import type { Planner } from '../../planner/Planner';
import { label, overLimit, ownRate, RATE_COLOR, type ViewContext } from '../context';
import { freeFor } from '../available';
import { describeMost, findMost } from '../most';

const RECALCULATE_AFTER_MS = 300;

interface Search {
  latest: { key: string; result: ScaleResult | null } | null;
  timer?: ReturnType<typeof setTimeout>;
}
const searches = new WeakMap<Planner, Search>();
const searchOf = (planner: Planner) => {
  const search = searches.get(planner) ?? { latest: null };
  searches.set(planner, search);
  return search;
};

/** The most of each raw material and import that the plan should take, and what that is enough for. */
export function buildLimits(ctx: ViewContext) {
  const { planner, state, nodes, limited, limits } = ctx;
  const { preset, speed, owned, rec, typed } = state;
  const search = searchOf(planner);
  const { start, have, find } = findMost(ctx);
  const recipeNames = Object.entries(rec).map(([id, r]) => [id, r?.name]);
  const key = JSON.stringify([start, have, ctx.imports, preset, speed, owned, recipeNames]);

  const calculate = () => {
    search.latest = { key, result: find() };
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
    text: result?.to ? `Enough for ${describeMost(result)}` : result ? describeMost(result) : '',
    isStale,
    done: () => planner.close(),
  };
}
