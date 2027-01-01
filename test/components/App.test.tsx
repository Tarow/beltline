import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../../src/components/App';
import { CrashScreen } from '../../src/components/CrashScreen';
import { Planner } from '../../src/planner/Planner';
import { worldKey } from '../../src/store/WorldIndex';
import { keepBigPlan } from '../helpers';

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const inNav = (name: string) => within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name });
const dialog = (name: string) => within(screen.getByRole('dialog', { name }));

describe('the app', () => {
  let planner: Planner;
  let user: ReturnType<typeof userEvent.setup>;
  beforeEach(() => {
    keepBigPlan();
    planner = new Planner();
    user = userEvent.setup();
    render(<App planner={planner} />);
  });
  afterEach(cleanup);

  test('starts with the plan that was open last and its three views', async () => {
    expect(button('Flowchart')).toHaveProperty('ariaPressed', 'true');
    expect(button(/^Heavy Modular Frame, 4 a minute/)).toBeTruthy();
    await user.click(button('Build list'));
    expect(screen.getByRole('region', { name: 'Build list' })).toBeTruthy();
    await user.click(button('Map'));
    expect(planner.isOnMap).toBe(true);
    expect(screen.getByRole('textbox', { name: 'Motor a minute' })).toBeTruthy();
  });

  test('changes an amount by typing and with the buttons, and undoes it', async () => {
    const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Motor a minute' });
    await user.clear(field());
    await user.type(field(), '25{Enter}');
    expect(field().value).toBe('25');
    await user.click(screen.getAllByRole('button', { name: 'Make more' })[1]);
    expect(field().value).toBe('26');
    await user.click(button('Undo'));
    await user.click(button('Undo'));
    expect(field().value).toBe('10');
    expect(button('Undo')).toHaveProperty('disabled', true);
    await user.click(button('Redo'));
    expect(field().value).toBe('25');
  });

  test('adds a product with the keyboard alone', async () => {
    await user.click(button('Add product'));
    const search = screen.getByRole('textbox', { name: 'Search products' });
    expect(document.activeElement).toBe(search);
    await user.keyboard('computer{Enter}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Computer a minute' })).toBeTruthy();
  });

  test('the focus goes on from what was picked, opened or removed with the keyboard', async () => {
    const press = async (name: string | RegExp) => {
      button(name).focus();
      await user.keyboard('{Enter}');
    };
    const focused = () => document.activeElement!;
    await press('Add product');
    await user.keyboard('computer{Enter}');
    await expect.poll(() => focused().textContent).toBe('Add product');
    await press(/^Change product, now Computer/);
    await user.keyboard('wire{Enter}');
    await expect.poll(() => focused().getAttribute('aria-label') ?? focused().textContent).toMatch(/Wire/);
    await press('Remove Wire');
    await expect.poll(() => focused().textContent).toBe('Add product');
    await press(/^Power,/);
    within(screen.getByRole('dialog'))
      .getAllByRole('button', { name: /\d (Constructor|Smelter)/ })[0]
      .focus();
    await user.keyboard('{Enter}');
    await expect.poll(() => focused().tagName).toBe('ASIDE');
  });

  test('the focus stays on the page when the button that was pressed can no longer be used', async () => {
    const focused = () => document.activeElement!;
    const press = async (element: HTMLElement) => {
      element.focus();
      await user.keyboard('{Enter}');
      await new Promise((resolve) => setTimeout(resolve, 100));
    };
    planner.setAmount(1, 2);
    await expect.poll(() => screen.getByRole('textbox', { name: 'Motor a minute' })).toHaveProperty('value', '2');
    await press(screen.getAllByRole('button', { name: 'Make less' })[1]);
    await expect.poll(() => focused().getAttribute('aria-label')).toBe('Change product, now Motor');
    planner.setState({ past: planner.state.past.slice(-1) });
    await expect.poll(() => planner.canUndo).toBe(true);
    await press(button('Undo'));
    await expect.poll(() => focused().getAttribute('aria-label')).toBe('Redo');
    await user.click(button(/^Iron Rod,/));
    const details = within(screen.getByRole('complementary', { name: 'Details' }));
    await press(details.getAllByRole('button', { name: /Screws/ })[0]);
    expect(screen.getByRole('heading', { name: 'Screws' })).toBeTruthy();
    await expect.poll(() => focused().tagName).toBe('ASIDE');
  });

  test('the page takes the focus when nothing else is left to take it', async () => {
    const isLost = () => document.activeElement === document.body;
    const press = async (element: HTMLElement) => {
      element.focus();
      await user.keyboard('{Enter}');
      await new Promise((resolve) => setTimeout(resolve, 100));
    };
    await press(button(/^Iron Rod,/));
    await press(button(/^Power,/));
    await user.keyboard('{Escape}');
    await press(within(screen.getByRole('complementary', { name: 'Details' })).getByRole('button', { name: 'Close' }));
    await expect.poll(isLost, { message: 'after the details' }).toBe(false);
    planner.map.openFactory('big');
    planner.map.place({ x: 0, y: 0 });
    planner.map.settle();
    await press(await screen.findByRole('button', { name: /^More for/ }));
    await press(button('Take off the map'));
    expect(document.querySelector('.toast-action'), 'the arrows undo it').toBeNull();
    await press(button('Undo'));
    expect(planner.state).toMatchObject({ site: { x: 0, y: 0 }, isTrial: false });
    await expect.poll(isLost, { message: 'after undoing on the map' }).toBe(false);
  });

  test('the focus finds a place whenever what had it goes away, also later', async () => {
    const press = async (element: HTMLElement, keys = '{Enter}') => {
      element.focus();
      await user.keyboard(keys);
      await new Promise((resolve) => setTimeout(resolve, 200));
    };
    const focused = () => document.activeElement!.className;
    await press(button(/^Heavy Modular Frame, 4/), '{ArrowDown}');
    await press(button('Tidy up'));
    await expect.poll(focused).toContain('page-name');
    planner.visit({ name: 'x', goals: [{ id: 'ironrod', text: '60' }] });
    await press(await screen.findByRole('button', { name: 'Keep a copy' }));
    await expect.poll(focused).toContain('page-name');
    const share = button('Share');
    share.focus();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(document.activeElement, 'what is still there keeps it').toBe(share);
    planner.setState({ tab: 'list' });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(document.activeElement).toBe(share);
    planner.openPage('settings');
    await expect.poll(focused).toContain('page-name');
  });

  test('a file that is no save leaves the focus in the dialog', async () => {
    planner.saveImport.read = () => new Promise((_, reject) => setTimeout(() => reject(new Error('Damaged')), 20));
    planner.saveImport.ask();
    const input = await waitFor(() => screen.getByRole('dialog').querySelector<HTMLInputElement>('input[type=file]')!);
    input.focus();
    await user.upload(input, new File(['x'], 'my.sav'));
    await screen.findByText(/Couldn't read this save/);
    // Browsers take the focus from a field that is disabled, and jsdom does not.
    input.blur();
    await expect.poll(() => screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
  });

  test('shows a message when no product matches', async () => {
    await user.click(button('Add product'));
    await user.keyboard('xyz');
    expect(dialog('Add a product').getByText('Nothing matches "xyz"')).toBeTruthy();
  });

  test('opens the details of a card and closes them with Escape', async () => {
    const card = button(/^Iron Rod,/);
    await user.click(card);
    const details = within(screen.getByRole('complementary', { name: 'Details' }));
    expect(details.getByRole('heading', { name: 'Iron Rod' })).toBeTruthy();
    await user.click(details.getByRole('button', { name: 'More machines' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  test('moves a card with the arrow keys', async () => {
    const card = () => button(/^Iron Rod,/);
    const before = card().style.left;
    card().focus();
    await user.keyboard('{ArrowRight}');
    expect(parseFloat(card().style.left)).toBeGreaterThan(parseFloat(before));
    await user.click(button('Tidy up'));
    expect(card().style.left).toBe(before);
  });

  test('keeps the focus inside a dialog and gives it back afterwards', async () => {
    const opener = button(/^Alternate recipes/);
    await user.click(opener);
    const box = screen.getByRole('dialog');
    expect(document.activeElement).toBe(box);
    await user.tab({ shift: true });
    expect(box.contains(document.activeElement)).toBe(true);
    await user.tab();
    expect(document.activeElement).toBe(dialog('Alternate recipes').getByRole('button', { name: 'Close' }));
    await user.keyboard('{Escape}');
    await vi.waitFor(() => expect(document.activeElement).toBe(opener));
  });

  test('switches recipes on, and the panel says how many', async () => {
    await user.click(button(/^Alternate recipes/));
    await user.type(screen.getByRole('textbox', { name: 'Search alternate recipes' }), 'cast screws');
    await user.click(screen.getByRole('switch', { name: /Cast Screws/ }));
    expect(screen.getByRole('switch', { name: /Cast Screws/ })).toHaveProperty('ariaChecked', 'true');
    await user.click(button('Close'));
    expect(button(/^Alternate recipes ?1 of \d+$/)).toBeTruthy();
  });

  test('a click next to a dialog closes it, one inside does not', async () => {
    await user.click(button(/^Power,/));
    await user.click(dialog('Power').getByText('Max clock speed'));
    expect(screen.getByRole('dialog')).toBeTruthy();
    await user.click(screen.getByRole('dialog').parentElement!);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('letting go of selected text next to a dialog leaves it open', async () => {
    await user.click(inNav('Plans'));
    await user.click(button('Open a link or file'));
    const field = screen.getByRole('textbox', { name: 'Plan link or text' });
    const backdrop = screen.getByRole('dialog').parentElement!;
    await user.pointer([{ keys: '[MouseLeft>]', target: field }, { target: backdrop }]);
    // What a browser does after a press and a release on two elements: the one around both gets the click.
    fireEvent.click(backdrop);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('dialog')).toBeTruthy();
    await user.pointer('[/MouseLeft]');
  });

  test('a plan is renamed where it is open', async () => {
    const name = () => screen.getByRole('heading', { level: 1 });
    const before = name().textContent;
    const rename = async (keys: string) => {
      await user.click(button(`More for ${name().textContent}`));
      await user.click(button('Rename'));
      await user.keyboard(keys);
    };
    await rename('Other{Escape}');
    expect(name().textContent).toBe(before);
    await rename('Steel works{Enter}');
    expect(name().textContent).toBe('Steel works');
    await expect.poll(() => document.activeElement).toBe(name());
  });

  test('the focus stays where the work is when what had it goes away', async () => {
    const focused = () => document.activeElement?.textContent;
    await user.click(inNav('Plans'));
    await user.click(button(/^More for Heavy/));
    await user.click(button('Copy as quick plan'));
    await user.click(screen.getAllByRole('button', { name: /^More for/ })[2]);
    await user.click(button('Rename'));
    await user.keyboard('Steel works{Enter}');
    await expect.poll(focused).toMatch(/^Steel works/);
    await user.click(button('More for Steel works'));
    await user.click(button('Rename'));
    await user.keyboard('Other{Escape}');
    await expect.poll(focused).toMatch(/^Steel works/);
    await user.click(button('More for Steel works'));
    await user.click(button('Delete'));
    await expect.poll(focused).toBe('Undo');
    await user.keyboard('{Enter}');
    await expect.poll(focused).toBe('Plans');
  });

  test('says why a link can’t be opened', async () => {
    await user.click(inNav('Plans'));
    await user.click(button('Open a link or file'));
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Plan link or text' }));
    await user.keyboard('not a link{Enter}');
    expect((await screen.findByRole('alert')).textContent).toMatch(/Damaged or incomplete link/);
  });

  test('ticks a step off the build list and saves it', async () => {
    await user.click(button('Build list'));
    await user.click(screen.getByRole('checkbox', { name: 'Iron Rod built' }));
    expect(screen.getByRole('heading', { name: /^1 of \d+ steps built/ })).toBeTruthy();
    planner.flush();
    expect(localStorage.getItem(worldKey('w'))).toContain('"built":{"ironrod"');
  });

  test('switches between dark and light', async () => {
    const theme = () => document.querySelector<HTMLElement>('.fp')!.dataset.theme;
    expect(theme()).toBe('light');
    await user.click(inNav('Settings'));
    await user.click(button('Dark'));
    expect(theme()).toBe('dark');
  });
});

test('a first visit asks what to make, and starts a plan with it', async () => {
  const user = userEvent.setup();
  const planner = new Planner();
  render(<App planner={planner} />);
  expect(screen.queryByRole('button', { name: 'New plan' }), 'it would ask the same').toBeNull();
  await user.type(screen.getByRole('textbox', { name: 'Search products' }), '20 motors{Enter}');
  expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Motor a minute' }).value).toBe('20');
  expect(planner.state.plans).toHaveLength(1);
  await user.click(inNav('Plans'));
  expect(button('New plan')).toBeTruthy();
  expect(screen.queryByRole('textbox', { name: 'Search products' })).toBeNull();
  cleanup();
});

test('a crash leaves a way to save the plans', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const onRescue = vi.fn();
  const Broken = () => {
    throw new Error('Broken');
  };
  render(
    <CrashScreen onRescue={onRescue}>
      <Broken />
    </CrashScreen>,
  );
  await userEvent.click(button('Save a backup'));
  expect(onRescue).toHaveBeenCalledOnce();
  cleanup();
});
