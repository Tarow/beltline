import { expect, test } from 'vitest';
import { ceilHundredths, countOf, formatAmount, joinNames, parseAmount, toRate } from '../../src/core/format';

test.each([
  ['1 200', 1200],
  ["1'200", 1200],
  ['1’200.5', 1200.5],
  ['1.200,5', 1200.5],
  ['1,200', 1200],
  ['1,5', 1.5],
  ['0,125', 0.125],
  ['12.', 12],
  ['1,234,567.5', 1234567.5],
])('reads %s the way it was meant', (typed, amount) => {
  expect(parseAmount(typed)).toBe(amount);
});

test('amounts that make no sense count as 1, and huge ones are capped', () => {
  expect(['', 'x', '-4', '0', '1e99'].map(toRate)).toEqual([1, 1, 1, 1, 100_000]);
});

test('amounts are short but never lose small ones', () => {
  expect([1234.56, 0.125, 0, 12].map(formatAmount)).toEqual(['1,234.6', '0.13', '0', '12']);
});

test('machines get the right plural', () => {
  expect([countOf(1, 'Foundry'), countOf(2, 'Foundry'), countOf(1200, 'Assembler')]).toEqual([
    '1 Foundry',
    '2 Foundries',
    '1,200 Assemblers',
  ]);
});

test('rounding up ignores floating point noise', () => {
  expect([ceilHundredths(0.1 + 0.2), ceilHundredths(1.001)]).toEqual([0.3, 1.01]);
});

test('names are joined as in a sentence', () => {
  expect([joinNames([]), joinNames(['A']), joinNames(['A', 'B', 'C'])]).toEqual(['', 'A', 'A, B and C']);
});
