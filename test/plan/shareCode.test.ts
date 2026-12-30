import { buildView } from '../../src/view';
import { describe, expect, test } from 'vitest';
import { RECIPE_BY_NAME } from '../../src/core/catalog';
import { decodePlans, encodePlan } from '../../src/plan/shareCode';
import { detailsOf, gameWith, goal, newPlanner, plannerWith, shareWithOther, standing } from '../helpers';

/** Packs anything the way a link does, also what the planner itself would never write. */
const pack = async (data: unknown) => {
  const text = typeof data === 'string' ? data : JSON.stringify(data);
  const stream = new Response(text).body!.pipeThrough(new CompressionStream('deflate-raw'));
  return Buffer.from(await new Response(stream).arrayBuffer()).toString('base64url');
};

describe('a shared plan', () => {
  test.each(['standard', 'machines', 'ore', 'custom'] as const)(
    'has the same totals with preset %s',
    async (preset) => {
      const sender = newPlanner({
        title: 'Büro 🏭',
        goals: [goal('heavymodularframe', 7.5), goal('turbomotor', 2)],
        preset,
        owned: { 'Cast Screws': 1, 'Pure Iron Ingot': 1, 'Wet Concrete': 1 },
        rec: preset === 'custom' ? { concrete: RECIPE_BY_NAME['Rubber Concrete'] } : {},
        bring: { plastic: true },
        pos: { concrete: { x: 24, y: -36 } },
      });
      const receiver = await shareWithOther(sender);
      const { machines, power, ore } = buildView(sender).setup;
      expect(buildView(receiver).setup).toMatchObject({ machines, power, ore });
      expect(receiver.state).toMatchObject({ title: 'Büro 🏭', pos: sender.state.pos, shared: true });
    },
  );

  test('keeps its place on the map, its nodes and its miner', async () => {
    const site = { x: 10, y: -20, auto: false };
    const sender = newPlanner({ goals: [goal('screws', 900)], site, nodes: [3, 7], miner: 3 });
    expect((await shareWithOther(sender)).state).toMatchObject({ site, nodes: [3, 7], miner: 3 });
  });

  test.each([
    ['ironrod', 60],
    ['ironplate', 80],
    ['wire', 120],
    ['cable', 120],
  ])('keeps a step that was set by hand: %s', async (id, amount) => {
    const sender = plannerWith({ name: 'x', goals: [goal(id, amount)] });
    detailsOf(sender, id).machines!.count!.fewer!();
    const { machines, power } = buildView(sender).setup;
    expect(buildView(await shareWithOther(sender)).setup).toMatchObject({ machines, power });
  });

  test('brings parts in from anywhere, because the plans they come from stay behind', async () => {
    const sender = plannerWith(
      {
        id: 'x',
        name: 'Frames',
        goals: [goal('reinforcedironplate', 10)],
        bring: { ironplate: 'y' },
        speed: 2,
        have: { ironore: 90 },
      },
      { id: 'y', name: 'Plates', goals: [goal('ironplate', 50)] },
    );
    const [alone] = (await decodePlans(await encodePlan(sender.library.portable()))).plans;
    expect(alone).toMatchObject({ bring: { ironplate: true }, speed: 2 });
    expect(alone.have).toBeUndefined();
  });

  test('fits in a chat message, even a very large one', async () => {
    const sender = newPlanner({ goals: [goal('ballisticwarpdrive', 1)], preset: 'machines' });
    buildView(sender).picker?.pickFirst();
    sender.openDialog('book');
    buildView(sender).book!.allOn();
    const { order } = sender.derive().solution;
    sender.setState({ pos: Object.fromEntries(order.map((id, i) => [id, { x: i * 132, y: i * 84 }])) });
    expect((await encodePlan(sender.library.portable())).length).toBeLessThan(1900);
  });
});

describe('damaged and hostile links', () => {
  test.each(['', 'plan=', 'hello there', 'plan=AAAAAAAAAAAA', 'https://example.test/#plan=%%%', 'x'.repeat(70000)])(
    'refuses text %#',
    async (text) => {
      await expect(decodePlans(text)).rejects.toThrow();
    },
  );

  test('refuses what is packed well but holds no plans', async () => {
    await expect(decodePlans(await pack('['.repeat(3e6)))).rejects.toThrow();
    await expect(decodePlans(await pack({ p: 'no' }))).rejects.toThrow();
  });

  test('stops at a text that unpacks to far too much', async () => {
    await expect(decodePlans(await pack(`{"p":[${' '.repeat(3e7)}]}`))).rejects.toThrow();
  });

  test.each([[[['constructor', 5]]], [[['__proto__', 5]]], [[['motor', -1]]], [[[{}, 1]]], [[null]], ['x']])(
    'drops a plan without a real product: %j',
    async (g) => {
      expect((await decodePlans(await pack({ v: 1, p: [{ g }] }))).plans).toEqual([]);
    },
  );

  test('drops every part that makes no sense', async () => {
    const odd =
      '{"v":1,"p":[{"n":{"a":1},"g":[["motor",1e99],["motor",3]],"r":{"motor":"Concrete","constructor":"x","__proto__":"y","wire":7},"b":["toString",3],"e":{"motor":"9","wire":1e300},"x":{"wire":["a",2],"motor":null},"d":5}]}';
    const planner = newPlanner();
    planner.visit((await decodePlans(await pack(odd))).plans[0]);
    buildView(planner);
    expect(planner.state).toMatchObject({ goals: [goal('motor', 100000)], title: '' });
    const { rec, bring, pace, pos } = planner.state;
    expect({ rec, bring, pace, pos }).toEqual({ rec: {}, bring: {}, pace: {}, pos: {} });
  });
});

test('everything copied as text brings along what can be built, also without a save', async () => {
  const sender = plannerWith({ name: 'One', goals: [goal('wire', 1)] }, { name: 'Two', goals: [goal('cable', 1)] });
  sender.setState({ gear: { ...sender.state.gear, belt: 3, miner: 3 }, owned: { 'Cast Screws': 1 } });
  sender.flush();
  await sender.library.share(true);
  const receiver = newPlanner();
  await receiver.library.openText(sender.state.shareCode);
  expect(receiver.state.plans.map((p) => p.name)).toEqual(['One', 'Two']);
  expect(receiver.state).toMatchObject({ gear: { belt: 3, miner: 3 }, owned: { 'Cast Screws': 1 } });
});

test('everything copied as text can be opened again, also with a large save', async () => {
  const sender = plannerWith({ name: 'One', goals: [goal('wire', 1)] });
  const tracks = Array.from({ length: 26_000 }, (_, i) => Array.from({ length: 20 }, (_, j) => (i * j) % 9000));
  sender.setGame(gameWith([standing('a', 'A')], { tracks }));
  await sender.library.share(true);
  const receiver = newPlanner();
  await receiver.library.openText(sender.state.shareCode);
  expect(receiver.state.openError).toBe('');
  expect(receiver.state.game?.tracks).toHaveLength(26_000);
});
