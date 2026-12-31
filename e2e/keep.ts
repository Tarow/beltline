import type { Page } from '@playwright/test';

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
