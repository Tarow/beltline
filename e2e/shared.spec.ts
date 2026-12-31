import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import { ironWorks } from './ironWorks';

const PASSWORD = 'only for tests';

const up = (page: Page) => page.getByRole('navigation', { name: 'One level up' }).getByRole('link').click();
/** Starts a plan under this name, and goes back to the list. */
const addPlan = async (page: Page, name: string) => {
  // The first one is picked right in the list.
  const more = page.getByRole('button', { name: 'New plan' });
  const search = page.getByRole('textbox', { name: 'Search products' });
  await expect(more.or(search)).toBeVisible();
  if (await more.isVisible()) await more.click();
  await search.fill('cable');
  await page.keyboard.press('Enter');
  await up(page);
  await page
    .getByRole('button', { name: /^More for/ })
    .last()
    .click();
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect(row(page, name)).toBeVisible();
};
const openOther = async (page: Page, group: string) => {
  await page.getByRole('button', { name: 'Other plans' }).click();
  await page.getByRole('button', { name: group, exact: true }).click();
};
const row = (page: Page, name: string) => page.getByRole('main').getByRole('button', { name: new RegExp(`^${name}`) });

/** Shares one plan, and gives the invite link. */
const share = async (page: Page) => {
  await page.goto('/#/plans');
  await addPlan(page, 'Iron works');
  await page.getByRole('button', { name: 'Plan together' }).click();
  await page.getByRole('textbox', { name: 'Your name' }).fill('Ada');
  await page.getByRole('textbox', { name: 'Name of the group' }).fill('Our server');
  await page.getByLabel('Password of the server').fill(PASSWORD);
  await page.getByRole('button', { name: 'Share it' }).click();
  const link = page.getByRole('textbox', { name: 'Invite link' });
  await expect(link).toHaveValue(/#join=/);
  const invite = await link.inputValue();
  await page.getByRole('button', { name: 'Close' }).click();
  return invite;
};
const join = async (page: Page, invite: string) => {
  await page.goto(invite);
  await page.getByRole('textbox', { name: 'Your name' }).fill('Ben');
  await page.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(page.getByText('You are in Our server now.')).toBeVisible();
};

const friendOf = async (browser: Browser, options: BrowserContextOptions) =>
  (await browser.newContext(options)).newPage();
/** From wherever joining has led to. */
const toPlans = (page: Page) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Plans' }).click();

test('friends work on the same plans', async ({ page, browser, contextOptions }) => {
  const errors: string[] = [];
  const friend = await friendOf(browser, contextOptions);
  [page, friend].forEach((p) => {
    p.on('pageerror', (e) => errors.push(String(e)));
    p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  });
  await join(friend, await share(page));
  expect(friend.url()).not.toContain('join');
  await toPlans(friend);
  await expect(row(friend, 'Iron works')).toBeVisible();
  await addPlan(friend, 'Oil rig');
  await expect(row(page, 'Oil rig')).toBeVisible();

  // Both have the same plan open.
  await row(page, 'Oil rig').click();
  await row(friend, 'Oil rig').click();
  for (const p of [page, friend]) await p.getByRole('button', { name: 'Build list', exact: true }).click();
  await friend.getByRole('checkbox', { name: 'Cable built' }).click();
  await expect(page.getByRole('checkbox', { name: 'Cable built' })).toBeChecked();
  await friend.reload();
  await expect(friend.getByRole('checkbox', { name: 'Cable built' })).toBeChecked();
  expect(errors).toEqual([]);
});

test('a save that one of them uploads is on the map of both', async ({ page, browser, contextOptions }) => {
  const friend = await friendOf(browser, contextOptions);
  await join(friend, await share(page));
  await toPlans(friend);
  for (const p of [page, friend]) {
    await row(p, 'Iron works').click();
    await p.getByRole('button', { name: 'Location', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Show my factories' }).click();
  await page.locator('input[type=file]').setInputFiles(ironWorks());
  await expect(friend.locator('.map .pin', { hasText: 'Iron Plate' })).toBeAttached();
  await expect(friend.getByRole('button', { name: 'Show my factories' })).toBeHidden();
});

test('without a connection the work goes on, and arrives later', async ({ page, browser, contextOptions }) => {
  const context = await browser.newContext(contextOptions);
  const friend = await context.newPage();
  await join(friend, await share(page));
  await toPlans(friend);
  await context.setOffline(true);
  await addPlan(friend, 'Oil rig');
  await addPlan(page, 'Copper works');
  await context.setOffline(false);
  await expect(row(page, 'Oil rig')).toBeVisible({ timeout: 20_000 });
  await expect(row(friend, 'Copper works')).toBeVisible();
});

test('a friend can go back to their own plans, and leave', async ({ page, browser, contextOptions }) => {
  const invite = await share(page);
  const friend = await friendOf(browser, contextOptions);
  await friend.goto('/#/plans');
  await addPlan(friend, 'Secret base');
  await join(friend, invite);
  await toPlans(friend);
  await expect(row(friend, 'Iron works')).toBeVisible();
  await expect(row(friend, 'Secret base')).toBeHidden();
  await openOther(friend, 'My plans');
  await expect(row(friend, 'Secret base')).toBeVisible();
  await openOther(friend, 'Our server');
  await expect(row(friend, 'Iron works')).toBeVisible();
  await friend.getByRole('button', { name: 'More for Our server' }).click();
  await friend.getByRole('button', { name: 'Leave these plans' }).click();
  await friend.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(row(friend, 'Secret base')).toBeVisible();
  await expect(row(page, 'Iron works')).toBeVisible();
});

test('friends see where the others are', async ({ page, browser, contextOptions, isMobile }) => {
  const friend = await friendOf(browser, contextOptions);
  await join(friend, await share(page));
  const company = page.getByRole('button', { name: /^Here with Ben/ });
  await expect(company).toBeVisible();
  await toPlans(friend);
  await row(friend, 'Iron works').click();
  await friend.getByRole('button', { name: 'Location', exact: true }).click();
  await company.click();
  await page.getByRole('button', { name: 'Go to Ben' }).click();
  await expect(page).toHaveURL(/\/location$/);
  if (!isMobile) {
    await friend.mouse.move(900, 450);
    await expect(page.locator('.pointer')).toHaveText('Ben');
    await friend.mouse.move(100, 450);
    await expect(page.locator('.pointer')).toHaveCount(0);
  }
  await friend.close();
  await expect(company).toBeHidden();
});

test('a factory that a friend drags stays where it is dropped', async ({ page, browser, contextOptions, isMobile }) => {
  test.skip(isMobile, 'A mouse is needed to drag.');
  const friend = await friendOf(browser, contextOptions);
  await join(friend, await share(page));
  await toPlans(friend);
  await row(friend, 'Iron works').click();
  await friend.getByRole('button', { name: 'Location', exact: true }).click();
  await friend.getByRole('button', { name: /^Spot 1,/ }).click();
  await friend.getByRole('button', { name: 'Build here' }).click();
  await addPlan(page, 'Other');
  await row(page, 'Other').click();
  await page.getByRole('button', { name: 'Location', exact: true }).click();
  await expect(page.locator('.map .pin', { hasText: 'Iron works' })).toBeAttached();
  await friend.waitForTimeout(600);
  // Every place the factory is seen at, from now on.
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    setInterval(() => {
      const pin = [...document.querySelectorAll<HTMLElement>('.map .pin')].find((p) =>
        p.textContent?.includes('Iron works'),
      );
      const left = pin?.style.left ?? '';
      if (seen.at(-1) !== left) seen.push(left);
    }, 10);
  });
  const at = (await friend.locator('.pin.mine').boundingBox())!;
  await friend.mouse.move(at.x + 10, at.y + 10);
  await friend.mouse.down();
  await friend.mouse.move(at.x + 90, at.y + 60, { steps: 12 });
  await friend.waitForTimeout(700);
  await friend.mouse.up();
  await friend.waitForTimeout(900);
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  expect(seen.length).toBeGreaterThan(1);
  expect(seen.slice(1)).not.toContain(seen[0]);
});

test('the history says who did what', async ({ page, browser, contextOptions }) => {
  const friend = await friendOf(browser, contextOptions);
  await join(friend, await share(page));
  await toPlans(friend);
  await addPlan(friend, 'Steel works');
  await expect(row(page, 'Steel works')).toBeVisible();
  await page.getByRole('button', { name: 'More for Our server' }).click();
  await page.getByRole('button', { name: 'History', exact: true }).click();
  const history = page.getByRole('dialog', { name: 'History' });
  await expect(history.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(history.getByText('There is nothing to go back to yet')).toBeVisible();
  await history.getByRole('button', { name: /Ben .*Steel works/ }).click();
  await expect(history).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Steel works', level: 1 })).toBeVisible();
});

test('shared plans have their own address, which lets nobody else in', async ({ page, browser, contextOptions }) => {
  await share(page);
  await expect(page).toHaveURL(/#\/shared\/[\w-]+$/);
  await row(page, 'Iron works').click();
  await page.getByRole('button', { name: 'Build list', exact: true }).click();
  await expect(page).toHaveURL(/#\/shared\/[\w-]+\/[\w-]+\/list$/);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Build list', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const stranger = await friendOf(browser, contextOptions);
  await stranger.goto(page.url());
  await expect(stranger.getByRole('heading', { name: "This isn't here" })).toBeVisible();
});
