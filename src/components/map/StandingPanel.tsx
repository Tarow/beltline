import type { Item, Part } from '../../view';
import { Icon } from '../ui/Icon';
import { ItemIcon } from '../ui/ItemIcon';

type StandingView = NonNullable<Part<'map'>['standing']>;

/** What the save says about a factory. Nothing here can be changed. */
export function StandingPanel({ standing, isNarrow }: { standing: StandingView; isNarrow: boolean }) {
  const { pace, power, makes, uses, machines } = standing;
  return (
    <section class={`float side ${isNarrow ? 'low' : ''}`} aria-label="A factory from your save">
      <button type="button" class="ghost back-link soft small" onClick={standing.back}>
        <Icon name="back" />
        Back to the plan
      </button>
      <h2 class="standing-title" tabIndex={-1}>
        {standing.name}
      </h2>
      <p class="soft lead">
        {standing.count}. {power}
      </p>
      {pace && (
        <p class="small" style={{ color: pace.color }}>
          {pace.text}
        </p>
      )}
      <Amounts title="Makes a minute" parts={makes} />
      <Amounts title="Needs a minute" parts={uses} />
      {machines.length > 0 && (
        <details class="part standing">
          <summary>Machines</summary>
          {machines.map((row, i) => (
            <div key={i} class="standing-part">
              {row.icon && <ItemIcon at={row.icon} size={30} />}
              <span class="grow">
                {row.name}
                {row.note && <span class="block soft small">{row.note}</span>}
              </span>
              <b>{row.count}</b>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}

type Amount = Item<StandingView['uses']> & Partial<Pick<Item<StandingView['makes']>, 'free' | 'color'>>;
function Amounts({ title, parts }: { title: string; parts: Amount[] }) {
  if (!parts.length) return null;
  return (
    <div class="part">
      <h3>{title}</h3>
      {parts.map(({ icon, name, amount, where, free, color }) => (
        <div key={name} class="standing-part">
          <ItemIcon at={icon} size={30} />
          <span class="grow">
            {name}
            {where && <span class="block soft small">{where}</span>}
            {free && (
              <span class="block small" style={{ color }}>
                {free}
              </span>
            )}
          </span>
          <b>{amount}</b>
        </div>
      ))}
    </div>
  );
}
