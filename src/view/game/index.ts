import { byName, countOf, formatAmount, formatMoment } from '../../core/format';
import { itemName } from '../../core/catalog';
import { NOTICEABLE } from '../../game/flows';
import { runningRates } from '../../game/running';
import type { End } from '../../game/types';
import type { Factory } from '../../planner/PlanNetwork';
import type { ItemId } from '../../types';
import { label, RATE_COLOR, type ViewContext } from '../context';
import { describeCount, describePace, describePower, listStanding } from './standing';

const ENDS: Record<End, string> = {
  sink: 'the AWESOME Sink',
  elevator: 'the Space Elevator',
  depot: 'the Dimensional Depot',
  storage: 'storage',
};

/** The save behind the plans, in a few words. Null without one. */
export function describeSave({ state: { game } }: Pick<ViewContext, 'state'>) {
  if (!game) return null;
  return {
    name: game.name || 'Your save',
    text: `${countOf(game.factories.length, 'factory')}${game.savedAt === null ? '' : `, saved ${formatMoment(game.savedAt)}`}`,
  };
}

/** The window for uploading a save, or a newer one. */
export function buildSave(ctx: ViewContext) {
  const { planner, state } = ctx;
  const { importing } = state;
  return {
    known: describeSave(ctx),
    /** What is in it goes to everyone who plans here. */
    isShared: !!planner.sharing?.open,
    isReading: importing?.is === 'reading',
    error: importing?.is === 'failed' ? importing.error : '',
    open: (file: File) => void planner.saveImport.open(file),
    remove: state.game
      ? () => {
          planner.close();
          planner.saveImport.remove();
        }
      : null,
  };
}

/** What the save says about the factory that is selected on the map. */
export function buildStanding({ planner, state }: ViewContext, factory: Factory) {
  const { id, name, running } = factory;
  const { network } = planner;
  const { make, use } = runningRates(running!);
  const flows = network.flows();
  const net = (item: ItemId) => (make[item] ?? 0) - (use[item] ?? 0);
  const listOf = (sign: 1 | -1) =>
    [...new Set([...Object.keys(make), ...Object.keys(use)])]
      .filter((item) => net(item) * sign > NOTICEABLE)
      .sort((a, b) => Math.abs(net(b)) - Math.abs(net(a)) || byName(itemName(a), itemName(b)));
  const ends = state.game?.factories.find((f) => f.id === id)?.ends ?? [];
  const namesFor = (item: ItemId) => [
    ...network.takers(item, id).map((t) => t.factory.name),
    ...ends.filter((e) => e.item === item).map((e) => ENDS[e.to]),
  ];
  const joined = (word: string, names: string[]) =>
    names.length ? `${word} ${names[0]}${names.length > 1 ? ` and ${names.length - 1} more` : ''}` : '';
  return {
    name,
    count: describeCount(running!),
    pace: describePace(running!),
    power: describePower(running!),
    makes: listOf(1).map((item) => {
      const free = flows.free(id, item);
      return {
        ...label(item),
        amount: formatAmount(net(item)),
        where: joined('to', namesFor(item)),
        free: free > NOTICEABLE ? `${formatAmount(free)} free` : 'All of it used',
        color: free > NOTICEABLE ? RATE_COLOR.good : RATE_COLOR.quiet,
      };
    }),
    uses: listOf(-1).map((item) => ({
      ...label(item),
      amount: formatAmount(-net(item)),
      where: joined(
        'from',
        flows.supply(id, item).sources.flatMap((s) => network.find(s.from)?.name ?? []),
      ),
    })),
    machines: listStanding(running!),
    back: () => planner.map.select(null),
  };
}
