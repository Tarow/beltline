import type { Part } from '../view';
import { AmountField } from './ui/fields';
import { Icon } from './ui/Icon';

type SuppliersView = NonNullable<Part<'details'>['suppliers']>;

/** The factories a part can come from. Several can be ticked, each with an amount. */
export function Suppliers({ suppliers }: { suppliers: SuppliersView }) {
  const { options, none, total, order, visits, start } = suppliers;
  return (
    <div role="group" aria-label="Which factory" class="stack suppliers">
      {none && <p class="soft small">{none}</p>}
      {options.map((option) => (
        <div key={option.id} class={`supplier ${option.isOn ? 'is-on' : ''}`}>
          <button type="button" class="option" onClick={option.pick} role="checkbox" aria-checked={option.isOn}>
            <span class="tick-box">{option.isOn && <Icon name="tick" />}</span>
            <span class="grow">
              <span class="block strong clip">{option.name}</span>
              {option.about && <span class="block small soft tight">{option.about}</span>}
              {option.note && (
                <span class="block small" style={{ color: option.color }}>
                  {option.note}
                </span>
              )}
            </span>
          </button>
          {option.take && (
            <span class="supplier-take">
              <span class="small soft" aria-hidden="true">
                Take
              </span>
              <AmountField
                text={option.take.text}
                label={`Take a minute from ${option.name}`}
                placeholder="Rest"
                onType={option.take.type}
                onCommit={option.take.commit}
              />
            </span>
          )}
        </div>
      ))}
      {total && (
        <p class="strong" role="status" style={{ color: total.color }}>
          {total.text}
        </p>
      )}
      {order && (
        <button type="button" class="primary supply-action" onClick={order.run}>
          {order.text}
        </button>
      )}
      {start && (
        <button type="button" class="filled supply-action" onClick={start.run}>
          <Icon name="plus" />
          <span class="clip">{start.text}</span>
        </button>
      )}
      {visits.map((visit) => (
        <button key={visit.text} type="button" class="filled supply-action" onClick={visit.run}>
          <span class="clip">{visit.text}</span>
        </button>
      ))}
    </div>
  );
}
