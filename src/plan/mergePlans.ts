import { textOf } from '../core/plain';
import type { ItemId } from '../types';
import {
  cleanName,
  designOf,
  isPlaced,
  newId,
  packPlan,
  unpackPlan,
  withSources,
  type Design,
  type PlanContent,
  type SavedPlan,
  type UncheckedPlan,
} from './content';

export interface MergeResult {
  /** All plans, the added ones last. */
  plans: SavedPlan[];
  added: SavedPlan[];
  /** How many were here already. */
  skipped: number;
  /** Plans that were here already and got a place, a link or what is built from their twin. */
  updated: Set<string>;
}

interface Facts<T> {
  plan: T;
  content: PlanContent;
  /** The same for two plans with the same name that make the same things in the same way. */
  shape: string;
  /** What is built and where its cards are. A backup often has less of it. */
  progress: string;
  /** Where it stands. The same products in another place are another factory. */
  place: string;
  /** How it mines, which only matters by itself for plans without a place. */
  mining: string;
  /** Which plan each part comes from. Empty if that is not one of these. */
  suppliers: Record<ItemId, string>;
}

const shapeOf = (content: PlanContent, name: string) =>
  textOf([
    name,
    {
      ...packPlan({
        ...content,
        site: null,
        isTrial: false,
        autoNodes: false,
        miner: 2,
        minerSpeed: 1,
        built: {},
        pos: {},
      }),
      bring: Object.keys(content.bring).sort(),
      // Links round these.
      pace: Object.fromEntries(Object.entries(content.pace).map(([id, v]) => [id, v.toFixed(2)])),
    },
  ]);
const progressOf = ({ built, pos }: PlanContent) => textOf([built, pos]);
const placeOf = (plan: PlanContent) => (isPlaced(plan) ? textOf([plan.site, plan.miner, plan.minerSpeed]) : '');

function factsOf<T extends UncheckedPlan>(plans: T[]): Facts<T>[] {
  const facts = plans.map((plan) => {
    const content = unpackPlan(plan);
    const shape = shapeOf(content, cleanName(plan.name));
    const suppliers: Record<ItemId, string> = {};
    return {
      plan,
      content,
      shape,
      progress: progressOf(content),
      place: placeOf(content),
      mining: `${content.miner} ${content.minerSpeed}`,
      suppliers,
    };
  });
  facts.forEach((f) =>
    Object.keys(f.content.bring).forEach((item) => {
      const [first] = f.content.bring[item];
      const supplier = first && facts.find((x) => x.plan.id === first.from);
      f.suppliers[item] = supplier ? supplier.shape + supplier.place : '';
    }),
  );
  return facts;
}

type Fits = (theirs: Facts<UncheckedPlan>, ours: Facts<SavedPlan>) => boolean;
const sameSuppliers: Fits = (a, b) => Object.keys(a.suppliers).every((k) => a.suppliers[k] === (b.suppliers[k] || ''));
const noOtherSuppliers: Fits = (a, b) =>
  Object.keys(a.suppliers).every((k) => !a.suppliers[k] || !b.suppliers[k] || a.suppliers[k] === b.suppliers[k]);
/** Exact twins first, so that a plan that only looks alike never takes the place of one of them. */
const MATCHERS: Fits[] = [
  (a, b) => a.progress === b.progress && a.place === b.place && sameSuppliers(a, b),
  (a, b) => a.place === b.place && sameSuppliers(a, b),
  (a, b) => a.place === b.place && noOtherSuppliers(a, b),
  (a, b) => (!a.place || !b.place) && noOtherSuppliers(a, b),
];

function findTwins(theirs: Facts<UncheckedPlan>[], ours: Facts<SavedPlan>[]) {
  const twins = new Map<Facts<UncheckedPlan>, Facts<SavedPlan>>();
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

/** Adds plans from a file to the ones already here. Nothing is replaced, and what is here already is skipped. */
export function mergePlans(existing: SavedPlan[], incoming: UncheckedPlan[]): MergeResult {
  const theirs = factsOf(incoming);
  const twins = findTwins(theirs, factsOf(existing));
  const newIds = new Map<unknown, string>();
  theirs.forEach((a) => {
    const id = twins.get(a)?.plan.id ?? newId();
    if (a.plan.id) newIds.set(a.plan.id, id);
  });

  // A node belongs to one factory, and what is here already goes first.
  const usedNodes = new Set(existing.filter(isPlaced).flatMap((p) => p.nodes));
  const freeOf = (nodes: number[]) => nodes.filter((n) => !usedNodes.has(n));
  const added = theirs
    .filter((a) => !twins.has(a))
    .map((a): SavedPlan => {
      const id = newIds.get(a.plan.id) ?? newId();
      const stored = packPlan({ ...a.content, nodes: freeOf(a.content.nodes) });
      // Links between the new plans follow their new ids. A link to anything else means nothing here.
      const relink = (design: Design) =>
        Object.keys(design.bring).forEach((item) => {
          const sources = design.bring[item].flatMap((s) => {
            const from = newIds.get(s.from) ?? id;
            return from === id ? [] : [{ ...s, from }];
          });
          Object.assign(design, withSources(design, item, sources));
        });
      relink(stored);
      if (stored.kept) {
        stored.kept = { ...stored.kept, nodes: freeOf(stored.kept.nodes) };
        relink(stored.kept);
      }
      return { id, name: cleanName(a.plan.name), ...stored };
    });

  const updates = new Map<string, SavedPlan>();
  const isHere = (id: string) => existing.some((p) => p.id === id);
  twins.forEach((ours, a) => {
    const plan = { ...ours.plan };
    let changed = false;
    if (a.place && !ours.place) {
      const { site, nodes, miner, minerSpeed } = a.content;
      Object.assign(plan, { site, isTrial: false, autoNodes: false, nodes: freeOf(nodes), miner, minerSpeed });
      plan.kept = designOf(unpackPlan(plan));
      changed = true;
    }
    if (Object.keys(a.content.built).length && !Object.keys(plan.built).length) {
      plan.built = a.content.built;
      changed = true;
    }
    // A link to a plan that was deleted here works again once the file brings that plan back.
    const mend = <T extends Design>(design: T, item: ItemId): T => {
      const mine = design.bring[item] ?? [];
      const back = a.content.bring[item]
        .flatMap((s) => newIds.get(s.from) ?? [])
        .filter((target) => !mine.some((s) => s.from === target));
      if (!back.length || mine.every((s) => isHere(s.from))) return design;
      const mended = mine.map((s) => (isHere(s.from) ? s : { ...s, from: back.shift() ?? s.from }));
      changed = true;
      return { ...design, ...withSources(design, item, mended) };
    };
    Object.keys(a.content.bring).forEach((item) => {
      Object.assign(plan, mend(plan, item));
      if (plan.kept) plan.kept = mend(plan.kept, item);
    });
    if (changed) updates.set(plan.id, plan);
  });

  return {
    plans: existing.map((p) => updates.get(p.id) ?? p).concat(added),
    added,
    skipped: twins.size,
    updated: new Set(updates.keys()),
  };
}
