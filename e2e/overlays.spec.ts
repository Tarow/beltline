import { expect, test, type Locator, type Page } from '@playwright/test';
import { BIG_PLAN, keep } from './keep';

const factories = Array.from({ length: 14 }, (_, i) => ({
  id: `f${i}`,
  name: `Factory ${i}`,
  goals: [{ id: ['motor', 'computer', 'heavymodularframe', 'cable'][i % 4], text: '5' }],
  site: { x: -2000 + 300 * i, y: 200 * (i % 3) },
}));

test.beforeEach(({ page }) => keep(page, { cur: 'big', plans: [BIG_PLAN, ...factories] }));

/** Moves a finger over the screen. Unlike `scrollTo`, this only scrolls what a person could scroll. */
const swipe = async (page: Page, x: number, y: number, dy: number) => {
  const session = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: number) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: at === undefined ? [] : [{ x, y: at }] });
  await touch('touchStart', y);
  const STEPS = 10;
  for (let i = 1; i <= STEPS; i++) await touch('touchMove', y + (dy * i) / STEPS);
  // Without this pause, it would scroll on by itself.
  await page.waitForTimeout(100);
  await touch('touchEnd');
  await page.waitForTimeout(150);
  await session.detach();
};
/** Scrolls down from the lower end of a panel, with a finger or with the wheel. */
const scrollDown = async (page: Page, panel: Locator, by: number, hasTouch: boolean) => {
  const box = (await panel.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = Math.min(box.y + box.height, page.viewportSize()!.height) - 24;
  if (hasTouch) return swipe(page, x, y, -by);
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, by);
  await page.waitForTimeout(100);
};
const pageTop = (page: Page) =>
  page.locator('.fp').evaluate((app) => app.scrollTop + document.scrollingElement!.scrollTop);
const topOf = (panel: Locator) => panel.evaluate((e) => e.scrollTop);

const openPart = async (page: Page, name: string) => {
  await page.goto('/#/w/w/big/list');
  await page.locator('.step-main', { hasText: name }).first().click();
};
const openOverview = async (page: Page) => {
  await page.goto('/#/w/w/map');
  await page.getByRole('button', { name: 'Overview' }).click();
};
const PHONES = [
  { width: 360, height: 560 },
  { width: 740, height: 360 },
];
const OVERLAYS: [string, string, (page: Page) => Promise<void>][] = [
  ['the details of a part', '.details', (page) => openPart(page, 'Iron Plate')],
  [
    'the overview of the map',
    '.side',
    async (page) => {
      await openOverview(page);
      await page.getByRole('button', { name: /^All parts/ }).click();
    },
  ],
  [
    'where the power goes',
    '.dialog',
    async (page) => {
      await page.goto('/#/w/w/big/list');
      await page.locator('.setup-summary').click();
      await page.getByRole('button', { name: /^Power,/ }).click();
    },
  ],
];

for (const size of PHONES)
  for (const [name, selector, open] of OVERLAYS)
    test(`${name} can be closed from anywhere in it, at ${size.width}x${size.height}`, async ({ page, hasTouch }) => {
      await page.setViewportSize(size);
      await open(page);
      const panel = page.locator(selector);
      const close = panel.getByRole('button', { name: 'Close' });
      await expect(close).toBeInViewport({ ratio: 1 });
      const { width, height } = (await close.boundingBox())!;
      expect(Math.round(Math.min(width, height))).toBeGreaterThanOrEqual(44);
      const behind = await pageTop(page);
      for (let i = 0; i < 14; i++) await scrollDown(page, panel, 220, !!hasTouch);
      const { rest, top } = await panel.evaluate((e) => ({
        rest: e.scrollHeight - e.clientHeight - e.scrollTop,
        top: e.scrollTop,
      }));
      expect(top).toBeGreaterThan(0);
      expect(rest, 'the end can be reached').toBeLessThan(2);
      expect(await pageTop(page), 'the page behind stays still').toBe(behind);
      await expect(close).toBeInViewport({ ratio: 1 });
      // Fails if anything covers it.
      await close.click();
      await expect(panel).toBeHidden();
    });

test('a tap beside the details closes them, and so does going back', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'On a wide screen the details are next to the plan');
  await openPart(page, 'Iron Plate');
  const details = page.getByRole('complementary', { name: 'Details' });
  await expect(details).toBeVisible();
  await page.mouse.click(200, 20);
  await expect(details).toBeHidden();
  await expect(page).toHaveURL(/#\/w\/\w+\/big\/list$/);
  await page.locator('.step-main', { hasText: 'Iron Plate' }).first().click();
  await expect(details).toBeVisible();
  await page.goBack();
  await expect(details).toBeHidden();
  await expect(page).toHaveURL(/#\/w\/\w+\/big\/list$/);
});

test('from one part to the next, the details start at the top', async ({ page, hasTouch }) => {
  await page.setViewportSize({ width: 360, height: 560 });
  await openPart(page, 'Iron Plate');
  const details = page.getByRole('complementary', { name: 'Details' });
  await scrollDown(page, details, 300, !!hasTouch);
  expect(await topOf(details)).toBeGreaterThan(0);
  await details.getByRole('button', { name: /^Reinforced Iron Plate/ }).click();
  await expect(details.getByRole('heading', { name: 'Reinforced Iron Plate', level: 2 })).toBeVisible();
  expect(await topOf(details)).toBe(0);
});

test('going back closes the overview of the map, and its list is where it was left', async ({ page, hasTouch }) => {
  await page.setViewportSize({ width: 412, height: 700 });
  await openOverview(page);
  const panel = page.getByRole('region', { name: 'About the map' });
  await page.goBack();
  await expect(panel).toBeHidden();
  await expect(page).toHaveURL(/#\/w\/\w+\/map$/);

  await page.getByRole('button', { name: 'Overview' }).click();
  await page.getByRole('button', { name: /^All parts/ }).click();
  await scrollDown(page, panel, 300, !!hasTouch);
  const top = await topOf(panel);
  expect(top).toBeGreaterThan(0);
  await panel.getByRole('button', { name: /^Copper Sheet/ }).click();
  expect(await topOf(panel)).toBe(0);
  await panel.getByRole('button', { name: 'All parts' }).click();
  await expect.poll(() => topOf(panel)).toBe(top);
});

test('on a phone held sideways, a finger gets past the map and the flowchart', async ({ page, hasTouch }) => {
  test.skip(!hasTouch, 'Needs a finger');
  await page.setViewportSize({ width: 740, height: 360 });
  await page.goto('/#/w/w/f1/map');
  const below = page.locator('.miners summary');
  await expect(below).toBeAttached();
  const { y: end } = (await page.locator('.main-nav').boundingBox())!;
  for (let i = 0; i < 4; i++) await swipe(page, 370, end - 8, -200);
  await expect(below).toBeInViewport({ ratio: 1 });

  await page.goto('/#/w/w/big/flowchart');
  await expect(page.locator('.chart')).toBeVisible();
  await page.locator('.fp').evaluate((app) => (app.scrollTop = app.scrollHeight));
  const { y } = (await page.locator('.chart').boundingBox())!;
  expect(y, 'some of the page is left to drag').toBeGreaterThan(40);
});

test('all ores can be shown from the world and from a plan, also on a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const allOres = page.getByRole('button', { name: 'All ores' });
  await page.goto('/#/w/w/map');
  await allOres.click();
  await expect(allOres).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/#/w/w/f1/map');
  await expect(page.getByRole('button', { name: 'Factory', exact: true })).toBeVisible();
  await expect(allOres).toHaveAttribute('aria-pressed', 'true');
  const bar = (await page.locator('.stage-controls').boundingBox())!;
  expect(bar.x).toBeGreaterThanOrEqual(0);
  expect(bar.x + bar.width).toBeLessThanOrEqual(360);
});

test('the list of plans is where it was left', async ({ page }) => {
  await page.goto('/#/w/w');
  const row = page.getByRole('button', { name: /^Factory 11/ });
  const more = page.getByRole('button', { name: 'More for Factory 11' });
  await row.scrollIntoViewIfNeeded();
  const y = (await more.boundingBox())!.y;
  await row.click();
  await expect(page.getByRole('heading', { name: 'Factory 11', level: 1 })).toBeVisible();
  await page.goBack();
  await expect.poll(async () => (await more.boundingBox())?.y).toBeCloseTo(y, 0);
});

test('the open settings of a plan can be folded from far down', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'On a wide screen they are next to the plan');
  await page.goto('/#/w/w/big/list');
  const summary = page.locator('.setup-summary');
  await summary.click();
  await page.getByRole('button', { name: /^Power,/ }).scrollIntoViewIfNeeded();
  await expect(summary).toBeInViewport({ ratio: 1 });
  await summary.click();
  expect(await page.locator('.fp').evaluate((app) => app.scrollTop)).toBe(0);
});

test('a menu is all in sight on a phone held sideways', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 360 });
  await page.goto('/#/w/w');
  for (const name of ['Factory 0', 'Factory 13']) {
    await page.getByRole('button', { name: `More for ${name}`, exact: true }).click();
    for (const choice of ['Rename', 'Delete'])
      await expect(page.getByRole('button', { name: choice, exact: true })).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
  }
});

test('above an on-screen keyboard, a dialog fits in what is left', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/#/w/w/big/list');
  await page.locator('.setup-summary').click();
  await page.getByRole('button', { name: /^Limits/ }).click();
  const dialog = page.getByRole('dialog');
  // There is no such keyboard here, so this says what a phone would say.
  await page.evaluate(() => {
    Object.defineProperties(window.visualViewport, { height: { value: 330 }, offsetTop: { value: 40 } });
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });
  const inSight = async (part: Locator) => {
    const { y, height } = (await part.boundingBox())!;
    return y >= 40 && y + height <= 370;
  };
  expect(await inSight(dialog)).toBe(true);
  await page.getByRole('textbox', { name: /^Copper Ore/ }).focus();
  for (const button of ['Close', 'Done'])
    expect(await inSight(dialog.getByRole('button', { name: button }))).toBe(true);
});
