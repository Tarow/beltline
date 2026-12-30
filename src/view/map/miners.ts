import { isFluid } from '../../core/catalog';
import { SPEEDS, type PlanContent } from '../../plan/content';
import type { MinerTier, Target } from '../../types';

type Miners = Pick<PlanContent, 'miner' | 'minerSpeed'>;

/** The kind of miner and how fast it may run. */
export const buildMiners = (
  needs: Target[],
  { miner, minerSpeed }: Miners,
  change: (patch: Partial<Miners>) => void,
) => ({
  miners: needs.some((n) => !isFluid(n.id))
    ? ([1, 2, 3] as MinerTier[]).map((tier) => ({
        name: `Mk.${tier}`,
        isOn: miner === tier,
        pick: () => {
          if (miner !== tier) change({ miner: tier });
        },
      }))
    : null,
  speeds: needs.length
    ? SPEEDS.map((speed) => ({
        name: `${speed * 100}%`,
        isOn: speed === minerSpeed,
        pick: () => {
          if (speed !== minerSpeed) change({ minerSpeed: speed });
        },
      }))
    : null,
});
