import { countOf, formatDay, formatMoment, formatTime, joinNames } from '../../core/format';
import { planChanges } from '../../store/content';
import { ALL, nameOf, returnedTo, type LogEntry } from '../../store/log';
import type { SavedPlan } from '../../plan/content';
import type { ViewContext } from '../context';

/** What the parts of a plan are called in the middle of a sentence. */
const PARTS: Record<string, string> = {
  plan: 'the recipes',
  goals: 'the products',
  have: 'the raw materials',
  miner: 'the miners',
  speed: 'the speed',
  at: 'the place',
  name: 'the name',
  built: 'the progress',
  links: 'the suppliers',
  recipes: 'the unlocked recipes',
  gear: 'the best miner, belt and pipe',
};
/** Of a long list, only the last ones are shown at first. */
const SHOWN = 200;

/** What was done. */
export function describeEntry(entry: LogEntry): string {
  const { id, what, name, fields } = entry;
  const returned = returnedTo(entry);
  if (returned) return `Restored the plans from ${formatMoment(returned)}`;
  const parts = joinNames(fields.flatMap((f) => PARTS[f] ?? []));
  if (id === ALL) {
    if (what === 'added') return 'Shared these plans';
    return `Changed ${parts || 'something'}`;
  }
  const subject = name || 'a plan';
  if (what === 'removed') return `Deleted ${subject}`;
  if (what === 'restored') return `Brought ${subject} back`;
  if (what === 'added') return `Started ${subject}`;
  if (what === 'kept') return `Kept the changes to ${subject}`;
  if (what === 'discarded') return `Discarded the changes to ${subject}`;
  if (fields.length === 1 && fields[0] === 'at') return `Moved ${subject}`;
  return parts ? `Changed ${parts} of ${subject}` : `Changed ${subject}`;
}

/** What bringing back these plans would do to the ones of today. */
function describeReturn(then: SavedPlan[], now: SavedPlan[]) {
  const rows = [...planChanges(now, then)].map(([id, { is }]) => ({
    id,
    name: nameOf([...then, ...now].find((p) => p.id === id)!),
    text: is === 'removed' ? 'Would be gone' : is === 'added' ? 'Would come back' : 'Would be as it was',
    isLoss: is === 'removed',
  }));
  return {
    rows,
    lead: rows.length
      ? `There ${then.length === 1 ? 'was' : 'were'} ${countOf(then.length, 'plan')}. This would change:`
      : 'The plans were the same as now.',
  };
}

/** The dialog with everything that was done, the latest first. */
export function buildHistory({ planner, state }: ViewContext) {
  const { sharing, history: actions } = planner;
  if (!sharing?.open || !actions) return null;
  const { versions, picked, earlier, isBusy, error } = state.history;
  const log = sharing.log.slice(-SHOWN).reverse();
  const days = [...new Set(log.map((e) => formatDay(e.at)))].map((day) => ({
    day,
    entries: log
      .filter((e) => formatDay(e.at) === day)
      .map((e, i) => ({
        key: `${e.at} ${i}`,
        time: formatTime(e.at),
        text: describeEntry(e),
        open: state.plans.some((p) => p.id === e.id)
          ? () => {
              planner.close();
              planner.openPlan(e.id);
            }
          : null,
      })),
  }));
  const comparison = earlier && describeReturn(earlier.content.plans, state.plans);
  return {
    days,
    error,
    isBusy,
    /** Null until the server has answered. */
    versions: versions?.map((at) => ({
      value: String(at),
      name: `${formatDay(at)}, ${formatTime(at)}`,
      isOn: at === picked,
    })),
    pick: (value: string) => actions.pick(Number(value)),
    look: picked === null || isBusy ? null : () => void actions.look(picked),
    earlier: comparison && {
      ...comparison,
      restore: comparison.rows.length ? () => actions.restore() : null,
    },
  };
}
