import { ALTERNATES, DEFAULT_RECIPE } from '../core/catalog';
import { countOf, joinNames } from '../core/format';
import type { ItemId, Unlocked } from '../types';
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
import { isUntouched, mergePlans } from '../plan/mergePlans';
import { decodePlans, encodeBackup, encodePlan, LINK_TOKEN } from '../plan/shareCode';
import { clearLink, ownAddress } from './address';
import { downloadText } from './download';
import { checkBackup, readBackup, writeBackup, type Backup } from '../store/backup';
import { mergeGear } from '../store/content';
import { cleanGear, NO_GEAR, type Gear } from '../store/Store';
import type { Planner } from './Planner';
import { examplePlan, freshExample } from './state';

/** A file is larger than the same plans in the browser, which stops at about 5 MB. */
const MAX_FILE_BYTES = 20e6;

/** The list of plans: starting, copying and deleting them, and sending them somewhere else and back. */
export class PlanLibrary {
  /** The code that is being made. An older one that is finished later is dropped. */
  private encoding: symbol | null = null;

  constructor(private readonly planner: Planner) {}

  /** Shows all plans. The one on screen is one of them from now on, also if nobody has changed it yet. */
  open() {
    const { planner } = this;
    planner.flush();
    const { shared, planId } = planner.state;
    const isKept = planner.store.load().plans.some((p) => p.id === planId);
    // In a group, others would get an example that nobody asked for. So would someone who has deleted all plans.
    if (!shared && !isKept && !planner.store.shared && !planner.isEmptied) planner.save();
    planner.openPage('plans');
  }

  start(item: ItemId) {
    const { planner } = this;
    planner.flush();
    const data = planner.store.load();
    const content = {
      ...emptyPlan([firstGoal(item)]),
      miner: planner.state.gear.miner,
    };
    const plan: SavedPlan = { id: newId(), name: '', ...packPlan(content) };
    planner.write({ ...data, plans: [...data.plans, plan] });
    planner.show(plan);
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

  /** Puts a copy right after the plan. It doesn't get a place on the map, because two factories can't share one. */
  copy(id: string, name: string) {
    const { planner } = this;
    planner.flush();
    const data = planner.store.load();
    const index = data.plans.findIndex((p) => p.id === id);
    const original: StoredPlan = data.plans[index] ?? packPlan(planner.state);
    const copy: SavedPlan = { ...structuredClone(original), id: newId(), name: `${name} copy`.slice(0, MAX_NAME) };
    delete copy.site;
    delete copy.nodes;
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
      .filter((f) => f.id !== id && suppliersIn(f.plan ?? {}).some((s) => s.from === id))
      .map((f) => f.name);
    const plans = data.plans.filter((p) => p.id !== id);
    planner.write({ ...data, plans, cur: data.cur ?? id });
    if (id === planner.state.planId) {
      const { page } = planner.state;
      planner.show(plans[Math.min(index, plans.length - 1)] ?? freshExample());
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
    const plans = data.plans.filter((p) => p.id !== deleted.plan.id);
    planner.write({ ...data, plans: insertAt(plans, deleted.index, deleted.plan) });
    planner.setState({ deleted: null });
    planner.focus.rescue('.page-name');
  }

  /**
   * The plan on screen as someone else should see it. The recipes in use are written out, because the automatic choices
   * depend on what each person has unlocked.
   */
  portable(): StoredPlan & { name: string } {
    const { state } = this.planner;
    const { recipes, solution } = this.planner.derive();
    const inPlan = <T>(record: Record<ItemId, T>) =>
      Object.fromEntries(Object.entries(record).filter(([id]) => solution.nodes[id]));
    const isStandard = state.preset === 'standard';
    const swapped = Object.entries(recipes).filter(([id, r]) => r && r !== DEFAULT_RECIPE[id]);
    return {
      ...packPlan({
        ...state,
        preset: isStandard ? 'standard' : 'custom',
        rec: isStandard ? {} : inPlan(Object.fromEntries(swapped)),
        pos: inPlan(state.pos),
        pace: inPlan(state.pace),
        // Which of your other plans a part comes from means nothing to someone else.
        bring: Object.fromEntries(
          Object.entries(inPlan(state.bring))
            .filter(([, from]) => from)
            .map(([id]) => [id, true]),
        ),
        split: {},
        partly: inPlan(state.partly),
        have: {},
        built: {},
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
   * Puts plans from a file or a copied text next to the ones that are here.
   *
   * @param factories the ids of factories in the game that they may take parts from
   * @param gear what the player could build where they come from
   */
  add(plans: Parameters<typeof mergePlans>[1], owned: unknown, factories?: ReadonlySet<unknown>, gear?: Gear | null) {
    const { planner } = this;
    planner.flush();
    const data = planner.store.load();
    const example = isUntouched(data.plans, packPlan(examplePlan()));
    const isFirst = !data.plans.length || example;
    const merged = mergePlans(example ? [] : data.plans, plans, factories);
    // On a browser with no plans yet this is a move, so what the player has unlocked comes along too.
    const unlocked = isFirst ? readUnlocked(owned) : null;
    // What a save has set here already counts more.
    const moved = {
      ...(unlocked ? { owned: { ...data.owned, ...unlocked } } : {}),
      ...(isFirst && gear ? { gear: mergeGear(NO_GEAR, cleanGear(data.gear), gear) } : {}),
    };
    planner.setState(moved);
    planner.write({ ...data, plans: merged.plans, ...moved });

    const { shared, planId } = planner.state;
    if (isFirst && merged.added.length) {
      planner.show(merged.added[0]);
      clearLink();
    } else if (!shared && merged.updated.has(planId)) planner.show(merged.plans.find((p) => p.id === planId)!);

    const { added, skipped } = merged;
    const note = [
      added.length ? `Added ${countOf(added.length, 'plan')}.` : '',
      skipped ? `${countOf(skipped, 'plan')} ${skipped === 1 ? 'was' : 'were'} already here.` : '',
    ];
    this.open();
    planner.setState({ note: note.filter(Boolean).join(' ') });
  }

  /** Opens a link or copied text. A single plan is only shown, several are added. */
  async openText(text: string) {
    if (this.planner.sharing?.isInvite(text)) {
      this.planner.group?.invited(text);
      return;
    }
    try {
      const { plans, owned, backup } = await decodePlans(text);
      if (backup) this.restoreBackup(checkBackup(backup));
      else if (!plans.length) throw new Error('No plans in this text');
      else if (plans.length === 1 && !owned) this.planner.visit(plans[0]);
      else {
        const keyed = plans.map(({ key, ...plan }) => ({ ...plan, id: key }));
        this.add(keyed, owned);
      }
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
      this.restoreBackup(backup);
      if (isReturning) this.takeSettings(backup);
      return true;
    } catch {
      return false;
    }
  }

  /** Adds what is in a file to what is here. The newer save of the two counts. */
  private restoreBackup({ plans, game, owned, gear }: Backup) {
    const { planner } = this;
    planner.flush();
    const { game: here } = planner.store.load();
    // A file never takes the place of a save that belongs to others too.
    const isNewer = !!game && !planner.store.shared && (!here || (game.savedAt ?? 0) > (here.savedAt ?? 0));
    if (isNewer) planner.setGame(game);
    const factories = planner.state.game?.factories.map((f) => f.id);
    if (plans.length) this.add(plans, owned, new Set(factories), gear);
    else {
      this.open();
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
    planner.setGame(
      state.game,
      { ...state.owned, ...readUnlocked(owned) },
      gear ? mergeGear(NO_GEAR, state.gear, gear) : state.gear,
    );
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

const readUnlocked = (names: unknown): Unlocked | null => {
  if (!Array.isArray(names)) return null;
  return Object.fromEntries(ALTERNATES.filter((r) => names.includes(r.name)).map((r) => [r.name, 1]));
};

const insertAt = <T>(list: T[], index: number, item: T) => [...list.slice(0, index), item, ...list.slice(index)];
