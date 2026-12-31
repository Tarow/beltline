import { ceilHundredths, formatAmount } from '../core/format';
import { NOTICEABLE } from '../plan/flows';
import type { ItemId } from '../types';
import { distance, formatDistance } from '../map/terrain';
import { isProduct } from '../plan/content';
import type { Factory } from '../planner/PlanNetwork';
import { RATE_COLOR, type ViewContext } from './context';

export const visitFactory = (planner: ViewContext['planner'], factoryId: string, item: ItemId) => {
  if (!planner.openPlan(factoryId, item)) return;
  planner.focus.move();
  planner.focus.rescue();
};

/** The plans a part can come from, with what each can make and has left. */
export function buildSuppliers({ planner, state }: ViewContext, item: ItemId, need: number) {
  const { network, supply } = planner;
  const flows = network.flows();
  const taker = state.planId;
  const here = state.site;
  const found = network.supply(item);
  const chosen = found?.suppliers ?? [];
  const short = found?.short ?? 0;

  const describe = ({ at }: Factory) => (!at ? 'Quick plan' : here ? formatDistance(distance(here, at)) : '');

  const known = chosen.flatMap((s) => (s.factory ? [s.factory] : []));
  const isEnough = (free: number) => free >= need - NOTICEABLE;
  // Factories that have enough, other factories, then quick plans. Choosing one moves nothing.
  const rank = ({ factory, free }: { factory: Factory; free: number }) => (!factory.at ? 2 : isEnough(free) ? 0 : 1);
  const rows = [...new Set([...known, ...supply.candidates(item)])]
    .map((factory) => ({ factory, free: flows.free(factory.id, item, taker) }))
    .sort((a, b) => rank(a) - rank(b) || b.free - a.free)
    .map(({ factory, free }) => {
      const { id, name } = factory;
      const own = chosen.find((s) => s.id === id);
      const isGood = own ? !own.short : isEnough(free);
      const describeAmount = () => {
        if (!own) return `${formatAmount(free)} free`;
        return own.short ? `${formatAmount(own.short)} short` : `${formatAmount(free - own.rate)} left`;
      };
      const field = `take:${item}:${id}`;
      return {
        id,
        name,
        about: describe(factory),
        note: describeAmount(),
        color: isGood ? RATE_COLOR.good : RATE_COLOR.bad,
        isOn: !!own,
        pick: () => supply.toggleSource(item, id, need),
        open: () => visitFactory(planner, id, item),
        /** How much of it comes from here. One that is alone gives whatever is needed. */
        take: own &&
          chosen.length > 1 && {
            text: state.typing?.field === field ? state.typing.text : formatAmount(own.rate),
            type: (text: string) => supply.typeRate(item, id, text),
            commit: () => supply.commitRate(item, id),
          },
      };
    });
  const gone = chosen.filter((s) => !s.factory);
  const options = [
    ...gone.map((s) => ({
      id: s.id,
      name: 'Deleted plan',
      about: '',
      note: `${formatAmount(s.short)} short`,
      color: RATE_COLOR.bad,
      isOn: true,
      pick: () => supply.toggleSource(item, s.id, need),
      open: null,
      take: null,
    })),
    ...rows,
  ];

  const open = short ? supply.missing(item, need) : chosen.length ? 0 : need;
  return {
    options,
    none: !options.length ? 'No other plan makes this yet' : '',
    total: chosen.length
      ? {
          text: `${formatAmount(need - short)} of ${formatAmount(need)} covered`,
          color: short ? RATE_COLOR.bad : RATE_COLOR.good,
        }
      : null,
    start:
      state.shared || open <= NOTICEABLE || !isProduct(item)
        ? null
        : {
            text: `New plan for ${formatAmount(ceilHundredths(open))}/min`,
            run: () => supply.startFactory(item, open),
          },
  };
}
