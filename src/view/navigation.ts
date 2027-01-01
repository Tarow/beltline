import type { Page, Tab } from '../planner/state';
import type { Planner } from '../planner/Planner';
import { writeRoute, type Route } from '../planner/routes';
import type { ViewContext } from './context';
import { buildCompany, TIGHT_WIDTH } from './people';
import { buildRenaming, listPlanActions } from './plans';
import { buildSwitcher, wayToShare } from './worlds';

const TABS: [Tab, string][] = [
  ['flow', 'Flowchart'],
  ['list', 'Build list'],
  ['map', 'Map'],
];
const PAGE_NAMES: Record<Page, string> = {
  plans: 'Plans',
  map: 'World map',
  settings: 'Settings',
  missing: 'Not found',
};

const linkTo = (planner: Planner, name: string, route: Route) => ({
  name,
  address: writeRoute(route),
  go: () => void planner.router.visit(route),
});

/** The places of the app, which are always in sight, which world this is, and who else is here. */
export function buildNav(ctx: ViewContext) {
  const { planner, state } = ctx;
  const place = state.page ?? 'plans';
  return {
    links: [
      {
        ...linkTo(planner, PAGE_NAMES.plans, { at: 'plans', world: planner.worlds.address }),
        icon: 'plans' as const,
        isOn: place === 'plans',
      },
      {
        ...linkTo(planner, PAGE_NAMES.map, { at: 'map', world: planner.worlds.address }),
        icon: 'map' as const,
        isOn: place === 'map',
      },
      {
        ...linkTo(planner, PAGE_NAMES.settings, { at: 'settings' }),
        icon: 'gear' as const,
        isOn: place === 'settings',
      },
    ],
    world: buildSwitcher(planner),
    company: buildCompany(ctx),
  };
}

/** Where this is, the ways to look at it, and what can be done with it. */
export function buildHeader(ctx: ViewContext) {
  const { planner, state, tab, narrow } = ctx;
  const { page } = state;
  const { isPlanOpen } = planner;
  const isOwn = isPlanOpen && !state.shared;
  const open = planner.sharing?.open;
  const isList = page === 'plans';
  const name = isPlanOpen ? planner.planName : PAGE_NAMES[page!];

  const listMore = () => {
    if (isPlanOpen) return state.shared ? null : listPlanActions(planner, planner.network.current());
    // Only a server keeps a history.
    return isList && open ? [{ name: 'History', run: () => void planner.history?.open() }] : null;
  };
  const share = () => {
    if (!page) return { label: 'Share', run: () => void planner.library.share() };
    const way = isList ? wayToShare(planner) : null;
    return way && { label: way.name, run: way.run };
  };
  /** The button is disabled after the last step. */
  const travel = (go: () => void, other: string) => () => {
    go();
    planner.focus.rescue(`[aria-label=${other}]`);
  };
  const choices = listMore();
  return {
    /** On a wide screen the main navigation leads to the same place. */
    parent:
      isPlanOpen && narrow ? linkTo(planner, PAGE_NAMES.plans, { at: 'plans', world: planner.worlds.address }) : null,
    name,
    rename: isOwn ? () => planner.library.startRenaming(state.planId, name) : null,
    renaming: isOwn ? buildRenaming(planner, state.planId) : null,
    /** While another world is on its way. */
    note: state.isOpeningWorld ? 'Opening the world.' : '',
    tabs: page
      ? []
      : TABS.filter(([planTab]) => planTab !== 'map' || !state.shared).map(([planTab, tabName]) => ({
          name: tabName,
          isOn: tab === planTab,
          go: () => planner.showTab(planTab),
        })),
    more: choices && { label: `More for ${name}`, choices },
    hasUndo: isPlanOpen,
    undo: planner.canUndo ? travel(() => planner.undo(), 'Redo') : null,
    redo: planner.canRedo ? travel(() => planner.redo(), 'Undo') : null,
    share: share(),
    isTight: ctx.width < TIGHT_WIDTH,
  };
}
