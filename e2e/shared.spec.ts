import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';

const PASSWORD = 'only for tests';

const toPlans = (page: Page) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Plans' }).click();
const toSettings = (page: Page) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).click();
/** Starts a plan under this name, and goes back to the list. */
const addPlan = async (page: Page, name: string) => {
  // The first one is picked right in the list.
  const more = page.getByRole('button', { name: 'New plan' });
  const search = page.getByRole('textbox', { name: 'Search products' });
  await expect(more.or(search)).toBeVisible();
  if (await more.isVisible()) await more.click();
  await search.fill('cable');
  await page.keyboard.press('Enter');
  await toPlans(page);
  // The newest one is at the top.
  const [newest] = await page.getByRole('region', { name: 'Quick plans' }).getByRole('listitem').all();
  await newest.getByRole('button', { name: /^More for/ }).click();
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect(row(page, name)).toBeVisible();
};
const openOther = async (page: Page, world: string) => {
  await page.getByRole('button', { name: /^World: / }).click();
  await page
    .getByRole('group', { name: /^World: / })
    .getByRole('button', { name: new RegExp(`^${world}`) })
    .click();
  await expect(page.getByRole('button', { name: `World: ${world}` })).toBeVisible();
};
const row = (page: Page, name: string) => page.getByRole('main').getByRole('button', { name: new RegExp(`^${name}`) });

/** Shares one plan, and gives the invite link. */
const share = async (page: Page, isFirst = true) => {
  if (isFirst) await page.goto('/');
  await addPlan(page, 'Iron works');
  await page.getByRole('button', { name: 'Share world' }).click();
  await page.getByRole('textbox', { name: 'World name' }).fill('Our server');
  await page.getByLabel('Server password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const link = page.getByRole('textbox', { name: 'Invite link' });
  await expect(link).toHaveValue(/#join=/);
  const invite = await link.inputValue();
  await page.getByRole('button', { name: 'Close' }).click();
  return invite;
};
const join = async (page: Page, invite: string) => {
  await page.goto(invite);
  await expect(page.getByText('Joined Our server.')).toBeVisible();
};

const friendOf = async (browser: Browser, options: BrowserContextOptions) =>
  (await browser.newContext(options)).newPage();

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

test('a new plan for an import arrives for everyone, and so does the undo', async ({
  page,
  browser,
  contextOptions,
}) => {
  const friend = await friendOf(browser, contextOptions);
  await join(friend, await share(page));
  await toPlans(friend);
  await expect(row(friend, 'Iron works')).toBeVisible();
  await row(page, 'Iron works').click();
  await page.getByRole('button', { name: 'Build list', exact: true }).click();
  await page.locator('.step-main').filter({ hasText: 'Wire' }).first().click();
  await page.getByRole('switch', { name: 'Import' }).click();
  await page.getByRole('button', { name: 'New plan for 60/min' }).click();
  await expect(row(friend, 'Wire')).toBeVisible();
  const details = page.getByRole('complementary', { name: 'Details' });
  // Right after a plan was added, clicks don't count for a moment.
  await expect(async () => {
    await details.getByRole('button', { name: 'Close' }).click();
    await expect(details).toBeHidden({ timeout: 300 });
  }).toPass();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(row(friend, 'Wire')).toBeHidden();
  await expect(row(friend, 'Iron works')).toBeVisible();
});

test('a merge arrives for everyone, and so does the undo', async ({ page, browser, contextOptions }) => {
  const friend = await friendOf(browser, contextOptions);
  await join(friend, await share(page));
  await addPlan(page, 'Oil rig');
  await toPlans(friend);
  await expect(row(friend, 'Oil rig')).toBeVisible();
  await page.getByRole('button', { name: 'More for Oil rig' }).click();
  await page.getByRole('button', { name: 'Merge into…' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /^Iron works/ }).click();
  await dialog.getByRole('button', { name: 'Merge', exact: true }).click();
  await expect(row(friend, 'Oil rig')).toBeHidden();
  await expect(row(friend, 'Iron works')).toContainText('60 Cable');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(row(friend, 'Oil rig')).toBeVisible();
  await expect(row(friend, 'Iron works')).toContainText('30 Cable');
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
  await friend.goto('/');
  await addPlan(friend, 'Secret base');
  await join(friend, invite);
  await toPlans(friend);
  await expect(row(friend, 'Iron works')).toBeVisible();
  await expect(row(friend, 'Secret base')).toBeHidden();
  await openOther(friend, 'My world');
  await expect(row(friend, 'Secret base')).toBeVisible();
  await openOther(friend, 'Our server');
  await expect(row(friend, 'Iron works')).toBeVisible();
  await friend.goto('about:blank');
  await friend.goto('/');
  await expect(friend.getByRole('heading', { name: 'Iron works', level: 1 }), 'the one from last time').toBeVisible();
  await toSettings(friend);
  await friend.getByRole('button', { name: 'More for Our server' }).click();
  await friend.getByRole('button', { name: 'Leave', exact: true }).click();
  await friend.getByRole('button', { name: 'Leave', exact: true }).click();
  await toPlans(friend);
  await expect(row(friend, 'Secret base')).toBeVisible();
  await expect(row(page, 'Iron works')).toBeVisible();
});

test('friends see where the others are', async ({ page, browser, contextOptions, isMobile }) => {
  const friend = await friendOf(browser, contextOptions);
  await join(friend, await share(page));
  const company = page.getByRole('button', { name: /^Also open on another device/ });
  await expect(company).toBeVisible();
  await toPlans(friend);
  await row(friend, 'Iron works').click();
  await friend.getByRole('button', { name: 'Map', exact: true }).click();
  await company.click();
  await page.getByRole('button', { name: 'Go there: In Iron works' }).click();
  await expect(page).toHaveURL(/#\/w\/[\w-]+\/\w+\/map$/);
  if (!isMobile) {
    await friend.mouse.move(900, 450);
    await expect(page.locator('.pointer svg')).toBeVisible();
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
  await friend.getByRole('button', { name: 'Map', exact: true }).click();
  await friend.getByRole('button', { name: /^Spot 1,/ }).click();
  await friend.getByRole('button', { name: 'Place here' }).click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'World map' }).click();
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
  const at = (await friend.locator('.pin.mine .grip').boundingBox())!;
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
  await page.getByRole('button', { name: 'More for Plans' }).click();
  await page.getByRole('button', { name: 'History', exact: true }).click();
  const history = page.getByRole('dialog', { name: 'History' });
  await expect(history.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(history.getByText('Nothing to go back to yet')).toBeVisible();
  await history.getByRole('button', { name: /Steel works/ }).click();
  await expect(history).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Steel works', level: 1 })).toBeVisible();
});

test('shared plans have their own address, which lets nobody else in', async ({ page, browser, contextOptions }) => {
  const invite = await share(page);
  await expect(page).toHaveURL(/#\/w\/[\w-]+$/);
  await row(page, 'Iron works').click();
  await page.getByRole('button', { name: 'Build list', exact: true }).click();
  await expect(page).toHaveURL(/#\/w\/[\w-]+\/[\w-]+\/list$/);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Build list', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const friend = await friendOf(browser, contextOptions);
  await join(friend, invite);
  await friend.goto(page.url());
  await expect(friend.getByRole('heading', { name: 'Iron works', level: 1 })).toBeVisible();
  const stranger = await friendOf(browser, contextOptions);
  await stranger.goto(page.url());
  await expect(stranger.getByRole('heading', { name: 'Not found' })).toBeVisible();
});

test('only the world that is open is shared, and another tab goes along', async ({ page, browser, contextOptions }) => {
  await page.goto('/');
  await addPlan(page, 'Secret base');
  await toSettings(page);
  await page.getByRole('button', { name: 'New world' }).click();
  await page.getByRole('textbox', { name: 'World name' }).fill('With Ben');
  await page.getByRole('button', { name: 'Create' }).click();
  await toPlans(page);
  await addPlan(page, 'Copper works');
  const tab = await page.context().newPage();
  await tab.goto(page.url());
  await expect(row(tab, 'Copper works')).toBeVisible();

  const invite = await share(page, false);
  await expect(tab.getByRole('button', { name: 'World: Our server' })).toBeVisible();
  await addPlan(tab, 'Oil rig');
  const friend = await friendOf(browser, contextOptions);
  await join(friend, invite);
  await toPlans(friend);
  for (const name of ['Iron works', 'Copper works', 'Oil rig']) await expect(row(friend, name)).toBeVisible();
  await expect(row(friend, 'Secret base')).toBeHidden();
  await toSettings(friend);
  await expect(row(friend, 'Our server')).toBeVisible();
  await expect(friend.getByRole('button', { name: 'My world' }), 'no empty one is left over').toBeHidden();
  await openOther(page, 'My world');
  await expect(row(page, 'Secret base')).toBeVisible();
});
