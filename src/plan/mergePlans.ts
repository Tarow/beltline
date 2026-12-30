import type { ItemId } from '../types';
import {
  cleanName,
  newId,
  packPlan,
  sourcesIn,
  unpackPlan,
  withSources,
  type PlanContent,
  type SavedPlan,
  type StoredPlan,
  type UncheckedPlan,
  dropEmpty,
} from './content';

/** A plan from a file has the id it had there, one from a link has a key instead. */
type Incoming = UncheckedPlan & { key?: string };
export interface MergeResult {
  /** All plans, the added ones last. */
  plans: SavedPlan[];
  added: SavedPlan[];
  /** How many were here already. */
  skipped: number;
  /** Plans that were here already and got a place or a link from their twin. */
  updated: Set<string>;
  /** The ids that the incoming plans have here, by the ones they had. */
  ids: Map<unknown, string>;
}

interface Facts<T> {
  plan: T;
  key: unknown;
  content: PlanContent;
  /** The same for two plans with the same name that make the same things in the same way. */
  shape: string;
  /** Where it stands. The same products in another place are another factory. */
  place: string;
  /** How it mines, which only matters by itself for plans without a place. */
  mining: string;
  /** Which plan each part comes from. Empty if that is not one of these. */
  suppliers: Record<ItemId, string>;
}

const shapeOf = (content: PlanContent, name: string) =>
  JSON.stringify([
    name,
    {
      ...packPlan({ ...content, site: null, miner: 2, minerSpeed: 1 }),
      bring: Object.keys(content.bring).sort(),
      // Links round these.
      pace: Object.entries(content.pace).map(([id, v]) => [id, v.toFixed(2)]),
    },
  ]);
const placeOf = ({ site, nodes, miner, minerSpeed }: PlanContent) =>
  site ? JSON.stringify([site, site.auto ? 0 : nodes, miner, minerSpeed]) : '';

function factsOf<T extends Incoming>(plans: T[]): Facts<T>[] {
  const facts = plans.map((plan) => {
    const content = unpackPlan(plan);
    const shape = shapeOf(content, cleanName(plan.name));
    const suppliers: Record<ItemId, string> = {};
    return {
      plan,
      content,
      key: plan.key ?? plan.id,
      shape,
      place: placeOf(content),
      mining: `${content.miner} ${content.minerSpeed}`,
      suppliers,
    };
  });
  facts.forEach((f) =>
    Object.entries(f.content.bring).forEach(([item, from]) => {
      const supplier = facts.find((x) => x.key === from);
      f.suppliers[item] = supplier ? supplier.shape + supplier.place : '';
    }),
  );
  return facts;
}

type Fits = (theirs: Facts<Incoming>, ours: Facts<SavedPlan>) => boolean;
const sameSuppliers: Fits = (a, b) => Object.keys(a.suppliers).every((k) => a.suppliers[k] === (b.suppliers[k] || ''));
const noOtherSuppliers: Fits = (a, b) =>
  Object.keys(a.suppliers).every((k) => !a.suppliers[k] || !b.suppliers[k] || a.suppliers[k] === b.suppliers[k]);
/** Exact twins first, so that a plan that only looks alike never takes the place of one of them. */
const MATCHERS: Fits[] = [
  (a, b) => a.place === b.place && sameSuppliers(a, b),
  (a, b) => a.place === b.place && noOtherSuppliers(a, b),
  (a, b) => (!a.place || !b.place) && noOtherSuppliers(a, b),
];

function findTwins(theirs: Facts<Incoming>[], ours: Facts<SavedPlan>[]) {
  const twins = new Map<Facts<Incoming>, Facts<SavedPlan>>();
  const taken = new Set<Facts<SavedPlan>>();
  MATCHERS.forEach((fits) =>
    theirs.forEach((a) => {
      if (twins.has(a)) return;
      const b = ours.find(
        (x) => !taken.has(x) && x.shape === a.shape && (a.place || x.place || x.mining === a.mining) && fits(a, x),
      );
      if (!b) return;
      twins.set(a, b);
      taken.add(b);
    }),
  );
  return twins;
}

/** Whether these are only the example a new browser starts with, which imported plans may replace. */
export const isUntouched = (plans: UncheckedPlan[], example: StoredPlan) =>
  plans.length === 1 &&
  !plans[0].site &&
  shapeOf(unpackPlan(plans[0]), cleanName(plans[0].name)) === shapeOf(unpackPlan(example), '');

/**
 * Adds plans from a file or a link to the ones already here. Nothing is replaced, and what is here already is skipped.
 *
 * @param factories ids that a plan may go on taking parts from
 */
export function mergePlans(
  existing: SavedPlan[],
  incoming: Incoming[],
  factories: ReadonlySet<unknown> = new Set(),
): MergeResult {
  const theirs = factsOf(incoming);
  const twins = findTwins(theirs, factsOf(existing));
  const newIds = new Map<unknown, string>();
  theirs.forEach((a) => {
    const id = twins.get(a)?.plan.id ?? newId();
    if (a.key) newIds.set(a.key, id);
  });

  const busyNodes = new Set(existing.flatMap((p) => (p.site && p.nodes) || []));
  const added = theirs
    .filter((a) => !twins.has(a))
    .map((a): SavedPlan => {
      const id = newIds.get(a.key) ?? newId();
      const stored = packPlan(a.content);
      // Nodes that follow the pin are chosen again anyway, so they never push out a factory that is already here.
      if (stored.site?.auto && stored.nodes?.some((n) => busyNodes.has(n))) stored.nodes = [];
      // Links between the new plans follow their new ids. A link to anything else means nothing here.
      const linkFor = (from: string | boolean) => {
        const target = newIds.get(from) ?? (factories.has(from) ? (from as string) : undefined);
        return target && target !== id ? target : true;
      };
      Object.keys(stored.bring).forEach((item) => {
        const sources = sourcesIn(stored, item).flatMap((s) => {
          const from = linkFor(s.from);
          return typeof from === 'string' ? [{ ...s, from }] : [];
        });
        Object.assign(stored, withSources(stored, item, sources.length ? sources : true));
      });
      dropEmpty(stored);
      return { id, name: cleanName(a.plan.name), ...stored };
    });

  const updates = new Map<string, SavedPlan>();
  const isHere = (id: string) => factories.has(id) || existing.some((p) => p.id === id);
  twins.forEach((ours, a) => {
    const plan = { ...ours.plan, bring: { ...ours.plan.bring } };
    let changed = false;
    if (a.place && !ours.place) {
      const { site, nodes, miner, minerSpeed } = a.content;
      Object.assign(plan, { site, nodes, miner, minerSpeed });
      changed = true;
    }
    // A link to a plan that was deleted here works again once the file brings that plan back.
    Object.keys(a.content.bring).forEach((item) => {
      const mine = sourcesIn(plan, item);
      const back = sourcesIn(a.content, item)
        .flatMap((s) => newIds.get(s.from) ?? [])
        .filter((target) => !mine.some((s) => s.from === target));
      if (!back.length || mine.every((s) => isHere(s.from))) return;
      const mended = mine.map((s) => (isHere(s.from) ? s : { ...s, from: back.shift() ?? s.from }));
      Object.assign(plan, withSources(plan, item, mended));
      changed = true;
    });
    if (changed) updates.set(plan.id, plan);
  });

  return {
    plans: existing.map((p) => updates.get(p.id) ?? p).concat(added),
    added,
    skipped: twins.size,
    updated: new Set(updates.keys()),
    ids: newIds,
  };
}
