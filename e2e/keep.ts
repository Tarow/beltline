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

/** Leaves these plans in the browser, unless it already has some. */
export const keep = (page: Page, data: { cur?: string; plans: object[] }) =>
  page.addInitScript((text) => {
    if (!localStorage.getItem('beltline')) localStorage.setItem('beltline', text);
  }, JSON.stringify(data));

export const BIG_PLAN = {
  id: 'big',
  name: '',
  goals: [
    { id: 'heavymodularframe', text: '4' },
    { id: 'motor', text: '10' },
  ],
};
