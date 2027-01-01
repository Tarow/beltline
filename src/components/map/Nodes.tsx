import type { Part } from '../../view';
import { SwitchTrack } from '../ui/controls';
import { MinerSettings } from './MinerSettings';

/** Where the raw materials come from: how far the nodes are, and the miners on them. */
export function Nodes({ nodes }: { nodes: NonNullable<Part<'setup'>['nodes']> }) {
  const { lead, sharedText, picking, mining } = nodes;
  return (
    <>
      {lead && <p class="soft small nodes-lead">{lead}</p>}
      {sharedText && <p class="alert-text small">{sharedText}</p>}
      {picking && (
        <button type="button" class="switch-row" onClick={picking.toggle} role="switch" aria-checked={picking.isOn}>
          <span>Pick nodes for me</span>
          <SwitchTrack isOn={picking.isOn} />
        </button>
      )}
      <MinerSettings mining={mining} />
    </>
  );
}
