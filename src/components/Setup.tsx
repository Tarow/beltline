import type { Item, Part } from '../view';
import { AmountField } from './ui/fields';
import { RadioDot } from './ui/controls';
import { Icon } from './ui/Icon';
import { IconButton } from './ui/IconButton';
import { ItemIcon } from './ui/ItemIcon';

type SetupView = Part<'setup'>;

/** On a wide screen: always open, next to the chart. */
export function SetupPanel({ setup }: { setup: SetupView }) {
  return (
    <div class="setup float">
      <SetupContent setup={setup} />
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
      {setup.isOpen && (
        <div class="setup-unfolded">
          <SetupContent setup={setup} />
        </div>
      )}
    </div>
  );
}

function SetupContent({ setup }: { setup: SetupView }) {
  return (
    <>
      <h2 class="panel-title">What to make</h2>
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
            <h3>How to make it</h3>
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
        {setup.settings.map((setting) => (
          <button key={setting.name} type="button" class="ghost setting" onClick={setting.open}>
            <span>{setting.name}</span>
            <span class="soft small nowrap">{setting.value}</span>
          </button>
        ))}
      </div>

      {setup.spares.length > 0 && (
        <div class="spares">
          <h3>Left over each minute</h3>
          {setup.spares.map((spare) => (
            <button key={spare.name} type="button" class="ghost panel-row" onClick={spare.open}>
              <ItemIcon at={spare.icon} size={32} />
              <span class="grow">{spare.name}</span>
              <span class="strong">{spare.amount}</span>
            </button>
          ))}
          <p class="soft small">Store or use these, or their machines will stop.</p>
        </div>
      )}
      <Totals setup={setup} />
    </>
  );
}

function Goal({ goal }: { goal: Item<SetupView['goals']> }) {
  return (
    <div class="goal">
      <ItemIcon at={goal.icon} size={48} />
      <button
        type="button"
        class="ghost goal-name"
        onClick={goal.change}
        aria-label={`Change product, now ${goal.name}`}
      >
        <span>{goal.name}</span>
        <Icon name="chevron" />
      </button>
      <span class="goal-amount">
        <span class="stepper">
          <button type="button" class="filled" onClick={goal.less} disabled={goal.atMin} aria-label="Make less">
            <Icon name="minus" />
          </button>
          <AmountField text={goal.text} label={`${goal.name} a minute`} onType={goal.type} onCommit={goal.commit} />
          <button type="button" class="filled" onClick={goal.more} aria-label="Make more">
            <Icon name="plus" />
          </button>
        </span>
        <span class="soft small nowrap">/min</span>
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

/** What is missing, and what the whole factory takes. Stays in sight while the panel scrolls. */
function Totals({ setup }: { setup: SetupView }) {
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
          {setup.hiddenAlerts > 0 && <p class="soft small more-alerts">{`and ${setup.hiddenAlerts} more`}</p>}
        </div>
      )}
      <div aria-live="polite" class="total-row">
        <span>
          <span class="total">{setup.machines}</span>
          <span class="soft small nowrap">{setup.machinesNoun}</span>
        </span>
        <button
          type="button"
          class="ghost power-total"
          onClick={setup.openPower}
          aria-label={`Power, ${setup.power} MW, see where it goes`}
        >
          <span class="total">{setup.power}</span>
          <span class="soft small nowrap with-icon">
            MW power
            <Icon name="chevron" />
          </span>
        </button>
        <span>
          <span class="total">{setup.ore}</span>
          <span class="soft small nowrap">raw a minute</span>
        </span>
      </div>
    </div>
  );
}
