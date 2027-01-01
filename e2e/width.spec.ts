import { expect, test } from '@playwright/test';
import { keep } from './keep';

test('the details of a factory on the map fit its panel', async ({ page }) => {
  await keep(page, {
    cur: 'rods',
    plans: [
      {
        id: 'rods',
        name: 'Rods',
        goals: [{ id: 'ironrod', text: '60' }],
        site: { x: 0, y: 0 },
        bring: { ironingot: [] },
      },
    ],
  });
  await page.goto('/#/plans');
  await page.getByRole('button', { name: /^Rods/ }).click();
  await page.getByRole('button', { name: 'Show on map' }).click();
  const panel = page.getByRole('region', { name: 'About the map' });
  await expect(panel.getByText('not decided')).toBeVisible();
  expect(await panel.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
});
