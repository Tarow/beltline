import { formatAmount } from '../../core/format';
import { BELT_SPEEDS, PIPE_SPEEDS } from '../../data/buildCosts';
import { nodeOutput } from '../../map/siting';
import type { MinerTier } from '../../types';
import type { ViewContext } from '../context';

const MINERS: MinerTier[] = [1, 2, 3];

/** The best belt and pipe the player can build, and the miner that new plans start with. */
export function buildGear({ planner, state }: ViewContext) {
  const choices = (kind: 'belt' | 'pipe', unit: string, speeds: number[]) =>
    [0, ...speeds].map((speed, tier) => ({
      name: tier ? `Mk.${tier}` : 'Off',
      note: tier ? formatAmount(speed) : '',
      label: tier ? `${unit} Mk.${tier}, ${speed} a minute` : `No ${unit.toLowerCase()} warnings`,
      isOn: state.gear[kind] === tier,
      pick: () => planner.setState({ gear: { ...planner.state.gear, [kind]: tier } }),
    }));
  const miners = {
    label: 'Miners',
    title: 'Miners, /min on a normal node',
    about: 'For new plans',
    choices: MINERS.map((miner) => {
      const speed = nodeOutput({ item: 'ironore', purity: 1, well: false }, miner);
      return {
        name: `Mk.${miner}`,
        note: formatAmount(speed),
        label: `Miner Mk.${miner}, ${speed} a minute`,
        isOn: state.gear.miner === miner,
        pick: () => planner.setState({ gear: { ...planner.state.gear, miner } }),
      };
    }),
  };
  return {
    groups: [
      // An open plan has its own, next to its nodes.
      ...(planner.isPlanOpen ? [] : [miners]),
      { label: 'Belts', title: 'Belts, /min', about: '', choices: choices('belt', 'Belt', BELT_SPEEDS) },
      { label: 'Pipes', title: 'Pipes, m³/min', about: '', choices: choices('pipe', 'Pipe', PIPE_SPEEDS) },
    ],
  };
}
