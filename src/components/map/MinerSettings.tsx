import type { MapView } from './FactoryMap';

/** The kind of miner, and how fast it may run. */
export function MinerSettings({ miners, speeds }: Pick<MapView['panel'], 'miners' | 'speeds'>) {
  return (
    <>
      {miners && (
        <div class="split miner">
          <span>Miner</span>
          <span class="seg" role="group" aria-label="Miner">
            {miners.map((tier) => (
              <button key={tier.name} type="button" onClick={tier.pick} aria-pressed={tier.isOn}>
                {tier.name}
              </button>
            ))}
          </span>
        </div>
      )}
      {speeds && (
        <div class="split miner">
          <span>Speed</span>
          <span class="seg is-tight" role="group" aria-label="Speed of miners and extractors">
            {speeds.map((speed) => (
              <button key={speed.name} type="button" onClick={speed.pick} aria-pressed={speed.isOn}>
                {speed.name}
              </button>
            ))}
          </span>
        </div>
      )}
    </>
  );
}
