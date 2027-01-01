import { expect, test, type Page } from '@playwright/test';
import { keep } from './keep';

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
  await page.goto('/#/plans/rods/flowchart');
  await tab(page, 'Build list').click();
  await expect(page).toHaveURL(/#\/plans\/rods\/list$/);
  await place(page, 'Plans').click();
  await page.getByRole('button', { name: /^Steel works/ }).click();
  await expect(page).toHaveURL(/#\/plans\/beams\/\w+$/);
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(/#\/plans\/rods\/list$/);
  await expect(tab(page, 'Build list')).toHaveAttribute('aria-pressed', 'true');
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'Plans', level: 1 })).toBeVisible();
});

test('loading the page again stays on the same view', async ({ page }) => {
  await page.goto('/#/plans/rods/list');
  await page.reload();
  await expect(tab(page, 'Build list')).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/#/plans/rods/map');
  await expect(page.getByRole('button', { name: /^Spot 1,/ })).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/#\/plans\/rods\/map$/);
  await expect(page.getByRole('button', { name: /^Spot 1,/ })).toBeVisible();
});

test('back closes a dialog and stays on the view', async ({ page }) => {
  await page.goto('/#/plans/rods/list');
  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page).toHaveURL(/#\/plans\/rods\/list$/);
});

test('an address that is gone says so', async ({ page }) => {
  await page.goto('/#/plans/gone/list');
  await expect(page.getByRole('heading', { name: 'Not found' })).toBeVisible();
  await place(page, 'Plans').click();
  await expect(page).toHaveURL(/#\/plans$/);
});

test('the main navigation is always in sight and means the same', async ({ page }) => {
  for (const address of ['plans', 'plans/rods/flowchart', 'plans/rods/list', 'plans/rods/map', 'map', 'settings']) {
    await page.goto(`/#/${address}`);
    await expect(page).toHaveURL(new RegExp(`#/${address}$`));
    for (const name of ['Plans', 'World', 'Settings']) await expect(place(page, name)).toBeInViewport({ ratio: 0.9 });
  }
  await place(page, 'Plans').click();
  await expect(page).toHaveURL(/#\/plans$/);
});

test('from a plan it is one step up to all of them, also with the keyboard', async ({ page, isMobile }) => {
  await page.goto('/#/plans/beams/list');
  await expect(page.getByRole('heading', { name: 'Steel works', level: 1 })).toBeVisible();
  const up = page.getByRole('navigation', { name: 'One level up' }).getByRole('link', { name: 'Plans' });
  await (isMobile ? up : place(page, 'Plans')).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/plans$/);
  await expect(page.getByRole('heading', { name: 'Plans', level: 1 })).toBeVisible();
});

test('the menu of a plan has everything, and another page does not lose the steps to undo', async ({ page }) => {
  await page.goto('/#/plans/rods/flowchart');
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

test('at the end of a long list, a plan can be deleted, brought back and opened at its top', async ({ page }) => {
  const plans = Array.from({ length: 11 }, (_, i) => ({
    id: `p${i}`,
    name: `Plan ${i}`,
    ...content('motor', '5'),
    site: { x: 0, y: 0 },
  }));
  await page.addInitScript((text) => localStorage.setItem('beltline', text), JSON.stringify({ cur: 'p0', plans }));
  await page.goto('/#/plans');
  const last = page.getByRole('button', { name: /^Plan 10/ });
  await page.getByRole('button', { name: 'More for Plan 10' }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(last).toBeHidden();
  await page.getByRole('button', { name: 'Undo' }).click();
  await last.click();
  await expect(page.locator('.page-header')).toBeInViewport();
  expect(await page.locator('.fp').evaluate((app) => app.scrollTop)).toBe(0);
});
