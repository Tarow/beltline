import { useRef } from 'preact/hooks';
import type { Part } from '../../view';
import { Dialog } from '../ui/Dialog';

export function Share({ share }: { share: Part<'share'> }) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <Dialog title={share.title} width={520} scrolls>
      <div class="dialog-page">
        <p class="soft">{share.text}</p>
        <div class="field-row">
          <input type="text" readOnly ref={field} value={share.code} aria-label={share.title} />
          <button type="button" class="primary" onClick={() => void share.copy(field.current)} disabled={!share.code}>
            {share.copyLabel}
          </button>
          {share.send && (
            <button type="button" class="filled" onClick={share.send}>
              Send
            </button>
          )}
        </div>
        <div role="status" class="share-note">
          {share.note}
        </div>
      </div>
    </Dialog>
  );
}
