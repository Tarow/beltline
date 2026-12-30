import { cleanup, render, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { App } from '../../src/components/App';
import { emptyPlan } from '../../src/plan/content';
import { encodePlan } from '../../src/plan/shareCode';
import { Planner } from '../../src/planner/Planner';
import { STORAGE_KEY } from '../../src/store/Store';
import { buildView } from '../../src/view';

const plan = (id: string, name: string) => ({ id, name, ...emptyPlan([{ id: 'ironrod', text: '60' }]) });
const saved = {
  v: 3,
  cur: 'rods',
  plans: [plan('rods', 'Rods'), plan('more', 'More rods')],
  game: null,
};

let planner: Planner;
let user: ReturnType<typeof userEvent.setup>;
const start = (address = '/') => {
  history.replaceState(null, '', address);
  planner = new Planner();
  render(<App planner={planner} />);
};
const inNav = (name: string) => within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name });
const at = (address: string) => waitFor(() => expect(location.hash).toBe(address));
const back = () => history.back();

beforeEach(() => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  user = userEvent.setup();
});
afterEach(cleanup);

test('the bare address opens what was open last, and gets the address of that', async () => {
  start();
  await at('#/plans/rods/flowchart');
  expect(document.title).toBe('Rods - Beltline');
});

test('every view has an address, and back and forward go through them', async () => {
  start();
  await at('#/plans/rods/flowchart');
  await user.click(screen.getByRole('button', { name: 'Build list' }));
  await at('#/plans/rods/list');
  await user.click(inNav('Plans'));
  await at('#/plans');
  await user.click(screen.getByRole('button', { name: /^More rods/ }));
  await at('#/plans/more/flowchart');
  back();
  await at('#/plans');
  await waitFor(() => expect(planner.state.page).toBe('plans'));
  back();
  await at('#/plans/rods/list');
  await waitFor(() => expect(planner.state).toMatchObject({ page: null, planId: 'rods', tab: 'list' }));
  history.forward();
  await at('#/plans');
  await waitFor(() => expect(planner.state.page).toBe('plans'));
});

test.each([
  ['#/settings', { page: 'settings' }],
  ['#/plans/more/location', { page: null, planId: 'more', tab: 'map' }],
  ['#/plans/more/list', { page: null, planId: 'more', tab: 'list' }],
  ['#/plans/more/flowchart?part=ironingot', { planId: 'more', open: 'ironingot' }],
])('%s opens that view', async (address, state) => {
  start(address);
  await waitFor(() => expect(planner.state).toMatchObject(state));
  await at(address);
});

test('back closes the details of a part, and then a dialog, before it leaves the view', async () => {
  start('#/plans/rods/flowchart');
  await user.click(screen.getByRole('button', { name: /^Iron Ingot, / }));
  await at('#/plans/rods/flowchart?part=ironingot');
  planner.openDialog('gear');
  await waitFor(() => expect((history.state as { entry: object }).entry).toMatchObject({ depth: 2 }));
  back();
  await waitFor(() => expect(planner.state.dialog).toBeNull());
  expect(planner.state.open).toBe('ironingot');
  back();
  await waitFor(() => expect(planner.state.open).toBeNull());
  await at('#/plans/rods/flowchart');
});

test('a dialog that was closed leaves no step behind', async () => {
  start();
  await at('#/plans/rods/flowchart');
  planner.openPlan('more');
  await at('#/plans/more/flowchart');
  planner.openDialog('gear');
  await waitFor(() => expect((history.state as { entry: object }).entry).toMatchObject({ depth: 1 }));
  planner.close();
  await waitFor(() => expect((history.state as { entry: object }).entry).toMatchObject({ depth: 0 }));
  back();
  await at('#/plans/rods/flowchart');
});

test('an address that is gone says so and leads on', async () => {
  start('#/plans/gone/list');
  expect(await screen.findByRole('heading', { name: "This isn't here" })).toBeTruthy();
  await user.click(inNav('Plans'));
  await at('#/plans');
  expect(screen.queryByRole('heading', { name: "This isn't here" })).toBeNull();
});

test('a group that this browser does not know is not here', async () => {
  start('#/shared/nobody/rods/list');
  expect(await screen.findByRole('heading', { name: "This isn't here" })).toBeTruthy();
  expect(location.hash).toBe('#/shared/nobody/rods/list');
});

test('the example can be loaded again before anything is saved', async () => {
  localStorage.clear();
  start('#/plans/another/list');
  await waitFor(() => expect(planner.state.tab).toBe('list'));
  expect(planner.state.page).toBeNull();
});

test('an address with a part that nobody makes opens the plan without it', async () => {
  localStorage.clear();
  start('#/plans/another/flowchart?part=constructor');
  await waitFor(() => expect(screen.getByRole('button', { name: /^Heavy Modular Frame, / })).toBeTruthy());
  expect(planner.state.open).toBeNull();
  // Someone in a group can say that they look at anything.
  planner.setState({ open: 'constructor' });
  expect(buildView(planner).details).toBeNull();
});

test('a plan link keeps its address until the plan is kept, and going back opens it again', async () => {
  const goals = [{ id: 'ironrod', text: '60' }];
  const link = `#plan=${await encodePlan({ name: 'From a friend', goals })}`;
  start(link);
  await waitFor(() => expect(planner.state.shared).toBe(true));
  expect(location.hash).toBe(link);
  await user.click(inNav('Plans'));
  await at('#/plans');
  back();
  await waitFor(() => expect(planner.state.shared).toBe(true));
  await user.click(screen.getByRole('button', { name: 'Keep a copy' }));
  await at(`#/plans/${planner.state.planId}/flowchart`);
});

describe('the main navigation', () => {
  test('is the same everywhere and says which place is open', async () => {
    start('#/plans/rods/list');
    const names = () => within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('link');
    expect(names().map((n) => n.textContent)).toEqual(['Plans', 'Settings']);
    expect(inNav('Plans').getAttribute('aria-current')).toBe('page');
    await user.click(inNav('Settings'));
    await at('#/settings');
    expect(names().map((n) => n.textContent)).toEqual(['Plans', 'Settings']);
    expect(inNav('Plans').getAttribute('aria-current')).toBeNull();
    expect(inNav('Settings').getAttribute('aria-current')).toBe('page');
    back();
    await at('#/plans/rods/list');
  });

  test('a plan is one level below the others', async () => {
    start('#/plans');
    await user.click(screen.getByRole('button', { name: /^More rods/ }));
    await at('#/plans/more/flowchart');
    expect(await screen.findByRole('heading', { name: 'More rods', level: 1 })).toBeTruthy();
    const up = within(screen.getByRole('navigation', { name: 'One level up' }));
    await user.click(up.getByRole('link', { name: 'Plans' }));
    await at('#/plans');
  });

  test('a menu folds with Escape and gives the focus back', async () => {
    start('#/plans');
    const more = screen.getByRole('button', { name: 'More for Rods' });
    await user.click(more);
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
    expect(document.activeElement).toBe(more);
  });
});
