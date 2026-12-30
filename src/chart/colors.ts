import type { ItemId } from '../types';

// Belt colours: families that players know by sight, and a calm set for the rest.
const FAMILY_COLORS: Record<ItemId, string> = {
  ironore: '#5B8DC9',
  ironingot: '#4C84C4',
  ironrod: '#3E78BD',
  ironplate: '#6A9AD2',
  screws: '#2F6DB8',
  copperore: '#D0703F',
  copperingot: '#D0703F',
  wire: '#C9602C',
  cable: '#B65626',
  coppersheet: '#C9602C',
  limestone: '#A98B3C',
  concrete: '#A98B3C',
  coal: '#7D8794',
  steelingot: '#8F74C4',
  steelpipe: '#9C82CF',
  steelbeam: '#8068B8',
  water: '#4FA3D1',
  crudeoil: '#8C6A9E',
  heavyoilresidue: '#8C6A9E',
  plastic: '#4A90C2',
  rubber: '#7D8794',
  fuel: '#D08A2C',
  nitrogengas: '#8FA3AD',
  cateriumore: '#BF9A2E',
  cateriumingot: '#BF9A2E',
  quickwire: '#BF9A2E',
  bauxite: '#BC7050',
  sulfur: '#B0A02C',
  rawquartz: '#C075A8',
  quartzcrystal: '#C075A8',
  silica: '#8E9BA6',
};
const OTHER_COLORS = ['#2F9C8C', '#B0588F', '#7F78CC', '#5C9E4C', '#C08A2D', '#4F93B8', '#C25B5B'];

export const beltColor = (id: ItemId) => {
  if (FAMILY_COLORS[id]) return FAMILY_COLORS[id];
  const hash = [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7);
  return OTHER_COLORS[hash % OTHER_COLORS.length];
};

/** Ore colours on the map. Some get their own, because at dot size they looked like another ore. */
const DOT_COLORS: Record<ItemId, string> = { bauxite: '#8E3B52', sam: '#C2479D' };
export const oreColor = (id: ItemId) => DOT_COLORS[id] ?? beltColor(id);
