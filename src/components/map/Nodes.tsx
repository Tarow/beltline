import type { Part } from '../../view';
import { IconButton } from '../ui/IconButton';
import { ItemIcon } from '../ui/ItemIcon';
import { MinerSettings } from './MinerSettings';

/** Where the raw materials come from: how far the nodes are, and the miners on them. */
export function Nodes({ nodes }: { nodes: NonNullable<Part<'setup'>['nodes']> }) {
  const { lead, sharedText, mining, unneeded } = nodes;
  return (
    <div class="part">
      {mining && <MinerSettings mining={mining} />}
      {lead && <p class="soft small">{lead}</p>}
      {sharedText && <p class="alert-text small">{sharedText}</p>}
      {unneeded.length > 0 && (
        <div class="unneeded">
          <h3>Nodes not needed</h3>
          {unneeded.map((row) => (
            <div key={row.name} class="panel-row">
              <ItemIcon at={row.icon} size={32} />
              <span class="grow">{row.name}</span>
              <span class="soft small nowrap">{row.count}</span>
              <IconButton icon="cross" label={row.removeLabel} title="Remove" onClick={row.remove} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
