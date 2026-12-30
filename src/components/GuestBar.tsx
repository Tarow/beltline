import type { Part } from '../view';

/** For a plan from a link, which is only kept when asked. */
export function GuestBar({ guest }: { guest: Part<'guest'> }) {
  return (
    <div class="guest-bar float" role="status">
      <span class="guest-text">
        <span class="block strong">Shared plan</span>
        <span class="soft small">Changes aren't saved until you keep it.</span>
      </span>
      <span class="guest-actions">
        <button type="button" class="primary" onClick={guest.keep}>
          Keep a copy
        </button>
        <button type="button" class="ghost" onClick={guest.close}>
          Close
        </button>
      </span>
    </div>
  );
}
