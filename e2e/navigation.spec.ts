import { expect, test, type Page } from '@playwright/test';
import { keep, replaceWith } from './keep';

const content = (id: string, amount: string) => ({ goals: [{ id, text: amount }] });
const saved = {
  cur: 'rods',
  plans: [
    { id: 'rods', name: 'Rods', ...content('ironrod', '60') },
    { id: 'beams', name: 'Steel works', ...content('steelbeam', '30') },
  ],
};

test.beforeEach(({ page }) => keep(page, saved));
const place = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name });
const tab = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('back and forward go through what was looked at', async ({ page }) => {
  // On a phone a plan starts with its build list.
  await page.goto('/#/w/w/rods/flowchart');
  await tab(page, 'Build list').click();
  await expect(page).toHaveURL(/#\/w\/\w+\/rods\/list$/);
  await place(page, 'Plans').click();
  await page.getByRole('button', { name: /^Steel works/ }).click();
  await expect(page).toHaveURL(/#\/w\/\w+\/beams\/\w+$/);
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(/#\/w\/\w+\/rods\/list$/);
  await expect(tab(page, 'Build list')).toHaveAttribute('aria-pressed', 'true');
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'Plans', level: 1 })).toBeVisible();
});

test('a plan is renamed on the view it is open on, and nothing moves', async ({ page }) => {
  const header = page.locator('.page-header');
  const field = page.getByRole('textbox', { name: 'Plan name' });
  const places = async () => [await header.boundingBox(), await tab(page, 'Map').boundingBox()];
  for (const [i, view] of ['flowchart', 'list', 'map'].entries()) {
    await page.goto(`/#/w/w/rods/${view}`);
    await expect(page).toHaveURL(new RegExp(`/rods/${view}$`));
    const before = await places();
    await header.getByRole('button', { name: /^More for/ }).click();
    await page.getByRole('button', { name: 'Rename', exact: true }).click();
    await expect(field).toBeFocused();
    expect(await places()).toEqual(before);
    await page.keyboard.type(`Rods ${i}`);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: `Rods ${i}`, level: 1 })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/rods/${view}$`));
  }
});

test('a click on the name of an open plan renames it', async ({ page }) => {
  await page.goto('/#/w/w/rods/list');
  await page.getByRole('heading', { name: 'Rods', level: 1 }).click();
  await expect(page.getByRole('textbox', { name: 'Plan name' })).toBeFocused();
  await page.keyboard.type('Long rods');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Long rods', level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/\/rods\/list$/);
});

test('a click on another view while renaming keeps the name and goes there', async ({ page }) => {
  await page.goto('/#/w/w/rods/flowchart');
  await page
    .locator('.page-header')
    .getByRole('button', { name: /^More for/ })
    .click();
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.keyboard.type('Long rods');
  await tab(page, 'Build list').click();
  await expect(page).toHaveURL(/\/rods\/list$/);
  await expect(page.getByRole('heading', { name: 'Long rods', level: 1 })).toBeVisible();
});

test('loading the page again stays on the same view', async ({ page }) => {
  await page.goto('/#/w/w/rods/list');
  await page.reload();
  await expect(tab(page, 'Build list')).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/#/w/w/rods/map');
  await expect(page.getByRole('button', { name: /^Spot 1,/ })).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/#\/w\/\w+\/rods\/map$/);
  await expect(page.getByRole('button', { name: /^Spot 1,/ })).toBeVisible();
});

test('back closes a dialog and stays on the view', async ({ page }) => {
  await page.goto('/#/w/w/rods/list');
  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page).toHaveURL(/#\/w\/\w+\/rods\/list$/);
});

test('an address that is gone says so', async ({ page }) => {
  await page.goto('/#/w/w/gone/list');
  await expect(page.getByRole('heading', { name: 'Not found' })).toBeVisible();
  await place(page, 'Plans').click();
  await expect(page).toHaveURL(/#\/w\/\w+$/);
});

test('the main navigation is always in sight and means the same', async ({ page }) => {
  for (const address of ['plans', 'plans/rods/flowchart', 'plans/rods/list', 'plans/rods/map', 'map', 'settings']) {
    await page.goto(`/#/${address}`);
    await expect(page).toHaveURL(new RegExp(`#/${address}$`));
    for (const name of ['Plans', 'World map', 'Settings'])
      await expect(place(page, name)).toBeInViewport({ ratio: 0.9 });
  }
  await place(page, 'Plans').click();
  await expect(page).toHaveURL(/#\/w\/\w+$/);
});

test('from a plan it is one step up to all of them, also with the keyboard', async ({ page, isMobile }) => {
  await page.goto('/#/w/w/beams/list');
  await expect(page.getByRole('heading', { name: 'Steel works', level: 1 })).toBeVisible();
  const up = page.getByRole('navigation', { name: 'One level up' }).getByRole('link', { name: 'Plans' });
  await (isMobile ? up : place(page, 'Plans')).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/w\/\w+$/);
  await expect(page.getByRole('heading', { name: 'Plans', level: 1 })).toBeVisible();
});

test('the menu of a plan has everything, and another page does not lose the steps to undo', async ({ page }) => {
  await page.goto('/#/w/w/rods/flowchart');
  await page.getByRole('button', { name: 'More for Rods' }).click();
  await page.getByRole('button', { name: 'Copy as quick plan' }).click();
  await expect(page.getByRole('heading', { name: 'Plans', level: 1 })).toBeVisible();
  await page
    .getByRole('button', { name: /^More for/ })
    .last()
    .click();
  // On a phone, the page must not cut off the last menu.
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'New plan' }).click();
  await page.getByRole('textbox', { name: 'Search products' }).fill('motors');
  await page.keyboard.press('Enter');
  const amount = page.getByRole('textbox', { name: /Motor/ }).first();
  await amount.fill('10');
  await page.keyboard.press('Enter');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).click();
  await page.goBack();
  await page.getByRole('button', { name: 'Undo' }).click();
  // On a phone the settings are folded away again.
  const summary = page.getByRole('button', { name: /^5 Motor/ });
  if (page.viewportSize()!.width < 600) await summary.click();
  await expect(amount).toHaveValue('5');
});

test('a factory opened from the world map and deleted leads back to that map', async ({ page }) => {
  const site = { x: 0, y: 0 };
  await page.goto('/');
  await replaceWith(page, {
    cur: 'rods',
    plans: [
      { id: 'rods', name: 'Rods', ...content('ironrod', '60'), site },
      { id: 'beams', name: 'Steel works', ...content('steelbeam', '30'), site: { x: 60000, y: 0 } },
    ],
  });
  await page.goto('/#/w/w/map');
  const pin = page.locator('.pin', { hasText: 'Rods' });
  await pin.click();
  await expect(page).toHaveURL(/\/rods\/map$/);
  await tab(page, 'Build list').click();
  await page
    .locator('.page-header')
    .getByRole('button', { name: /^More for/ })
    .click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'World map', level: 1 })).toBeVisible();
  await expect(pin).toBeHidden();
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(pin).toBeVisible();
  await expect(page).toHaveURL(/#\/w\/\w+\/map$/);
});

test('at the end of a long list, a plan can be deleted, brought back and opened at its top', async ({ page }) => {
  const plans = Array.from({ length: 11 }, (_, i) => ({
    id: `p${i}`,
    name: `Plan ${i}`,
    ...content('motor', '5'),
    site: { x: 0, y: 0 },
  }));
  await page.goto('/');
  await replaceWith(page, { cur: 'p0', plans });
  await page.goto('/#/w/w');
  const last = page.getByRole('button', { name: /^Plan 10/ });
  await page.getByRole('button', { name: 'More for Plan 10' }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(last).toBeHidden();
  await page.getByRole('button', { name: 'Undo' }).click();
  await last.click();
  await expect(page.locator('.page-header')).toBeInViewport();
  expect(await page.locator('.fp').evaluate((app) => app.scrollTop)).toBe(0);
});
