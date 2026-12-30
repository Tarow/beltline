import type { Part } from '../view';
import { Icon } from './ui/Icon';

export function Toast({ toast }: { toast: Part<'toast'> }) {
  return (
    <div
      class="toast"
      role="status"
      onMouseEnter={toast.hold}
      onMouseLeave={toast.release}
      onFocusIn={toast.hold}
      onFocusOut={toast.release}
    >
      <span class="grow">{toast.text}</span>
      {toast.actionLabel && (
        <button type="button" class="toast-action" onClick={toast.run}>
          {toast.actionLabel}
        </button>
      )}
      <button type="button" class="toast-close" onClick={toast.dismiss} aria-label="Dismiss">
        <Icon name="cross" />
      </button>
    </div>
  );
}
