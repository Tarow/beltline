import { useEffect, useReducer } from 'preact/hooks';
import type { Planner } from '../planner/Planner';
import { buildView, type View } from '../view';
import { Arrivals } from './Arrivals';
import { BuildList } from './BuildList';
import { Details, DetailsSheet } from './Details';
import { Gear } from './dialogs/Gear';
import { History } from './dialogs/History';
import { Save } from './dialogs/Save';
import { Limits } from './dialogs/Limits';
import { Merge } from './dialogs/Merge';
import { OpenPlan } from './dialogs/OpenPlan';
import { Power } from './dialogs/Power';
import { ProductPicker } from './dialogs/ProductPicker';
import { RecipeBook } from './dialogs/RecipeBook';
import { Group } from './dialogs/Group';
import { Share } from './dialogs/Share';
import { World } from './dialogs/World';
import { Flowchart } from './Flowchart';
import { GuestBar } from './GuestBar';
import { Missing } from './Missing';
import { FactoryMap } from './map/FactoryMap';
import { WorldPanel } from './map/MapPanel';
import { BelowMap } from './map/PlanOnMap';
import { PanelContext } from './PanelContext';
import { MainNav, PageHeader } from './Navigation';
import { Plans } from './pages/Plans';
import { Settings } from './pages/Settings';
import { SetupDrawer, SetupPanel } from './Setup';
import { Toast } from './Toast';

export function App({ planner }: { planner: Planner }) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    // Several changes in one go are drawn once.
    let isQueued = false;
    planner.onChange = () => {
      if (isQueued) return;
      isQueued = true;
      queueMicrotask(() => {
        isQueued = false;
        redraw(undefined);
      });
    };
    // For what changed before this ran.
    redraw(undefined);
    return () => {
      planner.onChange = () => {};
    };
  }, [planner]);
  return <Screen view={buildView(planner)} />;
}

/** The whole app, drawn from its view and nothing else. */
function Screen({ view }: { view: View }) {
  const { panel, isNarrow, isDark, setup, map, chart, list, details } = view;
  const isPlan = !!(chart || list || (map && !view.isWorld));
  return (
    <PanelContext.Provider value={panel}>
      <div
        class={`fp ${isNarrow ? 'is-narrow' : 'is-wide'}`}
        data-theme={isDark ? 'dark' : 'light'}
        ref={view.rootRef}
        style={{ '--centre': view.centre }}
      >
        <MainNav nav={view.nav} isNarrow={isNarrow} />
        <PageHeader header={view.header} company={view.nav.company} world={view.nav.world} isNarrow={isNarrow} />
        {view.guest && <GuestBar guest={view.guest} />}
        <main class="screen">
          {isNarrow && isPlan && (
            <div class="top">
              <SetupDrawer setup={setup} />
            </div>
          )}
          {view.plans && <Plans plans={view.plans} />}
          {view.settings && <Settings settings={view.settings} />}
          {view.missing && <Missing missing={view.missing} />}
          {chart && <Flowchart chart={chart} isNarrow={isNarrow} />}
          {map && (
            <>
              <FactoryMap map={map} />
              {view.isWorld && <WorldPanel map={map} isNarrow={isNarrow} />}
              {isPlan && isNarrow && <BelowMap setup={setup} />}
            </>
          )}
          {list && <BuildList list={list} isNarrow={isNarrow} hasDetailsBeside={!!details && view.isDetailsBeside} />}
          {!isNarrow && isPlan && <SetupPanel setup={setup} />}
          {!isNarrow && details && <Details details={details} isBeside={view.isDetailsBeside} />}
        </main>
        {isNarrow && details && <DetailsSheet details={details} />}
        <OpenDialog view={view} />
        {view.nav.company && <Arrivals faces={view.nav.company.faces} />}
        {view.toast && <Toast toast={view.toast} />}
      </div>
    </PanelContext.Provider>
  );
}

function OpenDialog({ view }: { view: View }) {
  if (view.picker) return <ProductPicker picker={view.picker} />;
  if (view.merge) return <Merge merge={view.merge} />;
  if (view.book) return <RecipeBook book={view.book} />;
  if (view.limits) return <Limits limits={view.limits} />;
  if (view.gear) return <Gear gear={view.gear} />;
  if (view.power) return <Power power={view.power} />;
  if (view.share) return <Share share={view.share} />;
  if (__SYNC__ && view.group) return <Group group={view.group} />;
  if (__SYNC__ && view.history) return <History history={view.history} />;
  if (view.world) return <World world={view.world} />;
  if (view.save) return <Save save={view.save} />;
  if (view.openPlan) return <OpenPlan openPlan={view.openPlan} />;
  return null;
}
