// Power plants and what they burn, from the game file en-US.json.
import type { ItemId } from '../types';

export interface Generator {
  /** MW at 100%. A geothermal generator depends on its geyser. */
  power: number;
  /** Cubic metres of water a minute at 100%. */
  water: number;
  fuels: ItemId[];
}
export const GENERATORS: Record<string, Generator> = {
  'Biomass Burner': {
    power: 30,
    water: 0,
    fuels: ['solidbiofuel', 'biomass', 'wood', 'leaves', 'mycelia', 'packagedliquidbiofuel'],
  },
  'Coal-Powered Generator': { power: 75, water: 45, fuels: ['coal', 'compactedcoal', 'petroleumcoke'] },
  'Fuel-Powered Generator': {
    power: 250,
    water: 0,
    fuels: ['fuel', 'turbofuel', 'liquidbiofuel', 'rocketfuel', 'ionizedfuel'],
  },
  'Nuclear Power Plant': {
    power: 2500,
    water: 240,
    fuels: ['uraniumfuelrod', 'plutoniumfuelrod', 'ficsoniumfuelrod'],
  },
  'Geothermal Generator': { power: 200, water: 0, fuels: [] },
};
/** MJ in one, or in a cubic metre. */
export const FUEL_ENERGY: Record<ItemId, number> = {
  solidbiofuel: 450,
  biomass: 180,
  wood: 100,
  leaves: 15,
  mycelia: 20,
  packagedliquidbiofuel: 750,
  coal: 300,
  compactedcoal: 630,
  petroleumcoke: 180,
  fuel: 750,
  turbofuel: 2000,
  liquidbiofuel: 750,
  rocketfuel: 3600,
  ionizedfuel: 5000,
  uraniumfuelrod: 750_000,
  plutoniumfuelrod: 1_500_000,
  ficsoniumfuelrod: 150_000,
};
/** What is left of one fuel rod. */
export const FUEL_WASTE: Record<ItemId, [waste: ItemId, count: number]> = {
  uraniumfuelrod: ['uraniumwaste', 50],
  plutoniumfuelrod: ['plutoniumwaste', 10],
};
