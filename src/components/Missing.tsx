import type { Part } from '../view';

export function Missing({ missing }: { missing: Part<'missing'> }) {
  return (
    <div class="empty-page">
      <p class="soft">{missing.text}</p>
    </div>
  );
}
