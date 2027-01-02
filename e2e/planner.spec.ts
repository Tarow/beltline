import { expect, test, type Locator, type Page } from '@playwright/test';
import { BIG_PLAN, keep, replaceWith, watchErrors } from './keep';

/** On a phone the settings are folded away. */
const openSetup = async (page: Page) => {
  const summary = page.locator('.setup-summary');
  if (await summary.isVisible()) await summary.click();
};

const goTo = (page: Page, place: string) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: place }).click();

let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = watchErrors(page);
  await keep(page, { plans: [BIG_PLAN] });
  await page.goto('/');
});
test.afterEach(() => expect(errors).toEqual([]));

test('a first visit asks what to make, and the plan is there next time', async ({ browser }) => {
  const visitor = await browser.newPage();
  await visitor.goto('/');
  await visitor.getByRole('button', { name: 'Computer', exact: true }).click();
  await expect(visitor.getByRole('heading', { name: 'Computer', level: 1 })).toBeVisible();
  await visitor.goto('/');
  await expect(visitor.getByRole('heading', { name: 'Computer', level: 1 })).toBeVisible();
  await visitor.close();
});

test('a plan is still there after loading the page again', async ({ page }) => {
  await openSetup(page);
  const motor = page.getByRole('textbox', { name: 'Motor a minute' });
  await motor.fill('35');
  await motor.press('Enter');
  await page.reload();
  await openSetup(page);
  await expect(motor).toHaveValue('35');
});

test('a link opens the same plan somewhere else, and it is only kept when asked', async ({ page, browser }) => {
  await openSetup(page);
  const motor = (p: Page) => p.getByRole('textbox', { name: 'Motor a minute' });
  await motor(page).fill('42');
  await motor(page).press('Enter');
  await page.getByRole('button', { name: 'Share' }).click();
  const field = page.getByRole('textbox', { name: 'Share this plan' });
  await expect(field).toHaveValue(/#plan=/);

  const friend = await browser.newPage();
  await friend.goto(await field.inputValue());
  await expect(friend.getByText('Shared plan')).toBeVisible();
  await openSetup(friend);
  await expect(motor(friend)).toHaveValue('42');
  await friend.getByRole('button', { name: 'Keep a copy' }).click();
  await expect(friend.getByText('Shared plan')).toBeHidden();
  await friend.reload();
  await openSetup(friend);
  await expect(motor(friend)).toHaveValue('42');
  await friend.close();
});

test('the map is in sight after scrolling down another view', async ({ page }) => {
  await page.getByRole('button', { name: 'Build list' }).click();
  await page.locator('.fp').evaluate((app) => (app.scrollTop = app.scrollHeight));
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(page.locator('.map')).toBeInViewport({ ratio: 0.5 });
});

test('all plans go into a file and come back from it', async ({ page, browser }) => {
  await goTo(page, 'Plans');
  await page.getByRole('button', { name: 'New plan' }).click();
  await page.getByRole('textbox', { name: 'Search products' }).fill('computer');
  await page.keyboard.press('Enter');
  await goTo(page, 'Settings');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save a backup' }).click();
  const file = await (await download).path();

  const context = await browser.newContext();
  const other = await context.newPage();
  await other.goto('/');
  await goTo(other, 'Plans');
  await other.getByRole('button', { name: 'Open a link or file' }).click();
  await other.locator('input[type=file]').setInputFiles({
    name: 'factory-plans.json',
    mimeType: 'application/json',
    buffer: await (await import('node:fs/promises')).readFile(file),
  });
  await expect(other.getByText('Added 2 plans.')).toBeVisible();
  await context.close();
});

test('a card can be dragged, and undo puts it back', async ({ page, isMobile }) => {
  test.skip(isMobile, 'On a phone a card is held first');
  const card = page.locator('[data-card=concrete]');
  await expect(card).toBeVisible();
  // The chart glides into the room that the header leaves.
  await page.evaluate(() =>
    Promise.all(document.getAnimations().flatMap((a) => (a instanceof CSSTransition ? a.finished : []))),
  );
  const before = (await card.boundingBox())!;
  await page.mouse.move(before.x + 20, before.y + 20);
  await page.mouse.down();
  await page.mouse.move(before.x + 80, before.y + 140, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await card.boundingBox())!.y).toBeGreaterThan(before.y + 80);
  await expect(page.getByRole('complementary'), 'the drag is not a click').toBeHidden();
  await page.keyboard.press('Control+z');
  await expect.poll(async () => Math.round((await card.boundingBox())!.y)).toBe(Math.round(before.y));
});

test('a plan can be taken off the map, and undo puts it back', async ({ page }) => {
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await page.getByRole('button', { name: /^Spot 1,/ }).click();
  await page.getByRole('button', { name: 'Place here' }).click();
  const pin = page.locator('[data-pin=mine]');
  await expect(pin).toBeVisible();
  await page.getByRole('button', { name: /^More for/ }).click();
  await page.getByRole('button', { name: 'Take off the map' }).click();
  await expect(page.locator('.pin.trial')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.pin:not(.trial)')).toBeVisible();
});

test('an empty place on the map takes a new factory, and a click elsewhere stays with it', async ({
  page,
  isMobile,
}) => {
  await goTo(page, 'World map');
  const map = (await page.locator('.map').boundingBox())!;
  const click = (dx: number) =>
    page.mouse.click(map.x + map.width * (isMobile ? 0.5 : 0.6) + dx, map.y + map.height * 0.55);
  await click(0);
  await page.getByRole('button', { name: 'New factory here' }).click();
  await page.getByRole('textbox', { name: 'Search products' }).fill('20 cable');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-pin=mine]')).toContainText('Cable');
  await expect(page).toHaveURL(/#\/w\/\w+\/\w+\/map$/);
  await page.getByRole('button', { name: 'Place here' }).click();
  await click(80);
  await expect(page).toHaveURL(/#\/w\/\w+\/\w+\/map$/);
  await goTo(page, 'World map');
  await page.locator('.pin', { hasText: 'Cable' }).click();
  await expect(page.getByRole('heading', { name: 'Cable', level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/#\/w\/\w+\/\w+\/map$/);
});

test('a factory moves by its grip, also onto water, and a drag of its name moves the map', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'A mouse is needed to drag.');
  // Out at sea, off the west coast.
  await replaceWith(page, {
    cur: 'a',
    plans: [{ id: 'a', name: 'Coast', goals: [{ id: 'cable', text: '20' }], site: { x: -2800, y: 0 } }],
  });
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  const pin = page.locator('[data-pin=mine]');
  const site = () =>
    page.evaluate(() => {
      const layer = new DOMMatrix(getComputedStyle(document.querySelector('.map-layer')!).transform);
      const { left, top } = document.querySelector<HTMLElement>('[data-pin=mine]')!.style;
      return { inMap: [left, top].join(), layer: [layer.e, layer.f].join() };
    });
  const drag = async (target: Locator, dx: number) => {
    const { x, y, width, height } = (await target.boundingBox())!;
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width / 2 + dx, y + height / 2 + 30, { steps: 6 });
    await page.mouse.up();
  };
  await expect(pin).toBeVisible();
  const first = await site();
  await drag(pin.locator('.clip'), 60);
  const panned = await site();
  expect(panned.inMap, 'the factory stays').toBe(first.inMap);
  expect(panned.layer, 'the map moves').not.toBe(first.layer);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await drag(pin.locator('.grip'), -120);
  const moved = await site();
  expect(moved.inMap).not.toBe(first.inMap);
  expect(moved.layer).toBe(panned.layer);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await site()).inMap).toBe(first.inMap);
});

test('nodes that are selected in the world become a factory that makes the most of them', async ({ page }) => {
  await goTo(page, 'World map');
  await page.getByRole('button', { name: 'All ores' }).click();
  await page.locator('.fp').evaluate((app) => (app.scrollTop = 0));
  // Two next to each other, with nothing else that near.
  const near = () =>
    page.evaluate(() => {
      const map = document.querySelector('.map')!.getBoundingClientRect();
      const left = innerWidth > 820 ? 340 : 40;
      const all = [...document.querySelectorAll('.node[aria-label^="Pure Iron"]')].map((e) => {
        const { x, y, width, height } = e.getBoundingClientRect();
        return { x: x + width / 2, y: y + height / 2 };
      });
      const seen = all.filter((p) => p.x > left && p.x < innerWidth - 40 && p.y > map.y + 90 && p.y < map.bottom - 180);
      const pairs = seen.flatMap((a) =>
        seen.filter((b) => b !== a).map((b) => ({ a, b, d: Math.hypot(a.x - b.x, a.y - b.y) })),
      );
      return pairs.sort((p, q) => p.d - q.d)[0];
    });
  await expect.poll(near).toBeTruthy();
  for (let pair = await near(); pair.d < 50; pair = await near())
    await page.evaluate(({ x, y }) => {
      const wheel = { deltaY: -200, clientX: x, clientY: y, bubbles: true, cancelable: true };
      document.querySelector('.map')!.dispatchEvent(new WheelEvent('wheel', wheel));
      return new Promise(requestAnimationFrame);
    }, pair.a);
  const { a, b } = await near();
  await page.mouse.click(a.x, a.y);
  await expect(page.getByRole('button', { name: 'New factory from 1 node' })).toBeVisible();
  await page.mouse.click(b.x, b.y);
  await page.getByRole('button', { name: 'New factory from 2 nodes' }).click();
  await page.getByRole('textbox', { name: 'Search products' }).fill('steel pipe');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/w\/\w+\/\w+\/map$/);
  await page.getByRole('button', { name: 'Place here' }).click();
  await expect(page.locator('.pin.trial')).toBeHidden();
  await openSetup(page);
  await expect(page.getByRole('textbox', { name: 'Steel Pipe a minute' })).toHaveValue('320');
});

test('the panel stays in place from one view to the next, and when nodes are picked', async ({ page, isMobile }) => {
  test.skip(isMobile, 'On a phone it is folded away');
  const tops = () =>
    page.evaluate(() => {
      const parts = document.querySelectorAll(
        '.setup :is(.goal, .goal-actions button, .setting, .in-out, .in-out .panel-row)',
      );
      return [...parts].map((e) => [e.textContent.slice(0, 12), Math.round(e.getBoundingClientRect().top)]);
    });
  const show = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await show('Map');
  await page.getByRole('button', { name: /^Spot 1,/ }).click();
  const before = await tops();
  for (const name of ['Flowchart', 'Build list', 'Map']) {
    await show(name);
    expect(await tops(), name).toEqual(before);
  }
  const pick = page.getByRole('switch', { name: 'Pick nodes for me' });
  const { y } = (await pick.boundingBox())!;
  const spots = page.locator('.places .look');
  await expect(spots).toHaveCount(3);
  for (const isOn of ['false', 'true']) {
    await pick.click();
    await expect(pick).toHaveAttribute('aria-checked', isOn);
    expect((await pick.boundingBox())!.y).toBe(y);
    await expect(spots).toHaveCount(3);
    expect(await tops()).toEqual(before);
  }
});

test('the map suggests a place, which is tried out, placed and kept', async ({ page }) => {
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await page.getByRole('button', { name: /^Spot 1,/ }).click();
  await expect(page.locator('.pin.trial')).toBeVisible();
  await page.getByRole('button', { name: 'Flowchart' }).click();
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(page.locator('.pin.trial')).toBeVisible();
  await page.getByRole('button', { name: 'Place here' }).click();
  await expect(page.locator('.pin.trial')).toBeHidden();
  await expect(page.locator('[data-pin=mine]')).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-pin=mine]')).toBeVisible();
});

test('nothing is wider than the screen', async ({ page }) => {
  for (const tab of ['Flowchart', 'Build list', 'Map']) {
    await page.getByRole('button', { name: tab, exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('without a server nothing asks to share a world', async ({ page }) => {
  await goTo(page, 'Plans');
  await expect(page.getByRole('button', { name: 'New plan' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share world' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Other plans' })).toBeHidden();
});

test('the map is searched by what factories use, and a match can be opened', async ({ page, isMobile }) => {
  const plans = ['sulfur', 'blackpowder', ...Array<string>(6).fill('ironplate')].map((id, i) => ({
    id: `p${i}`,
    name: `Place ${i}`,
    goals: [{ id, text: '30' }],
    site: { x: -2000 + 600 * i, y: 0 },
  }));
  await replaceWith(page, { plans });
  await goTo(page, 'World map');
  if (isMobile) await page.getByRole('button', { name: 'Overview' }).click();
  await page.getByRole('textbox', { name: 'Search factories' }).fill('sulfur');
  await expect(page.locator('.pin.dot')).toHaveCount(6);
  await page.getByRole('button', { name: 'Place 1', exact: true }).click();
  await expect(page).toHaveURL(/#\/w\/\w+\/p1\/map$/);
});

test('a filter is picked from a menu, goes along to the map, and is cleared there', async ({ page, isMobile }) => {
  const items = ['ironrod', 'wire', 'ironplate', ...Array<string>(5).fill('concrete')];
  const plans = items.map((id, i) => ({
    id: `p${i}`,
    name: `Place ${i}`,
    goals: [{ id, text: '30' }],
    site: { x: -2000 + 600 * i, y: 0 },
  }));
  await replaceWith(page, { plans });
  await goTo(page, 'Plans');
  const rows = page.locator('.plan-row');
  await expect(rows).toHaveCount(8);
  await page.getByRole('button', { name: 'Outputs: Any' }).click();
  await page.getByRole('textbox', { name: 'Search outputs' }).fill('iron');
  await page.getByRole('checkbox', { name: 'Iron Rod' }).click();
  await page.getByRole('checkbox', { name: 'Iron Plate' }).click();
  await expect(page.getByRole('checkbox', { name: 'Iron Plate' })).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Outputs: Iron Rod +1' })).toBeVisible();
  await expect(rows).toHaveCount(2);

  await goTo(page, 'World map');
  await expect(page.locator('.pin.dot')).toHaveCount(6);
  if (isMobile) await page.getByRole('button', { name: 'Iron Rod +1' }).click();
  await page.getByRole('button', { name: 'Inputs: Any' }).click();
  await page.getByRole('checkbox', { name: 'Iron Ore' }).click();
  await expect(page.getByText('2 found')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByRole('button', { name: 'Outputs: Any' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Clear filters' })).toBeHidden();
});

test('changes to a factory are tried out, discarded and kept', async ({ page }) => {
  const plans = [{ id: 'rods', name: 'Rods', goals: [{ id: 'ironrod', text: '30' }], site: { x: -1200, y: 200 } }];
  await replaceWith(page, { cur: 'rods', plans });
  const row = page.getByRole('button', { name: /^Rods/ });
  await goTo(page, 'Plans');
  await row.click();
  const amount = page.getByRole('textbox', { name: 'Iron Rod a minute' });
  const change = async (to: string) => {
    if (!(await amount.isVisible())) await openSetup(page);
    await amount.fill(to);
    await amount.press('Enter');
  };
  const keep = page.getByRole('button', { name: 'Keep changes' });
  await expect(page.getByRole('heading', { name: 'Rods', level: 1 })).toBeVisible();
  await expect(keep).toBeHidden();

  await change('90');
  await expect(keep).toBeInViewport();
  await goTo(page, 'Plans');
  await expect(row).toContainText('Changed');
  await page.reload();
  await row.click();
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(keep).toBeHidden();

  await change('60');
  await keep.click();
  await expect(keep).toBeHidden();
  await goTo(page, 'Plans');
  await expect(row).not.toContainText('Changed');
  await row.click();
  if (!(await amount.isVisible())) await openSetup(page);
  await expect(amount).toHaveValue('60');
});

test('a supplier becomes part of the factory it supplies, from the list and from the plan', async ({ page }) => {
  const at = { x: -700, y: -1400 };
  await replaceWith(page, {
    plans: [
      { id: 'm', name: 'Motors', goals: [{ id: 'motor', text: '5' }], bring: { stator: [{ from: 's' }] }, site: at },
      { id: 's', name: 'Stators', goals: [{ id: 'stator', text: '30' }], site: { ...at, x: -500 } },
    ],
  });
  const startMerge = async () => {
    await page.getByRole('button', { name: 'More for Stators' }).click();
    await page.getByRole('button', { name: 'Merge into…' }).click();
    await page
      .getByRole('button', { name: /^Motors/ })
      .last()
      .click();
    const dialog = page.getByRole('dialog', { name: 'Stators becomes part of Motors' });
    await expect(dialog).toContainText('Stator20');
    await dialog.getByRole('button', { name: 'Merge', exact: true }).click();
    await expect(dialog).toBeHidden();
  };
  await goTo(page, 'Plans');
  const other = page.getByRole('button', { name: 'More for Stators' });
  await startMerge();
  await expect(other).toBeHidden();
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect(other).toBeVisible();

  await page
    .getByRole('main')
    .getByRole('button', { name: /^Stators/ })
    .click();
  await startMerge();
  await expect(page.getByRole('heading', { name: 'Motors', level: 1 })).toBeVisible();
  await openSetup(page);
  await expect(page.getByRole('textbox', { name: 'Stator a minute' })).toHaveValue('20');
  await page.getByRole('button', { name: 'Undo' }).click();
  await goTo(page, 'Plans');
  await expect(other).toBeVisible();
});
