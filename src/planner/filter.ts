import type { ItemId } from '../types';

/** What the list of plans and the world map are narrowed down to. Both have the same. */
export interface Filter {
  text: string;
  /** With several parts, any of them is enough. */
  inputs: ItemId[];
  outputs: ItemId[];
}

export const NO_FILTER: Filter = { text: '', inputs: [], outputs: [] };

export const isFiltering = ({ text, inputs, outputs }: Filter) =>
  !!text.trim() || inputs.length > 0 || outputs.length > 0;
