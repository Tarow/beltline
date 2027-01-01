import { countOf } from '../../core/format';
import type { ViewContext } from '../context';

/** Starting a world, and renaming or deleting one. */
export function buildWorld({ planner, state: { worldForm: form, plans } }: ViewContext) {
  if (!form) return null;
  const { worlds } = planner;
  const { id } = form;
  const name = form.name.trim();
  const done = (run: () => void) => () => {
    run();
    planner.close();
  };
  if (form.asking === 'delete') {
    const count = (worlds.isOpen(id) ? plans : planner.store.localAt(id).read().plans).length;
    return {
      question: {
        title: `Delete ${form.name}?`,
        text: count
          ? `This deletes its ${countOf(count, 'plan')}, unlocked recipes and gear from this browser. It can't be undone.`
          : "This deletes its unlocked recipes and gear from this browser. It can't be undone.",
        buttons: [{ label: 'Delete world', run: done(() => worlds.remove(id)) }],
        cancel: () => planner.close(),
      },
    };
  }
  const isNew = form.asking === 'create';
  return {
    form: {
      title: isNew ? 'New world' : 'Rename world',
      text: isNew ? 'Has its own plans, unlocked recipes and gear.' : '',
      name: form.name,
      type: (text: string) => planner.setState({ worldForm: { ...form, name: text } }),
      label: isNew ? 'Create' : 'Rename',
      submit: name ? done(() => (isNew ? worlds.create(name) : worlds.rename(name, id))) : null,
    },
  };
}
