import { cleanGame } from '../game/clean';
import type { Game } from '../game/types';
import { cleanUnlocked } from '../core/catalog';
import { isUsablePlan, type UncheckedPlan } from '../plan/content';
import type { Unlocked } from '../types';
import { cleanGear, type Gear, type StoredData } from './Store';

/** What a file holds. */
export interface Backup {
  plans: UncheckedPlan[];
  game: Game | null;
  owned: Unlocked;
  gear: Gear;
}

export const writeBackup = ({ plans, game, owned, gear }: StoredData, indent = 1): string =>
  JSON.stringify({ plans, game, owned, gear }, null, indent);

/** Throws on anything that isn't a file of this app, or holds nothing. */
export function readBackup(text: string): Backup {
  return checkBackup(JSON.parse(text));
}
export function checkBackup(content: unknown): Backup {
  const data = content as { plans?: unknown; game?: unknown; owned?: Unlocked; gear?: Partial<Gear> } | null;
  const plans = (Array.isArray(data?.plans) ? data.plans : []).filter(isUsablePlan);
  const game = cleanGame(data?.game);
  if (!plans.length && !game) throw new Error('Nothing in this file');
  return { plans, game, owned: cleanUnlocked(data?.owned), gear: cleanGear(data?.gear) };
}
