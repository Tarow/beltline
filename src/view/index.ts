import type { ItemId } from '../types';
import type { Planner } from '../planner/Planner';
import { buildAlerts } from './alerts';
import { buildBuildList } from './buildList';
import { buildChart } from './chart';
import { createContext } from './context';
import { buildDetails } from './details';
import { buildGear } from './dialogs/gear';
import { buildLimits } from './dialogs/limits';
import { buildMerge } from './dialogs/merge';
import { buildPicker } from './dialogs/picker';
import { buildPower } from './dialogs/power';
import { buildRecipeBook } from './dialogs/recipeBook';
import { buildGroup } from './dialogs/group';
import { buildHistory } from './dialogs/history';
import { buildOpenPlan, buildShare } from './dialogs/sharing';
import { buildSave } from './dialogs/save';
import { buildWorld } from './dialogs/world';
import { buildMap } from './map';
import { buildMissing } from './missing';
import { buildHeader, buildNav } from './navigation';
import { buildPlans } from './plans';
import { buildSettings } from './settings';
import { buildSetup } from './setup';
import { arrangeStage } from './stage';

/**
 * Turns the state into exactly what the components show: texts, amounts and actions. Only what is on screen is worked
 * out, everything else is null.
 */
export function buildView(planner: Planner) {
  const ctx = createContext(planner, planner.derive());
  const { state, tab, narrow, detailsBeside, open, width } = ctx;
  const stage = arrangeStage(ctx);
  const alerts = buildAlerts(ctx);

  const selectPart = (id: ItemId) => {
    // On the map, the nodes of an open part stand out instead.
    if (state.ore) planner.setState({ ore: null });
    if (open === id) {
      planner.close();
      return;
    }
    planner.focus.enterDetails();
    // A view that was moved by hand stays, so it only makes room for the details.
    const isMovedByHand = !!state.view && state.view !== 'fit' && tab === 'flow' && detailsBeside;
    const revealed = isMovedByHand ? stage.reveal(id, width - 412) : null;
    planner.openDetails(id, revealed ? { view: revealed } : {});
    if (planner.isOnMap && detailsBeside) planner.map.uncoverNodes(id);
  };

  const { dialog, toast } = state;
  const plan = !state.page;
  const map = planner.isOnMap ? buildMap(ctx) : null;
  return {
    rootRef: planner.window.rootRef,
    panel: planner.panel,
    isNarrow: narrow,
    isDark: ctx.dark,
    isDetailsBeside: detailsBeside,
    /** The world map, with all factories and not one plan. */
    isWorld: state.page === 'map',
    centre: map?.panel.overlay ? '50%' : stage.centre,
    setup: buildSetup(ctx, alerts, selectPart),
    nav: buildNav(ctx),
    header: buildHeader(ctx),
    guest: state.shared && plan ? { keep: () => planner.adopt(), close: () => planner.leave() } : null,
    plans: state.page === 'plans' ? buildPlans(ctx) : null,
    settings: state.page === 'settings' ? buildSettings(ctx) : null,
    missing: state.page === 'missing' ? buildMissing(ctx) : null,
    chart: plan && tab === 'flow' ? buildChart(ctx, stage, selectPart) : null,
    list: plan && tab === 'list' ? buildBuildList(ctx, selectPart) : null,
    map,
    details: open ? buildDetails(ctx, open) : null,
    picker: dialog === 'picker' ? buildPicker(ctx) : null,
    merge: dialog === 'merge' ? buildMerge(ctx) : null,
    book: dialog === 'book' ? buildRecipeBook(ctx) : null,
    limits: dialog === 'limits' ? buildLimits(ctx) : null,
    gear: dialog === 'gear' ? buildGear(ctx) : null,
    power: dialog === 'power' ? buildPower(ctx) : null,
    share: dialog === 'share' || dialog === 'shareAll' ? buildShare(ctx) : null,
    group: dialog === 'sharing' ? buildGroup(ctx) : null,
    history: dialog === 'history' ? buildHistory(ctx) : null,
    world: dialog === 'world' ? buildWorld(ctx) : null,
    save: dialog === 'import' ? buildSave(ctx) : null,
    openPlan: dialog === 'open' || dialog === 'invite' ? buildOpenPlan(ctx) : null,
    toast: toast && {
      text: toast.text,
      actionLabel: toast.action?.label ?? '',
      run: () => {
        planner.setState({ toast: null });
        toast.action?.run();
        planner.focus.rescue('[aria-label="How to make it"] [aria-pressed=true]');
      },
      dismiss: () => {
        planner.setState({ toast: null });
        planner.focus.rescue('.page-name');
      },
      hold: () => planner.holdToast(),
      release: () => planner.releaseToast(),
    },
  };
}

export type View = ReturnType<typeof buildView>;
/** One part of the view, for the component that shows it. */
export type Part<K extends keyof View> = NonNullable<View[K]>;
export type Item<T extends readonly unknown[]> = T[number];
