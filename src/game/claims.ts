import type { NodeClaims } from '../map/siting';
import { minedBy, minerTier } from './running';
import type { Running } from './types';

/** What the miners of these factories take from their nodes. One that often stood still leaves some of it. */
export function claimsOf(factories: { name: string; running: Running }[]): NodeClaims {
  const claims: NodeClaims = {};
  factories.forEach(({ name, running }) =>
    running.mining.forEach((group) => {
      if (group.node === undefined) return;
      const most = minedBy(group);
      claims[group.node] = {
        names: [name],
        miner: minerTier(group.machine),
        most,
        isMined: true,
        used: most * (group.uptime ?? 1),
      };
    }),
  );
  return claims;
}
