import type { Part } from '../../view';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/Icon';
import { ItemIcon } from '../ui/ItemIcon';

/** Picks the factory that makes a part from now on. */
export function Move({ move }: { move: Part<'move'> }) {
  const { title, isDraft, start, rows } = move;
  return (
    <Dialog title={title} width={480}>
      {isDraft ? (
        <p class="dialog-page">This factory has changes. Keep or discard them first.</p>
      ) : (
        <div class="dialog-list">
          <button type="button" class="ghost move-row" onClick={start.pick}>
            <span class="move-new">
              <Icon name="plus" />
            </span>
            <span class="grow">
              <span class="block strong">{start.name}</span>
              {start.about && <span class="block small soft">{start.about}</span>}
            </span>
          </button>
          {rows.map((row) => (
            <button
              key={row.id}
              type="button"
              class="ghost move-row"
              onClick={row.pick ?? undefined}
              disabled={!row.pick}
            >
              <ItemIcon at={row.icon} size={36} />
              <span class="grow">
                <span class="block strong clip">{row.name}</span>
                <span class="block small soft">{row.about}</span>
                {row.note && <span class="block small">{row.note}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </Dialog>
  );
}
