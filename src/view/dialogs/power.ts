import { countOf } from '../../core/format';
import { formatAmount } from '../../core/format';
import { solve, TINY } from '../../core/solver';
import type { ItemId, Production } from '../../types';
import { SPEEDS } from '../../plan/content';
import { recipesFor } from '../../plan/recipesFor';
import { minedText } from '../mining';
import { shardsOf } from '../../plan/progress';
import { label, pacedText, wholeAmount, type ViewContext } from '../context';

/** Where the power goes, and how fast machines may run. */
export function buildPower({ planner, state, targets, imports, solution, nodes, mining, power }: ViewContext) {
  const { pace, owned, speed } = state;
  const steps = solution.order
    .flatMap((id): { id: ItemId; made: Production }[] => {
      const { made } = nodes[id];
      return made ? [{ id, made }] : [];
    })
    .sort((a, b) => b.made.power - a.made.power);
  const shards = steps.reduce((sum, { made }) => sum + made.shards * made.count, 0);
  // Without nodes on the map, how many miners it takes is only a guess.
  const mined = state.site ? mining.items.filter((m) => !m.isEstimate) : [];
  const mineShards = mined.reduce((sum, m) => sum + shardsOf(m), 0);
  const most = Math.max(TINY, ...steps.map((s) => s.made.power), ...mined.map((m) => m.power));
  const byHand = steps.filter(({ id, made }) => pace[id] && made.count !== made.base).length;
  const resultAt = (v: number) =>
    v === speed ? solution : solve(targets, recipesFor({ ...state, speed: v }, targets, owned), imports, pace, v);

  const speeds = SPEEDS.map((v) => {
    const result = resultAt(v);
    return {
      name: `${v * 100}%`,
      isOn: v === speed,
      machines: countOf(result.machines, 'machine'),
      power: `${wholeAmount(v === speed ? power : planner.powerFor(result))} MW`,
      pick: () => {
        if (v !== speed) planner.change({ speed: v });
      },
    };
  });
  // One that comes to the same as the one before is no choice.
  const offered = speeds.filter((s, i) => {
    const slower = speeds[i - 1];
    return s.isOn || s.machines !== slower?.machines || s.power !== slower.power;
  });

  return {
    summary: [
      `${wholeAmount(power)} MW`,
      countOf(solution.machines, 'machine'),
      shards + mineShards && countOf(shards + mineShards, 'power shard'),
    ]
      .filter(Boolean)
      .join(', '),
    speeds: offered.length > 1 ? offered : [],
    byHand: byHand
      ? {
          text: `${byHand} ${byHand === 1 ? 'step' : 'steps'} set by hand`,
          reset: () => {
            planner.change({ pace: {} });
            planner.focus.rescue();
          },
        }
      : null,
    note: !mining.items.length
      ? ''
      : state.site
        ? 'Miners have their own speed, which you set on the map.'
        : 'Miners and extractors are added once the factory is on the map.',
    steps: [
      ...steps
        .filter(({ made }) => made.power)
        .map(({ id, made }) => ({
          ...label(id),
          what: pacedText(made),
          power: `${formatAmount(made.power)} MW`,
          share: Math.max(2, Math.round((made.power / most) * 100)),
          open: () => {
            planner.focus.move();
            planner.openDetails(id);
            planner.focus.rescue();
          },
          load: made.power,
        })),
      ...mined.map((m) => ({
        ...label(m.id),
        what: minedText(m),
        power: `${formatAmount(m.power)} MW`,
        share: Math.max(2, Math.round((m.power / most) * 100)),
        open: () => {
          planner.close();
          planner.map.openFactory(state.planId);
        },
        load: m.power,
      })),
    ].sort((a, b) => b.load - a.load),
  };
}
