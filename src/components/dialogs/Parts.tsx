import type { Item, Part } from '../../view';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/Icon';
import { ItemIcon } from '../ui/ItemIcon';
import { SearchField } from '../ui/fields';

type PartsView = Part<'parts'>;

/** Every part in the save with its totals. A row unfolds into the factories behind it. */
export function Parts({ parts }: { parts: PartsView }) {
  return (
    <Dialog title="Parts in your save" width={720} scrolls>
      <div class="dialog-page parts">
        <p class="soft small">{parts.lead}</p>
        <SearchField text={parts.query} label="Find a part" placeholder="Find a part" onType={parts.search} />
        {parts.rows.length > 0 && (
          <div class="parts-columns soft small" aria-hidden="true">
            <span>Made</span>
            <span>Used</span>
            <span>Free</span>
            <span>Short</span>
          </div>
        )}
        {parts.rows.map((row) => (
          <PartTotals key={row.id} row={row} />
        ))}
        {parts.emptyText && <p class="soft parts-empty">{parts.emptyText}</p>}
      </div>
    </Dialog>
  );
}

function PartTotals({ row }: { row: Item<PartsView['rows']> }) {
  return (
    <div class={`part-total ${row.isOpen ? 'is-open' : ''}`}>
      <button type="button" class="ghost part-total-main" onClick={row.toggle} aria-expanded={row.isOpen}>
        <ItemIcon at={row.icon} size={36} />
        <span class="part-total-name strong">{row.name}</span>
        <Icon name="chevron" />
        <Amount label="made" amount={row.made} />
        <Amount label="used" amount={row.used} />
        <Amount label="free" amount={row.free} class="good-text" />
        <Amount label="short" amount={row.short} class="alert-text strong" />
      </button>
      {row.shares.map((share) => (
        <div key={share.id} class="part-share">
          <span class="clip strong">{share.name}</span>
          {share.notes.map((note) => (
            <span key={note.text} class="small" style={{ color: note.color }}>
              {note.text}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

function Amount({ label, amount, class: className = '' }: { label: string; amount: string; class?: string }) {
  return (
    <span class={`part-total-amount ${className}`}>
      {amount || <span class="soft">0</span>}
      <span class="hidden-text"> {label}</span>
    </span>
  );
}
