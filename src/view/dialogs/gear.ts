import { formatAmount } from '../../core/format';
import { BELT_SPEEDS, PIPE_SPEEDS } from '../../data/buildCosts';
import { nodeOutput } from '../../map/siting';
import type { MinerTier } from '../../types';
import type { ViewContext } from '../context';
import { minerShown } from '../settings';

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
        title: 'Miners, items a minute on a normal node',
        about: state.page
          ? 'New plans start with this one. Each plan can have another under Location.'
          : 'Picking one sets it for this plan and for new ones.',
        choices: MINERS.map((miner) => {
          const speed = nodeOutput({ item: 'ironore', purity: 1, well: false }, miner);
          return {
            name: `Mk.${miner}`,
            note: formatAmount(speed),
            label: `Miner Mk.${miner}, ${speed} a minute`,
            isOn: minerShown(state) === miner,
            pick: () => {
              planner.setState({ gear: { ...planner.state.gear, miner } });
              if (!state.page && state.miner !== miner) planner.change({ miner });
            },
          };
        }),
      },
      { title: 'Belts, items a minute', about: '', choices: choices('belt', 'Belt', BELT_SPEEDS) },
      { title: 'Pipes, m³ a minute', about: '', choices: choices('pipe', 'Pipe', PIPE_SPEEDS) },
    ],
  };
}
