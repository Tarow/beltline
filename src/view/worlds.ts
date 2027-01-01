import type { Planner } from '../planner/Planner';
import type { WorldForm } from '../planner/state';
import type { ListedWorld } from '../store/WorldIndex';

/** Opens the dialog for starting, renaming or deleting a world. */
function askAboutWorld(planner: Planner, asking: WorldForm['asking'], { id, name } = { id: '', name: '' }) {
  planner.openDialog('world', asking === 'delete' ? 'panel' : 'input');
  planner.setState({ worldForm: { asking, id, name } });
}

const waysToMore = (planner: Planner) => ({
  create: () => askAboutWorld(planner, 'create'),
  join: planner.sharing ? () => planner.openDialog('invite', 'input') : null,
});

/** Sharing the open world, or its invite link. Null without a server, or without access to the world any more. */
export function wayToShare({ sharing, group }: Planner) {
  const open = sharing?.open;
  if (!group || open?.connection === 'refused') return null;
  return { name: open ? 'Invite' : 'Share world', run: () => group.ask() };
}

/** All worlds, and what can be done with each. */
export function buildWorlds(planner: Planner) {
  const { worlds, group } = planner;
  const share = wayToShare(planner);
  const listMore = (world: ListedWorld) => {
    const first = share && worlds.isOpen(world.id) ? [share] : [];
    // Nothing was done in it yet.
    if (!planner.store.index.find(world.id)) return first.length ? first : null;
    const rename = { name: 'Rename', run: () => askAboutWorld(planner, 'rename', world) };
    if (!world.shared)
      return [...first, rename, { name: 'Delete', run: () => askAboutWorld(planner, 'delete', world) }];
    // Both need its connection.
    return group && worlds.isOpen(world.id)
      ? [...first, rename, { name: 'Leave', run: () => group.ask('leave') }]
      : null;
  };
  return {
    rows: worlds.list.map((world) => ({
      id: world.id,
      name: world.name,
      isOpen: worlds.isOpen(world.id),
      isShared: !!world.shared,
      open: () => void worlds.go(world.id),
      more: listMore(world),
    })),
    ...waysToMore(planner),
  };
}

/** Which world is open, and the way to the others. Null as long as there is nothing to tell apart. */
export function buildSwitcher(planner: Planner) {
  const { worlds } = planner;
  const { title } = worlds;
  if (!title) return null;
  const { create, join } = waysToMore(planner);
  const share = wayToShare(planner);
  return {
    name: title,
    choices: [
      ...worlds.list.map(({ id, name, shared }) => ({
        name,
        note: shared ? 'Shared' : '',
        isOn: worlds.isOpen(id),
        run: () => void worlds.go(id),
      })),
      ...(share ? [{ ...share, isApart: true }] : []),
      { name: 'New world', isApart: !share, run: create },
      ...(join ? [{ name: 'Join with a link', run: join }] : []),
    ],
  };
}
