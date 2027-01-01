import { useLayoutEffect, useRef } from 'preact/hooks';
import { trapFocus } from '../../planner/FocusKeeper';
import type { Item } from '../../view';
import { DraftBar } from '../Draft';
import { SwitchTrack } from '../ui/controls';
import { SearchField } from '../ui/fields';
import { Icon } from '../ui/Icon';
import { IconButton } from '../ui/IconButton';
import { ItemIcon } from '../ui/ItemIcon';
import type { MapView } from './FactoryMap';
import { MinerSettings } from './MinerSettings';
import { Spots } from './Spots';

type PanelView = MapView['panel'];

interface MapPanelProps {
  map: MapView;
  isNarrow: boolean;
}

/** Next to the map, or below it on a small screen. */
export function MapPanel({ map, isNarrow }: MapPanelProps) {
  const { panel } = map;
  const { overview, factory, allOres, overlay } = panel;
  const box = useRef<HTMLElement>(null);
  const overviewTop = useRef(0);
  const isOverview = !!overview && !overview.part;
  const content = overview?.part?.name ?? factory?.makes ?? '';
  // One takes the place of the other in the same panel. Only the overview is something to come back to.
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = isOverview ? overviewTop.current : 0;
  }, [isOverview, content, overlay?.isOpen]);
  if (overlay && !overlay.isOpen)
    return (
      <button type="button" class="float side-open" onClick={overlay.open} aria-expanded={false}>
        <Icon name="menu" />
        <span class="clip">{overlay.name}</span>
      </button>
    );
  const place = overlay ? 'is-overlay' : isNarrow ? 'low' : '';
  return (
    <>
      {overlay && <div class="side-backdrop" onClick={overlay.close} />}
      <section
        class={`float side ${place}`}
        aria-label="About the map"
        ref={box}
        onScroll={(e) => isOverview && (overviewTop.current = e.currentTarget.scrollTop)}
        onKeyDown={overlay ? trapFocus : undefined}
      >
        {overlay && <IconButton icon="cross" label="Close" class="side-close" onClick={overlay.close} />}
        {overview && <Overview overview={overview} />}
        {factory && <SelectedFactory factory={factory} spots={map.spots} settle={isNarrow ? null : map.settle} />}
        <div class="part">
          <button type="button" class="switch-row" onClick={allOres.toggle} role="switch" aria-checked={allOres.isOn}>
            <span>{allOres.name}</span>
            <SwitchTrack isOn={allOres.isOn} />
          </button>
          {panel.hasUnbuilt && (
            <p class="soft small map-key is-planned">
              <i /> Not fully built
            </p>
          )}
          {panel.hasUsedNodes && (
            <p class="soft small map-key">
              <i /> Used
            </p>
          )}
        </div>
      </section>
    </>
  );
}

type OverviewView = NonNullable<PanelView['overview']>;

function Overview({ overview }: { overview: OverviewView }) {
  if (overview.part) return <PartFactories part={overview.part} />;
  return (
    <>
      <h2>{overview.title}</h2>
      {overview.power && <p class="strong">{overview.power}</p>}
      <p class="soft lead">{overview.lead}</p>
      {overview.search && (
        <SearchField
          text={overview.search.text}
          label="Search factories"
          placeholder="Name, product or input"
          onType={overview.search.type}
        />
      )}
      {overview.emptyText && <p class="soft fine">{overview.emptyText}</p>}
      {overview.found?.map((group) => (
        <div key={group.title} class="map-matches">
          <h3>{group.title}</h3>
          {group.rows.map((row) => (
            <button key={row.id} type="button" class="link ghost" onClick={row.open}>
              <ItemIcon at={row.icon} size={30} />
              <span>
                {row.name}
                <span class="soft">{row.text}</span>
              </span>
            </button>
          ))}
        </div>
      ))}
      {overview.newPlan && (
        <button type="button" class="primary wide" onClick={overview.newPlan}>
          New plan
        </button>
      )}
      {overview.parts && <Parts parts={overview.parts} />}
    </>
  );
}

function Parts({ parts }: { parts: NonNullable<OverviewView['parts']> }) {
  const list = (rows: typeof parts.all, isShort: boolean) =>
    rows.map((row) => (
      <button key={row.name} type="button" class={`link ghost ${row.text ? '' : 'is-line'}`} onClick={row.open}>
        <ItemIcon at={row.icon} size={30} />
        <span>
          {row.name}
          {row.text && <span class="soft">{row.text}</span>}
        </span>
        <b class={isShort ? 'alert-text' : row.isQuiet ? 'soft' : ''}>{row.amount}</b>
      </button>
    ));
  return (
    <>
      {parts.short.length > 0 && (
        <div class="part">
          <h3>Short /min</h3>
          {list(parts.short, true)}
        </div>
      )}
      {parts.all.length > 0 && (
        <div class="part">
          <button type="button" class="ghost parts-fold" aria-expanded={parts.isOpen} onClick={parts.toggle}>
            <span class="grow strong">All parts</span>
            <span class="soft small">{parts.count}</span>
            <Icon name="chevron" />
          </button>
          {parts.isOpen && list(parts.all, false)}
        </div>
      )}
    </>
  );
}

function PartFactories({ part }: { part: NonNullable<OverviewView['part']> }) {
  return (
    <>
      <div class="part-title">
        <button type="button" class="icon-button ghost part-back" onClick={part.close} aria-label="All parts">
          <Icon name="back" />
        </button>
        <ItemIcon at={part.icon} size={36} />
        <h2>{part.name}</h2>
      </div>
      {part.groups.map((group) => (
        <div key={group.title} class="map-matches">
          <div class="split">
            <h3>{group.title}</h3>
            <b>{group.total}</b>
          </div>
          {group.rows.map((row) => (
            <button key={row.id} type="button" class="link ghost" onClick={row.open}>
              <ItemIcon at={row.icon} size={30} />
              <span>
                {row.name}
                <span class="soft">{row.rate}</span>
              </span>
              {row.text && <b class={row.isShort ? 'alert-text' : ''}>{row.text}</b>}
            </button>
          ))}
        </div>
      ))}
    </>
  );
}

interface SelectedFactoryProps {
  factory: FactoryView;
  spots: MapView['spots'];
  /** On a small screen, the button for it is on the map. */
  settle: MapView['settle'];
}
function SelectedFactory({ factory, spots, settle }: SelectedFactoryProps) {
  const { trial, makeMost } = factory;
  const hasRaws = factory.needs.length > 0 || factory.lead || factory.water;
  return (
    <>
      <h2>{factory.makes}</h2>
      {factory.progress && <p class="soft lead">{factory.progress}</p>}
      {factory.draft && <DraftBar draft={factory.draft} />}
      {trial && (
        <>
          <p class="soft lead">{trial.lead}</p>
          {spots.length > 0 && <Spots spots={spots} />}
          {trial.inMiddle && (
            <button type="button" class="filled wide" onClick={trial.inMiddle}>
              Put it in the middle
            </button>
          )}
          {settle && (
            <button type="button" class="primary wide" onClick={settle}>
              Place here
            </button>
          )}
        </>
      )}
      <button type="button" class={`${trial || factory.draft ? 'filled' : 'primary'} wide`} onClick={factory.open}>
        Open plan
      </button>
      {hasRaws && (
        <div class="part">
          <h3>Raw materials /min</h3>
          {factory.lead && <p class="soft lead">{factory.lead}</p>}
          {factory.sharedText && <p class="alert-text small">{factory.sharedText}</p>}
          {factory.needs.map((need) => (
            <Need key={need.name} need={need} />
          ))}
          {factory.water && <p class="soft water">{factory.water}</p>}
          {trial?.picking && (
            <button
              type="button"
              class="switch-row"
              onClick={trial.picking.toggle}
              role="switch"
              aria-checked={trial.picking.isOn}
            >
              <span>Pick nodes for me</span>
              <SwitchTrack isOn={trial.picking.isOn} />
            </button>
          )}
          {makeMost && (
            <div class="acts">
              <button type="button" class="filled" onClick={makeMost}>
                Max output
              </button>
            </div>
          )}
          {factory.mining && <MinerSettings mining={factory.mining} />}
        </div>
      )}
      {factory.imports.length > 0 && <Trades title="Imports /min" trades={factory.imports} />}
      {factory.exports.length > 0 && <Trades title="Exports /min" trades={factory.exports} />}
    </>
  );
}

type FactoryView = NonNullable<PanelView['factory']>;
interface NeedProps {
  need: Item<FactoryView['needs']>;
}
function Need({ need }: NeedProps) {
  /** What the nodes give of it, once there is a place. */
  const { use } = need;
  const isShort = use && !use.isCovered && !use.isUndecided;
  return (
    <button
      type="button"
      class={`need ${need.isOn ? 'on' : 'ghost'}`}
      onClick={need.toggle}
      aria-pressed={need.isOn}
      title="Show only this on the map"
    >
      <ItemIcon at={need.icon} size={34} />
      <span class="grow">
        <span class="split">
          <span class="ore" style={{ '--c': need.color }}>
            {need.name}
          </span>
          <b class={isShort ? 'alert-text' : use?.isUndecided ? 'soft' : ''}>{need.text}</b>
        </span>
        {use && (
          <span class="bar">
            <i style={{ width: `${use.percent}%`, background: use.isCovered ? 'var(--good)' : 'var(--accent)' }} />
          </span>
        )}
      </span>
      {use && (
        <span class={`good-text ${use.isCovered ? '' : 'is-hidden'}`}>
          <Icon name="tick" />
        </span>
      )}
    </button>
  );
}

function Trades({ title, trades }: { title: string; trades: FactoryView['imports'] }) {
  return (
    <div class="part">
      <h3>{title}</h3>
      {trades.map((trade, i) => {
        const content = (
          <>
            <ItemIcon at={trade.icon} size={30} />
            <span>
              {trade.name}
              <span class="soft">{trade.text}</span>
              {trade.shortage && <span class="block small alert-text">{trade.shortage}</span>}
            </span>
            <b>{trade.distance}</b>
          </>
        );
        return trade.open ? (
          <button key={i} type="button" class="link ghost" onClick={trade.open}>
            {content}
          </button>
        ) : (
          <div key={i} class="link">
            {content}
          </div>
        );
      })}
    </div>
  );
}
