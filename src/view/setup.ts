import { DEFAULT_RECIPE, itemIcon, POWER } from '../core/catalog';
import { countOf, formatAmount, nounFor, toRate } from '../core/format';
import { solve } from '../core/solver';
import type { Preset } from '../plan/content';
import { paceWith } from '../plan/recipesFor';
import type { Solution } from '../types';
import type { Alert } from './alerts';
import { generatorsFor } from './fuel';
import { amountText, label, wholeAmount, type ViewContext } from './context';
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

  const paceOf = (way: Preset) => paceWith(recipesBy[way], recipesBy[preset], state.pace);
  const totalOf = (way: Preset) =>
    preset === way ? solution : solve(targets, recipesBy[way], ctx.imports, paceOf(way), state.speed);
  const totals: Record<Preset, Solution> = {
    standard: totalOf('standard'),
    machines: totalOf('machines'),
    ore: totalOf('ore'),
    custom: totalOf('custom'),
  };
  const { standard, machines: fewest, ore: least } = totals;
  const savesOre = least.ore < standard.ore;
  const isLeastOfBoth = savesOre && least.machines <= fewest.machines && least.machines < standard.machines;
  const isOwnMix = (way: Solution) =>
    Object.values(way.nodes).every((n) => n.made?.recipe === totals.custom.nodes[n.id]?.made?.recipe);
  const isInUse = (way: Solution) => preset === 'custom' && isOwnMix(way);
  // Only what keeps its promise is offered, and nothing that another way does just as well.
  const isWorthIt: Record<Preset, boolean> = {
    standard: true,
    machines: fewest.machines < standard.machines && !isLeastOfBoth && !isInUse(fewest),
    ore: savesOre && !isInUse(least),
    custom: hasOwnMix && ![standard, fewest, least].some(isOwnMix),
  };
  const ways = WAYS.filter(([way]) => isWorthIt[way] || way === preset).map(([way, name]) => ({
    way,
    name,
    total: totals[way],
  }));
  const differ = ways.some((w) => w.total.machines !== standard.machines || w.total.ore !== standard.ore);
  const isMixed =
    preset === 'custom' && Object.values(nodes).some((n) => n.made && n.made.recipe !== DEFAULT_RECIPE[n.id]);
  const showsMachines = ways.some((w) => w.total.machines !== standard.machines);
  const amountOf = (way: Preset, { machines: count, ore }: Solution) => {
    if (!showsMachines) return formatAmount(ore);
    return way === 'ore' && !isLeastOfBoth ? `${formatAmount(ore)} raw` : formatAmount(count);
  };

  return {
    isOpen: !narrow || state.setupOpen,
    toggle: () => planner.setState({ setupOpen: !state.setupOpen }),
    summary: {
      icons: goals.slice(0, 3).map((g) => itemIcon(g.id)),
      text: targets.map((g) => amountText(g.id, g.rate)).join(', '),
      note: alerts[0]?.text ?? `${countOf(solution.machines, 'machine')}, uses ${power} MW`,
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
        unit: g.id === POWER ? 'MW' : '/min',
        amountLabel: `${name} ${g.id === POWER ? 'in MW' : 'a minute'}`,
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
    waysUnit: showsMachines ? 'Machines' : 'Raw a minute',
    /** None as long as they all come to the same, such as without alternate recipes. */
    ways: (differ || isMixed ? ways : []).map(({ way, name, total }) => {
      const isOn = preset === way;
      return {
        name,
        isOn,
        amount: amountOf(way, total),
        pick: () => {
          if (!isOn) planner.change({ preset: way, pace: paceOf(way) });
        },
      };
    }),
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
    machinesNoun: nounFor(solution.machines, 'machine'),
    power,
    ore: wholeAmount(solution.ore),
    openPower: () => planner.openDialog('power'),
  };
}
