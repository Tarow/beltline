import type { Ref } from 'preact';
import type { Part } from '../view';
import { TextInput } from './ui/fields';
import { Icon } from './ui/Icon';
import { ItemIcon } from './ui/ItemIcon';

type PickerView = Part<'picker'>;

export function ProductSearch({ picker, inputRef }: { picker: PickerView; inputRef?: Ref<HTMLInputElement> }) {
  return (
    <>
      <span class="soft">
        <Icon name="search" size={22} />
      </span>
      <TextInput
        text={picker.query}
        label="Search products"
        placeholder="What do you want to make?"
        onType={picker.search}
        onEnter={picker.pickFirst}
        inputRef={inputRef}
      />
    </>
  );
}

export function ProductList({ picker }: { picker: PickerView }) {
  return (
    <>
      <div class="dialog-list picker-list">
        {picker.groups.map((group) => (
          <section key={group.name}>
            <h3 class="soft list-heading">{group.name}</h3>
            <div class="products">
              {group.items.map((product) => (
                <button key={product.name} type="button" class="ghost product" onClick={product.pick}>
                  <ItemIcon at={product.icon} size={64} />
                  <span>{product.name}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      {picker.emptyText && <p class="picker-empty">{picker.emptyText}</p>}
    </>
  );
}
