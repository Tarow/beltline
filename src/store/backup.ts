import { cleanUnlocked } from '../core/catalog';
import { cleanName, isUsablePlan, newId, type UncheckedPlan } from '../plan/content';
import type { Unlocked } from '../types';
import { cleanGear, type Gear } from './gear';
import type { WorldContent } from './world';
import { FIRST_NAME } from './WorldIndex';

/** One world in a file. */
export interface BackupWorld {
  id: string;
  name: string;
  plans: UncheckedPlan[];
  owned: Unlocked;
  gear: Gear;
}

export const writeBackup = (worlds: (WorldContent & { id: string; name: string })[], indent = 1): string =>
  JSON.stringify({ worlds }, null, indent);

/** Throws on anything that isn't a file of this app, or holds nothing. */
export function readBackup(text: string): BackupWorld[] {
  return checkBackup(JSON.parse(text));
}
export function checkBackup(content: unknown): BackupWorld[] {
  const data = content as { worlds?: unknown } | null;
  const worlds = (Array.isArray(data?.worlds) ? data.worlds : []) as (Partial<Record<string, unknown>> | null)[];
  const checked = worlds.flatMap((world) => {
    if (!Array.isArray(world?.plans)) return [];
    const { id, name, plans, owned, gear } = world;
    return [
      {
        id: typeof id === 'string' && /^[\w-]{1,60}$/.test(id) ? id : newId(),
        name: cleanName(name) || FIRST_NAME,
        plans: (plans as unknown[]).filter(isUsablePlan),
        owned: cleanUnlocked(owned as Unlocked | undefined),
        gear: cleanGear(gear as Partial<Gear> | undefined),
      },
    ];
  });
  if (!checked.length) throw new Error('Nothing in this file');
  return checked;
}
