import { SwitchTrack } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { ItemIcon } from '../ui/ItemIcon';
import type { MapView } from './FactoryMap';
import { MinerSettings } from './MinerSettings';
import { Spots } from './Spots';

interface MapPanelProps {
  map: MapView;
  isNarrow: boolean;
}

/** Next to the map, or below it on a small screen: where the factory is and which nodes it uses. */
export function MapPanel({ map, isNarrow }: MapPanelProps) {
  const { panel, save } = map;
  const { nodeActions } = panel;
  return (
    <section class={`float side ${isNarrow ? 'low' : ''}`} aria-label="This factory on the map">
      <h2>{panel.title}</h2>
      <p class={`soft lead ${panel.isLooking ? '' : 'held'}`}>{panel.lead}</p>
      {save && !save.known && (
        <div class="offer">
          <p class="soft small">See what stands already, and only get nodes with something left.</p>
          <button type="button" class="filled" onClick={save.upload}>
            Show my factories
          </button>
        </div>
      )}
      {map.spots.length > 0 && <Spots spots={map.spots} isNarrow={isNarrow} />}
      {panel.inMiddle && (
        <div class="acts keep">
          <button type="button" class="filled" onClick={panel.inMiddle}>
            Put it in the middle
          </button>
        </div>
      )}
      {panel.keepPlace && (
        <div class="acts keep">
          <button type="button" class="filled" onClick={panel.keepPlace}>
            Cancel
          </button>
        </div>
      )}
      {panel.isLooking && panel.needs.length > 0 && <h3>What it needs a minute</h3>}
      <Needs panel={panel} />
      {panel.water && <p class="soft water">{panel.water}</p>}
      {panel.findPlace && (
        <div class="acts">
          {nodeActions && (
            <>
              <button
                type="button"
                class="filled all"
                onClick={nodeActions.makeMost ?? undefined}
                disabled={!nodeActions.makeMost}
              >
                Make the most of these nodes
              </button>
              <button
                type="button"
                class="filled"
                onClick={nodeActions.pickNearest ?? undefined}
                disabled={!nodeActions.pickNearest}
              >
                Pick for me
              </button>
            </>
          )}
          <button type="button" class="filled" onClick={panel.findPlace}>
            Find another place
          </button>
          {panel.clearPlace && (
            <button type="button" class="filled" onClick={panel.clearPlace}>
              Remove from the map
            </button>
          )}
        </div>
      )}
      <MinerSettings miners={panel.miners} speeds={panel.speeds} />
      {panel.speeds && !panel.isLooking && <p class="soft water mining">{panel.mining}</p>}
      {panel.trades.length > 0 && <Trades panel={panel} />}
      <div class="part">
        <button
          type="button"
          class="switch-row"
          onClick={panel.allOres.toggle}
          role="switch"
          aria-checked={panel.allOres.isOn}
        >
          <span>Show other ores</span>
          <SwitchTrack isOn={panel.allOres.isOn} />
        </button>
        {panel.rings.length > 0 && (
          <ul class="node-key soft small" aria-label="Nodes on the map">
            {panel.rings.map((ring) => (
              <li key={ring.id}>
                <i data-use={ring.id} />
                {ring.name}
              </li>
            ))}
            <li>Faded: nothing left</li>
          </ul>
        )}
        <p class="soft fine">
          The dots under a node show how pure it is. Positions are for standard worlds, not ones started with random
          nodes.
        </p>
      </div>
      {save?.known && (
        <div class="part">
          <h3>Your save</h3>
          <p class="soft small">
            {save.known.name}. {save.known.text}
          </p>
          <div class="acts">
            <button type="button" class="filled" onClick={save.upload}>
              Change
            </button>
            <button type="button" class="filled" onClick={save.showParts}>
              Its parts
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function Needs({ panel }: { panel: MapView['panel'] }) {
  return (
    <>
      {panel.needs.map((need) => (
        <button
          key={need.name}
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
              <b>{need.text}</b>
            </span>
            {!panel.isLooking && (
              <span class="bar">
                <i
                  style={{ width: `${need.percent}%`, background: need.isCovered ? 'var(--good)' : 'var(--accent)' }}
                />
              </span>
            )}
          </span>
          {!panel.isLooking && (
            <span class={`good-text ${need.isCovered ? '' : 'is-hidden'}`}>
              <Icon name="tick" />
            </span>
          )}
        </button>
      ))}
    </>
  );
}

function Trades({ panel }: { panel: MapView['panel'] }) {
  return (
    <div class="part">
      <h3>Connected factories</h3>
      {panel.trades.map((trade, i) => (
        <button key={i} type="button" class="link ghost" onClick={trade.open}>
          <ItemIcon at={trade.icon} size={30} />
          <span>
            {trade.name}
            <span class="soft">{trade.text}</span>
            {trade.shortage && <span class="lack">{trade.shortage}</span>}
          </span>
          <b>{trade.distance}</b>
        </button>
      ))}
    </div>
  );
}
