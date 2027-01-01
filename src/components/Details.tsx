import { Fragment } from 'preact';
import { useContext, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { trapFocus } from '../planner/FocusKeeper';
import type { Item, Part } from '../view';
import { PanelContext } from './PanelContext';
import { Suppliers } from './Suppliers';
import { RadioDot, ShareBar, SwitchTrack } from './ui/controls';
import { AmountField } from './ui/fields';
import { Icon } from './ui/Icon';
import { IconButton } from './ui/IconButton';
import { ItemIcon } from './ui/ItemIcon';

type DetailsView = Part<'details'>;
type Recipe = Item<DetailsView['recipes']>;

/** On a small screen: on top of the page. */
export function DetailsSheet({ details }: { details: DetailsView }) {
  const { close } = useContext(PanelContext);
  return (
    <div class="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && close()} onKeyDown={trapFocus}>
      <Details details={details} isBeside={false} />
    </div>
  );
}

/** The panel about one part: where it comes from, how it is made and where it goes. */
export function Details({ details, isBeside }: { details: DetailsView; isBeside: boolean }) {
  const { focus, close } = useContext(PanelContext);
  const header = useRef<HTMLDivElement>(null);
  // One part leads to the next in the same panel.
  useLayoutEffect(() => {
    header.current!.parentElement!.scrollTop = 0;
  }, [details.name]);
  const { supplier, portion, suppliers, machines, generators, byproducts, makers, uses, customers, built } = details;
  return (
    <aside
      class={`details float appears ${isBeside ? 'is-beside' : ''}`}
      ref={focus.panelRef}
      tabIndex={-1}
      aria-label="Details"
    >
      <div class="details-header" ref={header}>
        <ItemIcon at={details.icon} size={60} />
        <div class="grow">
          <h2>{details.name}</h2>
          <span class="soft">
            {details.rate}
            {details.unit}
            {details.source}
          </span>
        </div>
        <IconButton icon="cross" label="Close" class="details-close" onClick={close} />
      </div>
      {supplier && (
        <button type="button" class="switch-row" role="switch" aria-checked={supplier.isOn} onClick={supplier.toggle}>
          <span>{supplier.name}</span>
          <SwitchTrack isOn={supplier.isOn} />
        </button>
      )}
      {portion && (
        <div class="portion">
          <span class="grow">
            <span class="block strong">Amount /min</span>
            <span class="block small soft tight">{portion.note}</span>
          </span>
          <AmountField text={portion.text} label="Import a minute" onType={portion.type} onCommit={portion.commit} />
        </div>
      )}
      {suppliers && <Suppliers suppliers={suppliers} />}
      {machines && <Machines machines={machines} />}
      {details.showNodes && (
        <button type="button" class="filled wide-button" onClick={details.showNodes}>
          Show nodes on the map
        </button>
      )}
      {generators && (
        <div class="machines">
          <div class="grow">
            <div class="strong">{generators.title}</div>
            <span class="soft small block">{generators.power}</span>
            {generators.extra && <span class="soft small block">{generators.extra}</span>}
          </div>
        </div>
      )}
      {details.hasRecipes && (
        <div class="stack">
          <h3>{details.recipeTitle}</h3>
          <Recipes key={details.name} recipes={details.recipes} />
        </div>
      )}
      {byproducts.length > 0 && (
        <div class="rows">
          <h3>Also makes</h3>
          {byproducts.map((part) => (
            <PartRow key={part.name} {...part} />
          ))}
        </div>
      )}
      {makers.length > 0 && (
        <div class="rows">
          <h3>By-product of</h3>
          {makers.map((part) => (
            <PartRow key={part.name} {...part} />
          ))}
        </div>
      )}
      {uses.rows.length > 0 && <Uses uses={uses} />}
      {customers && <Customers customers={customers} />}
      {built && (
        <button type="button" class="filled wide-button" onClick={built.toggle} aria-pressed={built.isOn}>
          {built.text}
        </button>
      )}
    </aside>
  );
}

function Machines({ machines }: { machines: NonNullable<DetailsView['machines']> }) {
  const { count } = machines;
  return (
    <div class="machines">
      <ItemIcon at={machines.icon} size={48} />
      <div class="grow">
        <div class="strong">{machines.title}</div>
        <span class="soft small block">{machines.clock}</span>
        <span class="soft small block">{machines.power}</span>
      </div>
      {count && (
        <span class="stepper is-large">
          <button
            type="button"
            class="filled"
            onClick={count.fewer ?? undefined}
            disabled={!count.fewer}
            aria-label="Fewer machines"
          >
            <Icon name="minus" />
          </button>
          <button type="button" class="filled" onClick={count.more} aria-label="More machines">
            <Icon name="plus" />
          </button>
        </span>
      )}
    </div>
  );
}

/** The ones to pick from, with those that aren't unlocked folded away. One that is used always shows. */
function Recipes({ recipes }: { recipes: Recipe[] }) {
  const [isOpen, setOpen] = useState(false);
  const extra = recipes.filter((r) => r.isExtra);
  const option = (recipe: Recipe) => (
    <Fragment key={recipe.name}>
      <RecipeOption recipe={recipe} />
      {recipe.unlock && (
        <button type="button" class="filled wide-button" onClick={recipe.unlock}>
          I have this recipe
        </button>
      )}
    </Fragment>
  );
  return (
    <>
      {recipes.filter((r) => !r.isExtra).map(option)}
      {extra.length > 0 && (
        <button type="button" class="ghost recipe-fold" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
          Not unlocked ({extra.length})
          <Icon name="chevron" />
        </button>
      )}
      {extra.filter((r) => isOpen || r.isOn).map(option)}
    </>
  );
}

function RecipeOption({ recipe }: { recipe: Recipe }) {
  const isInFold = recipe.isExtra && !recipe.isOn;
  return (
    <button type="button" class="option" onClick={recipe.pick} disabled={recipe.isStuck} aria-pressed={recipe.isOn}>
      <RadioDot isOn={recipe.isOn} />
      <span class="grow">
        <span class="recipe-title">
          <span class="strong">{recipe.name}</span>
          {recipe.isLocked && <span class={isInFold ? 'only-said' : 'soft recipe-tag'}>Not unlocked</span>}
        </span>
        {recipe.effect && (
          <span class={`clip small block ${recipe.isBetter ? 'good-text' : 'soft'}`}>{recipe.effect}</span>
        )}
        <span class="recipe-parts">
          <span class="recipe-inputs">
            {recipe.inputs.map((part) => (
              <PartAmount key={part.name} {...part} />
            ))}
            {recipe.byproducts.length > 0 && (
              <span class="soft part-amount">
                also makes
                {recipe.byproducts.map((part) => (
                  <PartAmount key={part.name} {...part} />
                ))}
              </span>
            )}
          </span>
          <span class="soft recipe-machine">{recipe.machine}</span>
        </span>
      </span>
    </button>
  );
}

function PartAmount({ icon, name, amount }: { icon: string; name: string; amount: string }) {
  return (
    <span class="part-amount" title={name}>
      <ItemIcon at={icon} size={26} label={name} />
      {amount}
    </span>
  );
}

function Uses({ uses }: { uses: DetailsView['uses'] }) {
  return (
    <div class="rows">
      <div class="rows-header">
        <h3>Used for</h3>
        <span class="lanes">{uses.total}</span>
      </div>
      {uses.rows.map((use) => (
        <button key={use.name} type="button" class="ghost details-row" onClick={use.open}>
          <ItemIcon at={use.icon} size={32} />
          <span class="grow">
            <span class="split">
              <span>{use.name}</span>
              <span class="strong nowrap">
                <span class="lanes">{use.lanes}</span>
                {use.amount}
              </span>
            </span>
            <ShareBar percent={use.share} color={use.color} />
          </span>
        </button>
      ))}
    </div>
  );
}

function Customers({ customers }: { customers: NonNullable<DetailsView['customers']> }) {
  return (
    <div class="rows">
      <div class="rows-header">
        <h3>{customers.title}</h3>
        <span class="small" style={{ color: customers.color }}>
          {customers.note}
        </span>
      </div>
      {customers.rows.map((row, i) => (
        <PartRow key={i} {...row} title="Open this plan" />
      ))}
    </div>
  );
}

interface PartRowProps {
  icon: string;
  name: string;
  amount: string;
  note?: string;
  title?: string;
  open: () => void;
}
function PartRow({ icon, name, amount, note, title, open }: PartRowProps) {
  return (
    <button type="button" class="ghost details-row" onClick={open} title={title}>
      <ItemIcon at={icon} size={32} />
      <span class="grow">
        <span class="block clip">{name}</span>
        {note && <span class="soft small block tight">{note}</span>}
      </span>
      <span class="strong">{amount}</span>
    </button>
  );
}
