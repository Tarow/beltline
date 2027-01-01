import { BELT_SPEEDS, PIPE_SPEEDS } from '../data/buildCosts';
import { DEFAULT_MINER } from '../plan/content';
import type { MinerTier } from '../types';

/** What every plan goes by. */
export interface Gear {
  /** Best belt and pipe the player can build. 0 is not set. */
  belt: number;
  pipe: number;
  /** What new plans start with. Each plan then has its own. */
  miner: MinerTier;
}
export const NO_GEAR: Gear = { belt: 0, pipe: 0, miner: DEFAULT_MINER };

export const cleanGear = (gear?: Partial<Gear>): Gear => ({
  belt: Number.isInteger(gear?.belt) && BELT_SPEEDS[gear!.belt! - 1] ? gear!.belt! : 0,
  pipe: Number.isInteger(gear?.pipe) && PIPE_SPEEDS[gear!.pipe! - 1] ? gear!.pipe! : 0,
  miner: gear?.miner === 1 || gear?.miner === 3 ? gear.miner : DEFAULT_MINER,
});
