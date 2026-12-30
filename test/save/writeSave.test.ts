// @vitest-environment node
import { Parser } from '@etothepii/satisfactory-file-parser';
import { expect, test } from 'vitest';
import { extractGame } from '../../src/save/extract';
import { FakeSave } from './fakeSave';
import { writeSave } from './writeSave';

test('the real parser reads what the made-up saves stand for', () => {
  const save = new FakeSave();
  const smelter = save.machine('SmelterMk1', 'IngotIron', 100, 200, { mCurrentPotential: 1.5 });
  const constructor = save.machine('ConstructorMk1', 'IronPlate', 120, 200);
  save.belt(smelter, constructor);
  const bytes = writeSave(save);
  const content = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
  const game = extractGame(Parser.ParseSave('test', content));
  expect(game).toEqual(extractGame(save.parsed));
  expect(game.buildings).toHaveLength(2);
  expect(game.feeds).toHaveLength(1);
});
