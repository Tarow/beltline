import type { Page } from '@playwright/test';

/** What goes wrong on the page from now on, also what only the console says. */
export const watchErrors = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
};

/** A world with these plans, the way the browser stores it. */
const worldWith = ({ cur = null, plans }: { cur?: string | null; plans: object[] }) => ({
  'beltline-worlds': JSON.stringify({ last: 'w', worlds: [{ id: 'w', name: 'My world', plan: cur, shared: null }] }),
  'beltline-world-w': JSON.stringify({ plans }),
});

/** Leaves these plans in the browser, unless it already has some. */
export const keep = (page: Page, data: { cur?: string; plans: object[] }) =>
  page.addInitScript((entries) => {
    if (!localStorage.getItem('beltline-worlds')) Object.assign(localStorage, entries);
  }, worldWith(data));
/** Puts them in the place of what is there, and loads the page again. */
export const replaceWith = async (page: Page, data: { cur?: string; plans: object[] }) => {
  await page.evaluate((entries) => Object.assign(localStorage, entries), worldWith(data));
  await page.goto('/');
};

export const BIG_PLAN = {
  id: 'big',
  name: '',
  goals: [
    { id: 'heavymodularframe', text: '4' },
    { id: 'motor', text: '10' },
  ],
};
