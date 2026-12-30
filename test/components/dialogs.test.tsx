import { cleanup, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { App } from '../../src/components/App';
import { Planner } from '../../src/planner/Planner';

let planner: Planner;
let user: ReturnType<typeof userEvent.setup>;
beforeEach(() => {
  planner = new Planner();
  user = userEvent.setup();
  render(<App planner={planner} />);
});
afterEach(cleanup);

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const motor = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Motor a minute' });

test('raw materials at hand set how much can be made', async () => {
  await user.click(button(/^Raw materials you have/));
  await user.type(screen.getByRole('textbox', { name: 'Copper Ore you have a minute' }), '160{Enter}');
  const most = button('Make as much as possible');
  await expect.poll(() => most).toHaveProperty('disabled', false);
  await user.click(most);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(motor().value).toBe('20');
});

test('the best belt marks links that need more than one', async () => {
  await user.click(button(/^What you can build/));
  const belts = within(screen.getByRole('group', { name: /^Belt/ }));
  await user.click(belts.getByRole('button', { name: /Mk\.1/ }));
  await user.click(button('Close'));
  expect(planner.state.gear.belt).toBe(1);
  await user.click(button(/^Screws,/));
  expect(within(screen.getByRole('complementary')).getAllByText(/\d+ belts/).length).toBeGreaterThan(0);
});

test('searching the alternate recipes says what each would save', async () => {
  await user.click(button(/^Alternate recipes/));
  const recipe = (name: RegExp) => screen.getByRole('switch', { name });
  expect(recipe(/^Cast Screws/).textContent).toBe('Cast ScrewsMakes Screws');
  await user.type(
    screen.getByRole('textbox', { name: 'Search alternate recipes' }),
    'Alternate: Steel Screws, fused quickwire',
  );
  expect(screen.getAllByRole('switch')).toHaveLength(2);
  await expect.poll(() => recipe(/^Steel Screws/).textContent).toMatch(/Up to .* fewer machines/);
  await expect.poll(() => recipe(/^Fused Quickwire/).textContent).toContain('No help for your plans yet');
  await user.click(recipe(/^Steel Screws/));
  expect(planner.state.owned).toHaveProperty('Steel Screws');
  expect(recipe(/^Steel Screws/).textContent).toBe('Steel ScrewsMakes Screws');
  await expect.poll(() => recipe(/^Fused Quickwire/).textContent).toContain('No help for your plans yet');
});

test('a recipe can be tried without unlocking it for other plans', async () => {
  await user.click(button(/^Screws,/));
  const details = within(screen.getByRole('complementary'));
  expect(details.queryByRole('button', { name: /^Steel Screws/ })).toBeNull();
  await user.click(details.getByRole('button', { name: /^Not unlocked/ }));
  await user.click(details.getByRole('button', { name: /^Steel Screws/ }));
  expect(planner.state).toMatchObject({ preset: 'custom', owned: {} });

  await user.click(details.getByRole('button', { name: /^Not unlocked/ }));
  expect(details.getByRole('button', { name: /^Steel Screws/ }).getAttribute('aria-pressed')).toBe('true');
  expect(details.queryByRole('button', { name: /^Cast Screws/ })).toBeNull();
  await user.click(details.getByRole('button', { name: 'I have this recipe' }));
  expect(planner.state.owned).toEqual({ 'Steel Screws': 1 });
  expect(details.queryByRole('button', { name: 'I have this recipe' })).toBeNull();
});

test('shares a plan as text that opens again', async () => {
  await user.click(button('Share'));
  const field = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Share this plan' });
  await expect.poll(() => field.value).toContain('plan=');
  const code = field.value;
  await user.click(button('Close'));
  await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Plans' }));
  await user.click(button('Open a link or file'));
  await user.click(screen.getByRole('textbox', { name: 'Plan link' }));
  await user.paste(code);
  await user.click(button('Open'));
  expect(await screen.findByText('Shared plan')).toBeTruthy();
});

test('says which version it is', async () => {
  await user.click(screen.getByRole('link', { name: 'Settings' }));
  expect(screen.getByText(/Version \d+\.\d+\.\d+/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Licenses' })).toBeTruthy();
});
