import type { Part } from '../../view';
import { Dialog } from '../ui/Dialog';
import { AmountField } from '../ui/fields';
import { ItemIcon } from '../ui/ItemIcon';

export function Limits({ limits }: { limits: Part<'limits'> }) {
  return (
    <Dialog title="Raw materials you have" width={520} intro="How much of each you can get a minute.">
      <div class="dialog-body limits">
        {limits.rows.map((row) => (
          <label key={row.name} class="limit">
            <ItemIcon at={row.icon} size={42} />
            <span class="grow">
              <span class="block strong tight">{row.name}</span>
              <span class="small" style={{ color: row.color }}>
                {row.note}
              </span>
            </span>
            <AmountField
              text={row.text}
              label={`${row.name} you have a minute`}
              placeholder="Plenty"
              onType={row.type}
              onCommit={row.commit}
            />
            <span class="soft small">/min</span>
          </label>
        ))}
      </div>
      <div class="limits-result">
        <p aria-live="polite" class={limits.isStale ? 'is-stale' : ''}>
          {limits.text}
        </p>
        <button type="button" class="primary" onClick={limits.apply} disabled={!limits.canApply}>
          Make as much as possible
        </button>
      </div>
    </Dialog>
  );
}
