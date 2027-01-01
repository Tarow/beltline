import type { Item, Part } from '../view';
import { Was } from './Draft';
import { Faces } from './ui/Faces';
import { Icon } from './ui/Icon';
import { ItemIcon } from './ui/ItemIcon';

type ListView = Part<'list'>;

interface BuildListProps {
  list: ListView;
  isNarrow: boolean;
  /** The details cover part of the space, so the list makes room. */
  hasDetailsBeside: boolean;
}

export function BuildList({ list, isNarrow, hasDetailsBeside }: BuildListProps) {
  return (
    <div class={`list-page ${hasDetailsBeside ? 'has-details' : ''}`}>
      <section class="build-list float" aria-label="Build list">
        <div class="list-progress">
          <h2>{list.doneText}</h2>
          <span class="progress-bar">
            <span style={{ width: `${list.donePercent}%` }} />
          </span>
          {list.buildAll && (
            <button type="button" class="ghost" onClick={list.buildAll}>
              Mark all built
            </button>
          )}
        </div>
        <CarryList carry={list.carry} />
        {list.sources.length > 0 && (
          <>
            <h3 class="soft sources-title">{list.sourcesTitle}</h3>
            <div class="sources">
              {list.sources.map((source) => (
                <div key={source.name} class={`source ${source.isBuilt ? 'is-built' : ''}`}>
                  {source.toggle ? (
                    <Tick name={source.name} isOn={source.isBuilt} toggle={source.toggle} />
                  ) : (
                    <span class="no-tick" />
                  )}
                  <button type="button" class="ghost source-main" onClick={source.open}>
                    <ItemIcon at={source.icon} size={42} />
                    <span>
                      <span class="block strong tight step-name">
                        {source.name}{' '}
                        <span class="soft source-rate">
                          <Was was={source.was} />
                          {source.rate}
                        </span>
                      </span>
                      {source.what && <span class="block small soft">{source.what}</span>}
                      {source.shortage && <span class="block small alert-text">{source.shortage}</span>}
                    </span>
                    <Faces faces={source.readers} />
                    <span class="only-said">{source.saidReaders}</span>
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
        <div class="steps-header soft">
          <span>Build</span>
          {!isNarrow && (
            <>
              <span>Needs /min</span>
              <span>Makes /min</span>
            </>
          )}
        </div>
        {list.steps.map((step) => (
          <Step key={step.name} step={step} />
        ))}
        {list.unused.length > 0 && (
          <>
            <h3 class="soft sources-title">No longer used</h3>
            <div class="sources">
              {list.unused.map((step) => (
                <div key={step.name} class="source unused">
                  <ItemIcon at={step.icon} size={42} />
                  <span>
                    <span class="block strong tight">{step.name}</span>
                    <span class="block small soft">{step.what}</span>
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function CarryList({ carry }: { carry: ListView['carry'] }) {
  return (
    <div class="carry">
      <button type="button" class="filled carry-toggle" onClick={carry.toggle} aria-expanded={carry.isOpen}>
        <span class="grow strong">Parts to carry</span>
        <span class="soft small">{carry.summary}</span>
        <Icon name="chevron" />
      </button>
      {carry.isOpen && (
        <div class="carry-content">
          <div class="carry-items">
            {carry.items.map((item) => (
              <span key={item.name} class={`carry-item ${item.isDone ? 'is-done' : ''}`}>
                <ItemIcon at={item.icon} size={38} />
                <span>
                  <span class="block strong">{item.amount}</span>
                  <span class="small">{item.name}</span>
                </span>
              </span>
            ))}
          </div>
          {carry.note && <p class="soft small">{carry.note}</p>}
        </div>
      )}
    </div>
  );
}

function Tick({ name, isOn, toggle }: { name: string; isOn: boolean; toggle: () => void }) {
  return (
    <button
      type="button"
      class="step-tick"
      role="checkbox"
      aria-checked={isOn}
      aria-label={`${name} built`}
      onClick={toggle}
    >
      <span class="tick-box">{isOn && <Icon name="tick" />}</span>
    </button>
  );
}

function Step({ step }: { step: Item<ListView['steps']> }) {
  return (
    <div class={`step ${step.isBuilt ? 'is-built' : ''} ${step.isOpen ? 'is-open' : ''}`}>
      <Tick name={step.name} isOn={step.isBuilt} toggle={step.toggle} />
      <button type="button" class="ghost step-main" onClick={step.open}>
        <ItemIcon at={step.icon} size={42} />
        <span class="step-text">
          <span class="block strong tight step-name">{step.name}</span>
          <span class="soft small">{step.what}</span>
        </span>
        <Faces faces={step.readers} />
        <span class="only-said">{step.saidReaders}</span>
        <span class="step-needs">
          {step.needs.map((need) => (
            <span key={need.label} class="part-amount" title={need.label}>
              <ItemIcon at={need.icon} size={26} label={need.label} />
              {need.amount}
              <span class="lanes">{need.lanes}</span>
            </span>
          ))}
        </span>
        <span class="step-rate">
          <Was was={step.was} />
          {step.rate}
          <span class="only-said">{step.saidUnit}</span>
        </span>
      </button>
    </div>
  );
}
