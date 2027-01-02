import { expect, test, type Page } from '@playwright/test';
import { keep, watchErrors } from './keep';

const MOTORS = { id: 'motors', name: 'Motor works', goals: [{ id: 'motor', text: '10' }], site: { x: -700, y: -1400 } };

const openList = async (page: Page) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Build list', exact: true }).click();
};
const move = async (page: Page, part: string, to: RegExp) => {
  await page.locator('.step-main').filter({ hasText: part }).first().click();
  await page.getByRole('button', { name: 'Move to…' }).click();
  await page
    .getByRole('dialog', { name: new RegExp(`^Move ${part}, 20/min`) })
    .getByRole('button', { name: to })
    .click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('switch', { name: 'Import' })).toBeChecked();
  await page.getByRole('complementary', { name: 'Details' }).getByRole('button', { name: 'Close' }).click();
};

test('two parts of a factory get one of their own', async ({ page }) => {
  const errors = watchErrors(page);
  await keep(page, { cur: 'motors', plans: [MOTORS] });
  await openList(page);
  const steps = page.locator('.step-main');
  const before = await steps.count();
  await move(page, 'Rotor', /^New factory/);
  await move(page, 'Stator', /^Rotor/);
  await expect(steps).toHaveCount(1);
  await page.reload();
  await openList(page);
  await expect(steps).toHaveCount(1);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'World map' }).click();
  await expect(page.getByRole('button', { name: /^Select Rotor and Stator/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Select Motor works/ })).toBeVisible();
  await page.goBack();
  expect(before).toBeGreaterThan(5);
  expect(errors).toEqual([]);
});

test('two moves can be undone and repeated', async ({ page }) => {
  await keep(page, { cur: 'motors', plans: [MOTORS] });
  await openList(page);
  const steps = page.locator('.step-main');
  const before = await steps.count();
  await move(page, 'Rotor', /^New factory/);
  await expect(steps).not.toHaveCount(before);
  const between = await steps.count();
  await move(page, 'Stator', /^Rotor/);
  await expect(steps).toHaveCount(1);
  const [undo, redo] = ['Undo', 'Redo'].map((name) => page.getByRole('button', { name }));
  await undo.click();
  await expect(steps).toHaveCount(between);
  await undo.click();
  await expect(steps).toHaveCount(before);
  await redo.click();
  await redo.click();
  await expect(steps).toHaveCount(1);
  await undo.click();
  await undo.click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'World map' }).click();
  await expect(page.getByRole('button', { name: /^Select Motor works/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Select Rotor/ })).toHaveCount(0);
});
