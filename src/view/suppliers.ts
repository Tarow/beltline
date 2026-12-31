import { DEFAULT_RECIPE } from '../core/catalog';
import { ceilHundredths, formatAmount } from '../core/format';
import { NOTICEABLE } from '../game/flows';
import type { ItemId } from '../types';
import { distance, formatDistance } from '../map/terrain';
import type { Factory } from '../planner/PlanNetwork';
import { RATE_COLOR, type ViewContext } from './context';

export const visitFactory = (planner: ViewContext['planner'], factoryId: string, item: ItemId) => {
  if (!planner.openPlan(factoryId, item)) return;
  planner.focus.move();
  planner.focus.rescue();
};

/** The plans and factories a part can come from, with what each can make and has left. */
export function buildSuppliers({ planner, state }: ViewContext, item: ItemId, need: number) {
  const { network, supply } = planner;
  const flows = network.flows();
  const taker = state.planId;
  const here = state.site;
  const found = network.supply(item);
  const chosen = found?.suppliers ?? [];
  const short = found?.short ?? 0;

  const describe = ({ id, at, running }: Factory) => {
    const { make = {}, use = {} } = flows.party(id) ?? {};
    const taken = flows.taken(id, item, taker);
    return [
      running && 'in your save',
      here && at && formatDistance(distance(here, at)),
      `makes ${formatAmount(make[item] ?? 0)}`,
      use[item] > NOTICEABLE && `uses ${formatAmount(use[item])} itself`,
      taken > NOTICEABLE && `${formatAmount(taken)} taken`,
    ]
      .filter(Boolean)
      .join(', ');
  };

  // The order only depends on what each has to spare, so choosing one moves nothing.
  const known = chosen.flatMap((s) => (s.factory ? [s.factory] : []));
  const rows = [...new Set([...known, ...supply.candidates(item)])]
    .map((factory) => ({ factory, free: flows.free(factory.id, item, taker) }))
    .sort((a, b) => b.free - a.free)
    .map(({ factory, free }) => {
      const { id, name } = factory;
      const own = chosen.find((s) => s.id === id);
      const isEnough = own ? !own.short : free >= need - NOTICEABLE;
      const amount = `${formatAmount(free)} free`;
      const left = own && !own.short ? `${formatAmount(free - own.rate)} left` : '';
      const field = `take:${item}:${id}`;
      return {
        id,
        name,
        about: describe(factory),
        note: left || (free <= NOTICEABLE ? 'Nothing free' : isEnough ? amount : `Only ${amount}`),
        color: isEnough ? RATE_COLOR.good : RATE_COLOR.bad,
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
      name: 'One that is gone',
      about: '',
      note: 'Pick where it comes from now',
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
            name: 'Somewhere else',
            about: '',
            note: 'None of these',
            color: RATE_COLOR.quiet,
            isOn: !chosen.length,
            pick: () => {
              if (chosen.length) supply.setSource(item, true);
            },
            take: null,
          },
        ]),
  ];

  const lacking = chosen.find((s) => s.short && s.factory && supply.canOrderFrom(s.factory, item));
  const missing = lacking ? flows.shortage(lacking.id, item) : 0;
  const open = chosen.length ? short : need;
  return {
    options,
    none: isAlone ? `No other plan${state.game ? ' and no factory in your save' : ''} makes this yet.` : '',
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
    visits: known
      .filter((f) => f.plan)
      .slice(0, 3)
      .map((f) => ({ text: `Open ${f.name}`, run: () => visitFactory(planner, f.id, item) })),
    start:
      state.shared || open <= NOTICEABLE || !DEFAULT_RECIPE[item]
        ? null
        : {
            text: `New plan for ${formatAmount(ceilHundredths(open))} a minute`,
            run: () => supply.startFactory(item, open),
          },
  };
}
