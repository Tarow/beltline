import type { ViewContext } from '../context';
import { buildMapPanel } from './panel';
import { readScene } from './scene';
import { buildSurface } from './surface';

/** The map, of all factories or of one plan. */
export function buildMap(ctx: ViewContext) {
  const scene = readScene(ctx);
  ctx.planner.map.frame = scene.frame;
  return { ...buildSurface(ctx, scene), panel: buildMapPanel(ctx, scene) };
}
