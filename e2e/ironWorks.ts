import { NODES } from '../src/data/world';
import { FakeSave } from '../test/save/fakeSave';
import { writeSave } from '../test/save/writeSave';

/** A miner on the first iron node that feeds a smelter and a constructor, and with `more` another constructor. */
export const ironWorks = (more = false) => {
  const save = new FakeSave();
  const { x, y } = NODES.find((n) => n.item === 'ironore' && !n.well)!;
  const miner = save.add('Build_MinerMk2', x, y);
  const smelter = save.machine('SmelterMk1', 'IngotIron', x + 30, y);
  const constructor = save.machine('ConstructorMk1', 'IronPlate', x + 45, y);
  save.belt(miner, smelter);
  save.belt(smelter, constructor);
  if (more) save.machine('ConstructorMk1', 'IronPlate', x + 45, y + 10);
  return { name: 'works.sav', mimeType: 'application/octet-stream', buffer: writeSave(save) };
};
