import { emptyPlan, newId, packPlan, type PlanContent, type SavedPlan } from '../plan/content';
import type { ItemId, Point, Unlocked, Viewport } from '../types';
import type { FoundFactory } from '../save/found';
import type { ImportedPlan } from '../save/toPlans';
import type { SavedGame } from '../save/types';
import type { WorldContent } from '../store/world';
import { NO_GEAR, type Gear } from '../store/gear';
import { NO_FILTER, type Filter } from './filter';

/**
 * The other plans that a change touched, so that undo can take that back too. One that is only in `after` is new, and
 * one that is only in `before` is gone.
 */
export interface SideEffect {
  before: SavedPlan[];
  after: SavedPlan[];
  /** The plan that became part of this one, and its place in the list. Once that plan has changed, this can't be repeated. */
  merged?: { id: string; index: number };
}

/** The parts of the state that undo brings back. */
export interface Snapshot extends PlanContent {
  owned: Unlocked;
}
export interface HistoryEntry extends Snapshot {
  also?: SideEffect;
}
export interface Toast {
  text: string;
  action?: { label: string; run: () => void };
}
/** What an alternate recipe would save across the plans. */
export interface Savings {
  machines: number;
  ore: number;
  /** Extra machines that saving raw materials takes. */
  cost: number;
  plans: number;
}

export type FoundView = Viewport | 'all' | null;
/** A save that was read, and what to take from it. */
export interface SaveChoice {
  is: 'read';
  game: SavedGame;
  found: FoundFactory[];
  /** What each of them becomes if all are taken, in the same order. */
  plans: ImportedPlan[];
  picked: string[];
  /** The one whose details are open. Empty at first, which is the first one where there is room for it. */
  shown: string;
  /** Names that were typed, by id. */
  names: Record<string, string>;
  /** 'all' shows all of them, and null the one whose details are open. */
  mapView: FoundView;
  /** Takes the recipes and the gear back. Null once that is done. */
  undoSettings: (() => void) | null;
}
type Importing = { is: 'reading' } | { is: 'failed'; error: string } | SaveChoice;

/** Below this width the panels are stacked instead of floating over the chart. */
export const NARROW_WIDTH = 820;

export type Tab = 'flow' | 'list' | 'map';
/** What is on screen instead of a plan. The one behind it stays open. 'map' is the world map, with all factories. */
export type Page = 'plans' | 'map' | 'settings' | 'missing';
export type Dialog =
  | 'limits'
  | 'gear'
  | 'power'
  | 'book'
  | 'share'
  | 'shareAll'
  | 'open'
  | 'invite'
  | 'picker'
  | 'merge'
  | 'sharing'
  | 'world'
  | 'import'
  | 'history';

/** What is typed into the dialogs about sharing. */
export interface SharingForm {
  /** What the world is called once it is shared. */
  name: string;
  password: string;
  /** What is about to happen, once someone says yes. */
  asking: 'leave' | 'renew' | 'destroy' | null;
  isBusy: boolean;
  error: string;
  note: string;
}
export const FRESH_SHARING_FORM: SharingForm = {
  name: '',
  password: '',
  asking: null,
  isBusy: false,
  error: '',
  note: '',
};

/** What is typed or asked about a world. */
export interface WorldForm {
  asking: 'create' | 'rename' | 'delete';
  /** Which one it is about. Empty for a new one. */
  id: string;
  name: string;
}

/** The dialog with the history of a shared world. */
export interface HistoryView {
  /** When the server kept how it was, the latest first. Null until it has answered. */
  versions: number[] | null;
  picked: number | null;
  /** How the plans were then, once the server has sent it. */
  earlier: { at: number; content: WorldContent } | null;
  isBusy: boolean;
  error: string;
}
const FRESH_HISTORY: HistoryView = { versions: null, picked: null, earlier: null, isBusy: false, error: '' };

export interface PlannerState extends Snapshot {
  /** The plan on screen. */
  planId: string;
  title: string;
  plans: SavedPlan[];
  /** Null while a plan is on screen. */
  page: Page | null;
  /** An amount taken from another factory while it is being typed. */
  typing: { field: string; text: string } | null;
  importing: Importing | null;
  /** A plan from a link, which is not saved until it is kept. */
  shared: boolean;
  /** Another world is on its way. */
  isOpeningWorld: boolean;
  /** Saving doesn't work, so plans only last until the page is closed. */
  saveFailing: boolean;
  gear: Gear;
  /** Null follows the system. */
  dark: boolean | null;

  past: HistoryEntry[];
  future: HistoryEntry[];

  /** Size of the window the app has. 0 until it is known. */
  width: number;
  height: number;
  /** Null picks the one that suits the screen. */
  tab: Tab | null;
  dialog: Dialog | null;
  toast: Toast | null;
  /** On a small screen, whether the settings are unfolded. */
  setupOpen: boolean;
  /** The part whose details are open. */
  open: ItemId | null;
  hover: ItemId | null;
  /** A product amount while it is being typed. */
  draft: { index: number; text: string } | null;

  /** Null and 'fit' both follow the window. 'fit' always shows the whole chart, null keeps it readable. */
  view: Viewport | 'fit' | null;
  moving: boolean;
  drag: ItemId | null;

  carryOpen: boolean;

  mapView: Viewport | 'world' | null;
  mapBusy: boolean;
  /** The empty place that was selected, where a new factory can go. */
  newAt: Point | null;
  /** The nodes that were selected for it. */
  picked: number[];
  /** The only ore to highlight. */
  ore: ItemId | null;
  /** The node with a note next to it. */
  tip: number | null;
  allOres: boolean;

  /** Which product is being picked: its place in `goals`, one past the end for another, or 'new' for a new plan. */
  picking: number | 'new';
  query: string;
  bookQuery: string;
  /** Whether "All on" or "All off" was the last thing done there. */
  bookSwitched: boolean;
  /** An amount of raw material while it is being typed. */
  typed: { id: ItemId; text: string } | null;
  renaming: { id: string; text: string } | null;
  /** The plan that becomes part of another one, and which one that is once it is picked. */
  merging: { id: string; into: string | null } | null;
  /** The plans that were just deleted or merged, where they were in the list, and what that did to others. */
  deleted: { plans: { plan: SavedPlan; index: number }[]; label: string; also?: SideEffect } | null;
  /** What the list of plans and the world map show. */
  filter: Filter;
  /** The part whose factories are shown on the map. */
  mapPart: ItemId | null;
  /** Whether the overview of the map is open, where it only fits on top of it. */
  overviewOpen: boolean;
  /** Whether all parts of the factories are listed. */
  partsOpen: boolean;
  /** Whether all quick plans are listed, and not only the latest. */
  allQuick: boolean;
  /** What came of adding plans. */
  note: string;
  shareCode: string;
  shareNote: string;
  openText: string;
  openError: string;
  sharingForm: SharingForm;
  worldForm: WorldForm | null;
  history: HistoryView;
}

/** What is behind the list of plans while there are none. It is never stored. */
export const noPlan = (): SavedPlan => ({ id: newId(), name: '', ...packPlan(emptyPlan([])) });

/** Everything that belongs to a dialog, as it is when none is open. */
export const CLOSED_DIALOG = {
  dialog: null,
  picking: 0,
  query: '',
  bookQuery: '',
  bookSwitched: false,
  typed: null,
  renaming: null,
  merging: null,
  note: '',
  shareCode: '',
  shareNote: '',
  openText: '',
  openError: '',
  importing: null,
  sharingForm: FRESH_SHARING_FORM,
  worldForm: null,
  history: FRESH_HISTORY,
} satisfies Partial<PlannerState>;

/** The map when nothing is going on there. */
export const FRESH_MAP = {
  newAt: null,
  picked: [],
  ore: null,
  tip: null,
  overviewOpen: false,
} satisfies Partial<PlannerState>;

/** What is forgotten when another plan comes on screen. */
export const FRESH_PLAN_VIEW = {
  ...FRESH_MAP,
  page: null,
  past: [],
  future: [],
  open: null,
  hover: null,
  draft: null,
  toast: null,
  view: null,
  mapView: null,
  typed: null,
  typing: null,
  moving: false,
  drag: null,
} satisfies Partial<PlannerState>;

export const initialState = (): Omit<PlannerState, 'planId' | 'title' | 'plans'> => ({
  ...emptyPlan([]),
  ...CLOSED_DIALOG,
  deleted: null,
  filter: NO_FILTER,
  mapPart: null,
  partsOpen: false,
  allQuick: false,
  ...FRESH_PLAN_VIEW,
  owned: {},
  shared: false,
  isOpeningWorld: false,
  saveFailing: false,
  gear: NO_GEAR,
  dark: null,
  width: 0,
  height: 0,
  tab: null,
  setupOpen: false,
  carryOpen: false,
  mapBusy: false,
  allOres: false,
});
