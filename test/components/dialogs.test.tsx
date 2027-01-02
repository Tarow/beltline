import { cleanup, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { App } from '../../src/components/App';
import { Planner } from '../../src/planner/Planner';
import { keepBigPlan } from '../helpers';

let planner: Planner;
let user: ReturnType<typeof userEvent.setup>;
beforeEach(() => {
  keepBigPlan();
  planner = new Planner();
  user = userEvent.setup();
  render(<App planner={planner} />);
});
afterEach(cleanup);

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const motor = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Motor a minute' });

test('a limit is set without changing any amount, and holds for the max output', async () => {
  await user.click(button(/^Limits/));
  await user.type(screen.getByRole('textbox', { name: 'Copper Ore a minute at most' }), '160');
  await user.click(button('Done'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(planner.state.have).toEqual({ copperore: 160 });
  expect(motor().value).toBe('10');
  await user.click(button('Max output'));
  expect(motor().value).toBe('20');
});

test('the best belt marks links that need more than one', async () => {
  await user.click(button(/^Unlocked tiers/));
  const belts = within(screen.getByRole('group', { name: /^Belt/ }));
  await user.click(belts.getByRole('button', { name: /Mk\.1/ }));
  await user.click(button('Close'));
  expect(planner.state.gear.belt).toBe(1);
  await user.click(button(/^Screws,/));
  expect(within(screen.getByRole('complementary')).getAllByText(/\d+ belts/).length).toBeGreaterThan(0);
});

test('the miner picked in a plan is for that plan, and can be undone', async () => {
  await user.click(button(/^Unlocked tiers/));
  expect(screen.queryByRole('group', { name: /^Miners/ })).toBeNull();
  await user.click(button('Close'));
  await user.click(screen.getByText('Miners'));
  const miners = within(screen.getByRole('group', { name: 'Miner' }));
  await user.click(miners.getByRole('button', { name: /Mk\.3/ }));
  expect(miners.getByRole('button', { name: /Mk\.3/ }).getAttribute('aria-pressed')).toBe('true');
  expect(planner.state).toMatchObject({ miner: 3, gear: { miner: 2 } });
  planner.undo();
  await expect.poll(() => screen.getByText('Miners').parentElement!.textContent).toContain('Mk.2');
});

test('the miner picked in the settings is for new plans', async () => {
  planner.openPage('settings');
  await user.click(await screen.findByRole('button', { name: /^Unlocked tiers.*Miner Mk\.2/ }));
  const miners = within(screen.getByRole('group', { name: /^Miners/ }));
  await user.click(miners.getByRole('button', { name: /Mk\.3/ }));
  expect(miners.getByRole('button', { name: /Mk\.3/ }).getAttribute('aria-pressed')).toBe('true');
  expect(planner.state).toMatchObject({ miner: 2, gear: { miner: 3 } });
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
  await expect.poll(() => recipe(/^Fused Quickwire/).textContent).toContain('No help for this plan yet');
  await user.click(recipe(/^Steel Screws/));
  expect(planner.state.owned).toHaveProperty('Steel Screws');
  expect(recipe(/^Steel Screws/).textContent).toBe('Steel ScrewsMakes Screws');
  await expect.poll(() => recipe(/^Fused Quickwire/).textContent).toContain('No help for this plan yet');
});

test('all on and all off go by the search, and can be taken back', async () => {
  const [steel, fused, iron] = ['Steel Screws', 'Fused Quickwire', 'Pure Iron Ingot'];
  planner.setState({ owned: { [steel]: 1, [iron]: 1 } });
  await user.click(button(/^Alternate recipes/));
  await user.type(screen.getByRole('textbox', { name: 'Search alternate recipes' }), `${steel}, ${fused}`);
  const unlocked = () => Object.keys(planner.state.owned).filter((name) => planner.state.owned[name]);

  await user.click(button('All off'));
  expect(unlocked()).toEqual([iron]);
  await user.click(button('All on'));
  expect(unlocked().sort()).toEqual([fused, iron, steel].sort());
  const dialog = within(screen.getByRole('dialog'));
  await user.click(dialog.getByRole('button', { name: 'Undo' }));
  expect(unlocked()).toEqual([iron]);
  expect(dialog.queryByRole('button', { name: 'Undo' })).toBeNull();

  await user.click(button('All off'));
  planner.flush();
  planner.write({ ...planner.store.load(), owned: { ...planner.state.owned, [fused]: 1 } });
  await user.click(dialog.getByRole('button', { name: 'Undo' }));
  expect(unlocked().sort(), 'with what someone else has unlocked since').toEqual([fused, iron].sort());
  planner.undo();
  expect(unlocked().sort(), 'undo goes to the step before').toEqual([fused, iron, steel].sort());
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
  await user.click(screen.getByRole('textbox', { name: 'Plan link or text' }));
  await user.paste(code);
  await user.click(button('Open'));
  expect(await screen.findByText('Shared plan')).toBeTruthy();
});

test('says which version it is', async () => {
  await user.click(screen.getByRole('link', { name: 'Settings' }));
  expect(screen.getByText(/Version \d+\.\d+\.\d+/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Licenses' })).toBeTruthy();
});
