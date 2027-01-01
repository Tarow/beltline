import type { Part } from '../../view';
import { MinerSettings } from './MinerSettings';

/** Where the raw materials come from: how far the nodes are, and the miners on them. */
export function Nodes({ nodes }: { nodes: NonNullable<Part<'setup'>['nodes']> }) {
  const { lead, sharedText, mining } = nodes;
  return (
    <div class="part">
      <MinerSettings mining={mining} />
      {lead && <p class="soft small">{lead}</p>}
      {sharedText && <p class="alert-text small">{sharedText}</p>}
    </div>
  );
}
