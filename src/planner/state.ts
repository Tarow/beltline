import { emptyPlan, newId, packPlan, type PlanContent, type SavedPlan } from '../plan/content';
import type { ItemId, Point, Rates, Unlocked, Viewport } from '../types';
import type { FoundFactory } from '../save/found';
import type { ImportedPlan } from '../save/toPlans';
import type { SavedGame } from '../save/types';
import type { GroupContent } from '../store/shared';
import { NO_GEAR, type Gear } from '../store/Store';

/** The plan that a change started, so that undo can take that back too. With `add`, it has to be put back. */
export interface SideEffect {
  planId: string;
  plan: SavedPlan;
  add: boolean;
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

/** A save that was read, and what to take from it. */
export interface SaveChoice {
  is: 'read';
  game: SavedGame;
  found: FoundFactory[];
  picked: string[];
  /** What the picked ones become, once they are being reviewed. */
  plans: ImportedPlan[] | null;
  /** Takes the recipes and the gear back. Null once that is done. */
  undoSettings: (() => void) | null;
}
type Importing = { is: 'reading' } | { is: 'failed'; error: string } | SaveChoice;

/** Below this width the panels are stacked instead of floating over the chart. */
export const NARROW_WIDTH = 820;

export type Tab = 'flow' | 'list';
/** What is on screen instead of a plan. The one behind it stays open. */
export type Page = 'plans' | 'map' | 'settings' | 'missing';
export type Dialog =
  | 'limits'
  | 'gear'
  | 'power'
  | 'book'
  | 'share'
  | 'shareAll'
  | 'open'
  | 'picker'
  | 'sharing'
  | 'join'
  | 'import'
  | 'history';

/** What is typed into the dialogs about sharing. */
export interface SharingForm {
  /** What this person is called for the others. */
  me: string;
  /** Null as long as nobody has typed another name for the open group. */
  name: string | null;
  password: string;
  invite: string;
  /** What is about to happen, once someone says yes. */
  asking: 'leave' | 'renew' | 'destroy' | null;
  isBusy: boolean;
  error: string;
  note: string;
}
export const FRESH_SHARING_FORM: SharingForm = {
  me: '',
  name: null,
  password: '',
  invite: '',
  asking: null,
  isBusy: false,
  error: '',
  note: '',
};

/** The dialog with the history of a group. */
export interface HistoryView {
  /** When the server kept how it was, the latest first. Null until it has answered. */
  versions: number[] | null;
  picked: number | null;
  /** How the plans were then, once the server has sent it. */
  earlier: { at: number; content: GroupContent } | null;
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
  /** On the map, whether the open plan is selected there. Otherwise none is. */
  selected: boolean;
  /** An amount taken from another factory while it is being typed. */
  typing: { field: string; text: string } | null;
  importing: Importing | null;
  /** A plan from a link, which is not saved until it is kept. */
  shared: boolean;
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
  /** Limits that are only tried out: what nodes on the map offer, and that with what was typed over it. */
  trial: { offered: Rates; limits: Rates } | null;
  renaming: { id: string; text: string } | null;
  /** The plans that were just deleted, and where they were in the list. */
  deleted: { plans: { plan: SavedPlan; index: number }[]; label: string } | null;
  /** What the list of plans is searched for. */
  planQuery: string;
  /** What the map is searched for. */
  mapQuery: string;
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
  history: HistoryView;
}

/** Whether a plan is on screen or selected on the map. Elsewhere, the last one only waits behind the page. */
export const isViewing = ({ page, selected }: Pick<PlannerState, 'page' | 'selected'>) =>
  !page || (page === 'map' && selected);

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
  trial: null,
  renaming: null,
  note: '',
  shareCode: '',
  shareNote: '',
  openText: '',
  openError: '',
  importing: null,
  sharingForm: FRESH_SHARING_FORM,
  history: FRESH_HISTORY,
} satisfies Partial<PlannerState>;

/** The map when nothing is going on there. */
export const FRESH_MAP = {
  newAt: null,
  ore: null,
  tip: null,
  overviewOpen: false,
} satisfies Partial<PlannerState>;

/** What is forgotten when another plan comes on screen. */
export const FRESH_PLAN_VIEW = {
  ...FRESH_MAP,
  page: null,
  selected: false,
  past: [],
  future: [],
  open: null,
  hover: null,
  draft: null,
  toast: null,
  view: null,
  mapView: null,
  typed: null,
  trial: null,
  typing: null,
  moving: false,
  drag: null,
} satisfies Partial<PlannerState>;

export const initialState = (): Omit<PlannerState, 'planId' | 'title' | 'plans'> => ({
  ...emptyPlan([]),
  ...CLOSED_DIALOG,
  deleted: null,
  planQuery: '',
  mapQuery: '',
  mapPart: null,
  partsOpen: false,
  allQuick: false,
  ...FRESH_PLAN_VIEW,
  owned: {},
  shared: false,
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
