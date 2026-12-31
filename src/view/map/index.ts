import type { ViewContext } from '../context';
import { buildMapPanel } from './panel';
import { readScene } from './scene';
import { buildSurface } from './surface';

/** The page with the map of all factories, and the panel about the selected one. */
export function buildMap(ctx: ViewContext) {
  const scene = readScene(ctx);
  ctx.planner.map.frame = scene.frame;
  return { ...buildSurface(ctx, scene), panel: buildMapPanel(ctx, scene) };
}
