import { useContext } from 'preact/hooks';
import type { Part } from '../../view';
import { PanelContext } from '../PanelContext';
import { ProductList, ProductSearch } from '../Products';
import { Dialog, DialogClose } from '../ui/Dialog';

export function ProductPicker({ picker }: { picker: Part<'picker'> }) {
  const { focus } = useContext(PanelContext);
  const search = (
    <div class="picker-search">
      <ProductSearch picker={picker} inputRef={focus.inputRef} />
      <DialogClose />
    </div>
  );
  return (
    <Dialog title={picker.title} width={720} header={search}>
      <ProductList picker={picker} />
    </Dialog>
  );
}
