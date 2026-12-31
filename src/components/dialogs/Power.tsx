import type { Part } from '../../view';
import { ChoiceGroup, ShareBar } from '../ui/controls';
import { Dialog } from '../ui/Dialog';
import { ItemIcon } from '../ui/ItemIcon';

export function Power({ power }: { power: Part<'power'> }) {
  return (
    // On small screens the summary can take two lines, so it always has room for them and nothing jumps.
    <Dialog title="Power" width={560} intro={<span class="power-summary">{power.summary}</span>}>
      <div class="speeds">
        {power.speeds.length > 0 && <Speeds speeds={power.speeds} />}
        {power.note && <p class="soft small">{power.note}</p>}
        {power.byHand && (
          <p class="by-hand">
            <span class="strong">{power.byHand.text}</span>
            <button type="button" class="ghost" onClick={power.byHand.reset}>
              Reset
            </button>
          </p>
        )}
      </div>
      <div class="dialog-list has-line power-steps">
        {power.steps.map((step) => (
          <button key={step.name} type="button" class="ghost power-step" onClick={step.open}>
            <ItemIcon at={step.icon} size={36} />
            <span class="grow">
              <span class="split strong">
                <span>{step.name}</span>
                <span class="nowrap">{step.power}</span>
              </span>
              <span class="soft small">{step.what}</span>
              <ShareBar percent={step.share} />
            </span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}

function Speeds({ speeds }: { speeds: Part<'power'>['speeds'] }) {
  return (
    <>
      <h3>Run machines at up to</h3>
      <ChoiceGroup label="Run machines at up to" class="is-tall" choices={speeds}>
        {(speed) => (
          <>
            <span class="soft">{speed.machines}</span>
            <span class="soft">{speed.power}</span>
          </>
        )}
      </ChoiceGroup>
      <p class="soft small">
        Above 100%, each machine needs 1 to 3 power shards. To speed up a single step, pick it below and take machines
        away.
      </p>
    </>
  );
}
