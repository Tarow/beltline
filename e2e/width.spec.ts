import { expect, test } from '@playwright/test';
import { keep } from './keep';

test('the details of a factory on the map fit its panel', async ({ page, isMobile }) => {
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
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  if (isMobile) await page.locator('.setup-summary').click();
  const panel = page.locator(isMobile ? '.setup-drawer' : '.setup');
  await expect(panel.getByText('Not decided')).toBeVisible();
  expect(await panel.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
});
