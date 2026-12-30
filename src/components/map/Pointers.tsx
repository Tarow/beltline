import { useEffect, useReducer, useRef } from 'preact/hooks';
import type { Part } from '../../view';

type PointersView = NonNullable<Part<'map'>['pointers']>;

/** Where the others point on the map. Draws itself again when one moves, without the rest of the map. */
export function Pointers({ pointers }: { pointers: PointersView }) {
  const { k, read, watch } = pointers;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => watch(() => redraw(undefined)), [watch]);
  // Pointers glide to where they go next, but not while the map is zoomed.
  const zoom = useRef(k);
  const glides = zoom.current === k;
  zoom.current = k;
  return (
    <div class={`pointers ${glides ? 'glides' : ''}`} aria-hidden="true">
      {read().map(({ id, name, color, at }) => (
        <span
          key={id}
          class="pointer"
          style={{ transform: `translate(${(at.x * k).toFixed(1)}px, ${(at.y * k).toFixed(1)}px)`, '--c': color }}
        >
          <svg width="18" height="20" viewBox="0 0 18 20">
            <path d="M2 2l13.5 6.8-6.1 1.7-3 5.7z" />
          </svg>
          <span>{name}</span>
        </span>
      ))}
    </div>
  );
}
