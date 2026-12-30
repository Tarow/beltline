// @vitest-environment node
import { describe, expect, test, vi } from 'vitest';
import type { Doc, Map as YMap } from 'yjs';
import { ALTERNATES } from '../../src/core/catalog';
import { emptyPlan, packPlan } from '../../src/plan/content';
import { STORAGE_KEY, type StoredData } from '../../src/store/Store';
import { goal, planById } from '../helpers';
import { PASSWORD, person, soon, together, type Person } from './people';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const planOf = (...goals: [string, number][]) => packPlan(emptyPlan(goals.map(([id, n]) => goal(id, n))));
/** Both have the same plan open. */
const inPlan = async (...goals: [string, number][]) => {
  const people = await together();
  const { ada, ben, id } = people;
  ada.planner.openPlan(id);
  ada.planner.change({ goals: planOf(...goals).goals });
  ada.planner.flush();
  await soon(() => expect(planById(ben.planner, id).goals).toHaveLength(goals.length));
  ben.planner.openPlan(id);
  return people;
};
const goalsOf = (who: Person) => who.planner.state.goals.map((g) => `${g.id} ${g.text}`);
const typeInShareDialog = (who: Person) => {
  who.planner.group!.ask();
  who.planner.group!.type({ me: who.name, name: 'Our server', password: PASSWORD });
};

describe('in the same plan', () => {
  test('different products can be changed and added at the same time', async () => {
    const { ada, ben } = await inPlan(['motor', 10], ['concrete', 60]);
    ada.planner.setAmount(0, 33);
    ben.planner.setAmount(1, 77);
    ada.planner.change({ goals: [...ada.planner.state.goals, goal('cable', 5)] });
    ben.planner.change({ goals: [...ben.planner.state.goals, goal('ironrod', 6)] });
    [ada, ben].forEach((p) => p.planner.flush());
    await soon(() => {
      expect([...goalsOf(ada)].sort()).toEqual(['cable 5', 'concrete 77', 'ironrod 6', 'motor 33']);
      expect(goalsOf(ben)).toEqual(goalsOf(ada));
    });
  });
  test('undo finds the own product again', async () => {
    const { ada, ben } = await inPlan(['motor', 10], ['concrete', 60]);
    ada.planner.setAmount(0, 33);
    ada.planner.flush();
    await soon(() => expect(goalsOf(ben)[0]).toBe('motor 33'));
    ben.planner.setAmount(1, 88);
    ben.planner.flush();
    await soon(() => expect(goalsOf(ada)[1]).toBe('concrete 88'));
    ada.planner.undo();
    expect(goalsOf(ada)).toEqual(['motor 10', 'concrete 88']);
  });
  test('an amount that is being typed stays with its product', async () => {
    const { ada, ben } = await inPlan(['motor', 10], ['concrete', 60], ['cable', 5]);
    ben.planner.typeAmount(1, '7');
    ada.planner.change({ goals: ada.planner.state.goals.slice(1) });
    ada.planner.flush();
    await soon(() => expect(ben.planner.state.goals).toHaveLength(2));
    ben.planner.commitAmount();
    expect(goalsOf(ben)).toEqual(['concrete 7', 'cable 5']);
  });
});

describe('what belongs to one person', () => {
  test('a drag that began in another group is let go', async () => {
    const { ada, ben } = await together();
    await ben.sharing.switchTo(null);
    ben.addPlan('Secret base');
    const finish = ben.planner.beginDrag();
    await ben.sharing.switchTo(ben.sharing.groups[0].id);
    finish();
    expect(ben.planner.canUndo).toBe(false);
    expect(ada.plans).toEqual(['Smelter']);
  });
  test('looking at a plan from a link takes back nothing from the others', async () => {
    const { ada, ben } = await together();
    const [{ name }] = ALTERNATES;
    ben.planner.visit({ name: 'x', ...planOf(['motor', 1]) });
    ada.planner.setState({ gear: { belt: 3, pipe: 1, miner: 2, overlap: 0 }, owned: { [name]: 1 } });
    ada.planner.flush();
    await soon(() => expect(ben.planner.store.load().gear).toEqual({ belt: 3, pipe: 1, miner: 2, overlap: 0 }));
    ben.planner.leave();
    ben.addPlan('Refinery');
    await soon(() => expect(ada.plans).toContain('Refinery'));
    expect(ada.planner.state).toMatchObject({ gear: { belt: 3, pipe: 1, miner: 2, overlap: 0 }, owned: { [name]: 1 } });
  });
});

describe('sharing and leaving', () => {
  test('closing the dialog does not share twice', async () => {
    const ada = await person('Ada');
    ada.addPlan('Smelter');
    typeInShareDialog(ada);
    const first = ada.planner.group!.share();
    ada.planner.close();
    typeInShareDialog(ada);
    await Promise.all([first, ada.planner.group!.share()]);
    expect(ada.sharing.groups).toHaveLength(1);
    expect(ada.plans).toEqual(['Smelter']);
  });
  test('an old or damaged link does not replace the key that works', async () => {
    const { ada } = await together();
    const old = ada.sharing.open!.invite;
    await ada.sharing.renewInvite();
    const { invite } = ada.sharing.open!;
    await soon(() => expect(ada.sharing.open?.connection).toBe('online'));
    await expect(ada.join(old)).rejects.toThrow('no longer works');
    await expect(ada.join(invite.slice(0, -3))).rejects.toThrow('no longer works');
    await expect(ada.join(invite.slice(0, -20))).rejects.toThrow('complete');
    expect(ada.sharing.open).toMatchObject({ invite, connection: 'online' });
  });
  test('leaving in one tab leaves in the other one too', async () => {
    const { ada, ben, id } = await together();
    const tab = await ben.openTab();
    ben.sharing.leave(false);
    await pause(100);
    // Before the news has arrived there.
    tab.rename(id, 'Changed');
    await soon(() => expect(ada.plans).toEqual(['Changed']));
    tab.sharing.followOtherTab();
    expect(tab.sharing.open).toBeNull();
    expect(tab.planner.state.toast?.text).toBe('You left Our server in another tab.');
  });
  test('whoever shared the plans can still delete it after leaving and coming back', async () => {
    const { ada } = await together();
    const { invite } = ada.sharing.open!;
    ada.sharing.leave(false);
    await ada.join(invite);
    expect(ada.sharing.open?.isOwner).toBe(true);
  });
  test('a copy that does not fit stops everything before something is lost', async () => {
    const { ada, ben } = await together();
    const set = ada.storage.setItem;
    ada.storage.setItem = (key, value) => {
      if (key === STORAGE_KEY && (JSON.parse(value) as StoredData).plans.length) throw new Error('Full');
      set(key, value);
    };
    await expect(ada.sharing.destroy(true)).rejects.toThrow("doesn't fit");
    ben.addPlan('Refinery');
    await soon(() => expect(ada.plans).toEqual(['Refinery', 'Smelter']));
    expect(ada.planner.store.failing).toBe(false);
  });
  test('the name of the group only changes when someone types another one', async () => {
    const { ada, ben } = await together();
    const actions = ada.planner.group!;
    actions.ask();
    actions.type({ name: 'New name' });
    actions.commit();
    await soon(() => expect(ben.sharing.open?.name).toBe('New name'));
    actions.ask();
    ben.sharing.rename('By Ben');
    await soon(() => expect(ada.sharing.open?.name).toBe('By Ben'));
    actions.commit();
    expect(ada.sharing.open?.name).toBe('By Ben');
  });
  test('a value that makes no sense locks nobody out', async () => {
    const { ada, ben } = await together();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { doc } = (ada.sharing as unknown as { room: { doc: Doc } }).room;
    doc.getMap('gear').set('belt', 5n);
    doc.getMap('info').set('nonsense', 'text');
    const odd = { toString: 1, valueOf: 1 };
    const [plan] = [...doc.getMap<YMap<unknown>>('plans').values()];
    plan.set('goals\nwire', { id: 'wire', text: odd });
    plan.set('built\ncable', { n: odd, s: odd, m: 'x' });
    await pause(200);
    ben.leave();
    expect(await ben.load()).toBe('');
    expect(ben.plans).toEqual(['Smelter']);
  });
});
