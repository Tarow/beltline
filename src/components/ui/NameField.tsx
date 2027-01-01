import { useContext } from 'preact/hooks';
import { MAX_NAME } from '../../plan/content';
import type { Part } from '../../view';
import { PanelContext } from '../PanelContext';
import { textOf } from './events';

type Renaming = NonNullable<Part<'header'>['renaming']>;

/** Takes the place of a plan's name while a new one is typed. */
export function NameField({ renaming }: { renaming: Renaming }) {
  const { focus } = useContext(PanelContext);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      renaming.finish();
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      renaming.cancel();
    }
  };
  return (
    <input
      type="text"
      class="name-field"
      ref={focus.inputRef}
      value={renaming.text}
      maxLength={MAX_NAME}
      aria-label="Plan name"
      onInput={(e) => renaming.type(textOf(e))}
      onBlur={renaming.finish}
      onKeyDown={onKeyDown}
    />
  );
}
