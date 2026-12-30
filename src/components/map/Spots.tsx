import type { MapView } from './FactoryMap';

/** The suggested places, as they are numbered on the map. */
export function Spots({ spots, isNarrow }: { spots: MapView['spots']; isNarrow: boolean }) {
  return (
    <div class="spots">
      {spots.map((spot) => (
        <div key={spot.number} class={`choice ${spot.isOn ? 'on' : ''}`}>
          <button type="button" class="look" onClick={spot.look} aria-pressed={spot.isOn}>
            <span class="num">{spot.number}</span>
            <span>
              <b>{spot.name}</b>
              <span class="soft">{spot.text}</span>
              {spot.way && <span class="soft">{spot.way}</span>}
            </span>
          </button>
          {spot.isOn && !isNarrow && (
            <button type="button" class="primary main" onClick={spot.build}>
              Build here
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
