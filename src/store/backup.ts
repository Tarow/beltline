import { cleanUnlocked } from '../core/catalog';
import { isUsablePlan, type UncheckedPlan } from '../plan/content';
import type { Unlocked } from '../types';
import { cleanGear, type Gear, type StoredData } from './Store';

/** What a file holds. */
export interface Backup {
  plans: UncheckedPlan[];
  owned: Unlocked;
  gear: Gear;
}

export const writeBackup = ({ plans, owned, gear }: StoredData, indent = 1): string =>
  JSON.stringify({ plans, owned, gear }, null, indent);

/** Throws on anything that isn't a file of this app, or holds nothing. */
export function readBackup(text: string): Backup {
  return checkBackup(JSON.parse(text));
}
export function checkBackup(content: unknown): Backup {
  const data = content as { plans?: unknown; owned?: Unlocked; gear?: Partial<Gear> } | null;
  const plans = (Array.isArray(data?.plans) ? data.plans : []).filter(isUsablePlan);
  if (!plans.length) throw new Error('Nothing in this file');
  return { plans, owned: cleanUnlocked(data?.owned), gear: cleanGear(data?.gear) };
}
