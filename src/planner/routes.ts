import type { ItemId } from '../types';
import type { Tab } from './state';

/** Where someone is in the app. `world` is the one in the address, which everyone who shares it has in common. */
export type Route =
  | { at: 'plan'; world: string; id: string; tab: Tab; part?: ItemId | null }
  | { at: 'plans'; world: string }
  /** The map with all factories. */
  | { at: 'map'; world: string }
  | { at: 'settings' }
  /** Something that isn't in the app. */
  | { at: 'missing' };

const WORLD = 'w';
/** This also comes where the id of a plan would. No plan has it for an id. */
const MAP = 'map';
const TAB_NAMES: Record<Tab, string> = { flow: 'flowchart', list: 'list', map: MAP };
const readTab = (name: string | undefined) => (Object.keys(TAB_NAMES) as Tab[]).find((tab) => TAB_NAMES[tab] === name);

const decode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** The part of the address after the page itself, such as "#/w/xyz/abc/flowchart" or "#/w/xyz/map". */
export function writeRoute(route: Route): string {
  const pathOf = (): string[] => {
    if (route.at === 'missing' || route.at === 'settings') return [route.at];
    const world = [WORLD, route.world];
    if (route.at === 'plans') return world;
    return route.at === 'map' ? [...world, MAP] : [...world, route.id, TAB_NAMES[route.tab]];
  };
  const part = 'part' in route && route.part ? `?part=${encodeURIComponent(route.part)}` : '';
  return `#/${pathOf().map(encodeURIComponent).join('/')}${part}`;
}

/** Null for an address without a view, such as a plan link. */
export function readRoute(hash: string): Route | null {
  if (!hash.startsWith('#/')) return null;
  const [path, query = ''] = hash.slice(2).split('?');
  const [place, world, id, tab] = path.split('/').filter(Boolean).map(decode);
  if (place === 'settings') return { at: 'settings' };
  if (place !== WORLD || !world) return { at: 'missing' };
  if (!id) return { at: 'plans', world };
  if (id === MAP) return { at: 'map', world };
  const part = new URLSearchParams(query).get('part');
  return { at: 'plan', world, id, tab: readTab(tab) ?? 'flow', part };
}
/** The world in the address of the page, if there is one. */
export const addressedWorld = () => {
  const route = typeof location === 'undefined' ? null : readRoute(location.hash);
  return route && 'world' in route ? route.world : null;
};

export const withoutPart = (address: string) => address.split('?')[0];
