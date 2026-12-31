import { formatAmount } from '../../core/format';
import { BELT_SPEEDS, PIPE_SPEEDS } from '../../data/buildCosts';
import { nodeOutput } from '../../map/siting';
import type { MinerTier } from '../../types';
import type { ViewContext } from '../context';

const MINERS: MinerTier[] = [1, 2, 3];

/** The best miner, belt and pipe the player can build. */
export function buildGear({ planner, state }: ViewContext) {
  const choices = (kind: 'belt' | 'pipe', unit: string, speeds: number[]) =>
    [0, ...speeds].map((speed, tier) => ({
      name: tier ? `Mk.${tier}` : 'Off',
      note: tier ? formatAmount(speed) : '',
      label: tier ? `${unit} Mk.${tier}, ${speed} a minute` : `No ${unit.toLowerCase()} warnings`,
      isOn: state.gear[kind] === tier,
      pick: () => planner.setState({ gear: { ...planner.state.gear, [kind]: tier } }),
    }));
  return {
    groups: [
      {
        label: 'Miners',
        title: 'Miners, /min on a normal node',
        about: state.page ? 'For new plans' : 'For this plan and new ones',
        choices: MINERS.map((miner) => {
          const speed = nodeOutput({ item: 'ironore', purity: 1, well: false }, miner);
          return {
            name: `Mk.${miner}`,
            note: formatAmount(speed),
            label: `Miner Mk.${miner}, ${speed} a minute`,
            isOn: state.miner === miner,
            pick: () => {
              planner.setState({ gear: { ...planner.state.gear, miner } });
              if (!state.page && state.miner !== miner) planner.change({ miner });
            },
          };
        }),
      },
      { label: 'Belts', title: 'Belts, /min', about: '', choices: choices('belt', 'Belt', BELT_SPEEDS) },
      { label: 'Pipes', title: 'Pipes, m³/min', about: '', choices: choices('pipe', 'Pipe', PIPE_SPEEDS) },
    ],
  };
}
