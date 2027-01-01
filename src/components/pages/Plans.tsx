import type { ComponentChildren } from 'preact';
import { useContext } from 'preact/hooks';
import type { Item, Part } from '../../view';
import { MAX_NAME } from '../../plan/content';
import { PanelContext } from '../PanelContext';
import { ProductList, ProductSearch } from '../Products';
import { textOf } from '../ui/events';
import { SearchField } from '../ui/fields';
import { Icon } from '../ui/Icon';
import { ItemIcon } from '../ui/ItemIcon';
import { Menu } from '../ui/Menu';

type PlansView = Part<'plans'>;

export function Plans({ plans }: { plans: PlansView }) {
  const { note, deleted, first, search, factories, quick } = plans;
  return (
    <div class="page">
      {plans.text && <p class={plans.isFailing ? 'alert-text' : 'soft'}>{plans.text}</p>}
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
      {search && (
        <SearchField
          text={search.text}
          label="Search plans"
          placeholder="Name, product or input"
          onType={search.type}
        />
      )}
      {plans.emptyText && <p class="soft">{plans.emptyText}</p>}
      {factories.length > 0 && (
        <section class="plan-section" aria-label="Factories">
          <div class="plan-section-title">
            <h2>Factories</h2>
          </div>
          <ul class="plan-list float">
            {factories.map((row) => (
              <PlanRow key={row.id} row={row} plans={plans}>
                <Icons icons={row.icons} size={42} />
                <span class="grow">
                  <span class="block strong">
                    {row.name}
                    {row.isDraft && <span class="draft-tag">Changed</span>}
                  </span>
                  <span class="clip block small soft">{row.products}</span>
                  {row.status && (
                    <span class={`clip block small ${row.isShort ? 'alert-text' : 'soft'}`}>{row.status}</span>
                  )}
                </span>
              </PlanRow>
            ))}
          </ul>
        </section>
      )}
      {quick.length > 0 && (
        <section class="plan-section" aria-label="Quick plans">
          <div class="plan-section-title">
            <h2>Quick plans</h2>
            {plans.quickActions && <Menu label="More for quick plans" choices={plans.quickActions} />}
          </div>
          <ul class="plan-list float">
            {quick.map((row) => (
              <PlanRow key={row.id} row={row} plans={plans} isLine>
                <Icons icons={row.icons} size={30} />
                <span class="grow clip">
                  <span class="strong">{row.title}</span>{' '}
                  <span class="small soft">{[row.products, row.purpose].filter(Boolean).join(', ')}</span>
                </span>
              </PlanRow>
            ))}
          </ul>
          {plans.showAll && (
            <button type="button" class="ghost show-all" onClick={plans.showAll}>
              Show more
            </button>
          )}
        </section>
      )}
    </div>
  );
}

const Icons = ({ icons, size }: { icons: string[]; size: number }) => (
  <span class="plan-icons">
    {icons.map((icon) => (
      <ItemIcon key={icon} at={icon} size={size} />
    ))}
  </span>
);

interface PlanRowProps {
  row: Item<PlansView['factories']> | Item<PlansView['quick']>;
  plans: PlansView;
  isLine?: boolean;
  children: ComponentChildren;
}
function PlanRow({ row, plans, isLine = false, children }: PlanRowProps) {
  return (
    <li class="plan-row" data-plan={row.id}>
      {row.draft === null ? (
        <button type="button" class={`ghost plan-open ${isLine ? 'is-line' : ''}`} onClick={row.open}>
          {children}
        </button>
      ) : (
        <NameField text={row.draft} plans={plans} />
      )}
      {'tryOnMap' in row && row.draft === null && (
        <button type="button" class="ghost try-on-map" onClick={row.tryOnMap}>
          Try on map
        </button>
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
