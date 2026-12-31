import { afterEach, expect, test } from 'vitest';
import { FocusKeeper, trapFocus } from '../../src/planner/FocusKeeper';

afterEach(() => document.body.replaceChildren());

test('Tab goes round inside a dialog, past what is disabled', () => {
  document.body.innerHTML =
    '<div role="dialog"><button id="close"></button><select id="when"></select><input type="file" disabled></div>';
  const dialog = document.querySelector<HTMLElement>('[role=dialog]')!;
  dialog.addEventListener('keydown', trapFocus);
  const tabFrom = (id: string, shiftKey = false) => {
    const from = document.getElementById(id)!;
    from.focus();
    from.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }));
    return document.activeElement?.id;
  };
  expect(tabFrom('when')).toBe('close');
  expect(tabFrom('close', true)).toBe('when');
});

test('Tab stays in a panel that has the focus itself', () => {
  document.body.innerHTML =
    '<div><aside id="panel" tabindex="-1"><button></button><button id="last"></button></aside></div>';
  document.querySelector('div')!.addEventListener('keydown', trapFocus);
  const panel = document.getElementById('panel')!;
  panel.focus();
  panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
  expect(document.activeElement?.id).toBe('last');
});

test('after going from part to part in the details, what opened them takes the focus', async () => {
  document.body.innerHTML = '<button id="opener"></button><aside tabindex="-1"><button id="next"></button></aside>';
  const keeper = new FocusKeeper();
  keeper.attach(document.body);
  document.getElementById('opener')!.focus();
  keeper.enterDetails();
  document.getElementById('next')!.focus();
  keeper.enterDetails();
  keeper.leave();
  await expect.poll(() => document.activeElement?.id).toBe('opener');
});

test('after a dialog, the page takes the focus if the button that opened it is gone', async () => {
  document.body.innerHTML = '<h1 class="page-name" tabindex="-1"></h1><button></button>';
  const keeper = new FocusKeeper();
  keeper.attach(document.body);
  const opener = document.querySelector('button')!;
  opener.focus();
  keeper.enter();
  keeper.leave();
  opener.remove();
  await expect.poll(() => document.activeElement?.className).toBe('page-name');
});

test('a place that someone asks for counts more than the page, whichever comes first', async () => {
  const setUp = () => {
    document.body.innerHTML = '<h1 class="page-name" tabindex="-1"></h1><button class="next"></button>';
    const keeper = new FocusKeeper();
    keeper.attach(document.body);
    return keeper;
  };
  const focused = () => document.activeElement?.className;
  const first = setUp();
  first.leave();
  await new Promise((resolve) => setTimeout(resolve, 30));
  first.rescue('.next');
  await expect.poll(focused).toBe('next');
  const second = setUp();
  second.rescue('.next');
  second.leave();
  await expect.poll(focused).toBe('next');
});
