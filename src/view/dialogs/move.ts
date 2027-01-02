import { itemIcon, itemName } from '../../core/catalog';
import { formatAmount } from '../../core/format';
import { distance, formatDistance } from '../../map/terrain';
import { isPlaced } from '../../plan/content';
import { NOTICEABLE } from '../../plan/flows';
import type { ViewContext } from '../context';

/** Where a part of the open factory can be made instead. Null if no part is open. */
export function buildMove({ planner, state, nodes, open, others }: ViewContext) {
  if (!open) return null;
  const { network, supply } = planner;
  const { site } = state;
  const name = itemName(open);
  const isFactory = isPlaced(state);
  const here = nodes[open];
  const rows = others
    .flatMap((f) => (isFactory && f.at ? [{ factory: f, away: distance(site!, f.at) }] : []))
    .sort((a, b) => a.away - b.away)
    .map(({ factory, away }) => {
      const there = network.solve(factory).nodes[open];
      const obstacle = supply.obstacle(open, factory);
      const makes = there && there.rate > NOTICEABLE && !factory.plan.bring[open] ? there : null;
      const isOtherWay = !!makes?.made && !!here.made && makes.made.recipe !== here.made.recipe;
      return {
        id: factory.id,
        icon: itemIcon(factory.products[0]),
        name: factory.name,
        about: [formatDistance(away), makes && `makes ${formatAmount(makes.rate)}/min`].filter(Boolean).join(', '),
        note: obstacle || (isOtherWay ? `Uses ${makes.made!.recipe.name}, not ${here.made!.recipe.name}` : ''),
        pick: obstacle ? null : () => supply.move(open, factory.id),
      };
    });
  return {
    title: `Move ${name}, ${formatAmount(here.rate)}/min`,
    /** Nothing can be moved in the middle of a draft. */
    isDraft: planner.isDraft,
    start: {
      name: isFactory ? 'New factory' : 'New plan',
      about: isFactory ? 'Next to this one' : '',
      pick: () => supply.move(open, null),
    },
    rows,
  };
}
