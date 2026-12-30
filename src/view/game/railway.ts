import { distance } from '../../map/terrain';
import type { Game } from '../../game/types';
import type { Point } from '../../types';

/** A train line needs this much room for its name, in pixels. */
const LABEL_ROOM = 170;

const lengthOf = (path: Point[]) => path.slice(1).reduce((sum, p, i) => sum + distance(path[i], p), 0);

/** Tracks, stations and train lines of the save, on the map. */
export function buildRailway(
  { tracks, lines, stations }: Game,
  { view: { k }, isClear }: { view: { k: number }; isClear: (p: Point) => boolean },
  /** What a name must not hide. */
  pins: Point[],
) {
  const toMap = (p: Point) => ({ x: p.x * k, y: p.y * k });
  const taken = pins.map(toMap);
  return {
    k,
    tracks: tracksPath(tracks),
    lines: lines
      .filter((line) => line.path.length > 1)
      .map(({ name, path }) => {
        const hasRoom = lengthOf(path) * k > LABEL_ROOM;
        const at = hasRoom
          ? placesOn(path)
              .map(toMap)
              .find((p) => isClear(p) && taken.every((o) => distance(o, p) > LABEL_ROOM / 2))
          : undefined;
        if (at) taken.push(at);
        return { path: pathOf(path), label: at ? { ...at, name } : null };
      }),
    stations: stations.map(({ name, at }) => ({ name: name || 'Station', ...toMap(at) })),
  };
}

const pathOf = (path: Point[]) => path.map(({ x, y }, i) => `${i ? 'L' : 'M'}${x} ${y}`).join('');
const tracksAsPath = new WeakMap<number[][], string>();
/** Tracks never change while they are on screen, and there can be thousands. */
function tracksPath(tracks: number[][]) {
  let path = tracksAsPath.get(tracks);
  if (path === undefined) {
    path = tracks.map((t) => `M${t[0]} ${t[1]}L${t.slice(2).join(' ')}`).join('');
    tracksAsPath.set(tracks, path);
  }
  return path;
}

/** Places along a line where its name can go, the middle first. */
function placesOn(path: Point[]): Point[] {
  const length = lengthOf(path);
  return [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8].map((part) => {
    let left = length * part;
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1], path[i]];
      const piece = distance(a, b);
      if (left <= piece && piece)
        return { x: a.x + ((b.x - a.x) * left) / piece, y: a.y + ((b.y - a.y) * left) / piece };
      left -= piece;
    }
    return path[path.length - 1];
  });
}
