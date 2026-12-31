import { hasKey, itemName } from '../core/catalog';
import { formatMoment, joinNames, MAX_RATE, MAX_SUPPLY, parseAmount } from '../core/format';
import { findBestRecipes } from '../core/optimizer';
import { solve, isBroughtIn } from '../core/solver';
import { NODES } from '../data/world';
import type { Game } from '../game/types';
import type { Incoming, ItemId, Objective, Rates, RecipeChoice, Solution, Target, Unlocked } from '../types';
import { planMining, type Mining } from '../map/mining';
import { freeAt, type NodeClaims } from '../map/siting';
import {
  automaticName,
  cleanName,
  newId,
  contentOf,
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
import { decode, LINK_TOKEN } from '../plan/shareCode';
import { writeBackup } from '../store/backup';
import { isSame, mergeGear, mergePlan, mergeUnlocked } from '../store/content';
import { nameOf, returnedTo } from '../store/log';
import type { SharedPlans } from '../store/shared';
import {
  browserStorage,
  mergeSettings,
  Store,
  STORAGE_KEY,
  type Gear,
  type Settings,
  type StoredData,
} from '../store/Store';
import { clearLink, INVITE_TOKEN } from './address';
import { BackupFile } from './BackupFile';
import { Cache } from './cache';
import { downloadText } from './download';
import { FocusKeeper } from './FocusKeeper';
import { GroupActions } from './GroupActions';
import { GroupHistory } from './GroupHistory';
import { MapController } from './MapController';
import { PlanLibrary } from './PlanLibrary';
import { RecipeComparison } from './RecipeComparison';
import { PlanNetwork, type Factory } from './PlanNetwork';
import { SaveImport } from './SaveImport';
import { presenceOf } from './presence';
import type { Group, Sharing } from './sharing';
import { Router } from './Router';
import type { Route } from './routes';
import { StageController } from './StageController';
import {
  CLOSED_DIALOG,
  noPlan,
  FRESH_PLAN_VIEW,
  initialState,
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

const MAX_UNDO = 60;
const SAVE_DELAY_MS = 400;
const TYPING_PAUSE_MS = 600;
const NUDGE_PAUSE_MS = 1000;
const TOAST_MS = 20_000;
const APP_TITLE = 'Beltline';
/** What others did longer ago isn't news. */
const REPORT_MS = 60_000;
/** Below this width the panels are stacked instead of floating over the chart. */
export const NARROW_WIDTH = 820;

/** What follows from the plan on screen. */
export interface Derived {
  targets: Target[];
  /** What comes from outside, for the solver. */
  imports: Incoming;
  /** What each way to pick recipes comes to. */
  recipesBy: Record<Preset, RecipeChoice>;
  recipes: RecipeChoice;
  solution: Solution;
  /** The other plans and the factories in the game, which share the map with this plan. */
  others: Factory[];
  nodeUse: NodeUse;
  mining: Mining;
  /** MW for everything, with the miners if the factory has a place on the map. */
  power: number;
}
export interface NodeUse {
  /** What the others take from each node. */
  claims: NodeClaims;
  needs: Target[];
  /** What the chosen nodes give. */
  output: Rates;
  /** What they give too little of. */
  lacks: Target[];
}

/** The miners and extractors that a plan takes, on the nodes with something left. */
function miningFor(plan: PlanContent, solution: Solution, nodes: number[], { needs, output, claims }: NodeUse) {
  const { miner, minerSpeed, site } = plan;
  const { water } = solution.nodes;
  return planMining({
    needs,
    nodes: site ? nodes.filter((i) => freeAt(NODES[i], claims, miner, minerSpeed) > 0) : [],
    output,
    claims,
    miner,
    speed: minerSpeed,
    water: water && !water.made && !isBroughtIn(incomingOf(plan), 'water') ? water.rate : 0,
  });
}

/**
 * The app's state and everything that changes it. The state is only replaced, never changed in place, and every change
 * calls `onChange`. `buildView` in src/view turns it into what the components show.
 */
export class Planner {
  /** When a group was brought back, as far as it was said. */
  private reported = 0;
  state: PlannerState;
  readonly store: Store;
  readonly cache = new Cache();
  readonly focus = new FocusKeeper();
  readonly network: PlanNetwork;
  readonly router: Router;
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
  /** The page, or the plan and its tab, that was on screen last. */
  private viewBefore = '';
  private ignoreClicksUntil = 0;
  private detach: (() => void) | null = null;
  private openedLink = false;

  constructor(
    public onChange: () => void = () => {},
    storage: Storage | null = browserStorage(),
    /** Plans shared with others. Null in the version of the app without a server. */
    readonly sharing: Sharing | null = null,
  ) {
    this.store = new Store(storage);
    this.store.shared = sharing?.start(this) ?? null;
    const kept = this.store.load();
    const { plans, game } = kept;
    const plan = plans.find((p) => p.id === kept.cur) ?? plans[0];
    const start = initialState();
    this.state = {
      ...start,
      ...(plan ? unpackPlan(plan) : {}),
      planId: plan?.id ?? newId(),
      title: plan?.name ?? '',
      plans,
      game,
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
        const own = this.store.own();
        // Once all plans are shared, the last ones in the file are worth more than none.
        if (!own.plans.length && !own.game) {
          const before = await readFile();
          const { plans = [], game } = (before ? JSON.parse(before) : {}) as {
            plans?: UncheckedPlan[];
            game?: unknown;
          };
          if (game || plans.length) return null;
        }
        return writeBackup(own);
      },
      () => this.followBackup(),
      isSound,
      // It only holds the plans of this browser, which are nobody else's business.
      async (file) => ((await this.enterGroup(null)) ? this.library.restoreFile(file, true) : null),
    );
    this.reportDamage();
    this.announce();
  }

  setState(patch: Partial<PlannerState>) {
    this.state = { ...this.state, ...patch };
    this.startAtTop();
    this.comparison.follow();
    this.scheduleSave();
    this.onChange();
    this.focus.follow();
    this.announce();
    this.router.sync();
  }
  /** On a small screen all views scroll as one, and another one starts at its top. */
  private startAtTop() {
    const { page, planId } = this.state;
    const view = page ?? `${planId} ${this.tab}`;
    if (view !== this.viewBefore && this.root) this.root.scrollTop = 0;
    this.viewBefore = view;
  }
  /** Lets the others in a group see where this person is. */
  announce() {
    if (this.store.shared) this.sharing?.tell(presenceOf(this));
  }

  /** Works out the plan on screen. */
  derive(): Derived {
    const { goals, owned, speed, preset, pace } = this.state;
    const imports = incomingOf(this.state);
    const targets = toTargets(goals);
    const best = (objective: Objective) =>
      this.cache.get(['best', objective, targets, imports, owned, speed], () =>
        findBestRecipes(targets, imports, owned, objective, speed),
      );
    const recipesBy = { standard: {}, custom: this.state.rec, machines: best('machines'), ore: best('ore') };
    const recipes = recipesBy[preset];
    const solution = solve(targets, recipes, imports, pace, speed);
    // A plan from a link knows nothing about the others.
    const others = this.state.shared ? [] : this.network.factories().filter((f) => f.id !== this.state.planId);
    const { nodeUse, nodes } = this.map.followPlan(solution, this.claims);
    const mining = miningFor(this.state, solution, nodes, nodeUse);
    // How many miners it takes depends on the nodes, so their power only counts once these are known.
    const power = solution.power + (this.state.site ? mining.power : 0);
    return { targets, imports, recipesBy, recipes, solution, others, nodeUse, mining, power };
  }
  /** What the others take from the nodes. */
  get claims(): NodeClaims {
    return this.state.shared ? {} : this.network.claims();
  }
  /**
   * Shows what the chosen nodes could make. The amounts are only tried out: the plan takes the new products, not these
   * limits, because nodes can change later.
   */
  makeMost() {
    const { needs, output } = this.derive().nodeUse;
    const { have } = this.state;
    const offered = {
      ...have,
      ...Object.fromEntries(needs.map((n) => [n.id, Math.min(output[n.id] ?? 0, have[n.id] ?? Infinity)])),
    };
    this.openDialog('limits');
    this.setState({ trial: { offered, limits: offered } });
  }
  /** The power for another way to make the same products, with the nodes that this would take. */
  powerFor(solution: Solution) {
    if (!this.state.site) return solution.power;
    const { nodes, nodeUse } = this.map.nodesFor(solution, this.claims);
    return solution.power + miningFor(this.state, solution, nodes, nodeUse).power;
  }

  // ---- Changes to the plan, and undo

  private snapshot(): Snapshot {
    return { ...contentOf(this.state), owned: this.state.owned };
  }
  /**
   * Every change to the plan goes through here, so it can be undone.
   *
   * @param also what the change did to another plan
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
      made.forEach((id) => Object.assign(sources, withSources(sources, id, false)));
      patch = { ...patch, ...sources };
    }
    const past = sameStep ? this.state.past : pushed(this.state.past, { ...this.snapshot(), also });
    this.setState({ ...patch, past, future: [], toast: null });
    if (replaced.length) {
      const text = `${joinNames(replaced.map(itemName))} ${replaced.length > 1 ? 'are' : 'is'} made here now and no longer brought in.`;
      this.say(text, { label: 'Undo', run: () => this.undo() });
    }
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
    const now: HistoryEntry = { ...this.snapshot(), also: also && this.supply.revert(also) };
    const siteBefore = JSON.stringify(this.state.site);
    this.lastNudge = null;
    this.setState({
      ...content,
      [from]: this.state[from].slice(0, -1),
      [to]: [...this.state[to], now],
      toast: null,
      finding: false,
      spot: null,
      tip: null,
    });
    if (this.state.tab === 'map' && siteBefore !== JSON.stringify(this.state.site)) this.map.showFactory();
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

  /** The amounts that count right now: tried out from the map or kept, with the one being typed. */
  limits(): Rates {
    const { typed, dialog, trial, have } = this.state;
    const base = dialog === 'limits' && trial ? trial.limits : have;
    if (!typed) return base;
    const limits = { ...base };
    const amount = parseAmount(typed.text);
    if (amount >= 0) limits[typed.id] = Math.min(amount, MAX_SUPPLY);
    else if (!typed.text.trim()) delete limits[typed.id];
    return limits;
  }

  commitLimit() {
    const { have, typed, trial } = this.state;
    if (!typed) return;
    const limits = this.limits();
    this.setState({ typed: null });
    if (trial) this.setState({ trial: { ...trial, limits } });
    else if (limits[typed.id] !== have[typed.id]) this.change({ have: limits });
  }

  // ---- Saving

  private get isPlanSaved() {
    // One from a link is only saved once it is kept.
    return this.state.shared || isSamePlan(this.planNow(), this.savedPlan);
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
    const { site, planId, nodes } = this.state;
    // Other plans keep off the nodes this one uses, so those are stored too, also when nothing else changed.
    const stored = site && this.store.load().plans.find((p) => p.id === planId);
    // In a group only whoever changes something writes them down. Otherwise two people could go on forever.
    // Unless a stored one is used up by someone else, which would go on being said until someone does.
    const nodesMoved =
      !!stored &&
      JSON.stringify(stored.nodes) !== JSON.stringify(nodes) &&
      (!this.store.shared || this.isUsedUp(stored.nodes));
    if (nodesMoved || !this.isSaved) this.save();
  }
  private isUsedUp(nodes: number[]) {
    const { miner, minerSpeed } = this.state;
    return nodes.some((i) => !freeAt(NODES[i], this.claims, miner, minerSpeed));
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

  /** What a save or someone else unlocked is no part of any step, so undo leaves it alone. */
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
    this.setState({ plans: data.plans, game: data.game, saveFailing: this.store.failing });
  }

  /**
   * Puts a newer save behind the plans, or none. No plan moves because of it: one whose nodes would be others now keeps
   * the ones it has, and says so.
   *
   * @returns how to take it back
   */
  setGame(game: Game | null, owned = this.state.owned, gear = this.state.gear) {
    this.flush();
    const { game: gameBefore, owned: ownedBefore, gear: gearBefore } = this.state;
    const kept = new Set<string>();
    this.putGame(game, owned, gear, (id, auto) => {
      if (!auto || !this.network.wouldMove(id)) return auto;
      kept.add(id);
      return false;
    });
    return () => {
      this.flush();
      // Keeps what others have changed since.
      const ownedNow = mergeUnlocked(owned, ownedBefore, this.state.owned);
      const gearNow = mergeGear(gear, gearBefore, this.state.gear);
      this.putGame(gameBefore, ownedNow, gearNow, (id, auto) => auto || kept.has(id));
    };
  }
  private putGame(game: Game | null, owned: Unlocked, gear: Gear, isAuto: (id: string, auto: boolean) => boolean) {
    const data = this.store.load();
    this.carryUnlocked(this.state.owned, owned);
    this.state = { ...this.state, plans: data.plans, game, owned, gear };
    const follow = <T extends Pick<SavedPlan, 'site'>>(plan: T, id: string): T => {
      const { site } = plan;
      const auto = site && isAuto(id, site.auto);
      return !site || auto === site.auto ? plan : { ...plan, site: { ...site, auto: !!auto } };
    };
    const plans = data.plans.map((p) => follow(p, p.id));
    const { site } = this.state;
    if (site) this.state = { ...this.state, ...follow({ site }, this.state.planId) };
    const plan = plans.find((p) => p.id === this.state.planId);
    if (plan) this.savedPlan = plan;
    this.write({ ...data, plans, game, owned, gear });
  }

  /** Only works right after a click. */
  startBackup() {
    // Next time, a browser without anything stored would look like one that lost its plans.
    if (!this.store.isSound) this.save();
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
    if (damaged === null) return;
    const run = () => downloadText('factory-plans-damaged.json', damaged);
    this.state.toast = {
      text: "Your saved plans couldn't be read, so this is a fresh start. The old data was kept aside.",
      action: { label: 'Download it', run },
    };
  }

  // ---- Which plan is on screen

  /** What was going on with the plan before ends here. */
  private replacePlan(plan: SavedPlan | undefined) {
    this.map.reset();
    this.typedInto = null;
    this.dragStart = null;
    const next = (this.savedPlan = plan ?? noPlan());
    const { id: planId, name: title } = next;
    const page = plan ? null : 'plans';
    this.state = { ...this.state, ...FRESH_PLAN_VIEW, ...unpackPlan(next), page, planId, title, shared: false };
  }

  /** Puts another plan on screen, or the list if there is none. Save the one before first. */
  show(plan: SavedPlan | undefined) {
    const { dialog, past, future, shared } = this.state;
    // Coming back from another page, the steps before can still be undone.
    const isBack = !!plan && !shared && isSamePlan(this.planNow(), plan);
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

  /** Saves this plan and opens another one, with the details of a part if one is given. */
  openPlan(id: string, item: ItemId | null = null) {
    this.commitAmount();
    this.flush();
    const plan = this.store.load().plans.find((p) => p.id === id);
    if (!plan) return false;
    this.show(plan);
    this.setState({ open: item });
    return true;
  }

  /** Shows a plan someone shared, without touching the ones kept here. */
  visit(plan: UncheckedPlan) {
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
  /** Keeps a shared plan as one of your own. */
  adopt() {
    this.setState({ shared: false });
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
    const group = this.movedTo;
    if (group) this.offerGroup(group);
  }

  // ---- Where someone is, for the address

  /** The id of the group whose plans are open. Null for the ones of this browser. */
  get groupId() {
    return this.sharing?.open?.id ?? null;
  }
  /** Null for a plan from a link, which has the link for an address. */
  get route(): Route | null {
    const { page, shared, planId, open } = this.state;
    const { tab, groupId: group } = this;
    if (page === 'plans') return { at: 'plans', group };
    if (page) return { at: page };
    if (shared) return null;
    return { at: 'plan', group, id: planId, tab, part: tab === 'map' ? null : open };
  }
  /** Whether a view still leads somewhere. */
  has(route: Route): boolean {
    if (route.at === 'missing') return false;
    if (route.at === 'settings') return true;
    const { group } = route;
    const isKnown = !group || group === this.groupId || !!this.sharing?.groups.some((g) => g.id === group);
    if (!isKnown || route.at === 'plans') return isKnown;
    if (group === this.groupId) return this.state.plans.some((p) => p.id === route.id);
    return !!group || this.store.own().plans.some((p) => p.id === route.id);
  }
  /** @param id null is for the plans of this browser */
  async enterGroup(id: string | null) {
    if (id === this.groupId) return true;
    if (!this.group || (id && !this.sharing?.groups.some((g) => g.id === id))) return false;
    await this.group.switchTo(id);
    return this.groupId === id;
  }
  /** Puts a view on screen. Its group has to be open already. */
  goTo(route: Route) {
    const { page, shared, planId } = this.state;
    if (route.at !== 'plan') {
      if (page !== route.at) this.openPage(route.at);
    } else {
      const isThere = !page && !shared && planId === route.id;
      if (!isThere && !this.openPlan(route.id)) {
        this.openPage('missing');
        return;
      }
      const { tab, part } = route;
      if (!part) this.close();
      this.setState({ tab, open: part && hasKey(this.derive().solution.nodes, part) ? part : null, hover: null });
    }
  }
  openPage(page: Page) {
    this.commitAmount();
    this.flush();
    this.map.reset();
    if (this.state.shared) this.restoreOwn();
    this.setState({ ...CLOSED_DIALOG, page, open: null, hover: null, selected: null });
    this.focus.rescue('.page-name');
  }
  /** A window that has to be closed first is on top of the view. */
  get hasTask() {
    return !!this.state.dialog;
  }
  dismiss() {
    if (this.state.dialog) this.close();
  }
  /** For the tab of the browser. */
  get pageTitle() {
    const { page } = this.state;
    const titles: Record<Page, string> = {
      plans: this.sharing?.open?.name ?? 'Plans',
      settings: 'Settings',
      missing: '',
    };
    return [page ? titles[page] : this.planName, APP_TITLE].filter(Boolean).join(' - ');
  }

  /** Which way of looking at a plan is on screen. */
  get tab(): Tab {
    return this.state.tab ?? (this.isNarrow ? 'list' : 'flow');
  }
  showTab(tab: Tab) {
    // On a small screen the open settings would hide what was asked for.
    this.setState({ tab, hover: null, setupOpen: false, ...(tab === 'map' ? { open: null } : {}) });
  }
  get isOnMap() {
    return !this.state.page && this.tab === 'map';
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
    // A save that is still being read is let go.
    if (this.state.dialog === 'import') this.saveImport.stop();
    const { open, dialog } = this.state;
    if (!open && !dialog) return;
    if (dialog === 'sharing') this.group?.commit();
    this.setState(dialog ? CLOSED_DIALOG : { open: null, hover: null });
    this.focus.leave();
  }

  /** Opens the details of a part. The map has no room for them, so that gives way to the chart. */
  openDetails(id: ItemId, patch: Partial<PlannerState> = {}) {
    const { tab, width } = this.state;
    const leaveMap = tab === 'map' ? { tab: width < NARROW_WIDTH ? ('list' as const) : ('flow' as const) } : {};
    this.setState({ open: id, hover: null, dialog: null, ...leaveMap, ...patch });
  }

  /** One short line at the bottom, with an action if there is a next step. */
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
    this.ignoreClicksUntil = Date.now() + 450;
    this.focus.rescue();
  }

  // ---- The window

  private root: HTMLElement | null = null;
  /** For the element that holds the whole app. */
  readonly rootRef = (root: HTMLElement | null) => {
    this.detach?.();
    this.detach = null;
    this.root = root;
    this.focus.attach(root);
    if (root) this.detach = this.listen(root);
    else this.flush();
  };

  private listen(root: HTMLElement) {
    const listeners = new AbortController();
    const { signal } = listeners;
    this.router.start(signal);
    window.addEventListener('keydown', this.onKeyDown, { signal });
    window.addEventListener('pagehide', this.saveBeforeLeaving, { signal });
    window.addEventListener('hashchange', () => void this.openLink(), { signal });
    window.addEventListener('storage', this.followOtherTab, { signal });
    window.addEventListener('click', this.dropHastyClick, { signal, capture: true });
    /** What the header leaves. */
    const screen = root.querySelector('.screen');
    const measure = () => {
      const { clientWidth: width } = root;
      // On a small screen, what is below the header scrolls with it.
      const height = (width < NARROW_WIDTH ? root : (screen ?? root)).clientHeight;
      if (width && (width !== this.state.width || height !== this.state.height)) this.setState({ width, height });
    };
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.setState({}), { signal });
    const resize = new ResizeObserver(measure);
    resize.observe(root);
    if (screen) resize.observe(screen);
    measure();
    if (!this.openedLink) {
      this.openedLink = true;
      if (!this.router.open()) void this.openLink();
      this.router.sync();
      void this.backup.resume();
    }
    return () => {
      listeners.abort();
      resize.disconnect();
    };
  }

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (!this.map.stepBack()) this.close();
      return;
    }
    const isTyping = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
    if (!(e.ctrlKey || e.metaKey) || isTyping || this.state.dialog || this.state.page) return;
    const key = e.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    e.preventDefault();
    if (key === 'y' || e.shiftKey) this.redo();
    else this.undo();
  };

  private readonly saveBeforeLeaving = () => {
    this.commitLimit();
    this.commitAmount();
    this.flush();
  };

  private readonly dropHastyClick = (e: MouseEvent) => {
    if (Date.now() >= this.ignoreClicksUntil) return;
    e.stopPropagation();
    e.preventDefault();
  };

  /** Opens a shared plan or an invite from the address, when the page loads or when the address changes later. */
  private readonly openLink = async () => {
    if (this.group && this.sharing?.isInvite(location.hash)) {
      const invite = location.hash;
      clearLink(INVITE_TOKEN);
      this.group.invited(invite);
      return;
    }
    if (!location.hash.includes(LINK_TOKEN)) return;
    const arrive = this.router.hold();
    try {
      const shared = await decode(location.hash);
      if (!('plan' in shared)) throw new Error('No plan in this link');
      this.visit(shared.plan);
    } catch {
      clearLink();
      this.setState({
        ...CLOSED_DIALOG,
        dialog: 'open',
        openError: 'This plan link is damaged or incomplete. Ask for it again, or paste it here.',
      });
    }
    arrive();
  };

  /** Keeps up with changes made in another tab. */
  private readonly followOtherTab = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) this.followStore();
  };

  /** Takes in what another tab or another person has changed, and keeps what isn't saved here yet. */
  followStore() {
    const data = this.store.load();
    const before = this.state;
    const { shared, planId, selected } = before;
    if (shared) {
      // While a plan from a link is open, the rest waits until it is closed or kept.
      this.setState({ plans: data.plans, game: data.game });
      return;
    }
    const plan = data.plans.find((p) => p.id === planId);
    const lost = !plan && this.isPlanSaved && before.plans.some((p) => p.id === planId) ? this.savedPlan : null;
    this.takeInSettings(data);
    this.state = {
      ...this.state,
      plans: data.plans,
      game: data.game,
      selected: data.game?.factories.some((f) => f.id === selected) ? selected : null,
    };

    if (plan) {
      this.takeIn(plan);
      Object.assign(this.state, this.followGoals(before.goals));
    }
    // A view that follows the factory would jump whenever someone else moves it.
    if (this.isOnMap && !this.state.mapView && this.map.frame) this.state.mapView = this.map.frame.view;
    if (lost) {
      this.replacePlan(data.plans[0]);
      Object.assign(this.state, CLOSED_DIALOG, { page: before.page ?? 'plans' });
    }
    this.setState({});
    this.backup.update();
    if (lost && this.movedTo) this.offerGroup(this.movedTo);
    else if (lost && !before.page) this.offerBack(lost);
    else if (this.sharing?.open) this.reportReturn();
  }

  /** Says that someone else brought back how the plans were, because nobody should miss that. */
  private reportReturn() {
    const { myId, log } = this.sharing!;
    const last = log.at(-1);
    const returned = last && returnedTo(last);
    if (!returned || last.who === myId || last.at === this.reported || Date.now() - last.at > REPORT_MS) return;
    this.reported = last.at;
    this.say(`${last.by || 'Someone'} brought back how the plans were: ${formatMoment(returned)}.`, {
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

  /** The group that another tab has made of all plans. */
  private get movedTo() {
    return !this.store.shared && !this.store.own().plans.length ? this.sharing?.sharedElsewhere : null;
  }
  private offerGroup({ id, name }: Group) {
    this.say(`Your plans are shared now, as ${name}.`, { label: 'Open them', run: () => void this.enterGroup(id) });
    this.focus.rescue('.toast-action');
  }
  /** Someone else deleted the plan that was on screen here. */
  private offerBack(plan: SavedPlan) {
    const last = this.store.shared && this.sharing?.log.findLast((e) => e.id === plan.id || returnedTo(e));
    const how = this.store.shared ? `by ${(last && last.by) || 'someone else'}` : 'in another tab';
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

  /** Puts the plans of a group in the place of the ones that are open, or with null the ones kept here. */
  openGroup(shared: SharedPlans | null) {
    this.saveBeforeLeaving();
    // It was meant for the plans that were open.
    this.saveImport.stop();
    this.store.shared = shared;
    const data = this.store.load();
    const { plans, game, cur, owned, gear, dark } = data;
    this.savedSettings = data;
    this.replacePlan(plans.find((p) => p.id === cur) ?? plans[0]);
    clearLink();
    this.setState({
      ...CLOSED_DIALOG,
      deleted: null,
      plans,
      game,
      owned,
      gear,
      dark,
      page: 'plans',
    });
    this.backup.update();
    this.focus.rescue('.page-name');
  }
}

const pushed = <T>(entries: T[], entry: T) => [...entries, entry].slice(-MAX_UNDO);
const withPlan = (plans: SavedPlan[], plan: SavedPlan) =>
  plans.some((p) => p.id === plan.id) ? plans.map((p) => (p.id === plan.id ? plan : p)) : [...plans, plan];
/** Nodes that follow the pin are worked out again, so they make no difference. */
const isSamePlan = (a: SavedPlan, b: SavedPlan) => {
  const [x, y] = [a, b].map((p) => (p.site?.auto ? { ...p, nodes: [] } : p));
  return isSame(x, y);
};
