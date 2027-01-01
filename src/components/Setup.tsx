import type { ComponentChildren } from 'preact';
import type { Item, Part } from '../view';
import { DraftBar, Was } from './Draft';
import { AmountField } from './ui/fields';
import { RadioDot, SettingButtons } from './ui/controls';
import { Icon } from './ui/Icon';
import { IconButton } from './ui/IconButton';
import { ItemIcon } from './ui/ItemIcon';

type SetupView = Part<'setup'>;

/** On a wide screen: always open, next to the chart. */
export function SetupPanel({ setup }: { setup: SetupView }) {
  return (
    <div class="setup float">
      <SetupContent setup={setup}>{setup.draft && <DraftBar draft={setup.draft} />}</SetupContent>
    </div>
  );
}

/** On a small screen: folded into one line until it is needed. */
export function SetupDrawer({ setup }: { setup: SetupView }) {
  const { summary } = setup;
  return (
    <div class="setup-drawer float">
      <button type="button" class="setup-summary" onClick={setup.toggle} aria-expanded={setup.isOpen}>
        <span class="icon-row">
          {summary.icons.map((icon) => (
            <ItemIcon key={icon} at={icon} size={38} />
          ))}
        </span>
        <span class="grow">
          <span class="clip strong block">{summary.text}</span>
          <span class={`clip small block ${summary.isAlert ? 'alert-text' : 'soft'}`}>{summary.note}</span>
        </span>
        <Icon name="chevron" />
      </button>
      {setup.draft && !setup.isOpen && <DraftBar draft={setup.draft} />}
      {setup.isOpen && (
        <div class="setup-unfolded">
          <SetupContent setup={setup} />
          {/* Not above the fields, which would move away from under a finger. */}
          {setup.draft && <DraftBar draft={setup.draft} />}
        </div>
      )}
    </div>
  );
}

/** @param children what stays in sight with the totals */
function SetupContent({ setup, children }: { setup: SetupView; children?: ComponentChildren }) {
  return (
    <>
      <h2 class="only-said">What to make</h2>
      <div class="goals">
        {setup.goals.map((goal, i) => (
          // By place, so that changing the product keeps the button that has the focus.
          <Goal key={i} goal={goal} />
        ))}
      </div>
      <button type="button" class="filled add-goal" onClick={setup.addGoal}>
        <Icon name="plus" />
        Add product
      </button>

      {setup.ways.length > 0 && (
        <>
          <div class="ways-header soft small">
            <h3>Recipes</h3>
            <span>{setup.waysUnit}</span>
          </div>
          <div role="group" aria-label="How to make it" class="choice-group ways">
            {setup.ways.map((way) => (
              <button key={way.name} type="button" aria-pressed={way.isOn} onClick={way.pick}>
                <RadioDot isOn={way.isOn} isSmall />
                <span class="grow">{way.name}</span>
                <span class="strong">{way.amount}</span>
              </button>
            ))}
          </div>
        </>
      )}
      <div class="settings">
        <SettingButtons settings={setup.settings} />
      </div>

      <InOut title="In /min" rows={setup.ins} />
      <InOut title="Out /min" rows={setup.outs} />
      <Totals setup={setup}>{children}</Totals>
    </>
  );
}

function InOut({ title, rows }: { title: string; rows: SetupView['ins'] }) {
  if (!rows.length) return null;
  return (
    <div class="in-out">
      <h3>{title}</h3>
      {rows.map((row) => {
        const content = (
          <>
            <ItemIcon at={row.icon} size={32} />
            <span class="grow">
              <span class="split">
                <span class="tight">{row.name}</span>
                <span class="strong nowrap">
                  <Was was={row.was} />
                  {row.amount}
                </span>
              </span>
              {row.note && <span class="block small soft tight">{row.note}</span>}
              {row.shortage && <span class="block small alert-text tight">{row.shortage}</span>}
            </span>
          </>
        );
        return row.open ? (
          <button key={row.name} type="button" class="ghost panel-row" onClick={row.open}>
            {content}
          </button>
        ) : (
          <div key={row.name} class="panel-row">
            {content}
          </div>
        );
      })}
    </div>
  );
}

function Goal({ goal }: { goal: Item<SetupView['goals']> }) {
  return (
    <div class="goal">
      <ItemIcon at={goal.icon} size={48} />
      <span class="goal-title">
        <button
          type="button"
          class="ghost goal-name"
          onClick={goal.change}
          aria-label={`Change product, now ${goal.name}`}
        >
          <span>{goal.name}</span>
          <Icon name="chevron" />
        </button>
        {goal.was && <span class="soft small nowrap">was {goal.was}</span>}
      </span>
      <span class="goal-amount">
        <span class="stepper">
          <button type="button" class="filled" onClick={goal.less} disabled={goal.atMin} aria-label="Make less">
            <Icon name="minus" />
          </button>
          <AmountField text={goal.text} label={goal.amountLabel} onType={goal.type} onCommit={goal.commit} />
          <button type="button" class="filled" onClick={goal.more} aria-label="Make more">
            <Icon name="plus" />
          </button>
        </span>
        <span class="soft small nowrap">{goal.unit}</span>
      </span>
      {goal.drop && (
        <IconButton
          icon="cross"
          label={`Remove ${goal.name}`}
          title={`Remove ${goal.name}`}
          class="goal-drop soft"
          onClick={goal.drop}
        />
      )}
      {goal.powers && <span class="soft small goal-powers">{goal.powers}</span>}
    </div>
  );
}

const WasTotal = ({ was }: { was: string }) => (was ? <span class="soft small nowrap block">was {was}</span> : null);

/** What is missing, and what the whole factory takes. Stays in sight while the panel scrolls. */
function Totals({ setup, children }: { setup: SetupView; children?: ComponentChildren }) {
  return (
    <div class="totals">
      {setup.alerts.length > 0 && (
        <div role="status" class="alerts">
          {setup.alerts.map((alert) => (
            <button key={alert.text} type="button" class="ghost panel-row" onClick={alert.go}>
              <ItemIcon at={alert.icon} size={32} />
              <span class="grow">
                <span class="block strong alert-text">{alert.text}</span>
                {alert.note && <span class="block small soft clip">{alert.note}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
      <div aria-live="polite" class="total-row">
        <span>
          <span class="total">{setup.machines}</span>
          <span class="soft small nowrap">{setup.machinesNoun}</span>
          <WasTotal was={setup.was.machines} />
        </span>
        <button
          type="button"
          class="ghost power-total"
          onClick={setup.openPower}
          aria-label={`Power, ${setup.power} MW, see where it goes`}
        >
          <span class="total">{setup.power}</span>
          <span class="soft small nowrap with-icon">
            MW
            <Icon name="chevron" />
          </span>
          <WasTotal was={setup.was.power} />
        </button>
        <span>
          <span class="total">{setup.ore}</span>
          <span class="soft small nowrap">raw/min</span>
          <WasTotal was={setup.was.ore} />
        </span>
      </div>
      {children}
    </div>
  );
}
