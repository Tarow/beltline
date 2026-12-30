import { itemName } from '../../core/catalog';
import { byName, countOf, formatAmount } from '../../core/format';
import { NOTICEABLE } from '../../game/flows';
import { addUpParts, type PartShare, type PartTotal } from '../../game/parts';
import { label, RATE_COLOR, type ViewContext } from '../context';

/** Every part in the save, with how much is made, used, free and short. */
export function buildParts({ planner, state }: ViewContext) {
  const factories = planner.network.standing();
  const flows = planner.network.flows();
  const nameOf = new Map(factories.map((f) => [f.id, f.name]));
  const all = addUpParts(
    flows,
    factories.flatMap((f) => flows.party(f.id) ?? []),
  );
  const query = state.partQuery.trim().toLowerCase();
  const describeShare = ({ id, made, free, need, short }: PartShare) => ({
    id,
    name: nameOf.get(id) ?? '',
    notes: [
      ...(made > NOTICEABLE
        ? [
            {
              text: `makes ${formatAmount(made)}, ${formatAmount(free)} free`,
              color: free > NOTICEABLE ? RATE_COLOR.good : RATE_COLOR.quiet,
            },
          ]
        : []),
      ...(need > NOTICEABLE
        ? [
            {
              text: `needs ${formatAmount(need)}${short ? `, ${formatAmount(short)} short` : ''}`,
              color: short ? RATE_COLOR.bad : RATE_COLOR.quiet,
            },
          ]
        : []),
    ],
  });
  const row = ({ item, made, used, free, short, shares }: PartTotal) => {
    const isOpen = state.openPart === item;
    const shown = (n: number) => (n > NOTICEABLE ? formatAmount(n) : '');
    return {
      id: item,
      ...label(item),
      made: formatAmount(made),
      used: formatAmount(used),
      free: shown(free),
      short: shown(short),
      isOpen,
      toggle: () => planner.setState({ openPart: isOpen ? null : item }),
      shares: isOpen ? shares.sort((a, b) => b.made - a.made || b.need - a.need).map(describeShare) : [],
    };
  };
  const rows = all
    .filter((t) => itemName(t.item).toLowerCase().includes(query))
    // What runs short comes first, because that is what a new factory can solve.
    .sort(
      (a, b) =>
        Number(b.short > NOTICEABLE) - Number(a.short > NOTICEABLE) || byName(itemName(a.item), itemName(b.item)),
    )
    .map(row);
  const shortCount = all.filter((t) => t.short > NOTICEABLE).length;
  return {
    lead: `A minute, in all factories of your save. Free is what neither they nor your plans take.${
      shortCount ? ` ${countOf(shortCount, 'part')} ${shortCount === 1 ? 'is' : 'are'} short.` : ''
    }`,
    query: state.partQuery,
    search: (text: string) => planner.setState({ partQuery: text }),
    rows,
    emptyText: rows.length
      ? ''
      : all.length
        ? `Nothing called "${state.partQuery}" is made or used here.`
        : 'Nothing is made in this save yet.',
  };
}
