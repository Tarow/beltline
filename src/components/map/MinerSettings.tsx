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
        <div class="split miner">
          <span>Miner</span>
          <ChoiceGroup label="Miner" class="is-small" choices={miners} />
        </div>
      )}
      <div class="split miner">
        <span>Speed</span>
        <ChoiceGroup label="Speed of miners and extractors" class="is-small is-tight" choices={speeds} />
      </div>
      {text && <p class="soft water mining">{text}</p>}
    </details>
  );
}
