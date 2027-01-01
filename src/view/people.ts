import { joinNames } from '../core/format';
import type { Colleague } from '../planner/presence';
import type { Factory } from '../planner/PlanNetwork';
import type { Planner } from '../planner/Planner';
import type { ItemId } from '../types';
import { nameOf } from '../store/log';
import { describeConnection } from './connection';
import type { ViewContext } from './context';

/** White text can be read on all of them, and they stand out from the map in light and dark. */
const COLORS = ['#1d6fdc', '#8347d6', '#0b7d6f', '#c02c7d', '#8a6100', '#4a6378', '#567314', '#b3392f'];

/** Everyone else in the open group. Whoever does something else in the meantime comes last. */
const othersOf = ({ sharing }: Planner) =>
  [...(sharing?.people ?? [])].sort((a, b) => Number(a.isAway) - Number(b.isAway));

/** Some letters take several characters, such as a flag. */
const lettersOf = (name: string) =>
  'Segmenter' in Intl ? [...new Intl.Segmenter().segment(name)].map((s) => s.segment) : [...name];
/** The first letter of a name, or two if someone else has the same one. */
function initialsOf({ id, name }: Colleague, others: Colleague[]) {
  const [first, second = ''] = lettersOf(name);
  const isTaken = others.some((o) => o.id !== id && lettersOf(o.name)[0].toUpperCase() === first.toUpperCase());
  return first.toUpperCase() + (isTaken ? second.toLowerCase() : '');
}
/** A colored dot with the first letter of a name. */
const faceOf = (person: Colleague, _: number, others: Colleague[]) => ({
  id: person.id,
  name: person.name,
  initials: initialsOf(person, others),
  color: COLORS[person.color % COLORS.length],
  isAway: person.isAway,
});
export type Face = ReturnType<typeof faceOf>;
/** Everyone with their face. The letters are the same wherever someone shows up. */
const facesOf = (planner: Planner) =>
  othersOf(planner).map((person, i, others) => ({ person, face: faceOf(person, i, others) }));

const facesWhere = (planner: Planner, isIn: (person: Colleague) => boolean) =>
  facesOf(planner).flatMap(({ person, face }) => (isIn(person) ? [face] : []));

/** Who has a plan open. */
export const visitorsOf = ({ planner }: ViewContext, plan: string) => facesWhere(planner, (p) => p.plan === plan);
/** Who has the details of a part open, in the plan that is on screen. */
export const readersOf = ({ planner, state }: ViewContext, part: ItemId) =>
  state.shared ? [] : facesWhere(planner, (p) => p.plan === state.planId && p.part === part);
/** ", Ben is here", for people who can't see the dots. */
export const saidOf = (faces: Face[]) =>
  faces.length ? `, ${joinNames(faces.map((f) => f.name))} ${faces.length > 1 ? 'are' : 'is'} here` : '';

/** Factories that someone else is dragging are where that person has them. */
export function whereDragged(planner: Planner, factories: Factory[]): Factory[] {
  const carried = new Map(othersOf(planner).flatMap((p) => (p.carried && p.plan ? [[p.plan, p.carried]] : [])));
  return carried.size ? factories.map((f) => ({ ...f, at: f.at && (carried.get(f.id) ?? f.at) })) : factories;
}

/** Pointers are drawn on their own, because they move far more often than anything else changes. */
export function buildPointers(planner: Planner, k: number) {
  const { sharing } = planner;
  if (!sharing?.open) return null;
  return {
    k,
    read: () =>
      facesOf(planner).flatMap(({ person, face }) => (person.pointer ? [{ ...face, at: person.pointer }] : [])),
    watch: sharing.watchPointers,
  };
}

/** Below this, the toolbar and the side panel need all the room there is. */
export const TIGHT_WIDTH = 960;

const TROUBLE = {
  connecting: 'Not connected',
  refused: 'Not shared',
  outdated: 'Load again',
  full: 'Too large',
  online: '',
};

/** The button that says who is here and how it goes with the connection, wherever in the app. */
export function buildCompany({ planner, state, width }: ViewContext) {
  const { sharing, group } = planner;
  const open = sharing?.open;
  if (!open) return null;
  const faces = facesWhere(planner, () => true);
  const present = faces.filter((f) => !f.isAway);
  const trouble = TROUBLE[open.connection];
  const here = present.length ? `Here with ${joinNames(present.map((f) => f.name))}` : 'Nobody else is here';
  return {
    faces,
    /** At the list of plans, "Invite" opens the same. */
    hasButton: state.page !== 'plans' || !!faces.length || !!trouble,
    /** Leaves room for the rest of the toolbar. */
    most: width < TIGHT_WIDTH ? 1 : 3,
    trouble,
    isBad: !!describeConnection(planner)?.isBad,
    label: `${trouble || here}. ${open.name}`,
    open: () => group?.ask(),
  };
}

/** Who is here, with where they are and a way to go there. */
export function listPeople({ planner, state }: ViewContext) {
  return facesOf(planner).map(({ person, face }) => {
    const plan = state.plans.find((p) => p.id === person.plan);
    const describe = () => {
      if (person.isAway) return 'Not looking at these plans';
      if (plan) return `In ${nameOf(plan)}`;
      return person.onMap ? 'At the map' : 'At the list of plans';
    };
    const visit = () => {
      planner.close();
      if (person.onMap) {
        if (plan) planner.map.openFactory(plan.id);
        else planner.map.showAll();
        if (person.pointer) planner.map.showPlace(person.pointer);
      } else if (plan && planner.openPlan(plan.id, person.part)) planner.setState({ tab: 'flow' });
    };
    return { ...face, where: describe(), visit: !person.isAway && (plan || person.onMap) ? visit : null };
  });
}
