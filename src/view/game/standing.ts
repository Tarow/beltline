import { countOf, formatAmount, joinNames } from '../../core/format';
import { itemIcon, itemName, RECIPE_BY_NAME } from '../../core/catalog';
import { countMachines, generatedPower, uptimeOf } from '../../game/running';
import type { Running } from '../../game/types';
import { label, percent, RATE_COLOR, wholeAmount } from '../context';

/** Below this, a factory as good as stands still. */
const STILL = 0.02;
const FULL = 0.95;

/** "9 machines and 2 miners", or an empty text. */
export const describeCount = (running: Running) => {
  const { machines, miners, extractors, generators } = countMachines(running);
  const parts = [
    machines && countOf(machines, 'machine'),
    miners && countOf(miners, 'miner'),
    extractors && countOf(extractors, 'extractor'),
    generators && countOf(generators, 'generator'),
  ].filter((text): text is string => !!text);
  return joinNames(parts);
};

export type Pace = 'busy' | 'partly' | 'idle' | null;
export const paceOf = (running: Running | null): Pace => {
  const uptime = running && uptimeOf(running);
  if (uptime === null) return null;
  return uptime < STILL ? 'idle' : uptime < FULL ? 'partly' : 'busy';
};
/** How busy a factory was when the game was saved. Null if nobody measured it. */
export const describePace = (running: Running) => {
  const pace = paceOf(running);
  if (!pace) return null;
  if (pace === 'idle') return { text: 'Stood still when the game was saved', color: RATE_COLOR.quiet };
  if (pace === 'busy') return { text: 'Busy all the time', color: RATE_COLOR.good };
  return { text: `Busy ${percent(Math.round(uptimeOf(running)! * 100) / 100)} of the time`, color: RATE_COLOR.bad };
};

const recipeIcon = (recipe: string): string | null => itemIcon(RECIPE_BY_NAME[recipe].item);

/** Everything that stands in a factory, the most of a kind first. */
export const listStanding = (running: Running) => {
  const { groups, mining, generators } = running;
  const extra = ({ clock, uptime, boost }: { clock: number; uptime?: number; boost?: number }) =>
    [
      clock !== 1 && percent(clock),
      boost && `output ×${formatAmount(boost)}`,
      uptime !== undefined &&
        uptime < FULL &&
        (uptime < STILL ? 'stands still' : `busy ${percent(Math.round(uptime * 100) / 100)}`),
    ]
      .filter(Boolean)
      .join(', ');
  const rows = [
    ...groups.map((g) => ({ count: g.count, name: g.recipe, note: extra(g), icon: recipeIcon(g.recipe) })),
    ...mining.map((g) => ({
      count: g.count,
      name: `${itemName(g.item)}, ${g.machine}`,
      note: extra(g),
      icon: label(g.item).icon,
    })),
    ...generators.map((g) => ({
      count: g.count,
      name: g.machine,
      note: [g.fuel && `burns ${itemName(g.fuel)}`, extra(g)].filter(Boolean).join(', '),
      icon: g.fuel ? label(g.fuel).icon : null,
    })),
  ];
  // Miners are told apart by their node, which doesn't matter here.
  const alike = new Map<string, (typeof rows)[number]>();
  rows.forEach((row) => {
    const key = `${row.name}\n${row.note}`;
    alike.set(key, { ...row, count: row.count + (alike.get(key)?.count ?? 0) });
  });
  return [...alike.values()].sort((a, b) => b.count - a.count);
};
export const describePower = (running: Running) => {
  const power = generatedPower(running);
  return power ? `Gives up to ${wholeAmount(power)} MW.` : '';
};
