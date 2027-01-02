import { paintTerrain } from '../map/paintTerrain';
import type { Viewport } from '../types';

/** The terrain of a map, painted on a canvas. */
export class TerrainCanvas {
  private canvas: HTMLCanvasElement | null = null;
  private painted: { key: string; paint: (canvas: HTMLCanvasElement) => void } | null = null;

  readonly ref = (canvas: HTMLCanvasElement | null) => {
    this.canvas = canvas;
    if (canvas) this.painted?.paint(canvas);
  };
  /** Paints together with everything else on the map, so the two never drift apart. */
  paint(view: Viewport, width: number, height: number, dark: boolean) {
    const key = JSON.stringify([view, width, height, dark]);
    if (this.painted?.key === key) return;
    this.painted = { key, paint: (canvas) => paintTerrain(canvas, view, width, height, dark) };
    if (this.canvas) this.painted.paint(this.canvas);
  }
}
