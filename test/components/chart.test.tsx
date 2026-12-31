import { cleanup, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../../src/components/App';
import { Planner } from '../../src/planner/Planner';
import { keepBigPlan } from '../helpers';

let planner: Planner;
beforeEach(() => {
  vi.useFakeTimers();
  keepBigPlan();
  planner = new Planner();
  render(<App planner={planner} />);
});
afterEach(cleanup);

const finger = async (type: string, pointerId: number, clientX: number, clientY: number, target: Element) => {
  const at = { pointerId, clientX, clientY, pointerType: 'touch', bubbles: true };
  target.dispatchEvent(new PointerEvent(type, at));
  await vi.advanceTimersByTimeAsync(1);
};

test('a second finger ends the drag of a card, which can be undone', async () => {
  const card = screen.getByRole('button', { name: /^Iron Rod,/ });
  await finger('pointerdown', 1, 100, 100, card);
  await vi.advanceTimersByTimeAsync(300);
  expect(planner.state.drag).toBe('ironrod');
  await finger('pointermove', 1, 200, 160, card);
  const carried = planner.state.pos.ironrod;
  expect(carried).toBeTruthy();
  await finger('pointerdown', 2, 300, 300, card);
  expect(planner.state.drag).toBeNull();
  await finger('pointerup', 2, 300, 300, card);
  await finger('pointerup', 1, 200, 160, card);
  expect(planner.state.pos.ironrod).toEqual(carried);
  expect(planner.canUndo).toBe(true);
  planner.undo();
  expect(planner.state.pos.ironrod).toBeUndefined();
});

test('a swipe over a card moves the view and not the card', async () => {
  const card = screen.getByRole('button', { name: /^Iron Rod,/ });
  await finger('pointerdown', 1, 100, 100, card);
  await finger('pointermove', 1, 160, 100, card);
  await finger('pointerup', 1, 160, 100, card);
  await vi.advanceTimersByTimeAsync(300);
  expect(planner.state.pos).toEqual({});
  expect(planner.canUndo).toBe(false);
});
