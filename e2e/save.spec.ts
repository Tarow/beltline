import { expect, test, type Page } from '@playwright/test';
import { ironWorks } from './ironWorks';
import { BIG_PLAN, keep } from './keep';

const upload = async (page: Page, file: ReturnType<typeof ironWorks>) =>
  page.locator('input[type=file]').setInputFiles(file);

let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await keep(page, { plans: [BIG_PLAN] });
  await page.goto('/');
  await page.getByRole('button', { name: 'Location', exact: true }).click();
  await page.getByRole('button', { name: 'Show my factories' }).click();
});
test.afterEach(() => expect(errors).toEqual([]));

test('a save shows what stands behind the plan, and a newer one takes its place', async ({ page }) => {
  await upload(page, ironWorks());
  await expect(page.getByText('1 factory from your save is on the map.')).toBeVisible();
  const works = page.locator('.map .pin', { hasText: 'Iron Plate' });
  await works.click();
  await expect(page.getByRole('heading', { name: 'Iron Plate' })).toBeVisible();
  await expect(
    page.getByText('1 machine and 1 miner', { exact: false }).or(page.getByText(/^2 machines/)),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Back to the plan' }).click();
  await expect(page.getByRole('region', { name: 'This factory on the map' })).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Change', exact: true }).click();
  await upload(page, ironWorks(true));
  await expect(page.getByRole('dialog')).toBeHidden();
  await works.click();
  await page.getByText('Machines', { exact: true }).click();
  await expect(page.locator('.standing-part', { hasText: 'Iron Plate' }).last()).toContainText('2');
});

test('the save can be removed again, also from the settings', async ({ page }) => {
  await upload(page, ironWorks());
  await expect(page.locator('.map .pin')).toHaveCount(1);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('button', { name: /^Your save/ }).click();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByText('Your save is no longer on the map.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Your save/ })).toContainText('Not uploaded');
});

test('the factories behind a part stay inside its row', async ({ page }) => {
  await upload(page, ironWorks());
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('button', { name: /^Parts in your save/ }).click();
  await page.locator('.part-total-main', { hasText: 'Iron Plate' }).click();
  await expect(page.locator('.part-share')).toHaveCount(1);
  const right = (selector: string) => page.locator(selector).evaluate((e) => e.getBoundingClientRect().right);
  expect(await right('.part-share')).toBeLessThanOrEqual(await right('.part-total.is-open'));
});

test('whether plans reserve their nodes is remembered', async ({ page }) => {
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).click();
  const reserve = page.getByRole('switch', { name: 'Plans reserve their nodes' });
  await expect(reserve).toBeChecked();
  await reserve.click();
  await expect(reserve).not.toBeChecked();
  await expect(page.getByText('Plans can use the same nodes', { exact: false })).toBeVisible();
  await page.reload();
  await expect(reserve).not.toBeChecked();
});

test('a damaged save says so and changes nothing', async ({ page }) => {
  const save = ironWorks();
  await upload(page, { ...save, buffer: save.buffer.subarray(0, 200) });
  await expect(page.getByRole('alert')).toContainText("couldn't be read");
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('button', { name: 'Show my factories' })).toBeVisible();
});
