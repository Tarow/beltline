// @vitest-environment node
import { describe, expect, test, vi } from 'vitest';
import type { Map as YMap } from 'yjs';
import { ALTERNATES } from '../../src/core/catalog';
import { emptyPlan, packPlan } from '../../src/plan/content';
import { STORAGE_KEY, type StoredData } from '../../src/store/Store';
import { goal, planById } from '../helpers';
import { PASSWORD, person, roomOf, soon, together, type Person } from './people';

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

describe('on the map', () => {
  /** Both see the same factory, and have it selected. */
  const atFactory = async () => {
    const people = await together();
    const { ada, ben, id } = people;
    ada.planner.map.openFactory(id);
    ada.planner.change({ site: { x: 100, y: 100 }, nodes: [1, 2] });
    ada.planner.flush();
    await soon(() => expect(planById(ben.planner, id).nodes).toEqual([1, 2]));
    ben.planner.map.openFactory(id);
    return people;
  };
  const nodesOf = (who: Person, id: string) => planById(who.planner, id).nodes;

  test('nodes that both pick or give back at the same time all count', async () => {
    const { ada, ben, id } = await atFactory();
    ada.planner.change({ nodes: [1, 2, 9] });
    ben.planner.change({ nodes: [2, 3] });
    [ada, ben].forEach((p) => p.planner.flush());
    await soon(() => [ada, ben].forEach((p) => expect(nodesOf(p, id)).toEqual([2, 3, 9])));
    expect(ada.planner.state.nodes).toEqual([2, 3, 9]);
  });
  test('undo gives back the own node and leaves that of the other one', async () => {
    const { ada, ben, id } = await atFactory();
    ben.planner.change({ nodes: [1, 2, 9] });
    ben.planner.flush();
    await soon(() => expect(ada.planner.state.nodes).toContain(9));
    ada.planner.change({ nodes: [1, 2, 3, 9] });
    ada.planner.flush();
    await soon(() => expect(ben.planner.state.nodes).toContain(3));
    ben.planner.undo();
    ben.planner.flush();
    await soon(() => expect(nodesOf(ada, id)).toEqual([1, 2, 3]));
  });
  test('a node picked while the factory was taken off the map does not come back with it', async () => {
    const { ada, ben, id } = await atFactory();
    ada.planner.change({ site: null, nodes: [] });
    ben.planner.change({ nodes: [1, 2, 9] });
    [ada, ben].forEach((p) => p.planner.flush());
    await soon(() => expect(planById(ben.planner, id)).toMatchObject({ site: null, nodes: [] }));
    await pause(200);
    ada.planner.change({ site: { x: 50, y: 50 } });
    ada.planner.flush();
    await soon(() => expect(planById(ben.planner, id).site).toEqual({ x: 50, y: 50 }));
    expect([nodesOf(ada, id), nodesOf(ben, id)]).toEqual([[], []]);
  });
  test('two factories with the same node both say so', async () => {
    const { ada, ben, id } = await atFactory();
    const other = ben.addPlan('Other', 'ironingot');
    await soon(() => expect(ada.plans).toContain('Other'));
    ada.planner.change({ nodes: [1, 2, 7] });
    ada.planner.keepDraft();
    ben.planner.change({ site: { x: 5, y: 5 }, nodes: [7] });
    [ada, ben].forEach((p) => p.planner.flush());
    await soon(() => {
      expect(ada.planner.network.nodeOwners(id)[7]).toBe(other);
      expect(ben.planner.network.nodeOwners(other)[7]).toBe(id);
    });
  });
  test('a link between factories of two people counts for both', async () => {
    const { ada, ben, id } = await atFactory();
    const wire = ben.addPlan('Wire', 'wire');
    await soon(() => expect(ada.plans).toContain('Wire'));
    ada.planner.supply.setSources('wire', [{ from: wire }]);
    ada.planner.keepDraft();
    ada.planner.flush();
    await soon(() => expect(ben.planner.network.takers('wire', wire)[0]?.factory.id).toBe(id));
  });
  test('undo leaves a factory where someone else has put it since', async () => {
    const { ada, ben, id } = await atFactory();
    ada.addPlan('Other');
    ada.planner.library.takeOffMap(id, 'Smelter');
    const undo = ada.planner.state.toast!.action!.run;
    await soon(() => expect(ben.planner.state.isTrial).toBe(true));
    ben.planner.change({ site: { x: 900, y: 900 }, isTrial: false, nodes: [50] });
    ben.planner.flush();
    await soon(() => expect(planById(ada.planner, id).nodes).toEqual([50]));
    undo();
    expect(planById(ada.planner, id)).toMatchObject({ site: { x: 900, y: 900 }, isTrial: false, nodes: [50] });
  });
  test('deleting a plan that waits behind the map of someone else changes nothing there', async () => {
    const { ada, ben, id } = await atFactory();
    ada.addPlan('Other');
    await soon(() => expect(ben.plans).toHaveLength(2));
    ben.planner.openPage('map');
    ben.planner.openDialog('picker');
    const seen = { page: 'map', dialog: 'picker', mapView: { k: 1, x: 5, y: 6 }, newAt: { x: 1, y: 1 } } as const;
    ben.planner.setState(seen);
    ada.remove(id);
    await soon(() => expect(ben.plans).toEqual(['Other']));
    expect(ben.planner.state).toMatchObject(seen);
  });
  test('the map stays where it is when the selected factory is deleted', async () => {
    const { ada, ben, id } = await atFactory();
    const mapView = { k: 1, x: 5, y: 6 };
    ben.planner.setState({ mapView });
    ada.remove(id);
    await soon(() => expect(ben.plans).toEqual([]));
    expect(ben.planner.state).toMatchObject({ page: 'map', selected: false, mapView });
    expect(ben.planner.state.toast?.action?.label).toBe('Bring it back');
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
    ada.planner.setState({ gear: { belt: 3, pipe: 1, miner: 2 }, owned: { [name]: 1 } });
    ada.planner.flush();
    await soon(() => expect(ben.planner.store.load().gear).toEqual({ belt: 3, pipe: 1, miner: 2 }));
    ben.planner.leave();
    ben.addPlan('Refinery');
    await soon(() => expect(ada.plans).toContain('Refinery'));
    expect(ada.planner.state).toMatchObject({ gear: { belt: 3, pipe: 1, miner: 2 }, owned: { [name]: 1 } });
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
    const { doc } = roomOf(ada);
    doc.getMap('gear').set('belt', 5n);
    doc.getMap('about').set('order', 'text');
    const odd = { toString: 1, valueOf: 1 };
    const [plan] = [...doc.getMap<YMap<unknown>>('plans').values()];
    plan.set('goals\nwire', { id: 'wire', text: odd });
    plan.set('built\ncable', { machines: { x: odd }, shards: odd });
    await pause(200);
    ben.leave();
    expect(await ben.load()).toBe('');
    expect(ben.plans).toEqual(['Smelter']);
  });
});
