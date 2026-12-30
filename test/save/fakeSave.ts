// Never put a real save in the repository. Tests build their own small ones with this.
import type { GameObject, ParsedSave } from '../../src/save/extract';

/** Builds what the parser would make of a small save, with the names and units of the game. */
export class FakeSave {
  readonly objects: GameObject[] = [];
  private count = 0;

  add(type: string, x = 0, y = 0, properties: Record<string, unknown> = {}, id = `${type}_${++this.count}`) {
    const values = Object.entries(properties).map(([name, value]) => [
      name,
      Array.isArray(value) ? { values: value } : { value },
    ]);
    this.objects.push({
      typePath: `/Game/FactoryGame/Buildable/${type}.${type}_C`,
      instanceName: `Level:Level.${id}`,
      transform: { translation: { x: x * 100, y: y * 100, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
      properties: Object.fromEntries(values) as Record<string, unknown>,
    });
    return `Level:Level.${id}`;
  }
  machine(type: string, recipe: string, x: number, y: number, more: Record<string, unknown> = {}) {
    return this.add(`Build_${type}`, x, y, { mCurrentRecipe: ref(`Recipe_${recipe}.Recipe_${recipe}_C`), ...more });
  }
  /** One piece of belt from one building to the next, or of pipe. */
  belt(from: string, to: string, port = { out: 'Output0', in: 'Input0' }, isPipe = false) {
    const belt = this.add(isPipe ? 'Build_Pipeline' : 'Build_ConveyorBeltMk1');
    const kind = isPipe ? 'FGPipeConnectionFactory' : 'FGFactoryConnectionComponent';
    const ends = isPipe ? ['PipelineConnection0', 'PipelineConnection1'] : ['ConveyorAny0', 'ConveyorAny1'];
    const join = (a: string, b: string) => {
      this.port(kind, a, b);
      this.port(kind, b, a);
    };
    join(`${from}.${port.out}`, `${belt}.${ends[0]}`);
    join(`${belt}.${ends[1]}`, `${to}.${port.in}`);
  }
  private port(kind: string, name: string, other: string) {
    this.objects.push({
      typePath: `/Script/FactoryGame.${kind}`,
      instanceName: name,
      parentEntityName: name.slice(0, name.lastIndexOf('.')),
      properties: { mConnectedComponent: { value: ref(other) } },
    });
  }
  couple(a: string, b: string) {
    [
      [a, b],
      [b, a],
    ].forEach(([one, other], i) =>
      this.objects.push({
        typePath: '/Script/FactoryGame.FGTrainPlatformConnection',
        instanceName: `${one}.PlatformConnection${i}`,
        properties: { mConnectedTo: { value: ref(`${other}.PlatformConnection${1 - i}`) } },
      }),
    );
  }
  get parsed(): ParsedSave {
    return {
      header: { sessionName: 'Test world', saveDateTime: '1766000000000' },
      levels: { a: { objects: this.objects } },
    };
  }
}
export const ref = (pathName: string) => ({ levelName: 'Level', pathName });
/** Busy for this part of the last five minutes. */
export const busy = (part: number) => ({
  mLastProductivityMeasurementDuration: 300,
  mLastProductivityMeasurementProduceDuration: 300 * part,
});
