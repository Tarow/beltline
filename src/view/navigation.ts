import { isPlaced } from '../plan/content';
import type { Page, Tab } from '../planner/state';
import type { Planner } from '../planner/Planner';
import { writeRoute, type Route } from '../planner/routes';
import type { ViewContext } from './context';
import { buildCompany, TIGHT_WIDTH } from './people';
import { listPlanActions } from './plans';

const TABS: [Tab, string][] = [
  ['flow', 'Flowchart'],
  ['list', 'Build list'],
];
const PAGE_NAMES: Record<Page, string> = {
  plans: 'Plans',
  map: 'Map',
  settings: 'Settings',
  missing: 'Not found',
};

const linkTo = (planner: Planner, name: string, route: Route) => ({
  name,
  address: writeRoute(route),
  go: () => void planner.router.visit(route),
});

/** The places of the app, which are always in sight, and who else is here. */
export function buildNav(ctx: ViewContext) {
  const { planner, state } = ctx;
  const place = state.page ?? 'plans';
  return {
    links: [
      {
        ...linkTo(planner, PAGE_NAMES.plans, { at: 'plans', group: planner.groupId }),
        icon: 'plans' as const,
        isOn: place === 'plans',
      },
      {
        ...linkTo(planner, PAGE_NAMES.map, { at: 'map', group: planner.groupId, id: null }),
        icon: 'map' as const,
        isOn: place === 'map',
      },
      {
        ...linkTo(planner, PAGE_NAMES.settings, { at: 'settings' }),
        icon: 'gear' as const,
        isOn: place === 'settings',
      },
    ],
    company: buildCompany(ctx),
  };
}

/** Where this is, the ways to look at it, and what can be done with it. */
export function buildHeader(ctx: ViewContext) {
  const { planner, state, tab, narrow } = ctx;
  const { page } = state;
  const { group, isPlanOpen } = planner;
  const open = planner.sharing?.open;
  const plansName = open?.name ?? PAGE_NAMES.plans;
  const isList = page === 'plans';
  const name = isPlanOpen ? planner.planName : isList ? plansName : PAGE_NAMES[page!];

  const listMore = () => {
    if (isPlanOpen) return state.shared ? null : listPlanActions(planner, planner.network.current());
    // Only a server keeps a history.
    if (!isList || !open || !group) return null;
    return [
      { name: 'History', run: () => void planner.history?.open() },
      { name: 'Leave group', run: () => group.ask('leave') },
    ];
  };
  const share = () => {
    if (!page) return { label: 'Share', run: () => void planner.library.share() };
    // Without access there is no link to send.
    const canInvite = isList && open?.connection !== 'refused';
    return canInvite && group ? { label: open ? 'Invite' : 'Plan together', run: () => group.ask() } : null;
  };
  /** The button is disabled after the last step. */
  const travel = (go: () => void, other: string) => () => {
    go();
    planner.focus.rescue(`[aria-label=${other}]`);
  };
  const choices = listMore();
  const parent = page
    ? linkTo(planner, PAGE_NAMES.map, { at: 'map', group: planner.groupId, id: null })
    : linkTo(planner, plansName, { at: 'plans', group: planner.groupId });
  return {
    /** On a wide screen the main navigation leads to the same place, but doesn't say which group. */
    parent: isPlanOpen && (narrow || (open && !page)) ? parent : null,
    name,
    groups: isList ? buildGroups(ctx) : null,
    tabs: page
      ? []
      : TABS.map(([planTab, tabName]) => ({
          name: tabName,
          isOn: tab === planTab,
          go: () => planner.showTab(planTab),
        })),
    more: choices && { label: `More for ${name}`, choices },
    hasUndo: isPlanOpen,
    undo: planner.canUndo ? travel(() => planner.undo(), 'Redo') : null,
    redo: planner.canRedo ? travel(() => planner.redo(), 'Undo') : null,
    /** A plan from a link has to be kept first. */
    main:
      page || state.shared
        ? null
        : {
            label: isPlaced(state) ? 'Show on map' : 'Try on map',
            run: () => void planner.map.openFactory(state.planId),
          },
    share: share(),
    isTight: ctx.width < TIGHT_WIDTH,
  };
}

/** The way to the plans of other groups. Null in the version of the app without a server. */
function buildGroups({ planner, state }: ViewContext) {
  const { sharing, group } = planner;
  if (!sharing || !group) return null;
  const { open } = sharing;
  const others = [
    ...(open ? [{ id: null, name: 'My plans' }] : []),
    ...sharing.groups.filter((g) => g.id !== open?.id),
  ];
  return {
    /** While others are on their way. */
    note: state.sharingForm.isBusy && !state.dialog ? 'Opening the plans.' : '',
    choices: [
      ...others.map(({ id, name }) => ({ name, run: () => void group.switchTo(id) })),
      { name: 'Join with a link', run: () => planner.openDialog('open', 'input') },
    ],
  };
}
