import { expect, test, type Page } from '@playwright/test';
import { ironWorks } from './ironWorks';
import { BIG_PLAN, keep, watchErrors } from './keep';

const upload = async (page: Page, file: ReturnType<typeof ironWorks>) =>
  page.locator('input[type=file][accept=".sav"]').setInputFiles(file);

let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = watchErrors(page);
  await keep(page, { plans: [BIG_PLAN] });
  await page.goto('/#/settings');
  await page.getByRole('button', { name: /^Import from a save/ }).click();
});
test.afterEach(() => expect(errors).toEqual([]));

test('a factory from a save ends up on the map, and undo takes it back', async ({ page }) => {
  await upload(page, ironWorks());
  await expect(page.getByText('Recipes, miner, belt and pipe imported.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add factories' })).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Iron Plate' }).click();
  // On a phone, the details are closed at first.
  const row = page.getByRole('button', { name: /^Show Iron Plate, / });
  if ((await row.getAttribute('aria-pressed')) === 'false') await row.click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Plate works');
  await page.getByRole('button', { name: 'Add 1 factory' }).click();
  await expect(page).toHaveURL(/#\/w\/\w+\/map$/);
  await expect(page.getByRole('button', { name: /Plate works,/ })).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: /Plate works,/ })).toBeHidden();
});

test('a damaged save says so and changes nothing', async ({ page }) => {
  const save = ironWorks();
  await upload(page, { ...save, buffer: save.buffer.subarray(0, 200) });
  await expect(page.getByRole('alert')).toContainText("Couldn't read this save");
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('button', { name: /^Import from a save/ })).toBeVisible();
});

test('a factory can be looked at on the map before it is added', async ({ page }) => {
  await upload(page, ironWorks());
  const row = page.getByRole('button', { name: /^Show Iron Plate, .*3 machines/ });
  if ((await row.getAttribute('aria-pressed')) === 'false')
    await page.getByRole('button', { name: 'Show Iron Plate on the map' }).click();
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('1 Smelter')).toBeVisible();
  await page.getByRole('textbox', { name: 'Name' }).fill('Plate works');
  await expect(page.locator('.found-map').getByText('Plate works')).toBeVisible();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByRole('button', { name: 'Factory', exact: true }).click();
  await expect(page.locator('.found-map').getByText('Plate works')).toBeInViewport();
});
