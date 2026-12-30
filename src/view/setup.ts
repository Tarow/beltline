import { itemIcon, itemName } from '../core/catalog';
import { formatAmount, toRate } from '../core/format';
import { solve } from '../core/solver';
import type { Preset } from '../plan/content';
import type { Alert } from './alerts';
import { generatorsFor } from './fuel';
import { label, wholeAmount, type ViewContext } from './context';
import { buildCommonSettings } from './settings';

const WAYS: [Preset, string][] = [
  ['standard', 'Standard'],
  ['machines', 'Fewest machines'],
  ['ore', 'Least raw material'],
  ['custom', 'Your own mix'],
];

/** The panel with what to make and how. */
export function buildSetup(ctx: ViewContext, alerts: Alert[], selectPart: (id: string) => void) {
  const { planner, state, targets, solution, nodes, recipesBy, narrow, height, raws, limits } = ctx;
  const { goals, preset } = state;
  const maxAlerts = !narrow && height < 680 ? 1 : 2;
  const machines = formatAmount(solution.machines);
  const power = wholeAmount(ctx.power);
  const hasOwnMix = preset === 'custom' || Object.values(state.rec).some(Boolean);
  const { recipes, gear } = buildCommonSettings(ctx);
  const limited = raws.filter((id) => limits[id] !== undefined).length;

  const ways = WAYS.map(([way, name]) => ({
    way,
    name,
    isAvailable: way !== 'custom' || hasOwnMix,
    total: preset === way ? solution : solve(targets, recipesBy[way], ctx.imports, state.pace, state.speed),
  }));

  return {
    isOpen: !narrow || state.setupOpen,
    toggle: () => planner.setState({ setupOpen: !state.setupOpen }),
    summary: {
      icons: goals.slice(0, 3).map((g) => itemIcon(g.id)),
      text: targets.map((g) => `${formatAmount(g.rate)} ${itemName(g.id)}`).join(', '),
      note: alerts[0]?.text ?? `${machines} machines, ${power} MW`,
      isAlert: !!alerts.length,
    },
    goals: goals.map((g, i) => {
      const { icon, name } = label(g.id);
      const rate = toRate(g.text);
      const step = rate >= 100 ? 10 : 1;
      return {
        icon,
        name,
        powers: generatorsFor(ctx, g.id)?.short ?? '',
        text: state.draft?.index === i ? state.draft.text : g.text,
        atMin: rate <= 1,
        type: (text: string) => planner.typeAmount(i, text),
        commit: () => planner.commitAmount(),
        less: () => {
          planner.setAmount(i, Math.max(1, rate - step));
          planner.focus.rescue(`[aria-label="Change product, now ${name}"]`);
        },
        more: () => planner.setAmount(i, rate + step),
        change: () => {
          planner.openDialog('picker');
          planner.setState({ picking: i });
        },
        drop:
          goals.length > 1
            ? () => {
                planner.change({ goals: goals.filter((_, j) => j !== i), open: null, view: null });
                planner.focus.rescue('.add-goal');
              }
            : null,
      };
    }),
    addGoal: () => {
      planner.openDialog('picker');
      planner.setState({ picking: goals.length });
    },
    // Always all of them, so the panel keeps its height when a first recipe is swapped.
    ways: ways.map(({ way, name, isAvailable, total }) => {
      const isOn = preset === way;
      return {
        name,
        isOn,
        isAvailable,
        machines: isAvailable ? formatAmount(total.machines) : '',
        pick: () => {
          if (!isOn) planner.change({ preset: way });
        },
      };
    }),
    waysNote:
      preset !== 'custom' &&
      ways.every((w) => !w.isAvailable || (w.total.machines === solution.machines && w.total.ore === solution.ore))
        ? 'All the same until you add alternate recipes.'
        : '',
    settings: [
      recipes,
      {
        name: 'Raw materials you have',
        value: limited ? `${limited} of ${raws.length} set` : 'Not set',
        open: () => planner.openDialog('limits'),
      },
      gear,
    ],
    spares: solution.order
      .filter((id) => nodes[id].spare > 0.005)
      .map((id) => ({ ...label(id), amount: formatAmount(nodes[id].spare), open: () => selectPart(id) })),
    alerts: alerts.slice(0, maxAlerts),
    hiddenAlerts: Math.max(0, alerts.length - maxAlerts),
    machines,
    power,
    ore: wholeAmount(solution.ore),
    openPower: () => planner.openDialog('power'),
  };
}
