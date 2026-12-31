import { floorHundredths, formatAmount, nounFor } from '../core/format';
import { NOTICEABLE } from '../plan/flows';
import { FUEL_ENERGY, FUEL_WASTE, GENERATORS } from '../data/generators';
import type { ItemId } from '../types';
import { label, wholeAmount, type ViewContext } from './context';

/** The generators that the fuel leaving this plan can power, without what other plans take of it. Null for other parts. */
export function generatorsFor({ planner, state, targets, nodes }: ViewContext, id: ItemId) {
  const found = Object.entries(GENERATORS).find(([, g]) => g.fuels.includes(id));
  if (!found) return null;
  const [machine, { power, water }] = found;
  const made = targets.reduce((sum, t) => sum + (t.id === id ? t.rate : 0), nodes[id]?.spare ?? 0);
  const rate = made - (state.shared ? 0 : planner.network.flows().taken(state.planId, id));
  // One MW is 60 MJ a minute.
  const megawatts = (rate * FUEL_ENERGY[id]) / 60;
  const need = megawatts / power;
  // Rounded down, because more than that would run out of fuel.
  const count = need < 1 ? floorHundredths(need) : Math.floor(need * 10 + 1e-6) / 10;
  if (count <= NOTICEABLE) return null;
  const waste = FUEL_WASTE[id];
  return {
    title: `Powers ${formatAmount(count)} ${nounFor(count, machine)}`,
    short: `Powers ${formatAmount(count)} ${nounFor(count, 'generator')}`,
    power: `${wholeAmount(megawatts)} MW`,
    extra: [
      water && `needs ${formatAmount(need * water)} ${label('water').name}`,
      waste && `leaves ${formatAmount(rate * waste[1])} ${label(waste[0]).name}`,
    ]
      .filter(Boolean)
      .join(', '),
  };
}
