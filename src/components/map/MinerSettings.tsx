import { ChoiceGroup } from '../ui/controls';
import type { MapView } from './FactoryMap';

type Mining = NonNullable<NonNullable<MapView['panel']['factory']>['mining']>;

/** The kind of miner, and how fast it may run. Folded away, because one choice mostly does for good. */
export function MinerSettings({ mining }: { mining: Mining }) {
  const { title, summary, miners, speeds, text } = mining;
  return (
    <details class="miners">
      <summary>
        <span>{title}</span>
        <span class="soft small">{summary}</span>
      </summary>
      {miners && (
        <div class="miner">
          <ChoiceGroup label="Miner" class="is-small" choices={miners} />
        </div>
      )}
      <div class="miner">
        <ChoiceGroup label="Speed of miners and extractors" class="is-small" choices={speeds} />
      </div>
      {text && <p class="soft water">{text}</p>}
    </details>
  );
}
