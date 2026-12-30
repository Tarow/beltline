import type { Part } from '../../view';

type RailwayView = NonNullable<Part<'map'>['railway']>;

/** Tracks and the train lines on them. Below everything else, so that pins stay easy to reach. */
export function RailwayLines({ railway }: { railway: RailwayView }) {
  const { k, tracks, lines } = railway;
  return (
    <svg class="map-lines railway" width="1" height="1" fill="none" aria-hidden="true">
      <g transform={`scale(${k})`}>
        {tracks && <path class="tracks" d={tracks} />}
        {lines.map((line, i) => (
          <g key={i} class="way">
            <path class="edge" d={line.path} />
            <path class="core" d={line.path} />
          </g>
        ))}
      </g>
    </svg>
  );
}

export function RailwayMarks({ railway }: { railway: RailwayView }) {
  const { lines, stations } = railway;
  return (
    <>
      {stations.map(({ name, x, y }, i) => (
        <span key={i} class="station" title={name} style={{ left: `${x}px`, top: `${y}px` }} />
      ))}
      {lines.map(
        ({ label }, i) =>
          label && (
            <span key={i} class="float road" style={{ left: `${label.x}px`, top: `${label.y}px` }}>
              <span class="clip">{label.name}</span>
            </span>
          ),
      )}
    </>
  );
}
