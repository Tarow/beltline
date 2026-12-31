import type { MinedItem } from '../map/mining';
import { countOf } from '../core/format';
import type { NodeUse } from '../planner/Planner';
import { NOTICEABLE } from '../game/flows';
import { percent } from './context';

/** "3 Miners Mk.2 at 83%", or "About 3" without nodes to go by. */
export const minedText = ({ machines, clock, isEstimate }: MinedItem) =>
  `${isEstimate ? 'About ' : ''}${machines.map((m) => countOf(m.count, m.machine)).join(', ')} at ${percent(clock)}`;

/** What the nodes of a plan don't give. */
export const nodeLacks = ({ lacks }: Pick<NodeUse, 'lacks'>) => lacks.filter(({ rate }) => rate > NOTICEABLE);
