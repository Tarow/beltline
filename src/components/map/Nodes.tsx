import type { Part } from '../../view';
import { SwitchTrack } from '../ui/controls';
import { MinerSettings } from './MinerSettings';

/** Where the raw materials come from: how far the nodes are, and the miners on them. */
export function Nodes({ nodes }: { nodes: NonNullable<Part<'setup'>['nodes']> }) {
  const { lead, sharedText, picking, mining } = nodes;
  return (
    <div class="part">
      <MinerSettings mining={mining} />
      {picking && (
        <button type="button" class="switch-row" onClick={picking.toggle} role="switch" aria-checked={picking.isOn}>
          <span>Pick nodes for me</span>
          <SwitchTrack isOn={picking.isOn} />
        </button>
      )}
      {lead && <p class="soft small">{lead}</p>}
      {sharedText && <p class="alert-text small">{sharedText}</p>}
    </div>
  );
}
