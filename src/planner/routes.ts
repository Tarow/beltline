import type { ItemId } from '../types';
import type { Tab } from './state';

/** Where someone is in the app. `group` is the id of a group, or null for the plans of this browser. */
export type Route =
  | { at: 'plan'; group: string | null; id: string; tab: Tab; part?: ItemId | null }
  | { at: 'plans'; group: string | null }
  /** `id` is the selected factory, if there is one. */
  | { at: 'map'; group: string | null; id: string | null }
  | { at: 'settings' }
  /** Something that isn't in the app. */
  | { at: 'missing' };

const TAB_NAMES: Record<Tab, string> = { flow: 'flowchart', list: 'list' };
/** In the address of a group, this comes where the id of a plan would. No plan has it for an id. */
const MAP = 'map';
const readTab = (name: string | undefined) => (Object.keys(TAB_NAMES) as Tab[]).find((tab) => TAB_NAMES[tab] === name);

const decode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** The part of the address after the page itself, such as "#/plans/abc/flowchart" or "#/shared/xyz/map/abc". */
export function writeRoute(route: Route): string {
  const pathOf = (): string[] => {
    if (route.at === 'missing' || route.at === 'settings') return [route.at];
    if (route.at === 'map') {
      const map = route.group === null ? [MAP] : ['shared', route.group, MAP];
      return route.id ? [...map, route.id] : map;
    }
    const plans = route.group === null ? ['plans'] : ['shared', route.group];
    return route.at === 'plans' ? plans : [...plans, route.id, TAB_NAMES[route.tab]];
  };
  const part = 'part' in route && route.part ? `?part=${encodeURIComponent(route.part)}` : '';
  return `#/${pathOf().map(encodeURIComponent).join('/')}${part}`;
}

/** Null for an address without a view, such as a plan link. */
export function readRoute(hash: string): Route | null {
  if (!hash.startsWith('#/')) return null;
  const [path, query = ''] = hash.slice(2).split('?');
  const [place, ...steps] = path.split('/').filter(Boolean).map(decode);
  const part = new URLSearchParams(query).get('part');
  if (place === 'settings') return { at: 'settings' };
  if (place === MAP) return { at: 'map', group: null, id: steps[0] ?? null };
  const group = place === 'shared' ? steps.shift() : null;
  if ((place !== 'plans' && place !== 'shared') || group === undefined) return { at: 'missing' };
  const [id, tab] = steps;
  if (place === 'shared' && id === MAP) return { at: 'map', group, id: tab ?? null };
  return id ? { at: 'plan', group, id, tab: readTab(tab) ?? 'flow', part } : { at: 'plans', group };
}

export const withoutPart = (address: string) => address.split('?')[0];
