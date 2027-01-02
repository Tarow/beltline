import { useLayoutEffect, useRef } from 'preact/hooks';
import { trapFocus } from '../../planner/FocusKeeper';
import { SearchField } from '../ui/fields';
import { Icon } from '../ui/Icon';
import { IconButton } from '../ui/IconButton';
import { ItemIcon } from '../ui/ItemIcon';
import type { MapView } from './FactoryMap';

type PanelView = MapView['panel'];

interface MapPanelProps {
  map: MapView;
  isNarrow: boolean;
}

/** What the factories of the world make and use, next to the map, on top of it or below it. */
export function WorldPanel({ map, isNarrow }: MapPanelProps) {
  const { panel } = map;
  const { overview, picked, overlay } = panel;
  const box = useRef<HTMLElement>(null);
  const overviewTop = useRef(0);
  const isOverview = !!overview && !overview.part;
  const content = overview?.part?.name ?? picked?.title ?? '';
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
        {picked && <Picked picked={picked} />}
        <MapKey panel={panel} />
      </section>
    </>
  );
}

/** What the signs on the map mean. */
function MapKey({ panel }: { panel: PanelView }) {
  const { hasUnbuilt, hasUsedNodes } = panel;
  if (!hasUnbuilt && !hasUsedNodes) return null;
  return (
    <div class="part">
      {hasUnbuilt && (
        <p class="soft small map-key is-planned">
          <i /> Not fully built
        </p>
      )}
      {hasUsedNodes && (
        <p class="soft small map-key">
          <i /> Used
        </p>
      )}
    </div>
  );
}

/** The nodes that were selected for a new factory. */
function Picked({ picked }: { picked: NonNullable<PanelView['picked']> }) {
  return (
    <>
      <h2>{picked.title}</h2>
      {picked.miner && <p class="soft lead">{picked.miner}</p>}
      {picked.rows.map((row) => (
        <div key={row.name} class="link">
          <ItemIcon at={row.icon} size={30} />
          <span>
            {row.name}
            <span class="soft">{row.text}</span>
          </span>
          <b>{row.amount}</b>
        </div>
      ))}
      <div class="stack-buttons">
        <button type="button" class="filled wide" onClick={picked.clear}>
          Clear
        </button>
      </div>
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
