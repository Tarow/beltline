import { useEffect, useRef, useState } from 'preact/hooks';
import type { FilterView } from '../view/search';
import { SearchField, TextInput } from './ui/fields';
import { Icon } from './ui/Icon';
import { ItemIcon } from './ui/ItemIcon';
import { useFold } from './ui/useFold';

/** Narrows down a list of factories. */
export function Filter({ filter, label }: { filter: FilterView; label: string }) {
  const { text, type, menus, result } = filter;
  return (
    <div class="filter">
      <SearchField text={text} label={label} placeholder="Search" onType={type} />
      {menus.map((menu) => (
        <FilterMenu key={menu.name} menu={menu} />
      ))}
      {result && (
        <div class="filter-result">
          <span role="status" class="strong">
            {result.text}
          </span>
          <button type="button" class="ghost" onClick={result.clear}>
            Clear filters
          </button>
        </div>
      )}
    </div>
  );
}

function FilterMenu({ menu }: { menu: FilterView['menus'][number] }) {
  const { isOpen, setOpen, box, opener, onKeyDown } = useFold<HTMLDivElement>();
  const { name, value } = menu;
  return (
    <div class="filter-menu" ref={box} onKeyDown={onKeyDown}>
      <button
        type="button"
        class="filter-button"
        ref={opener}
        onClick={() => setOpen(!isOpen)}
        aria-expanded={isOpen}
        aria-label={`${name}: ${value || 'Any'}`}
      >
        <span class="soft">{name}</span>
        <span class={`grow clip ${value ? 'strong' : 'soft'}`}>{value || 'Any'}</span>
        <Icon name="chevron" />
      </button>
      {isOpen && <FilterList name={name} parts={menu.list()} />}
    </div>
  );
}

function FilterList({ name, parts }: { name: string; parts: ReturnType<FilterView['menus'][number]['list']> }) {
  const [query, setQuery] = useState('');
  // What is picked comes first, but only from the next time on, so that nothing moves under the pointer.
  const [first] = useState(() => new Set(parts.filter((p) => p.isOn).map((p) => p.id)));
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // On a touch screen, the keyboard would cover the list.
    if (window.matchMedia('(hover: hover)').matches) input.current?.focus({ preventScroll: true });
  }, []);
  const shown = parts
    .filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id)));
  return (
    <div class="filter-list float" role="group" aria-label={name}>
      <label class="search-field">
        <span class="soft">
          <Icon name="search" />
        </span>
        <TextInput
          text={query}
          label={`Search ${name.toLowerCase()}`}
          placeholder="Search"
          onType={setQuery}
          inputRef={input}
        />
      </label>
      <div class="filter-parts">
        {shown.map((part) => (
          <button
            key={part.id}
            type="button"
            class="ghost filter-part"
            role="checkbox"
            aria-checked={part.isOn}
            onClick={part.toggle}
          >
            <span class="tick-box">{part.isOn && <Icon name="tick" />}</span>
            <ItemIcon at={part.icon} size={28} />
            <span>{part.name}</span>
          </button>
        ))}
        {!shown.length && <p class="soft">Nothing found</p>}
      </div>
    </div>
  );
}
