// @vitest-environment node
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness';
import { Doc } from 'yjs';
import { whereDragged } from '../../src/view/people';
import { describe, expect, test, vi } from 'vitest';
import { People, readColleague } from '../../src/sync/People';
import { person, roomOf, soon, startServer, server, together } from './people';

test('everyone sees who is here, and where', async () => {
  const { ada, ben, id } = await together();
  ben.planner.openPage('plans');
  await soon(() => expect(ada.sharing.people).toMatchObject([{ isAway: false, plan: null }]));
  ben.planner.openPlan(id, 'wire');
  await soon(() => expect(ada.sharing.people[0]).toMatchObject({ plan: id, part: 'wire' }));
  ben.sharing.leave(false);
  await soon(() => expect(ada.sharing.people).toEqual([]));
});
test('nobody hears about a plan from a link', async () => {
  const { ada, ben } = await together();
  ben.planner.visit({ goals: [{ id: 'computer', text: '5' }] });
  ben.planner.setState({ open: 'plastic' });
  await soon(() => expect(ada.sharing.people).toMatchObject([{ isAway: true, plan: null, part: null }]));
});
test('a pointer shows while it moves', async () => {
  const { ada, ben } = await together();
  let moves = 0;
  const stop = ada.sharing.watchPointers(() => moves++);
  await soon(() => expect(ada.sharing.people).toHaveLength(1));
  const before = moves;
  ben.planner.openPlan(ben.planner.state.plans[0].id);
  ben.planner.map.pointer = { x: 5.4, y: 6 };
  ben.planner.announce();
  await soon(() => expect(ada.sharing.people[0].pointer).toEqual({ x: 5, y: 6 }));
  expect(moves).toBeGreaterThan(before);
  stop();
});
test('someone with two tabs is one person, and nobody is a friend of their own', async () => {
  const { ada, ben, id } = await together();
  const tab = await ben.openTab();
  tab.planner.openPlan(id);
  await soon(() => expect(tab.sharing.open?.connection).toBe('online'));
  await soon(() => expect(ada.sharing.people).toHaveLength(1));
  await soon(() => expect(ben.sharing.people).toHaveLength(1));
});
test('everyone has another color', async () => {
  const { ada, ben } = await together();
  const cleo = await person('Cleo');
  await cleo.join(ada.sharing.open!.invite);
  await soon(() => {
    const seen = [ada, ben, cleo].map((p) => p.sharing.people.map((o) => o.color));
    seen.forEach((colors) => expect(new Set(colors).size).toBe(2));
    expect(new Set(seen.flat()).size).toBe(3);
  });
});
test('after a break everyone is there again', async () => {
  const { ada, ben } = await together();
  await soon(() => expect(ada.sharing.people).toHaveLength(1));
  await server.close();
  await soon(() => expect(ada.sharing.people).toEqual([]));
  await startServer();
  await vi.waitFor(() => [ada, ben].forEach((p) => expect(p.sharing.people).toHaveLength(1)), 15_000);
}, 20_000);
test('a plan that was deleted elsewhere can be brought back', async () => {
  const { ada, ben, id } = await together();
  ada.planner.openPlan(id);
  ben.addPlan('Other');
  ben.remove(id);
  await soon(() => expect(ada.planner.state.toast?.text).toBe('Smelter was deleted on another device.'));
});

test('someone who was only gone themselves sees the others at once', async () => {
  const { ada, ben } = await together();
  await soon(() => [ada, ben].forEach((p) => expect(p.sharing.people).toHaveLength(1)));
  const socket = roomOf(ben)['provider'].configuration.websocketProvider;
  socket.disconnect();
  await soon(() => [ada, ben].forEach((p) => expect(p.sharing.people).toEqual([])));
  await socket.connect();
  await soon(() => [ada, ben].forEach((p) => expect(p.sharing.people).toHaveLength(1)));
});
test('a dropped factory stays where it is for the others', async () => {
  const { ada, ben, id } = await together();
  ben.planner.openPlan(id);
  ben.planner.setState({ page: null, tab: 'map' });
  ben.planner.change({ site: { x: 1000, y: 2000 } });
  ben.planner.flush();
  ada.addPlan('Other');
  await soon(() => expect(ada.planner.network.find(id)?.at?.x).toBe(1000));
  const seen: number[] = [];
  const look = () => {
    const [shown] = whereDragged(ada.planner, [ada.planner.network.find(id)!]);
    if (shown.at && seen.at(-1) !== shown.at.x) seen.push(shown.at.x);
  };
  look();
  const watch = setInterval(look, 5);
  const finish = ben.planner.beginDrag();
  Object.assign(ben.planner.map, { isDragging: true, cancelDrag: () => {} });
  ben.planner.setState({ site: { x: 900, y: 1900 } });
  await soon(() => expect(seen.at(-1)).toBe(900));
  Object.assign(ben.planner.map, { isDragging: false, cancelDrag: null });
  finish();
  ben.planner.setState({});
  ben.planner.flush();
  await soon(() => expect(ada.sharing.people[0].carried).toBeNull());
  await new Promise((resolve) => setTimeout(resolve, 300));
  clearInterval(watch);
  expect(seen).toEqual([1000, 900]);
});
test('a page in the background is reminded to say that it is still there', async () => {
  const { ada, ben } = await together();
  await soon(() => expect(ada.sharing.people).toHaveLength(1));
  const heard = vi.fn();
  roomOf(ada)['provider'].awareness!.on('update', heard);
  await server.close();
  await startServer(100);
  await soon(() => expect(ada.sharing.people).toHaveLength(1));
  heard.mockClear();
  await soon(() => expect(heard.mock.calls.length).toBeGreaterThan(3));
  expect(ben.sharing.people).toHaveLength(1);
});

/** What Ada sees of the tabs of others. */
const watching = () => {
  const mine = new Awareness(new Doc());
  const people = new People(() => ({ id: 'ada', color: 0 }));
  people.attach(mine);
  const tab = () => {
    const theirs = new Awareness(new Doc());
    return async (state?: object) => {
      theirs.setLocalState(state ? { id: 'ben', color: 1, ...state } : theirs.getLocalState());
      applyAwarenessUpdate(mine, encodeAwarenessUpdate(theirs, [theirs.clientID]), '');
      await new Promise((resolve) => setTimeout(resolve, 5));
    };
  };
  return { people, tab };
};
test('with two tabs, someone is where they did something last', async () => {
  const { people, tab } = watching();
  const [one, two] = [tab(), tab()];
  await one({ plan: 'old', pointer: { x: 1, y: 1 } });
  await two({ plan: 'new' });
  await one();
  await tab()({ id: 'cleo' });
  expect(people.others.find((p) => p.id === 'ben')?.plan).toBe('new');
});

test('what makes no sense is left out', () => {
  expect(readColleague(null)).toBeNull();
  expect(readColleague({ plan: 'no id' })).toBeNull();
  expect(
    readColleague({
      id: 'x',
      color: -3,
      plan: {},
      carried: { x: Infinity, y: 0 },
      pointer: { x: NaN, y: 1 },
    }),
  ).toEqual({
    id: 'x',
    color: 3,
    isAway: false,
    onMap: false,
    plan: null,
    part: null,
    carried: null,
    pointer: null,
  });
  expect(new People(() => ({ id: 'a', color: 0 })).others).toEqual([]);
});

describe('an invite link', () => {
  test('joins right away, and says so', async () => {
    const { ada } = await together();
    const cleo = await person('Cleo');
    await cleo.planner.group!.join(ada.sharing.open!.invite);
    expect(cleo.plans).toEqual(ada.plans);
    expect(cleo.planner.state).toMatchObject({ dialog: null, isOpeningWorld: false });
    expect(cleo.planner.state.toast?.text).toMatch(/^Joined /);
  });
  test('that is broken says so where it was pasted, or else can be tried again', async () => {
    const { ada } = await together();
    const broken = ada.sharing.open!.invite.slice(0, -3);
    const cleo = await person('Cleo');
    await cleo.planner.group!.join(broken);
    expect(cleo.planner.state.toast).toMatchObject({ action: { label: 'Try again' } });
    cleo.planner.setState({ toast: null });
    cleo.planner.openDialog('invite', 'input');
    await cleo.planner.library.openText(broken);
    expect(cleo.planner.state).toMatchObject({ dialog: 'invite', toast: null, isOpeningWorld: false });
    expect(cleo.planner.state.openError).toContain('no longer works');
  });
});
