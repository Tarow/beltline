import type { Part } from '../../view';
import { SwitchTrack } from '../ui/controls';
import { Dialog } from '../ui/Dialog';
import { SearchField } from '../ui/fields';
import { ItemIcon } from '../ui/ItemIcon';

export function RecipeBook({ book }: { book: Part<'book'> }) {
  return (
    <Dialog
      title="Alternate recipes"
      width={720}
      intro={`${book.count}. Switch on the ones you have in the game. To choose from a hard drive, search for what it offers, with commas in between, and see what each would save ${book.scope}.`}
    >
      <div class="book-tools">
        <SearchField
          text={book.query}
          label="Search alternate recipes"
          placeholder="Search recipes or items"
          onType={book.search}
        />
        <button type="button" class="filled" onClick={book.allOn}>
          All on
        </button>
        <button type="button" class="filled" onClick={book.allOff}>
          All off
        </button>
        {book.undoAll && (
          <button type="button" class="filled" onClick={book.undoAll}>
            Undo
          </button>
        )}
      </div>
      <div class="dialog-list has-line">
        {book.groups.map((group) => (
          <section key={group.name}>
            <h3 class="soft list-heading">{group.name}</h3>
            <div class="recipes">
              {group.items.map((recipe) => (
                <button
                  key={recipe.name}
                  type="button"
                  class="ghost recipe"
                  role="switch"
                  aria-checked={recipe.isOn}
                  onClick={recipe.toggle}
                >
                  <ItemIcon at={recipe.icon} size={38} />
                  <span class="grow">
                    <span class="block medium tight">{recipe.name}</span>
                    <span class="soft small block">Makes {recipe.item}</span>
                    {recipe.saves && (
                      <span class={`small block tight ${recipe.saves.helps ? 'good-text' : 'soft'}`}>
                        {recipe.saves.text}
                      </span>
                    )}
                  </span>
                  <SwitchTrack isOn={recipe.isOn} />
                </button>
              ))}
            </div>
          </section>
        ))}
        {!book.groups.length && <p class="book-empty">Nothing matches. Try part of the name, such as wire.</p>}
      </div>
    </Dialog>
  );
}
