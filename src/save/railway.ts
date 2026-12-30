import { distance } from '../map/terrain';
import { MAX_NAME } from '../plan/content';
import type { Point } from '../types';
import type { Game, TrainLine } from '../game/types';
import type { SavedGame } from './types';

/** Tracks that end this close to each other are taken to be joined, in metres. */
const JOINT = 3;
/** A station stands on its track, but not always on an end of a piece. */
const STATION_REACH = 40;
/** How far a drawn route may be off, which keeps it short. */
const TOLERANCE = 6;

const keyOf = ({ x, y }: Point) => `${Math.round(x / JOINT)},${Math.round(y / JOINT)}`;

interface Piece {
  to: string;
  length: number;
  points: Point[];
}
/** Which way tracks lead from every joint. */
function joinTracks(tracks: Point[][]) {
  const joints = new Map<string, { at: Point; ways: Piece[] }>();
  const near = ({ x, y }: Point) => {
    // The other side of a rounding border can be the same joint.
    for (const dx of [0, JOINT / 2, -JOINT / 2])
      for (const dy of [0, JOINT / 2, -JOINT / 2]) {
        const key = keyOf({ x: x + dx, y: y + dy });
        const joint = joints.get(key);
        if (joint && distance(joint.at, { x, y }) <= JOINT) return key;
      }
    const key = keyOf({ x, y });
    joints.set(key, { at: { x, y }, ways: [] });
    return key;
  };
  tracks.forEach((points) => {
    const [a, b] = [near(points[0]), near(points[points.length - 1])];
    const length = points.slice(1).reduce((sum, p, i) => sum + distance(points[i], p), 0);
    joints.get(a)!.ways.push({ to: b, length, points });
    joints.get(b)!.ways.push({ to: a, length, points: points.slice().reverse() });
  });
  return joints;
}
type Joints = ReturnType<typeof joinTracks>;

/** The shortest way along the tracks, or null if there is none. Signals and one-way tracks are not looked at. */
function routeBetween(joints: Joints, from: string, to: string): Point[] | null {
  const best = new Map<string, { length: number; back: string; points: Point[] }>([
    [from, { length: 0, back: '', points: [] }],
  ]);
  const open = new Set([from]);
  while (open.size) {
    let at = '';
    open.forEach((key) => {
      if (!at || best.get(key)!.length < best.get(at)!.length) at = key;
    });
    open.delete(at);
    if (at === to) break;
    const { length } = best.get(at)!;
    joints.get(at)!.ways.forEach((way) => {
      const known = best.get(way.to);
      if (known && known.length <= length + way.length) return;
      best.set(way.to, { length: length + way.length, back: at, points: way.points });
      open.add(way.to);
    });
  }
  if (!best.has(to)) return null;
  const pieces: Point[][] = [];
  for (let at = to; at !== from; at = best.get(at)!.back) pieces.unshift(best.get(at)!.points);
  return pieces.flatMap((points, i) => (i ? points.slice(1) : points));
}

/** Leaves out points that hardly bend the line. */
export function simplify(points: Point[]): Point[] {
  if (points.length < 3) return points;
  const [a, b] = [points[0], points[points.length - 1]];
  const length = distance(a, b);
  const off = (p: Point) =>
    length ? Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / length : distance(a, p);
  let far = 0;
  for (let i = 1; i < points.length - 1; i++) if (!far || off(points[i]) > off(points[far])) far = i;
  if (off(points[far]) <= TOLERANCE) return [a, b];
  return [...simplify(points.slice(0, far + 1)).slice(0, -1), ...simplify(points.slice(far))];
}

const nearest = (joints: Joints, at: Point) => {
  let best: string | null = null;
  joints.forEach((joint, key) => {
    const away = distance(joint.at, at);
    if (away <= STATION_REACH && (!best || away < distance(joints.get(best)!.at, at))) best = key;
  });
  return best;
};

/** The way of a train through all its stops and back to the first. */
function routeOf(stops: Point[], joints: Joints): Point[] {
  const legs = stops.map((from, i) => {
    const to = stops[(i + 1) % stops.length];
    const [a, b] = [nearest(joints, from), nearest(joints, to)];
    const route = a && b ? routeBetween(joints, a, b) : null;
    return route?.length ? simplify(route) : [from, to];
  });
  // There and back again is the same way twice.
  return (stops.length === 2 ? legs.slice(0, 1) : legs).flat().map(({ x, y }) => ({
    x: Math.round(x),
    y: Math.round(y),
  }));
}

/** The railway of a save. Trains with the same timetable are one line. */
export function readRailway({ stations, trains, tracks }: SavedGame): Pick<Game, 'stations' | 'lines' | 'tracks'> {
  const joints = joinTracks(tracks);
  const lines = new Map<string, TrainLine>();
  trains.forEach((train) => {
    const key = train.stops.join();
    if (train.stops.length < 2 || lines.has(key)) return;
    const stops = train.stops.map((i) => stations[i]);
    const names = [...new Set(stops.map((s) => s.name || 'a station'))];
    lines.set(key, {
      name: (train.name || names.slice(0, 2).join(' to ')).slice(0, MAX_NAME),
      path: routeOf(stops, joints),
    });
  });
  return {
    stations: stations.map(({ name, x, y }) => ({ name, at: { x, y } })),
    lines: [...lines.values()],
    tracks: tracks.map((points) => points.flatMap(({ x, y }) => [Math.round(x), Math.round(y)])),
  };
}
