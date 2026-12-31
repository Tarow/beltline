import { ChoiceGroup } from '../ui/controls';
import type { MapView } from './FactoryMap';

/** The kind of miner, and how fast it may run. */
export function MinerSettings({ miners, speeds }: Pick<MapView['panel'], 'miners' | 'speeds'>) {
  return (
    <>
      {miners && (
        <div class="split miner">
          <span>Miner</span>
          <ChoiceGroup label="Miner" class="is-small" choices={miners} />
        </div>
      )}
      {speeds && (
        <div class="split miner">
          <span>Speed</span>
          <ChoiceGroup label="Speed of miners and extractors" class="is-small is-tight" choices={speeds} />
        </div>
      )}
    </>
  );
}
