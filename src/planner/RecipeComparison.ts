import type { Recipe } from '../types';
import { findRecipes } from './findRecipes';
import type { Planner } from './Planner';
import type { Savings } from './state';

/** Working one out takes a moment, so a search that finds more than this is not compared. */
const MAX_COMPARED = 10;
/** Leaves time to type on, and to draw between two recipes. */
const TYPING_MS = 200;
const DRAWING_MS = 30;

/** Works out what the recipes that were searched for would save, one after the other. */
export class RecipeComparison {
  private readonly saves = new Map<string, Savings>();
  private query = '';
  private unlocked = '';
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly planner: Planner) {}

  /** What the search finds, without the recipes that are unlocked. */
  get recipes(): Recipe[] {
    const { bookQuery, owned } = this.planner.state;
    if (!bookQuery.trim()) return [];
    const found = findRecipes(bookQuery).filter((r) => !owned[r.name]);
    return found.length > MAX_COMPARED ? [] : found;
  }
  /** Undefined until it is worked out. */
  savingsOf(recipe: Recipe) {
    return this.saves.get(recipe.name);
  }

  /** Starts again when there is something else to compare. */
  follow() {
    const { dialog, bookQuery, owned } = this.planner.state;
    if (dialog !== 'book') {
      clearTimeout(this.timer);
      this.saves.clear();
      this.query = '';
      return;
    }
    // What a recipe saves depends on the others that can be used.
    const unlocked = Object.keys(owned)
      .filter((name) => owned[name])
      .join();
    if (unlocked !== this.unlocked) this.saves.clear();
    else if (bookQuery === this.query) return;
    this.unlocked = unlocked;
    this.query = bookQuery;
    this.schedule(TYPING_MS);
  }

  private schedule(delay: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      const recipe = this.recipes.find((r) => !this.saves.has(r.name));
      if (!recipe) return;
      this.saves.set(recipe.name, this.planner.network.savings(recipe));
      this.planner.setState({});
      this.schedule(DRAWING_MS);
    }, delay);
  }
}
