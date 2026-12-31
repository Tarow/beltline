import type { Rates } from '../types';

export const addRates = (total: Rates, rates: Rates, factor = 1) => {
  Object.entries(rates).forEach(([id, rate]) => (total[id] = (total[id] ?? 0) + rate * factor));
  return total;
};
