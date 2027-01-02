import { countOf, joinNames } from '../core/format';
import type { ItemId, Point } from '../types';
import {
  emptyPlan,
  firstGoal,
  MAX_NAME,
  newId,
  packPlan,
  toTargets,
  unpackPlan,
  type SavedPlan,
  type StoredPlan,
} from '../plan/content';
import { joinPlans, relink } from '../plan/joinPlans';
import { mergePlans } from '../plan/mergePlans';
import { recipesFor, swappedIn } from '../plan/recipesFor';
import { decode, encodeBackup, encodePlan, LINK_TOKEN } from '../plan/shareCode';
import { ownAddress, showLink } from './address';
import { downloadText } from './download';
import { checkBackup, readBackup, writeBackup, type BackupWorld } from '../store/backup';
import { NO_FILTER } from './filter';
import type { Planner } from './Planner';

/** A file is larger than the same plans in the browser, which stops at about 5 MB. */
const MAX_FILE_BYTES = 20e6;

/** The list of plans: starting, copying and deleting them, and sending them somewhere else and back. */
export class PlanLibrary {
  /** The code that is being made. An older one that is finished later is dropped. */
  private encoding: symbol | null = null;

  constructor(private readonly planner: Planner) {}

  /** @param site where on the map to try it out */
  start(item: ItemId, amount?: number, site: Point | null = null, nodes: number[] = []) {
    const { planner } = this;
    planner.flush();
    const data = planner.store.load();
    const content = {
      ...emptyPlan([firstGoal(item, amount)]),
      miner: planner.state.gear.miner,
      site,
      isTrial: !!site,
      autoNodes: !!site && !nodes.length,
      nodes,
    };
    const plan: SavedPlan = { id: newId(), name: '', ...packPlan(content) };
    planner.write({ ...data, plans: [...data.plans, plan] });
    planner.setState({ deleted: null });
    if (site) {
      planner.map.openFactory(plan.id);
      // Its nodes can be anywhere around it.
      if (!nodes.length) planner.map.showFactory();
      return;
    }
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
    } else this.patchStored(renaming.id, { name });
  }
  /** Changes a plan that isn't on screen. */
  private patchStored(id: string, patch: Partial<SavedPlan>) {
    const { planner } = this;
    const data = planner.store.load();
    planner.write({ ...data, plans: data.plans.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  }

  stopRenaming() {
    const { renaming } = this.planner.state;
    if (!renaming) return;
    this.planner.setState({ renaming: null });
    this.planner.focus.rescue(`[data-plan=${JSON.stringify(renaming.id)}] button`);
  }

  /**
   * The copy is a quick plan. It has no place on the map, and nothing of it is built. A draft is only copied while it is
   * on screen.
   */
  copy(id: string, name: string) {
    const { planner } = this;
    planner.flush();
    const data = planner.store.load();
    const original: StoredPlan = packPlan((planner.network.find(id) ?? planner.network.current()).plan);
    const copy: SavedPlan = {
      ...structuredClone(original),
      id: newId(),
      name: `${name} copy`.slice(0, MAX_NAME),
      site: null,
      isTrial: false,
      autoNodes: false,
      nodes: [],
      built: {},
      kept: null,
    };
    planner.write({ ...data, plans: [...data.plans, copy] });
    planner.setState({ deleted: null, filter: NO_FILTER });
  }

  /** Turns a factory into a quick plan that keeps its place as a trial, and its draft. */
  takeOffMap(id: string, name: string) {
    const { planner } = this;
    const text = `${name} is a quick plan now.`;
    const undoWith = (run: () => void) => planner.say(text, { label: 'Undo', run });
    if (id === planner.state.planId) {
      planner.change({ isTrial: true });
      if (planner.isPlanOpen) planner.say(text);
      else undoWith(() => planner.undo());
      return;
    }
    const kept = planner.store.load().plans.find((p) => p.id === id)?.kept ?? null;
    this.patchStored(id, { isTrial: true, kept: null });
    undoWith(() => this.patchStored(id, { isTrial: false, kept }));
  }

  /** Asks which plan this one becomes part of. */
  askMerge(id: string) {
    const { planner } = this;
    this.finishRenaming();
    planner.commitAmount();
    planner.flush();
    planner.openDialog('merge');
    planner.setState({ merging: { id, into: null } });
  }
  /** What the two come to as one plan, with their drafts. */
  joined(into: SavedPlan, other: SavedPlan) {
    const { network, state } = this.planner;
    const party = (plan: SavedPlan) => ({ id: plan.id, plan: unpackPlan(plan) });
    const used = new Set(network.factories().flatMap((f) => (f.id === into.id || f.id === other.id ? [] : f.nodes)));
    return joinPlans(party(into), party(other), {
      solve: (plan) => network.solve({ plan, targets: toTargets(plan.goals) }),
      recipesOf: (plan) => recipesFor(plan, toTargets(plan.goals), state.owned),
      flowOf: (item, from, to) =>
        network
          .flows()
          .supply(to, item)
          .sources.find((s) => s.from === from) ?? { rate: 0, short: 0 },
      isFree: (node) => !used.has(node),
    });
  }
  /**
   * Makes one plan part of another. Whatever took parts from it takes them from there. If it is open, the other one comes
   * on screen, where it can be undone.
   */
  merge(id: string, intoId: string) {
    const { planner } = this;
    const nameOf = (plan: string) => planner.network.find(plan)?.name ?? '';
    const label = `Merged ${nameOf(id)} into ${nameOf(intoId)}.`;
    planner.flush();
    if (planner.isPlanOpen && planner.state.planId !== intoId) planner.replaceWith(intoId);
    const data = planner.store.load();
    const into = data.plans.find((p) => p.id === intoId);
    const index = data.plans.findIndex((p) => p.id === id);
    // Someone else can have deleted one of them while the dialog was open.
    if (!into || index < 0) {
      planner.close();
      return;
    }
    const other = data.plans[index];
    const content = this.joined(into, other);
    const plans = data.plans.filter((p) => p !== other).map((p) => (p === into ? p : relink(p, id, intoId)));
    const customers = plans.filter((p) => !data.plans.includes(p));
    const before = data.plans.filter((p) => customers.some((c) => c.id === p.id));
    if (planner.isPlanOpen && planner.state.planId === intoId) {
      planner.changeSeveral({ ...content, view: null }, plans, {
        before: [...before, other],
        after: customers,
        merged: { id, index },
      });
      planner.close();
      return;
    }
    const joined: SavedPlan = { id: intoId, name: into.name, ...packPlan(content) };
    planner.write({ ...data, plans: plans.map((p) => (p === into ? joined : p)) });
    planner.close();
    planner.reopenBehind();
    const also = { before: [...before, into], after: [...customers, joined] };
    planner.setState({ deleted: { plans: [{ plan: other, index }], label, also } });
    planner.focus.rescue('.page-note button');
  }

  remove(id: string, name: string) {
    const customers = this.planner.network
      .factories()
      .filter((f) => f.id !== id && f.sources.has(id))
      .map((f) => f.name);
    this.removeAll([id], `Deleted ${name}.${customers.length ? ` ${joinNames(customers)} took parts from it.` : ''}`);
  }
  /** Deletes every quick plan that no factory needs. */
  removeQuick() {
    const { spare, kept } = this.quickPlans();
    const keptText = kept ? ` Kept ${kept} that factories need.` : '';
    this.removeAll(spare, `Deleted ${countOf(spare.length, 'quick plan')}.${keptText}`);
  }
  /** The ids of the quick plans that no factory needs, not even through another quick plan, and how many are needed. */
  quickPlans(): { spare: string[]; kept: number } {
    const all = this.planner.network.factories();
    const needed = new Set(all.filter((f) => f.at).map((f) => f.id));
    // Those that are added on the way are looked at as well.
    needed.forEach((id) => {
      const factory = all.find((f) => f.id === id);
      if (factory) factory.sources.forEach((source) => needed.add(source));
    });
    const quick = all.filter((f) => !f.at).map((f) => f.id);
    const spare = quick.filter((id) => !needed.has(id));
    return { spare, kept: quick.length - spare.length };
  }
  private removeAll(ids: string[], label: string) {
    const { planner } = this;
    planner.flush();
    const data = planner.store.load();
    const removed = data.plans.flatMap((plan, index) => (ids.includes(plan.id) ? [{ plan, index }] : []));
    if (!removed.length) return;
    const plans = data.plans.filter((p) => !ids.includes(p.id));
    planner.write({ ...data, plans });
    const open = removed.find((r) => r.plan.id === planner.state.planId);
    if (open) {
      const page = planner.isOnMap ? 'map' : plans.length ? planner.state.page : 'plans';
      const mapView = (planner.isOnMap && planner.map.frame?.view) || null;
      planner.show(plans[Math.min(open.index, plans.length - 1)]);
      planner.setState({ page, mapView });
    }
    planner.setState({ deleted: { plans: removed, label } });
    // The list of plans says so itself.
    const isOnList = planner.state.page === 'plans';
    if (!isOnList) planner.say(label, { label: 'Undo', run: () => this.restore() });
    planner.focus.rescue(isOnList ? '.page-note button' : '.toast-action');
  }
  restore() {
    const { planner } = this;
    const { deleted } = planner.state;
    if (!deleted) return;
    planner.flush();
    if (deleted.also) planner.supply.revert(deleted.also);
    const data = planner.store.load();
    const back = deleted.plans.filter(({ plan }) => !data.plans.some((p) => p.id === plan.id));
    const plans = back.reduce((list, { plan, index }) => list.toSpliced(index, 0, plan), data.plans);
    if (back.length) planner.write({ ...data, plans });
    if (deleted.also && !planner.isPlanOpen) planner.reopenBehind();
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
        rec: inPlan(swappedIn(recipes)),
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
      const code = await (all ? encodeBackup(writeBackup(planner.worlds.forBackup, 0)) : encodePlan(this.portable()));
      const address = all ? null : ownAddress();
      if (isCurrent()) planner.setState({ shareCode: `${address ? `${address}#` : ''}${LINK_TOKEN}${code}` });
    } catch {
      if (isCurrent()) planner.setState({ shareNote: "This browser can't make links. Try a newer version of it." });
    }
  }

  /** Puts plans next to the ones that are here. */
  add(plans: Parameters<typeof mergePlans>[1]) {
    const { planner } = this;
    planner.flush();
    const data = planner.store.load();
    const merged = mergePlans(data.plans, plans);
    planner.write({ ...data, plans: merged.plans });

    const { shared, planId } = planner.state;
    if (!shared && merged.updated.has(planId)) planner.show(merged.plans.find((p) => p.id === planId));

    const { added, skipped } = merged;
    const note = [
      added.length ? `Added ${countOf(added.length, 'plan')}.` : '',
      skipped ? `${countOf(skipped, 'plan')} ${skipped === 1 ? 'was' : 'were'} already here.` : '',
    ];
    planner.openPage('plans');
    planner.setState({ note: note.filter(Boolean).join(' '), filter: NO_FILTER });
  }

  /** Puts new factories on the map, all at once. */
  addFactories(factories: SavedPlan[]) {
    const { planner } = this;
    planner.flush();
    const data = planner.store.load();
    planner.write({ ...data, plans: [...data.plans, ...factories] });
    planner.openPage('map');
    planner.setState({ filter: NO_FILTER });
    const count = countOf(factories.length, 'factory');
    const ids = factories.map((f) => f.id);
    planner.say(`Added ${count}.`, { label: 'Undo', run: () => this.removeAll(ids, `Took ${count} back out.`) });
  }

  /** Opens a link or copied text. A plan is only shown, a backup is added. */
  async openText(text: string) {
    if (this.planner.sharing?.isInvite(text)) {
      await this.planner.group?.join(text);
      return;
    }
    try {
      const shared = await decode(text);
      if ('plan' in shared) {
        showLink(text);
        this.planner.visit(shared.plan);
      } else this.restoreBackup(checkBackup(shared.backup));
    } catch {
      this.planner.setState({ openError: 'Damaged or incomplete link. Copy it again.' });
    }
  }

  async openFile(file: File) {
    if (!(await this.restoreFile(file))) this.planner.setState({ openError: "That isn't a backup from this app." });
  }

  /** False for anything that isn't a backup from this app. */
  async restoreFile(file: File) {
    try {
      if (file.size > MAX_FILE_BYTES) throw new Error('Too big');
      this.restoreBackup(readBackup(await file.text()));
      return true;
    } catch {
      return false;
    }
  }

  /** Adds what is in a file to what is here. */
  private restoreBackup(backup: BackupWorld[]) {
    const { planner } = this;
    const { added, merged } = planner.worlds.restore(backup);
    // With only one world, nobody has to know that there are any.
    const isNamed = added.length > 0 && planner.worlds.hasSeveral;
    const sum = (amounts: number[]) => amounts.reduce((a, b) => a + b, 0);
    const plans = sum(merged.filter((m) => m.isHere || !isNamed).map((m) => m.plans));
    const skipped = sum(merged.map((m) => m.skipped));
    planner.openPage('plans');
    const note = [
      isNamed ? `Added ${joinNames(added.map((w) => w.name))}.` : '',
      plans ? `Added ${countOf(plans, 'plan')}.` : '',
      skipped ? `${countOf(skipped, 'plan')} ${skipped === 1 ? 'was' : 'were'} already here.` : '',
    ];
    planner.setState({ note: note.filter(Boolean).join(' ') || 'Nothing new in it.', filter: NO_FILTER });
    planner.backup.update();
  }

  /** All worlds of this browser, for another browser or for safekeeping. */
  saveFile() {
    this.planner.flush();
    const now = new Date();
    const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map((n) => String(n).padStart(2, '0'))
      .join('-');
    downloadText(`factory-plans-${date}.json`, writeBackup(this.planner.worlds.forBackup));
  }
}
