import { useContext } from 'preact/hooks';
import type { Part } from '../../view';
import { PanelContext } from '../PanelContext';
import { Dialog, DialogClose } from '../ui/Dialog';
import { TextInput } from '../ui/fields';
import { Icon } from '../ui/Icon';
import { ItemIcon } from '../ui/ItemIcon';

export function ProductPicker({ picker }: { picker: Part<'picker'> }) {
  const { focus } = useContext(PanelContext);
  const search = (
    <div class="picker-search">
      <span class="soft">
        <Icon name="search" size={22} />
      </span>
      <TextInput
        text={picker.query}
        label="Search products"
        placeholder="What do you want to make?"
        onType={picker.search}
        onEnter={picker.pickFirst}
        inputRef={focus.inputRef}
      />
      <DialogClose />
    </div>
  );
  return (
    <Dialog title={picker.title} width={720} header={search}>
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
    </Dialog>
  );
}
