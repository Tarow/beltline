import type { Viewport } from '../types';
import { NORTH, SPAN, TERRAIN, WEST } from '../data/world';

type Layer = keyof typeof TERRAIN;
const DAY: Record<Layer | 'edge', string> = {
  sea: '#D3E0E4',
  shore: '#A9CEDA',
  land: '#E2E1DA',
  up1: '#EAE9E3',
  up2: '#F2F1ED',
  up3: '#FBFBF9',
  edge: 'rgba(80,76,60,.16)',
};
const NIGHT: typeof DAY = {
  sea: '#1A2328',
  shore: '#28475A',
  land: '#2B2C2D',
  up1: '#343536',
  up2: '#3E3F40',
  up3: '#4A4B4C',
  edge: 'rgba(0,0,0,.35)',
};
/** The outlines are drawn on a square of this size. */
const OUTLINE_SIZE = 2500;

/**
 * Outlines are stored as corner points and drawn as curves through the middle of each side, so they stay smooth up close.
 */
const smoothPath = (outline: string) => {
  const path = new Path2D();
  outline.split('z').forEach((ring) => {
    const steps = ring.match(/-?\d+/g)?.map(Number);
    if (!steps) return;
    let x = 0;
    let y = 0;
    const corners: [number, number][] = [];
    for (let i = 0; i < steps.length; i += 2) corners.push([(x += steps[i]), (y += steps[i + 1])]);
    const middle = (a: [number, number], b: [number, number]): [number, number] => [
      (a[0] + b[0]) / 2,
      (a[1] + b[1]) / 2,
    ];
    path.moveTo(...middle(corners[corners.length - 1], corners[0]));
    corners.forEach((c, i) => path.quadraticCurveTo(...c, ...middle(c, corners[i + 1] ?? corners[0])));
    path.closePath();
  });
  return path;
};

let layers: [Layer, Path2D][] | null = null;
const terrainLayers = () =>
  (layers ??= (Object.entries(TERRAIN) as [Layer, string][]).map(([name, outline]) => [
    name,
    name === 'sea' ? new Path2D(outline) : smoothPath(outline),
  ]));

export function paintTerrain(canvas: HTMLCanvasElement, view: Viewport, width: number, height: number, dark: boolean) {
  const c = canvas.getContext('2d');
  if (!c) return;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const colors = dark ? NIGHT : DAY;
  const scale = (view.k * SPAN) / OUTLINE_SIZE;
  const w = Math.round(width * ratio);
  const h = Math.round(height * ratio);
  // Setting the size clears the canvas, so only when it changes.
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, w, h);
  c.setTransform(
    scale * ratio,
    0,
    0,
    scale * ratio,
    (view.x + WEST * view.k) * ratio,
    (view.y + NORTH * view.k) * ratio,
  );
  c.lineWidth = 0.8 / scale;
  c.lineJoin = 'round';
  c.strokeStyle = colors.edge;
  terrainLayers().forEach(([name, path]) => {
    c.fillStyle = colors[name];
    c.fill(path, 'evenodd');
    if (name !== 'sea' && name !== 'shore') c.stroke(path);
  });
  fadeEdges(c);
}

/** The known map ends in a square, which fades out instead. */
function fadeEdges(c: CanvasRenderingContext2D) {
  c.globalCompositeOperation = 'destination-out';
  const edges: [number, number, number, number][] = [
    [0, 0, 200, 0],
    [OUTLINE_SIZE, 0, 2455, 0],
    [0, 0, 0, 200],
    [0, OUTLINE_SIZE, 0, 2440],
  ];
  edges.forEach((edge) => {
    const gradient = c.createLinearGradient(...edge);
    gradient.addColorStop(0, '#000');
    gradient.addColorStop(1, 'transparent');
    c.fillStyle = gradient;
    c.fillRect(-9, -9, OUTLINE_SIZE + 18, OUTLINE_SIZE + 18);
  });
  c.globalCompositeOperation = 'source-over';
}
