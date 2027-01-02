import { hasKey, itemName, POWER } from '../core/catalog';
import { formatMoment, joinNames, MAX_RATE, MAX_SUPPLY, parseAmount } from '../core/format';
import { findBestRecipes } from '../core/optimizer';
import { fuelOf } from '../plan/recipesFor';
import { solve } from '../core/solver';
import type { Incoming, ItemId, Objective, Rates, RecipeChoice, Solution, Target, Unlocked } from '../types';
import type { Mining } from '../map/mining';
import type { NodeOwners } from '../map/siting';
import {
  automaticName,
  cleanName,
  newId,
  contentOf,
  designOf,
  emptyPlan,
  isDraft,
  isPlaced,
  keptOf,
  packPlan,
  toTargets,
  unpackPlan,
  withSources,
  type Goal,
  type PlanContent,
  type Preset,
  type SavedPlan,
  type UncheckedPlan,
  incomingOf,
} from '../plan/content';
import { miningOf, nodeUseOf, type NodeUse } from '../plan/nodeUse';
import { LINK_TOKEN } from '../plan/shareCode';
import { writeBackup } from '../store/backup';
import { mergeGear, mergePlan, mergeUnlocked } from '../store/content';
import { isSame } from '../store/fields';
import { nameOf, returnedTo } from '../store/log';
import type { Gear } from '../store/gear';
import { browserStorage, mergeSettings, Store, type Settings, type StoredData } from '../store/Store';
import { clearLink } from './address';
import { AppWindow } from './AppWindow';
import { BackupFile } from './BackupFile';
import { Cache } from './cache';
import { downloadText } from './download';
import { NO_FILTER } from './filter';
import { FocusKeeper } from './FocusKeeper';
import { GroupActions } from './GroupActions';
import { GroupHistory } from './GroupHistory';
import { MapController } from './MapController';
import { PlanLibrary } from './PlanLibrary';
import { RecipeComparison } from './RecipeComparison';
import { PlanNetwork, type Factory } from './PlanNetwork';
import { SaveImport } from './SaveImport';
import { presenceOf } from './presence';
import type { Sharing } from './sharing';
import { Router } from './Router';
import { addressedWorld, type Route } from './routes';
import { StageController } from './StageController';
import {
  CLOSED_DIALOG,
  noPlan,
  FRESH_MAP,
  FRESH_PLAN_VIEW,
  initialState,
  NARROW_WIDTH,
  type Dialog,
  type HistoryEntry,
  type Page,
  type PlannerState,
  type SideEffect,
  type Snapshot,
  type Tab,
  type Toast,
} from './state';
import { SupplyActions } from './SupplyActions';
import { Worlds } from './Worlds';

const MAX_UNDO = 60;
const SAVE_DELAY_MS = 400;
const TYPING_PAUSE_MS = 600;
const NUDGE_PAUSE_MS = 1000;
const TOAST_MS = 20_000;
const UNDO_BUTTON = '[aria-label=Undo]';
const APP_TITLE = 'Beltline';
/** What others did longer ago isn't news. */
const REPORT_MS = 60_000;
/** What follows from the plan on screen. */
export interface Derived {
  targets: Target[];
  /** What comes from outside, for the solver. */
  imports: Incoming;
  /** What each way to pick recipes comes to. */
  recipesBy: Record<Preset, RecipeChoice>;
  recipes: RecipeChoice;
  solution: Solution;
  /** The other plans, which share the map with this one. */
  others: Factory[];
  /** Which of them uses each node. */
  owners: NodeOwners;
  nodeUse: NodeUse;
  mining: Mining;
  /** MW for everything, with the miners if the factory has a place on the map. */
  power: number;
  /** What the factory was before the changes that aren't kept yet. Null without any. */
  before: Before | null;
}
export interface Before {
  targets: Target[];
  solution: Solution;
  mining: Mining;
  power: number;
}

/** What the nearest nodes of a plan follow from. */
const NODE_CAUSES: (keyof PlannerState)[] = [
  'autoNodes',
  'site',
  'goals',
  'rec',
  'preset',
  'bring',
  'partly',
  'speed',
  'miner',
  'minerSpeed',
  'owned',
  'plans',
];

/**
 * The app's state and everything that changes it. The state is only replaced, never changed in place, and every change
 * calls `onChange`. `buildView` in src/view turns it into what the components show.
 */
export class Planner {
  /** When a group was brought back, as far as it was said. */
  private reported = 0;
  /** The text that was last said to be damaged. */
  private saidDamage: string | null = null;
  state: PlannerState;
  readonly store: Store;
  readonly worlds: Worlds;
  readonly cache = new Cache();
  readonly focus = new FocusKeeper();
  readonly network: PlanNetwork;
  readonly router: Router;
  readonly window: AppWindow;
  readonly stage: StageController;
  readonly map: MapController;
  readonly library: PlanLibrary;
  readonly supply: SupplyActions;
  readonly backup: BackupFile;
  readonly saveImport: SaveImport;
  readonly comparison = new RecipeComparison(this);
  /** Null in the version of the app without a server. */
  readonly group: GroupActions | null;
  readonly history: GroupHistory | null;

  /** The plan on screen as it was last read or written, or as it was when it came on screen. */
  private savedPlan: SavedPlan;
  private savedSettings: Settings;
  /** How the plan was when a drag began, for undo. */
  private dragStart: { before: HistoryEntry } | null = null;
  private lastNudge: { what: string; planId: string; at: number } | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private typingTimer: ReturnType<typeof setTimeout> | undefined;
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  /** The product amount that an unfinished run of typing has already changed. */
  private typedInto: number | null = null;

  constructor(
    public onChange: () => void = () => {},
    storage: Storage | null = browserStorage(),
    /** Worlds shared with others. Null in the version of the app without a server. */
    readonly sharing: Sharing | null = null,
  ) {
    this.store = new Store(storage, sharing?.index);
    this.worlds = new Worlds(this);
    const room = sharing?.start(this);
    const first = this.store.index.first(addressedWorld());
    if (room) this.store.open(room.world, room.plans);
    else if (first && !first.shared) this.store.open(first);
    const kept = this.store.load();
    const { plans } = kept;
    const plan = plans.find((p) => p.id === kept.cur) ?? plans[0];
    const start = initialState();
    this.state = {
      ...start,
      ...(plan ? unpackPlan(plan) : {}),
      planId: plan?.id ?? newId(),
      title: plan?.name ?? '',
      plans,
      owned: kept.owned,
      gear: kept.gear,
      dark: kept.dark,
      saveFailing: this.store.failing,
      page: plan ? null : 'plans',
    };
    this.savedPlan = plan ?? this.planNow();
    this.savedSettings = this.state;
    this.network = new PlanNetwork(() => this.state, this.cache);
    this.router = new Router(this);
    this.window = new AppWindow(this);
    this.stage = new StageController(this);
    this.map = new MapController(this);
    this.library = new PlanLibrary(this);
    this.supply = new SupplyActions(this);
    this.saveImport = new SaveImport(this);
    this.group = sharing && new GroupActions(this, sharing);
    this.history = sharing && new GroupHistory(this, sharing);
    const { isSound } = this.store;
    this.backup = new BackupFile(
      async (readFile) => {
        const { ownWorlds } = this.store;
        // Once all worlds are shared, the last plans in the file are worth more than none.
        if (!ownWorlds.some((w) => w.plans.length) && hasPlans(await readFile())) return null;
        return writeBackup(ownWorlds);
      },
      () => this.followBackup(),
      isSound,
      (file) => this.library.restoreFile(file),
    );
    this.reportDamage();
    this.announce();
  }

  setState(patch: Partial<PlannerState>) {
    this.state = { ...this.state, ...patch };
    if (NODE_CAUSES.some((key) => key in patch)) this.map.followNodes();
    this.window.startAtTop();
    this.comparison.follow();
    this.scheduleSave();
    this.onChange();
    this.focus.follow();
    this.announce();
    this.router.sync();
  }
  /** Lets the others in a group see where this person is. */
  announce() {
    if (this.store.shared) this.sharing?.tell(presenceOf(this));
  }

  /** The state with only what is on screen: while no plan is, that of an empty one. */
  get shown(): PlannerState {
    if (this.isPlanOpen) return this.state;
    return { ...this.state, ...emptyPlan([]), miner: this.state.gear.miner, planId: '' };
  }
  /** Works out the plan on screen. */
  derive(): Derived {
    const { shown } = this;
    const { goals, rec, site, owned, speed, preset, pace, planId, shared } = shown;
    const imports = incomingOf(shown);
    const targets = toTargets(goals);
    const fuel = fuelOf(rec);
    const best = (objective: Objective) =>
      this.cache.get(['best', objective, targets, imports, owned, speed, fuel[POWER]?.name], () =>
        findBestRecipes(targets, imports, owned, objective, speed, fuel),
      );
    const recipesBy = { standard: fuel, custom: rec, machines: best('machines'), ore: best('ore') };
    const recipes = recipesBy[preset];
    const solution = solve(targets, recipes, imports, pace, speed);
    // A plan from a link knows nothing about the others.
    const others = shared ? [] : this.network.factories().filter((f) => f.id !== planId);
    const owners = shared ? {} : this.network.nodeOwners(planId);
    const nodeUse = nodeUseOf(shown, solution);
    const mining = miningOf(shown, solution);
    // How many miners it takes depends on the nodes, so their power only counts once these are known.
    const power = solution.power + (site ? mining.power : 0);
    const before = this.isDraft ? this.deriveKept() : null;
    return { targets, imports, recipesBy, recipes, solution, others, owners, nodeUse, mining, power, before };
  }
  private deriveKept(): Before {
    const plan = keptOf(contentOf(this.state));
    const targets = toTargets(plan.goals);
    const solution = this.network.solve({ targets, plan });
    const mining = miningOf(plan, solution);
    return { targets, solution, mining, power: solution.power + mining.power };
  }
  /** The power for another way to make the same products, with the same nodes. */
  powerFor(solution: Solution) {
    return solution.power + (this.state.site ? miningOf(this.state, solution).power : 0);
  }

  // ---- Changes to the plan, and undo

  private snapshot(): Snapshot {
    return { ...contentOf(this.state), owned: this.state.owned };
  }
  /**
   * Every change to the plan goes through here, so it can be undone.
   *
   * @param also what the change did to other plans
   * @param sameStep makes it part of the step before
   */
  change(patch: Partial<PlannerState>, { also, sameStep = false }: { also?: SideEffect; sameStep?: boolean } = {}) {
    this.lastNudge = null;
    let replaced: ItemId[] = [];
    // A product is made here, so it can't come from another factory as well.
    if (patch.goals) {
      const made = new Set(patch.goals.map((g) => g.id));
      const sources = {
        bring: patch.bring ?? this.state.bring,
        partly: patch.partly ?? this.state.partly,
      };
      replaced = [...made].filter((id) => sources.bring[id]);
      made.forEach((id) => Object.assign(sources, withSources(sources, id, null)));
      patch = { ...patch, ...sources };
    }
    const next = { ...this.state, ...patch };
    // From here on, changes to it are a draft.
    if (isPlaced(next)) patch = { ...patch, kept: next.kept ?? designOf(next) };
    else if (next.kept) patch = { ...patch, kept: null };
    const past = sameStep ? this.state.past : pushed(this.state.past, { ...this.snapshot(), also });
    this.setState({ ...patch, past, future: [], toast: null });
    if (replaced.length) {
      const text = `${joinNames(replaced.map(itemName))} ${replaced.length > 1 ? 'are' : 'is'} made here now and no longer imported.`;
      this.say(text);
    }
  }

  /** Changes the plan on screen and others in one step, which is saved at once. */
  changeSeveral(patch: Partial<PlannerState>, others: SavedPlan[], also: SideEffect) {
    this.change(patch, { also });
    this.savedPlan = this.planNow();
    this.write({ ...this.store.load(), plans: withPlan(others, this.savedPlan) });
  }

  /** Moves something with the arrow keys. A run of key presses is one step to undo. */
  nudge(what: string, patch: Partial<PlannerState>) {
    const { planId } = this.state;
    const last = this.lastNudge;
    const at = Date.now();
    if (last?.what === what && last.planId === planId && at - last.at < NUDGE_PAUSE_MS) this.setState(patch);
    else this.change(patch);
    this.lastNudge = { what, planId, at };
  }

  /** For drags, which change the state on the way: remembers how things are now. Call the result once the drag is over. */
  beginDrag() {
    this.lastNudge = null;
    const drag = (this.dragStart = { before: this.snapshot() });
    return (patch: Partial<PlannerState> = {}) => {
      // Another plan has come on screen.
      if (this.dragStart !== drag) return;
      this.dragStart = null;
      this.setState({ ...patch, past: pushed(this.state.past, drag.before), future: [], toast: null });
    };
  }

  /** Whether the factory on screen has changes that aren't kept yet. */
  get isDraft() {
    return this.isPlanOpen && !this.state.shared && isDraft(this.state);
  }
  /** Makes the draft the real factory, for all others too. */
  keepDraft() {
    this.commitAmount();
    this.change({ kept: designOf(this.state) });
    this.focus.rescue(UNDO_BUTTON);
  }
  /** Goes back to the factory as it was kept. What is built, its name and its place stay. */
  discardDraft() {
    this.setState({ draft: null, typing: null });
    this.change(contentOf(keptOf(this.state)));
    this.focus.rescue(UNDO_BUTTON);
  }

  get canUndo() {
    return !!this.state.past.length;
  }
  get canRedo() {
    return !!this.state.future.length;
  }
  undo() {
    this.travel('past', 'future');
  }
  redo() {
    this.travel('future', 'past');
  }
  private travel(from: 'past' | 'future', to: 'past' | 'future') {
    const entry = this.state[from].at(-1);
    if (!entry) return;
    const { also, ...content } = entry;
    if (also && this.supply.isOutdated(also)) {
      this.setState({ [from]: [] });
      this.say("The merged plan has changed since, so this can't be repeated.");
      return;
    }
    const now: HistoryEntry = { ...this.snapshot(), also: also && this.supply.revert(also) };
    const siteBefore = JSON.stringify(this.state.site);
    this.lastNudge = null;
    this.setState({
      ...content,
      [from]: this.state[from].slice(0, -1),
      [to]: [...this.state[to], now],
      toast: null,
      tip: null,
    });
    // The others have it already, so this plan shouldn't lag behind.
    if (also) this.flush();
    if (this.isOnMap && siteBefore !== JSON.stringify(this.state.site)) this.map.showFactory();
  }

  // ---- Product amounts, which wait until they are complete and then count as one change

  typeAmount(index: number, text: string) {
    this.setState({ draft: { index, text } });
    clearTimeout(this.typingTimer);
    this.typingTimer = setTimeout(() => {
      if (parseAmount(this.state.draft?.text ?? '') > 0) this.commitAmount(true);
    }, TYPING_PAUSE_MS);
  }

  /** @param stillTyping keeps showing what was typed, such as "12." */
  commitAmount(stillTyping = false) {
    clearTimeout(this.typingTimer);
    const draft = this.state.draft;
    if (!draft) return;
    const sameStep = this.typedInto === draft.index;
    const goal: Goal | undefined = this.state.goals[draft.index];
    const amount = parseAmount(draft.text);
    const text = String(Math.min(amount, MAX_RATE));
    const isNew = !!goal && amount > 0 && text !== goal.text;
    this.typedInto = stillTyping && (isNew || sameStep) ? draft.index : null;
    if (!stillTyping) this.setState({ draft: null });
    if (isNew) this.change({ goals: this.state.goals.map((g) => (g === goal ? { ...g, text } : g)) }, { sameStep });
  }

  setAmount(index: number, amount: number) {
    const text = String(Math.min(Math.round(amount * 1000) / 1000, MAX_RATE));
    this.change({ goals: this.state.goals.map((g, i) => (i === index ? { ...g, text } : g)), draft: null });
  }

  // ---- Raw materials at hand

  /** The amounts that count right now, with the one being typed. */
  limits(): Rates {
    const { typed, have } = this.state;
    if (!typed) return have;
    const limits = { ...have };
    const amount = parseAmount(typed.text);
    if (amount >= 0) limits[typed.id] = Math.min(amount, MAX_SUPPLY);
    else if (!typed.text.trim()) delete limits[typed.id];
    return limits;
  }

  commitLimit() {
    const { have, typed } = this.state;
    if (!typed) return;
    const limits = this.limits();
    this.setState({ typed: null });
    if (limits[typed.id] !== have[typed.id]) this.change({ have: limits });
  }

  // ---- Saving

  private get isPlanSaved() {
    // One from a link is only saved once it is kept.
    return this.state.shared || isSame(this.planNow(), this.savedPlan);
  }
  private get isSaved() {
    const settings = ({ owned, gear, dark }: Settings) => [owned, gear, dark];
    return isSame(settings(this.state), settings(this.savedSettings)) && this.isPlanSaved;
  }

  private scheduleSave() {
    if (this.saveTimer || this.isSaved) return;
    // Others in a group see a drag anyway, and its end is saved at once.
    if (this.store.shared && this.map.isDragging && this.map.isCarrying) return;
    this.saveTimer = setTimeout(() => this.flush(), SAVE_DELAY_MS);
  }

  /** Saves now if there is anything to save. */
  flush() {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (!this.isSaved) this.save();
  }

  /** Also what is still being typed. */
  saveAll() {
    this.commitLimit();
    this.commitAmount();
    this.flush();
  }

  /** The plan on screen, as it is stored. */
  private planNow(): SavedPlan {
    return { id: this.state.planId, name: this.state.title, ...packPlan(this.state) };
  }

  /** Reads what is stored again before writing, so two tabs or two people do not wipe each other's work. */
  save() {
    const data = this.store.load();
    this.takeInSettings(data);
    const stored = data.plans.find((p) => p.id === this.state.planId);
    if (stored) this.takeIn(stored);
    const { owned, gear, dark, planId, page, shared } = this.state;
    if (shared || (page && !stored)) {
      // Only the settings have changed. What is on screen isn't one of the plans.
      if (!shared) this.savedPlan = this.planNow();
      this.write({ ...data, owned, dark, gear });
      return;
    }
    const plan = this.planNow();
    this.savedPlan = plan;
    this.write({ ...data, owned, dark, gear, plans: withPlan(data.plans, plan), cur: planId });
  }

  /** Puts what others have set together with what has been set here since. */
  private takeInSettings(stored: Settings) {
    const { state } = this;
    const settings = mergeSettings(this.savedSettings, state, stored);
    this.savedSettings = stored;
    this.carryUnlocked(state.owned, settings.owned);
    this.state = { ...this.state, ...settings };
  }
  /** Puts what others have changed in the plan on screen into it, and into every step that undo can bring back. */
  private takeIn(stored: SavedPlan) {
    const before = this.savedPlan;
    this.savedPlan = stored;
    if (isSame(before, stored)) return;
    const redo = <T extends PlanContent>(entry: T): T => {
      const plan = mergePlan(before, { id: before.id, name: before.name, ...packPlan(entry) }, stored);
      return { ...entry, ...unpackPlan(plan) };
    };
    const { past, future } = this.state;
    const now = mergePlan(before, this.planNow(), stored);
    if (this.dragStart) this.dragStart.before = redo(this.dragStart.before);
    this.state = {
      ...this.state,
      ...unpackPlan(now),
      title: now.name,
      past: past.map(redo),
      future: future.map(redo),
    };
  }

  /** What a save of the game or someone else unlocked is no part of any step, so undo leaves it alone. */
  private carryUnlocked(before: Unlocked, after: Unlocked) {
    const carry = <T extends { owned: Unlocked }>(entry: T): T => ({
      ...entry,
      owned: mergeUnlocked(before, entry.owned, after),
    });
    const { past, future } = this.state;
    if (this.dragStart) this.dragStart.before = carry(this.dragStart.before);
    this.state = { ...this.state, past: past.map(carry), future: future.map(carry) };
  }

  /** Stores everything as it is given. */
  write(data: StoredData) {
    this.takeInSettings(data);
    this.store.save(data);
    this.backup.update();
    this.setState({ plans: data.plans, saveFailing: this.store.failing });
  }

  /** Sets what is unlocked and what can be built, for all plans. Returns how to take it back. */
  takeSettings(owned: Unlocked, gear: Gear) {
    const { owned: ownedBefore, gear: gearBefore } = this.state;
    const put = (owned: Unlocked, gear: Gear) => {
      this.carryUnlocked(this.state.owned, owned);
      this.setState({ owned, gear });
      this.flush();
    };
    put(owned, gear);
    // Keeps what others have changed since.
    return () => put(mergeUnlocked(owned, ownedBefore, this.state.owned), mergeGear(gear, gearBefore, this.state.gear));
  }

  /** Only works right after a click. */
  startBackup() {
    // Next time, a browser without anything stored would look like one that lost its plans.
    this.store.keep();
    return this.backup.start();
  }
  /** A backup that stopped is easy to miss, so it is said once wherever you are. */
  private followBackup() {
    const { trouble } = this.backup;
    if (trouble && !this.state.dialog) this.say(trouble.text, trouble);
    else this.setState({});
  }

  private reportDamage() {
    const { damaged } = this.store;
    if (damaged === null || this.saidDamage === damaged) return;
    this.saidDamage = damaged;
    const run = () => downloadText('factory-plans-damaged.json', damaged);
    this.state.toast = {
      text: "Couldn't read your saved plans. The old data was kept.",
      action: { label: 'Download it', run },
    };
  }

  // ---- Which plan is on screen

  /** Takes another plan in the place of the one before, and leaves everything else on screen as it is. */
  private swapPlan(plan: SavedPlan | undefined) {
    this.typedInto = null;
    this.dragStart = null;
    const next = (this.savedPlan = plan ?? noPlan());
    const { id: planId, name: title } = next;
    this.state = { ...this.state, ...unpackPlan(next), planId, title, shared: false, past: [], future: [] };
  }
  /** What was going on with the plan before ends here. */
  private replacePlan(plan: SavedPlan | undefined) {
    this.map.reset();
    this.state = { ...this.state, ...FRESH_PLAN_VIEW, page: plan ? null : 'plans' };
    this.swapPlan(plan);
  }

  /** Where the plan on screen was opened from. Null if the address led there. */
  private cameFrom: 'plans' | 'map' | null = null;

  /** Puts another plan on screen, or the list if there is none. Save the one before first. */
  show(plan: SavedPlan | undefined) {
    if (this.state.page === 'plans') this.cameFrom = 'plans';
    else if (this.isOnMap) this.cameFrom = 'map';
    const { dialog, past, future, shared } = this.state;
    // Coming back from another page, the steps before can still be undone.
    const isBack = !!plan && !shared && isSame(this.planNow(), plan);
    this.replacePlan(plan);
    this.setState({
      ...(isBack ? { past, future } : {}),
      dialog: dialog === 'limits' ? null : dialog,
      tab: null,
      setupOpen: false,
    });
    const data = this.store.load();
    this.write({ ...data, cur: data.plans.find((p) => p.id === plan?.id)?.id ?? data.cur });
    this.focus.rescue('.page-name');
  }

  /** After plans were changed from a page: the one behind it follows. */
  reopenBehind() {
    const { page } = this.state;
    const { plans } = this.store.load();
    const plan = plans.find((p) => p.id === this.state.planId);
    if (plan && isSame(this.planNow(), plan)) return;
    this.show(plan ?? plans[0]);
    this.setState({ page });
  }

  /** Saves this plan and opens another one, with the details of a part if one is given. */
  openPlan(id: string, item: ItemId | null = null) {
    this.library.finishRenaming();
    this.commitAmount();
    this.flush();
    const plan = this.store.load().plans.find((p) => p.id === id);
    if (!plan) return false;
    this.show(plan);
    this.setState({ open: item });
    return true;
  }

  /** Opens another plan in the same view. */
  replaceWith(id: string) {
    const { tab } = this.state;
    if (this.isOnMap) this.map.openFactory(id);
    else if (this.openPlan(id)) this.setState({ tab });
  }

  /** Shows a plan someone shared, without touching the ones kept here. */
  visit(plan: UncheckedPlan) {
    this.library.finishRenaming();
    this.commitAmount();
    this.flush();
    this.map.reset();
    const content = unpackPlan(plan);
    this.setState({
      ...FRESH_PLAN_VIEW,
      ...CLOSED_DIALOG,
      ...content,
      shared: true,
      planId: newId(),
      title: cleanName(plan.name),
    });
  }
  /** Keeps a shared plan as one of your own. Its place was in the world of whoever sent it. */
  adopt() {
    this.setState({ shared: false, site: null, isTrial: false, autoNodes: false, nodes: [], kept: null });
    this.save();
    clearLink();
  }
  /** Goes back from a shared plan to your own. */
  leave() {
    this.flush();
    clearLink();
    this.restoreOwn();
  }
  private restoreOwn() {
    const { plans, cur } = this.store.load();
    const find = (id: string | null) => plans.find((p) => p.id === id);
    this.show(find(this.savedPlan.id) ?? find(cur) ?? plans[0]);
  }

  // ---- Where someone is, for the address

  /** Null for a plan from a link, which has the link for an address. */
  get route(): Route | null {
    const { page, shared, planId, open } = this.state;
    const { tab } = this;
    const world = this.worlds.address;
    if (page === 'plans' || page === 'map') return { at: page, world };
    if (page) return { at: page };
    if (shared) return null;
    return { at: 'plan', world, id: planId, tab, part: open };
  }
  /** Whether a view still leads somewhere. */
  has(route: Route): boolean {
    if (route.at === 'missing') return false;
    if (route.at === 'settings') return true;
    const world = this.worlds.find(route.world);
    if (!world || route.at !== 'plan') return !!world;
    const isHere = (plans: SavedPlan[]) => plans.some((p) => p.id === route.id);
    if (this.worlds.isOpen(route.world)) return isHere(this.state.plans);
    return !!world.shared || isHere(this.store.localAt(world.id).read().plans);
  }
  /**
   * Puts a view on screen. Its world has to be open already.
   *
   * @param isBack for going through the history
   */
  goTo(route: Route, isBack = false) {
    const { page, shared, planId } = this.state;
    if (route.at === 'map') this.map.showAll(isBack);
    else if (route.at !== 'plan') {
      if (page !== route.at) this.openPage(route.at);
    } else {
      const isThere = !page && !shared && planId === route.id;
      const { tab, part } = route;
      if (!isThere && !(tab === 'map' ? this.map.openFactory(route.id) : this.openPlan(route.id))) {
        this.openPage('missing');
        return;
      }
      if (!part) this.close();
      this.setState({ tab, open: part && hasKey(this.derive().solution.nodes, part) ? part : null, hover: null });
    }
  }
  openPage(page: Page) {
    this.library.finishRenaming();
    this.commitAmount();
    this.flush();
    this.map.reset();
    if (this.state.shared) this.restoreOwn();
    this.setState({
      ...CLOSED_DIALOG,
      ...FRESH_MAP,
      page,
      mapPart: page === 'map' ? this.state.mapPart : null,
      allQuick: false,
      open: null,
      hover: null,
    });
    this.focus.rescue('.page-name');
  }
  /** From the open plan to where it was opened from. */
  leavePlan() {
    this.openPage(this.cameFrom ?? (this.isOnMap ? 'map' : 'plans'));
  }
  /** A window that has to be closed first is on top of the view. */
  get hasTask() {
    return !!this.state.dialog || this.map.isOverviewOnTop;
  }
  dismiss() {
    if (this.state.dialog) this.close();
    else if (this.map.isOverviewOnTop) this.map.showOverview(false);
  }
  /** For the tab of the browser. */
  get pageTitle() {
    const { page } = this.state;
    const titles: Record<Page, string> = {
      plans: this.worlds.title ?? 'Plans',
      map: 'World map',
      settings: 'Settings',
      missing: '',
    };
    return [page ? titles[page] : this.planName, APP_TITLE].filter(Boolean).join(' - ');
  }

  /** Which way of looking at a plan is on screen. */
  get tab(): Tab {
    const { tab, shared } = this.state;
    // A plan from a link has its place in the world of whoever sent it.
    return tab && !(shared && tab === 'map') ? tab : this.isNarrow ? 'list' : 'flow';
  }
  showTab(tab: Tab) {
    // On a small screen the open settings would hide what was asked for.
    this.setState({ page: null, tab, hover: null, setupOpen: false });
  }
  /** On the map with all factories, or where the plan on screen has its place. */
  get isOnMap() {
    const { page } = this.state;
    return page ? page === 'map' : this.tab === 'map';
  }
  /** Behind a page, the last plan only waits. */
  get isPlanOpen() {
    return !this.state.page;
  }
  /** Whether an address holds a plan someone shared, or an invite to a group. */
  isLink(hash: string) {
    return hash.includes(LINK_TOKEN) || (!!this.group && !!this.sharing?.isInvite(hash));
  }

  /** A plan's own name, or what it is called until it has one. */
  get planName() {
    return this.state.title || automaticName(this.state.goals);
  }

  get isNarrow() {
    return this.state.width > 0 && this.state.width < NARROW_WIDTH;
  }

  // ---- Panels

  /** Unfolds the settings on a small screen, or folds them. That can be done from far down in them. */
  toggleSetup() {
    const { setupOpen } = this.state;
    if (setupOpen) this.window.scrollTo(0);
    this.setState({ setupOpen: !setupOpen });
  }

  /** For the panels themselves. Always the same object, so that it doesn't make them draw again. */
  readonly panel = { focus: this.focus, close: () => this.close() };

  /** @param target what takes the focus */
  openDialog(dialog: Dialog, target: 'panel' | 'input' = dialog === 'picker' ? 'input' : 'panel') {
    this.focus.enter(target);
    this.setState({ ...CLOSED_DIALOG, dialog });
  }

  /** Closes the dialog, or else the details. */
  close() {
    this.commitLimit();
    if (this.state.dialog === 'import') this.saveImport.leave();
    const { open, dialog } = this.state;
    if (!open && !dialog) return;
    this.setState(dialog ? CLOSED_DIALOG : { open: null, hover: null });
    this.focus.leave();
  }

  /** Opens the details of a part. */
  openDetails(id: ItemId, patch: Partial<PlannerState> = {}) {
    this.setState({ open: id, hover: null, dialog: null, ...patch });
  }

  /**
   * One short line at the bottom, for what can't be seen otherwise. It only offers to undo what the arrows in the header
   * don't: they are for everything in the plan that is open.
   */
  say(text: string, action?: Toast['action']) {
    this.setState({ toast: { text, action } });
    this.releaseToast();
  }
  /** It stays as long as someone points at it or has the focus in it. */
  holdToast() {
    clearTimeout(this.toastTimer);
  }
  releaseToast() {
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.setState({ toast: null }), TOAST_MS);
  }

  /** For after a change that slides other buttons under the pointer: a second click right away is ignored. */
  settle() {
    this.window.ignoreClicks();
    this.focus.rescue();
  }

  // ---- What others have changed

  /** Takes in what another tab or another person has changed, and keeps what isn't saved here yet. */
  followStore() {
    const data = this.store.load();
    const before = this.state;
    const wasOpen = this.isPlanOpen;
    const wasDraft = this.isDraft;
    const { shared, planId } = before;
    if (shared) {
      // While a plan from a link is open, the rest waits until it is closed or kept.
      this.setState({ plans: data.plans });
      return;
    }
    const plan = data.plans.find((p) => p.id === planId);
    const lost = !plan && this.isPlanSaved && before.plans.some((p) => p.id === planId) ? this.savedPlan : null;
    this.takeInSettings(data);
    this.state = { ...this.state, plans: data.plans };

    if (plan) {
      this.takeIn(plan);
      Object.assign(this.state, this.followGoals(before.goals));
    }
    // A view that follows the factory would jump whenever someone else moves it.
    if (this.isOnMap && !this.state.mapView && this.map.frame) this.state.mapView = this.map.frame.view;
    if (lost && wasOpen) {
      const isOnMap = this.isOnMap;
      const mapView = isOnMap ? this.state.mapView : null;
      this.replacePlan(data.plans[0]);
      Object.assign(this.state, CLOSED_DIALOG, { page: isOnMap ? 'map' : 'plans', mapView });
    } else if (lost) this.swapPlan(data.plans[0]);
    this.setState({});
    this.backup.update();
    if (lost && wasOpen) this.offerBack(lost);
    else if (this.sharing?.open) {
      this.reportReturn();
      if (wasDraft && !this.isDraft) this.reportDraft();
    }
  }

  /** Says that someone else kept or discarded the draft that is on screen. */
  private reportDraft() {
    const { myId, log } = this.sharing!;
    const last = log.findLast((e) => e.id === this.state.planId);
    if (!last || last.who === myId || (last.what !== 'kept' && last.what !== 'discarded')) return;
    this.say(`The changes to ${this.planName} were ${last.what} on another device.`);
  }

  /** Says that someone else brought back how the plans were, because nobody should miss that. */
  private reportReturn() {
    const { myId, log } = this.sharing!;
    const last = log.at(-1);
    const returned = last && returnedTo(last);
    if (!returned || last.who === myId || last.at === this.reported || Date.now() - last.at > REPORT_MS) return;
    this.reported = last.at;
    this.say(`The plans from ${formatMoment(returned)} were restored on another device.`, {
      label: 'History',
      run: () => void this.history?.open(),
    });
  }

  /** What is being typed or picked stays with its product when others add or remove some. */
  private followGoals(before: Goal[]): Partial<PlannerState> {
    const { goals, draft, picking, dialog } = this.state;
    if (goals === before) return {};
    const placeOf = (index: number) => goals.findIndex((g) => g.id === before[index]?.id);
    const patch: Partial<PlannerState> = {};
    if (this.typedInto !== null) this.typedInto = placeOf(this.typedInto);
    if (draft) {
      const index = placeOf(draft.index);
      patch.draft = index < 0 ? null : { ...draft, index };
    }
    if (dialog === 'picker' && typeof picking === 'number') {
      const index = picking < before.length ? placeOf(picking) : goals.length;
      Object.assign(patch, index < 0 ? CLOSED_DIALOG : { picking: index });
    }
    return patch;
  }

  /** Someone else deleted the plan that was on screen here. */
  private offerBack(plan: SavedPlan) {
    const how = this.store.shared ? 'on another device' : 'in another tab';
    this.say(`${nameOf(plan)} was deleted ${how}.`, {
      label: 'Bring it back',
      run: () => {
        const data = this.store.load();
        if (!data.plans.some((p) => p.id === plan.id)) this.write({ ...data, plans: [...data.plans, plan] });
        this.openPlan(plan.id);
      },
    });
    this.focus.rescue('.toast-action');
  }

  /** After another world was opened: nothing of the one before stays on screen, except for the page. A plan gives way to the list. */
  startOver() {
    const data = this.store.load();
    const { plans, cur, owned, gear, dark } = data;
    const { page } = this.state;
    this.savedSettings = data;
    this.replacePlan(plans.find((p) => p.id === cur) ?? plans[0]);
    clearLink();
    this.setState({
      ...CLOSED_DIALOG,
      ...FRESH_MAP,
      deleted: null,
      filter: NO_FILTER,
      mapPart: null,
      allQuick: false,
      plans,
      owned,
      gear,
      dark,
      page: page && page !== 'missing' ? page : 'plans',
      mapView: 'world',
    });
    this.reportDamage();
    this.backup.update();
    this.focus.rescue('.page-name');
  }
}

/** Whether there are any plans in the text of a backup. */
function hasPlans(text: string) {
  const { worlds = [] } = (text ? JSON.parse(text) : {}) as { worlds?: { plans?: unknown[] }[] };
  return worlds.some((w) => w.plans?.length);
}
const pushed = <T>(entries: T[], entry: T) => [...entries, entry].slice(-MAX_UNDO);
const withPlan = (plans: SavedPlan[], plan: SavedPlan) =>
  plans.some((p) => p.id === plan.id) ? plans.map((p) => (p.id === plan.id ? plan : p)) : [...plans, plan];
