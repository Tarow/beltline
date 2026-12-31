import { FUEL_ENERGY, FUEL_WASTE, GENERATORS } from '../data/generators';
import { ITEMS, MACHINES, RAWS, RECIPES } from '../data/recipes';
import type { ItemId, Recipe, Solution, Unlocked } from '../types';

/** For keys that come from links and files, where `constructor` or `__proto__` must not count as an item. */
export const hasKey = (record: object, key: PropertyKey) => Object.prototype.hasOwnProperty.call(record, key);

const SPRITE_COLUMNS = 13;
const spritePosition = (index: number) => {
  const percent = (n: number) => `${(n * 100) / (SPRITE_COLUMNS - 1)}%`;
  return `${percent(index % SPRITE_COLUMNS)} ${percent(Math.floor(index / SPRITE_COLUMNS))}`;
};

export const itemName = (id: ItemId) => ITEMS[id][0];
/** CSS background position of the item's picture in the sprite sheet. */
export const itemIcon = (id: ItemId) => spritePosition(ITEMS[id][1]);
export const isFluid = (id: ItemId) => ITEMS[id][2] === 1;
export const machineIcon = (machine: string) => spritePosition(MACHINES[machine][0]);

const RAW_IDS = new Set(RAWS);
const WASTE_IDS = new Set(['uraniumwaste', 'plutoniumwaste']);
export const isRaw = (id: ItemId) => RAW_IDS.has(id);

/** Made like a part, but in MW, by generators from their fuel. */
export const POWER = 'power';
export const powerRecipeName = (fuel: ItemId) => `Power (${itemName(fuel)})`;
const POWER_RECIPES = Object.entries(GENERATORS).flatMap(([machine, { power, water, fuels }]) =>
  fuels.map((fuel): Recipe => {
    // One MW is 60 MJ a minute.
    const burnt = (power * 60) / FUEL_ENERGY[fuel];
    const waste = FUEL_WASTE[fuel];
    return {
      name: powerRecipeName(fuel),
      machine,
      alt: false,
      item: POWER,
      out: power,
      ins: { [fuel]: burnt, ...(water ? { water } : {}) },
      by: waste ? { [waste[0]]: burnt * waste[1] } : {},
      power: 0,
    };
  }),
);
const PART_RECIPES = RECIPES.map(([name, machine, alt, item, out, ins, by, power]): Recipe => ({
  name,
  machine,
  alt: !!alt,
  item,
  out,
  ins,
  by,
  // Only machines without a fixed power draw take it from the recipe.
  power: MACHINES[machine][1] || power,
}));
export const ALL_RECIPES: Recipe[] = [...PART_RECIPES, ...POWER_RECIPES];
export const ALTERNATES = ALL_RECIPES.filter((r) => r.alt);
/** The alternate recipes among these names, whoever wrote them down. */
export const cleanUnlocked = (names?: Record<string, unknown> | null): Unlocked =>
  Object.fromEntries(ALTERNATES.filter((r) => names && hasKey(names, r.name) && names[r.name]).map((r) => [r.name, 1]));
export const isLocked = (recipe: Recipe | null | undefined, owned: Unlocked) => !!recipe?.alt && !owned[recipe.name];
/** The parts that would need a recipe the player doesn't have. */
export const lockedIn = ({ order, nodes }: Pick<Solution, 'order' | 'nodes'>, owned: Unlocked) =>
  order.filter((id) => isLocked(nodes[id].made?.recipe, owned));
export const RECIPE_BY_NAME: Record<string, Recipe> = Object.fromEntries(ALL_RECIPES.map((r) => [r.name, r]));
export const isUnpackaging = (r: Recipe) => r.name.startsWith('Unpackage');

export const RECIPES_BY_ITEM: Record<ItemId, Recipe[]> = {};
ALL_RECIPES.forEach((r) => (RECIPES_BY_ITEM[r.item] ??= []).push(r));
// A few things only ever come out as a second product: make them with that recipe, and the first product becomes the extra.
ALL_RECIPES.forEach((r) =>
  Object.keys(r.by).forEach((id) => {
    if (RECIPES_BY_ITEM[id] || isRaw(id) || WASTE_IDS.has(id)) return;
    const by = { ...r.by, [r.item]: r.out };
    delete by[id];
    RECIPES_BY_ITEM[id] = [{ ...r, item: id, out: r.by[id], by }];
  }),
);

/** The recipe each item is made with unless another is picked. Its keys are all the items that can be made. */
export const DEFAULT_RECIPE: Record<ItemId, Recipe> = {};
Object.entries(RECIPES_BY_ITEM).forEach(([id, recipes]) => {
  if (isRaw(id)) return;
  DEFAULT_RECIPE[id] =
    recipes.find((r) => r.name === itemName(id)) ?? recipes.find((r) => !r.alt && !isUnpackaging(r)) ?? recipes[0];
});
DEFAULT_RECIPE.biomass = RECIPE_BY_NAME['Biomass (Wood)'];
DEFAULT_RECIPE[POWER] = RECIPE_BY_NAME[powerRecipeName('coal')];
DEFAULT_RECIPE.powershard = RECIPE_BY_NAME['Power Shard (1)'];

/** Where a part comes from that this plan doesn't make. */
export const sourceLabel = (id: ItemId, isImported = false) => {
  if (isImported) return 'Not decided';
  if (isRaw(id)) return isFluid(id) ? 'From extractors' : 'From miners';
  return WASTE_IDS.has(id) ? 'Nuclear waste' : 'Gathered';
};

const SPACE_ELEVATOR_PARTS = new Set([
  'Smart Plating',
  'Versatile Framework',
  'Automated Wiring',
  'Modular Engine',
  'Adaptive Control Unit',
  'Assembly Director System',
  'Magnetic Field Generator',
  'Nuclear Pasta',
  'Thermal Propulsion Rocket',
  'Biochemical Sculptor',
  'AI Expansion Server',
  'Ballistic Warp Drive',
]);
const SUPPLIES =
  /Nobelisk|Rebar|Ammo|Powder$|Protein|Biomass|Solid Biofuel|Fabric|Filter|Capsule|Portable Miner|Power Shard|Alien Power/;
const PACKAGED = /^Packaged|^Empty|Fuel Rod/;
const PROCESSED =
  /Ingot|Scrap|^Concrete$|^Silica$|Quartz Crystal|^Plastic$|^Rubber$|Polymer|Coke|Compacted|Diamonds|Reanimated|Pellet|Uranium|Ficsonium$|Copper Powder|Crystal$/;

/** The groups in the product picker, in the order they are shown. */
export const CATEGORIES = [
  'Parts',
  'Space Elevator parts',
  'Raw processing',
  'Fluids, fuels and packaging',
  'Ammo and supplies',
  'Power',
  'Raw materials',
] as const;
export const categoryOf = (id: ItemId): (typeof CATEGORIES)[number] => {
  const name = itemName(id);
  if (isRaw(id)) return 'Raw materials';
  if (id === POWER) return 'Power';
  if (SPACE_ELEVATOR_PARTS.has(name)) return 'Space Elevator parts';
  if (SUPPLIES.test(name) && name !== 'Copper Powder') return 'Ammo and supplies';
  if (isFluid(id) || PACKAGED.test(name)) return 'Fluids, fuels and packaging';
  return PROCESSED.test(name) ? 'Raw processing' : 'Parts';
};
