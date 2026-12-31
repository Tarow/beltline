import type { Item } from '../../view';
import { SwitchTrack } from '../ui/controls';
import { SearchField } from '../ui/fields';
import { Icon } from '../ui/Icon';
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
  const { overview, search, factory, allOres } = panel;
  return (
    <section class={`float side ${isNarrow ? 'low' : ''}`} aria-label="About the map">
      {overview && <Overview overview={overview} />}
      {search && <Search search={search} spots={map.spots} isNarrow={isNarrow} />}
      {factory && <SelectedFactory factory={factory} />}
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
            <i /> Used by another factory
          </p>
        )}
        <p class="soft fine">Standard nodes only, not randomized.</p>
      </div>
    </section>
  );
}

function Overview({ overview }: { overview: NonNullable<PanelView['overview']> }) {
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
    </>
  );
}

interface SearchProps {
  search: NonNullable<PanelView['search']>;
  spots: MapView['spots'];
  isNarrow: boolean;
}
function Search({ search, spots, isNarrow }: SearchProps) {
  return (
    <>
      <h2>Where to build?</h2>
      <p class="soft lead">{search.lead}</p>
      {spots.length > 0 && <Spots spots={spots} isNarrow={isNarrow} />}
      {search.inMiddle && (
        <div class="acts keep">
          <button type="button" class="filled" onClick={search.inMiddle}>
            Put it in the middle
          </button>
        </div>
      )}
      {search.keepPlace && (
        <div class="acts keep">
          <button type="button" class="filled" onClick={search.keepPlace}>
            Cancel
          </button>
        </div>
      )}
      {search.needs.length > 0 && <h3>Raw materials /min</h3>}
      {search.needs.map((need) => (
        <Need key={need.name} need={need} />
      ))}
      {search.mining && <MinerSettings mining={search.mining} />}
    </>
  );
}

function SelectedFactory({ factory }: { factory: NonNullable<PanelView['factory']> }) {
  const { pickNearest, makeMost } = factory;
  const hasRaws = factory.needs.length > 0 || factory.lead || factory.water;
  return (
    <>
      <h2>{factory.makes}</h2>
      <p class="soft lead">{factory.progress}</p>
      <button type="button" class="primary wide" onClick={factory.open}>
        Open plan
      </button>
      {hasRaws && (
        <div class="part">
          <h3>Raw materials /min</h3>
          {factory.lead && <p class="soft lead">{factory.lead}</p>}
          {factory.sharedText && <p class="alert-text small">{factory.sharedText}</p>}
          {factory.needs.map((need) => (
            <Need key={need.name} need={need} use={need} />
          ))}
          {factory.water && <p class="soft water">{factory.water}</p>}
          {(pickNearest || makeMost) && (
            <div class="acts">
              {pickNearest && (
                <button type="button" class="filled" onClick={pickNearest}>
                  Pick for me
                </button>
              )}
              {makeMost && (
                <button type="button" class="filled" onClick={makeMost}>
                  Match the nodes
                </button>
              )}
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
  need: Item<NonNullable<PanelView['search']>['needs']>;
  /** What the nodes give of it, once the factory has a place. */
  use?: Pick<Item<FactoryView['needs']>, 'isCovered' | 'isUndecided' | 'percent'>;
}
function Need({ need, use }: NeedProps) {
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
