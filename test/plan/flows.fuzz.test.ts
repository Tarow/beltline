import { expect, test } from 'vitest';
import { Flows, type Party } from '../../src/plan/flows';

/** Numbers that look random but are the same on every run. */
const dice = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

test('whatever is linked, nobody takes more than they need, and what is missing adds up', () => {
  for (let seed = 1; seed <= 400; seed++) {
    const roll = dice(seed);
    const amount = () => Math.round(roll() * 100);
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const parties = ids.map((id): Party => {
      const others = ids.filter((o) => o !== id && roll() < 0.5);
      const sources = others.map((from) => (roll() < 0.5 ? { from, rate: amount() + 1 } : { from }));
      return {
        id,
        isPlaced: roll() < 0.7,
        make: { x: amount() },
        use: { x: amount() },
        need: { x: amount() + 1 },
        sources: sources.length ? { x: sources } : {},
      };
    });
    const flows = new Flows(parties);
    const withoutQuick = new Flows(parties.map((p) => (p.isPlaced ? p : { ...p, sources: {} })));
    parties.forEach(({ id }) =>
      expect(flows.free(id, 'x'), `seed ${seed}, ${id}: quick plans reserve nothing`).toBe(withoutQuick.free(id, 'x')),
    );
    parties.forEach(({ id }) => {
      const missed = parties
        .filter((p) => p.isPlaced)
        .flatMap((p) => flows.supply(p.id, 'x').sources)
        .reduce((sum, s) => sum + (s.from === id ? s.short : 0), 0);
      const { length } = parties;
      const lack = Math.max(0, flows.shortage(id, 'x'));
      expect(Math.abs(missed - lack), `seed ${seed}, ${id}: both sides miss the same`).toBeLessThan(0.005 * length);
    });
    parties.forEach(({ id, need, sources }) => {
      if (!sources.x) return;
      const { sources: from, short } = flows.supply(id, 'x');
      const taken = from.reduce((sum, s) => sum + s.rate, 0);
      const arrives = from.reduce((sum, s) => sum + s.rate - s.short, 0);
      expect(taken, `seed ${seed}, ${id}`).toBeLessThanOrEqual(need.x + 1e-9);
      expect(short, `seed ${seed}, ${id}`).toBeGreaterThanOrEqual(0);
      expect(short, `seed ${seed}, ${id}`).toBeLessThanOrEqual(need.x + 1e-9);
      expect(Math.abs(need.x - arrives - short), `seed ${seed}, ${id}`).toBeLessThan(0.01);
    });
  }
});
