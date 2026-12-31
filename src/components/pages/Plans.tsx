import { useContext } from 'preact/hooks';
import type { Item, Part } from '../../view';
import { MAX_NAME } from '../../plan/content';
import { PanelContext } from '../PanelContext';
import { ProductList, ProductSearch } from '../Products';
import { textOf } from '../ui/events';
import { Icon } from '../ui/Icon';
import { ItemIcon } from '../ui/ItemIcon';
import { Menu } from '../ui/Menu';

type PlansView = Part<'plans'>;

export function Plans({ plans }: { plans: PlansView }) {
  const { note, deleted, first } = plans;
  return (
    <div class="page">
      <p class={plans.isFailing ? 'alert-text' : 'soft'}>{plans.text}</p>
      <div class="page-actions">
        {first ? (
          <div class="search-field">
            <ProductSearch picker={first} />
          </div>
        ) : (
          <button type="button" class="primary" onClick={plans.startNew}>
            <Icon name="plus" />
            New plan
          </button>
        )}
        <button type="button" class="filled" onClick={plans.openOther}>
          Open a link or file
        </button>
      </div>
      {note && (
        <div role="status" class="page-note">
          {note}
        </div>
      )}
      {deleted && (
        <div role="status" class="page-note has-action">
          <span class="grow">{deleted.label}</span>
          <button type="button" class="ghost" onClick={deleted.undo}>
            Undo
          </button>
        </div>
      )}
      {first && (
        <div class="first-product float">
          <ProductList picker={first} />
        </div>
      )}
      {plans.rows.length > 0 && (
        <ul class="plan-list float">
          {plans.rows.map((row) => (
            <PlanRow key={row.id} row={row} plans={plans} />
          ))}
        </ul>
      )}
    </div>
  );
}

function PlanRow({ row, plans }: { row: Item<PlansView['rows']>; plans: PlansView }) {
  return (
    <li class="plan-row" data-plan={row.id}>
      {row.draft === null ? (
        <button type="button" class="ghost plan-open" onClick={row.open}>
          <span class="plan-icons">
            {row.icons.map((icon) => (
              <ItemIcon key={icon} at={icon} size={42} />
            ))}
          </span>
          <span class="grow">
            <span class="block strong">{row.name}</span>
            <span class="clip block small soft">{row.products}</span>
            {row.warning && <span class="clip block small alert-text">{row.warning}</span>}
          </span>
        </button>
      ) : (
        <NameField text={row.draft} plans={plans} />
      )}
      <Menu label={`More for ${row.name}`} choices={row.more} />
    </li>
  );
}

function NameField({ text, plans }: { text: string; plans: PlansView }) {
  const { focus } = useContext(PanelContext);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      plans.finishRenaming();
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      plans.cancelRenaming();
    }
  };
  return (
    <input
      type="text"
      class="name-field"
      ref={focus.inputRef}
      value={text}
      maxLength={MAX_NAME}
      aria-label="Plan name"
      onInput={(e) => plans.typeName(textOf(e))}
      onBlur={plans.finishRenaming}
      onKeyDown={onKeyDown}
    />
  );
}
