import type { Part } from '../../view';
import { InOut } from '../InOut';
import { SwitchTrack } from '../ui/controls';
import type { MapView } from './FactoryMap';
import { Nodes } from './Nodes';
import { Spots } from './Spots';

/** Where a quick plan can go. On the map itself, because the panel is the same in every view of a plan. */
export function Places({ map }: { map: MapView }) {
  const { places } = map.panel;
  if (!places) return null;
  const { picking } = places;
  return (
    <div class="places float" role="group" aria-label="Places for this plan">
      <div class="places-head">
        <p class="soft lead">{places.lead}</p>
        {picking && (
          <button type="button" class="switch-row" onClick={picking.toggle} role="switch" aria-checked={picking.isOn}>
            <span>Pick nodes for me</span>
            <SwitchTrack isOn={picking.isOn} />
          </button>
        )}
      </div>
      {map.spots.length > 0 && <Spots spots={map.spots} />}
      {places.inMiddle && (
        <button type="button" class="filled wide" onClick={places.inMiddle}>
          Put it in the middle
        </button>
      )}
    </div>
  );
}

/** On a small screen, what belongs to the map is below it. The rest of the plan is folded away above. */
export function BelowMap({ setup }: { setup: Part<'setup'> }) {
  const rows = setup.ins.flatMap((r) => (r.showNodes ? [{ ...r, open: r.showNodes }] : []));
  if (!rows.length && !setup.nodes) return null;
  return (
    <section class="float side low" aria-label="About the map">
      <InOut title="Nodes /min" rows={rows} />
      {setup.nodes && <Nodes nodes={setup.nodes} />}
    </section>
  );
}
