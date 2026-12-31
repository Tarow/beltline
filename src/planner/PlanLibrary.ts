import { countOf, joinNames } from '../core/format';
import type { ItemId } from '../types';
import {
  emptyPlan,
  firstGoal,
  MAX_NAME,
  newId,
  packPlan,
  type SavedPlan,
  type StoredPlan,
  suppliersIn,
} from '../plan/content';
import { mergePlans } from '../plan/mergePlans';
import { swappedIn } from '../plan/recipesFor';
import { decode, encodeBackup, encodePlan, LINK_TOKEN } from '../plan/shareCode';
import { ownAddress, showLink } from './address';
import { downloadText } from './download';
import { checkBackup, readBackup, writeBackup, type Backup } from '../store/backup';
import { mergeGear } from '../store/content';
import { NO_GEAR } from '../store/Store';
import type { Planner } from './Planner';

/** A file is larger than the same plans in the browser, which stops at about 5 MB. */
const MAX_FILE_BYTES = 20e6;

/** The list of plans: starting, copying and deleting them, and sending them somewhere else and back. */
export class PlanLibrary {
  /** The code that is being made. An older one that is finished later is dropped. */
  private encoding: symbol | null = null;

  constructor(private readonly planner: Planner) {}

  start(item: ItemId, amount?: number) {
    const { planner } = this;
    planner.flush();
    const data = planner.store.load();
    const content = {
      ...emptyPlan([firstGoal(item, amount)]),
      miner: planner.state.gear.miner,
    };
    const plan: SavedPlan = { id: newId(), name: '', ...packPlan(content) };
    planner.write({ ...data, plans: [...data.plans, plan] });
    planner.show(plan);
    planner.setState({ deleted: null });
    // On a small screen the amount is folded away, and that is what comes next.
    planner.setState({ setupOpen: true });
  }

  startRenaming(id: string, name: string) {
    this.planner.focus.move('input');
    this.planner.setState({ renaming: { id, text: name } });
  }
  finishRenaming() {
    const { planner } = this;
    const { renaming, planId } = planner.state;
    if (!renaming) return;
    const name = renaming.text.trim().slice(0, MAX_NAME);
    this.stopRenaming();
    if (renaming.id === planId) {
      planner.setState({ title: name });
      planner.flush();
      return;
    }
    const data = planner.store.load();
    planner.write({ ...data, plans: data.plans.map((p) => (p.id === renaming.id ? { ...p, name } : p)) });
  }

  stopRenaming() {
    const { renaming } = this.planner.state;
    if (!renaming) return;
    this.planner.setState({ renaming: null });
    this.planner.focus.rescue(`[data-plan=${JSON.stringify(renaming.id)}] button`);
  }

  /** Puts a copy right after the plan. It is another factory, so it has no place on the map and nothing of it is built. */
  copy(id: string, name: string) {
    const { planner } = this;
    planner.flush();
    const data = planner.store.load();
    const index = data.plans.findIndex((p) => p.id === id);
    const original: StoredPlan = data.plans[index] ?? packPlan(planner.state);
    const copy: SavedPlan = {
      ...structuredClone(original),
      id: newId(),
      name: `${name} copy`.slice(0, MAX_NAME),
      site: null,
      nodes: [],
      built: {},
    };
    planner.write({ ...data, plans: insertAt(data.plans, index < 0 ? data.plans.length : index + 1, copy) });
    planner.setState({ deleted: null });
  }

  remove(id: string, name: string) {
    const { planner } = this;
    planner.flush();
    const data = planner.store.load();
    const index = data.plans.findIndex((p) => p.id === id);
    if (index < 0) return;
    const customers = planner.network
      .factories()
      .filter((f) => f.id !== id && f.plan && suppliersIn(f.plan).some((s) => s.from === id))
      .map((f) => f.name);
    const plans = data.plans.filter((p) => p.id !== id);
    planner.write({ ...data, plans });
    if (id === planner.state.planId) {
      const { page } = planner.state;
      planner.show(plans[Math.min(index, plans.length - 1)]);
      planner.setState({ page });
    }
    const label = `Deleted ${name}.` + (customers.length ? ` ${joinNames(customers)} took parts from it.` : '');
    planner.setState({ deleted: { plan: data.plans[index], index, label } });
    planner.focus.rescue('.page-note button');
  }
  restore() {
    const { planner } = this;
    const { deleted } = planner.state;
    if (!deleted) return;
    planner.flush();
    const data = planner.store.load();
    if (!data.plans.some((p) => p.id === deleted.plan.id))
      planner.write({ ...data, plans: insertAt(data.plans, deleted.index, deleted.plan) });
    planner.setState({ deleted: null });
    planner.focus.rescue('.page-name');
  }

  /**
   * The plan on screen as someone else should see it. The recipes in use are written out, because the automatic choices
   * depend on what each person has unlocked.
   */
  portable() {
    const { state } = this.planner;
    const { recipes, solution } = this.planner.derive();
    const inPlan = <T>(record: Record<ItemId, T>) =>
      Object.fromEntries(Object.entries(record).filter(([id]) => solution.nodes[id]));
    const isStandard = state.preset === 'standard';
    return {
      ...packPlan({
        ...state,
        preset: isStandard ? 'standard' : 'custom',
        rec: isStandard ? {} : inPlan(swappedIn(recipes)),
        pos: inPlan(state.pos),
        pace: inPlan(state.pace),
        bring: inPlan(state.bring),
        partly: inPlan(state.partly),
      }),
      name: state.title,
    };
  }

  async share(all = false) {
    const { planner } = this;
    planner.flush();
    planner.openDialog(all ? 'shareAll' : 'share');
    const encoding = (this.encoding = Symbol('share'));
    const isCurrent = () => this.encoding === encoding;
    try {
      const code = await (all ? encodeBackup(writeBackup(planner.store.load(), 0)) : encodePlan(this.portable()));
      const address = all ? null : ownAddress();
      if (isCurrent()) planner.setState({ shareCode: `${address ? `${address}#` : ''}${LINK_TOKEN}${code}` });
    } catch {
      if (isCurrent()) planner.setState({ shareNote: "This browser can't make links. Try a newer version of it." });
    }
  }

  /**
   * Puts plans from a backup next to the ones that are here.
   *
   * @param factories the ids of factories in the game that they may take parts from
   */
  add(plans: Parameters<typeof mergePlans>[1], factories?: ReadonlySet<unknown>) {
    const { planner } = this;
    planner.flush();
    const data = planner.store.load();
    const merged = mergePlans(data.plans, plans, factories);
    planner.write({ ...data, plans: merged.plans });

    const { shared, planId } = planner.state;
    if (!shared && merged.updated.has(planId)) planner.show(merged.plans.find((p) => p.id === planId));

    const { added, skipped } = merged;
    const note = [
      added.length ? `Added ${countOf(added.length, 'plan')}.` : '',
      skipped ? `${countOf(skipped, 'plan')} ${skipped === 1 ? 'was' : 'were'} already here.` : '',
    ];
    planner.openPage('plans');
    planner.setState({ note: note.filter(Boolean).join(' ') });
  }

  /** Opens a link or copied text. A plan is only shown, a backup is added. */
  async openText(text: string) {
    if (this.planner.sharing?.isInvite(text)) {
      this.planner.group?.invited(text);
      return;
    }
    try {
      const shared = await decode(text);
      if ('plan' in shared) {
        showLink(text);
        this.planner.visit(shared.plan);
      } else this.restoreBackup(checkBackup(shared.backup));
    } catch {
      this.planner.setState({ openError: "That isn't a complete plan link. Copy the whole link and try again." });
    }
  }

  async openFile(file: File) {
    if (/\.sav$/i.test(file.name)) {
      await this.planner.saveImport.open(file);
      return;
    }
    if (!(await this.restoreFile(file)))
      this.planner.setState({ openError: "That isn't a backup from this app, or a save of the game." });
  }

  /**
   * False for anything that isn't a backup from this app.
   *
   * @param isReturning for one that this browser wrote, so what was unlocked and set comes back too
   */
  async restoreFile(file: File, isReturning = false) {
    try {
      if (file.size > MAX_FILE_BYTES) throw new Error('Too big');
      const backup = readBackup(await file.text());
      this.restoreBackup(backup, isReturning);
      return true;
    } catch {
      return false;
    }
  }

  /** Adds what is in a file to what is here. The newer save of the two counts. */
  private restoreBackup(backup: Backup, isReturning = false) {
    const { plans, game } = backup;
    const { planner } = this;
    planner.flush();
    const { game: here, plans: plansHere } = planner.store.load();
    // A file never takes the place of a save that belongs to others too.
    const isNewer = !!game && !planner.store.shared && (!here || (game.savedAt ?? 0) > (here.savedAt ?? 0));
    if (isNewer) planner.setGame(game);
    const factories = planner.state.game?.factories.map((f) => f.id);
    // On a browser with no plans yet this is a move, so what the player has unlocked comes along too.
    if (isReturning || !plansHere.length) this.takeSettings(backup);
    if (plans.length) this.add(plans, new Set(factories));
    else {
      planner.openPage('plans');
      const kept = planner.store.shared
        ? 'The save in this file was left out, because everyone here shares one.'
        : 'You already have a newer save here.';
      planner.setState({ note: isNewer ? 'Your save is back.' : kept });
    }
  }

  /** What has been set here already counts more. */
  private takeSettings({ owned, gear }: Backup) {
    const { planner } = this;
    const { state } = planner;
    planner.setGame(state.game, { ...state.owned, ...owned }, mergeGear(NO_GEAR, state.gear, gear));
  }

  /** Everything there is, for another browser or for safekeeping. */
  saveFile() {
    this.planner.flush();
    const now = new Date();
    const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map((n) => String(n).padStart(2, '0'))
      .join('-');
    downloadText(`factory-plans-${date}.json`, writeBackup(this.planner.store.load()));
  }
}

const insertAt = <T>(list: T[], index: number, item: T) => [...list.slice(0, index), item, ...list.slice(index)];
