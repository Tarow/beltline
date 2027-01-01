import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { keep, watchErrors } from './keep';

const rods = { id: 'rods', name: 'Rods', goals: [{ id: 'ironrod', text: '30' }] };
const title = (page: Page, name: string) => page.getByRole('heading', { name, level: 1 });
const row = (page: Page, name: string) => page.getByRole('main').getByRole('button', { name: new RegExp(`^${name}`) });
/** The corner that says which world is open. */
const corner = (page: Page, world: string) => page.getByRole('button', { name: `World: ${world}`, exact: true });
const toPage = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).click();
const pick = async (page: Page, world: string, name: string) => {
  await toPage(page, 'Settings');
  await page.getByRole('button', { name: `More for ${world}`, exact: true }).click();
  await page.getByRole('button', { name, exact: true }).click();
};
const switchTo = async (page: Page, world: string) => {
  await toPage(page, 'Settings');
  await row(page, world).click();
  await expect(corner(page, world)).toBeVisible();
};
const create = async (page: Page, name: string) => {
  await toPage(page, 'Settings');
  await page.getByRole('button', { name: 'New world' }).click();
  await page.getByRole('textbox', { name: 'World name' }).fill(name);
  await page.keyboard.press('Enter');
  await expect(corner(page, name)).toBeVisible();
};

let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = watchErrors(page);
  await keep(page, { plans: [rods] });
  await page.goto('/#/w/w');
});
test.afterEach(() => expect(errors).toEqual([]));

test('a second world is started, switched, renamed and deleted', async ({ page }) => {
  await expect(title(page, 'Plans')).toBeVisible();
  await create(page, 'Solo');
  await expect(title(page, 'Settings')).toBeVisible();
  await toPage(page, 'Plans');
  await expect(row(page, 'Rods')).toBeHidden();
  await toPage(page, 'World map');
  await corner(page, 'Solo').click();
  await page.getByRole('button', { name: 'My world', exact: true }).click();
  await expect(corner(page, 'My world')).toBeVisible();
  await expect(page).toHaveURL(/#\/w\/w\/map$/);
  await toPage(page, 'Plans');
  await expect(row(page, 'Rods')).toBeVisible();
  await pick(page, 'Solo', 'Rename');
  await page.getByRole('textbox', { name: 'World name' }).fill('Alone');
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(row(page, 'Alone')).toBeVisible();
  await pick(page, 'Alone', 'Delete');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete world' }).click();
  await expect(row(page, 'Alone')).toBeHidden();
  await toPage(page, 'Plans');
  await expect(corner(page, 'My world'), 'nothing to tell apart').toBeHidden();
  await expect(row(page, 'Rods')).toBeVisible();
});

test('the menu with the worlds stays on a small screen', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'only small screens are short of room');
  await page.setViewportSize({ width: 360, height: 640 });
  await create(page, 'A world with quite a long name');
  for (const name of ['Plans', 'World map', 'Settings']) {
    await toPage(page, name);
    const button = corner(page, 'A world with quite a long name');
    await button.click();
    const menu = page.getByRole('group', { name: /^World: / });
    await expect(menu).toBeInViewport({ ratio: 1 });
    await expect(title(page, name)).toBeInViewport({ ratio: 1 });
    const [heading, corners] = [await title(page, name).boundingBox(), await button.boundingBox()];
    expect(corners!.y, 'in one line').toBeLessThan(heading!.y + heading!.height);
    await page.keyboard.press('Escape');
  }
});

test('the world that was open last is there again, with its plan', async ({ page, context }) => {
  await create(page, 'Solo');
  for (const [world, shown] of [
    ['My world', 'Rods'],
    ['Solo', 'Plans'],
  ]) {
    await switchTo(page, world);
    const tab = await context.newPage();
    await tab.goto('/');
    await expect(title(tab, shown)).toBeVisible();
    await tab.close();
  }
});

test('two tabs show different worlds, and the address says which', async ({ page, context }) => {
  await create(page, 'Solo');
  await toPage(page, 'Plans');
  const tab = await context.newPage();
  await tab.goto('/#/w/w');
  await expect(row(tab, 'Rods')).toBeVisible();
  await page.reload();
  await expect(corner(page, 'Solo')).toBeVisible();
  await expect(row(page, 'Rods')).toBeHidden();
  await page.goBack();
  await expect(title(page, 'Settings')).toBeVisible();
  await page.goBack();
  await expect(corner(page, 'My world')).toBeVisible();
});

test('a backup brings all worlds to another browser', async ({ page, browser, contextOptions }) => {
  await create(page, 'Solo');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save a backup' }).click();
  const file = await (await download).path();
  const other = await (await browser.newContext(contextOptions)).newPage();
  await other.goto('/#/settings');
  await other.getByRole('button', { name: 'Open a backup' }).click();
  await other.locator('input[type=file][accept^=".json"]').setInputFiles({
    name: 'plans.json',
    mimeType: 'application/json',
    buffer: await readFile(file),
  });
  await expect(other.getByText('Added My world and Solo.')).toBeVisible();
  await expect(row(other, 'Rods')).toBeVisible();
});
