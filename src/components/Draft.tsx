import type { Part } from '../view';

type DraftView = NonNullable<Part<'setup'>['draft']>;

/** How an amount was before the changes that aren't kept yet, in front of how it is now. */
export const Was = ({ was }: { was: string }) =>
  was ? (
    <span class="was">
      <span class="only-said">was </span>
      {was}
      <span aria-hidden="true"> → </span>
      <span class="only-said">, now </span>
    </span>
  ) : null;

/** For changes to a factory, which only count once they are kept. */
export function DraftBar({ draft }: { draft: DraftView }) {
  return (
    <div class="draft-bar" role="group" aria-label="Changes to this factory">
      <button type="button" class="filled" onClick={draft.discard}>
        Discard
      </button>
      <button type="button" class="primary" onClick={draft.keep}>
        Keep changes
      </button>
    </div>
  );
}
