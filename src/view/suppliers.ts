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

  const describe = ({ id, at }: Factory) => {
    const { make = {}, use = {} } = flows.party(id) ?? {};
    const taken = flows.taken(id, item, taker);
    return [
      !at && 'not on the map yet',
      here && at && formatDistance(distance(here, at)),
      `makes ${formatAmount(make[item] ?? 0)}`,
      use[item] > NOTICEABLE && `uses ${formatAmount(use[item])} itself`,
      taken > NOTICEABLE && `${formatAmount(taken)} taken`,
    ]
      .filter(Boolean)
      .join(', ');
  };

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
      const amount = `${formatAmount(free)} free`;
      const left = own && !own.short ? `${formatAmount(free - own.rate)} left` : '';
      const field = `take:${item}:${id}`;
      return {
        id,
        name,
        about: describe(factory),
        note: left || (free <= NOTICEABLE ? 'Nothing free' : isGood ? amount : `Only ${amount}`),
        color: isGood ? RATE_COLOR.good : RATE_COLOR.bad,
        isOn: !!own,
        pick: () => supply.toggleSource(item, id, need),
        /** How much of it comes from here. One that is alone gives whatever is needed. */
        take: own &&
          chosen.length > 1 && {
            text: state.typing?.field === field ? state.typing.text : formatAmount(own.rate),
            type: (text: string) => supply.typeRate(item, id, text),
            commit: () => supply.commitRate(item, id),
          },
      };
    });
  const isAlone = !rows.length && !chosen.length;
  const gone = chosen.filter((s) => !s.factory);
  const options = [
    ...gone.map((s) => ({
      id: s.id,
      name: 'This source no longer exists',
      about: '',
      note: `${formatAmount(s.short)} short`,
      color: RATE_COLOR.bad,
      isOn: true,
      pick: () => supply.toggleSource(item, s.id, need),
      take: null,
    })),
    ...rows,
    ...(isAlone
      ? []
      : [
          {
            id: '',
            name: 'Not decided',
            about: '',
            note: 'Pick a source later',
            color: RATE_COLOR.quiet,
            isOn: !chosen.length,
            pick: () => {
              if (chosen.length) supply.setSources(item, []);
            },
            take: null,
          },
        ]),
  ];

  const lacking = chosen.find((s) => s.short && s.factory && supply.canOrderFrom(s.factory, item));
  // What a quick plan takes doesn't count for the others, but here it does.
  const missing = lacking ? lacking.rate + flows.taken(lacking.id, item, taker) - flows.output(lacking.id, item) : 0;
  const open = chosen.length ? short : need;
  return {
    options,
    none: isAlone ? 'Not decided. No other plan makes this yet.' : '',
    total: chosen.length
      ? {
          text: `${formatAmount(need - short)} of ${formatAmount(need)} covered`,
          color: short ? RATE_COLOR.bad : RATE_COLOR.good,
        }
      : null,
    order:
      lacking?.factory && missing > NOTICEABLE
        ? {
            text: `Make ${formatAmount(ceilHundredths(missing))} more in ${lacking.name}`,
            run: () => supply.orderMore(lacking.id, item, missing),
          }
        : null,
    visits: known.slice(0, 3).map((f) => ({ text: `Open ${f.name}`, run: () => visitFactory(planner, f.id, item) })),
    start:
      state.shared || open <= NOTICEABLE || !isProduct(item)
        ? null
        : {
            text: `New plan for ${formatAmount(ceilHundredths(open))} a minute`,
            run: () => supply.startFactory(item, open),
          },
  };
}
