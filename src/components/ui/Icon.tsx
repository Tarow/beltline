import type { ComponentChildren } from 'preact';

interface Shape {
  size: number;
  stroke: number;
  lines: ComponentChildren;
}

const SHAPES = {
  chevron: { size: 14, stroke: 2.4, lines: <path d="M5 8l5 5 5-5" /> },
  back: { size: 14, stroke: 2.4, lines: <path d="M12 5l-5 5 5 5" /> },
  forward: { size: 14, stroke: 2.4, lines: <path d="M8 5l5 5-5 5" /> },
  tick: { size: 14, stroke: 2.8, lines: <path d="M4.5 10.5l3.6 3.6 7.4-8" /> },
  minus: { size: 16, stroke: 2, lines: <path d="M5 10h10" /> },
  plus: { size: 16, stroke: 2, lines: <path d="M10 5v10M5 10h10" /> },
  cross: { size: 18, stroke: 2, lines: <path d="M5.5 5.5l9 9M14.5 5.5l-9 9" /> },
  menu: { size: 18, stroke: 2, lines: <path d="M3 5.5h14M3 10h14M3 14.5h14" /> },
  undo: { size: 18, stroke: 2, lines: <path d="M7 4L3 8l4 4M3 8h9a4 4 0 010 8H8" /> },
  redo: { size: 18, stroke: 2, lines: <path d="M13 4l4 4-4 4M17 8H8a4 4 0 000 8h4" /> },
  more: { size: 18, stroke: 3, lines: <path d="M4.5 10h.01M10 10h.01M15.5 10h.01" /> },
  grip: {
    size: 18,
    stroke: 2.6,
    lines: <path d="M7.5 5h.01M7.5 10h.01M7.5 15h.01M12.5 5h.01M12.5 10h.01M12.5 15h.01" />,
  },
  plans: { size: 18, stroke: 1.7, lines: <path d="M3 4h5v4H3zM12 12h5v4h-5zM5.5 8v6H12" /> },
  map: { size: 18, stroke: 1.7, lines: <path d="M3 5l4.7-2 4.6 2L17 3v12l-4.7 2-4.6-2L3 17zM7.7 3v12M12.3 5v12" /> },
  gear: {
    size: 18,
    stroke: 1.7,
    lines: <path d="M3 6h7M14 6h3M3 14h3M10 14h7M12 4v4M8 12v4" />,
  },
  search: {
    size: 18,
    stroke: 2,
    lines: (
      <>
        <circle cx="9" cy="9" r="5.5" />
        <path d="M13.2 13.2L17 17" />
      </>
    ),
  },
  link: {
    size: 18,
    stroke: 1.7,
    lines: (
      <path d="M8.3 11.7a3.2 3.2 0 004.6 0l2.6-2.6a3.2 3.2 0 00-4.6-4.6l-1 1M11.7 8.3a3.2 3.2 0 00-4.6 0l-2.6 2.6a3.2 3.2 0 004.6 4.6l1-1" />
    ),
  },
  people: {
    size: 18,
    stroke: 1.7,
    lines: (
      <path d="M7.5 9.5a3 3 0 100-6 3 3 0 000 6zM2 16.5c0-3 2.4-4.7 5.5-4.7s5.5 1.7 5.5 4.7M13 3.8a3 3 0 010 5.4M15 12.2c1.9.7 3 2.2 3 4.3" />
    ),
  },
} satisfies Record<string, Shape>;

export type IconName = keyof typeof SHAPES;

/** A line drawing. It never carries meaning on its own, so screen readers skip it. */
export function Icon({ name, size }: { name: IconName; size?: number }) {
  const shape = SHAPES[name];
  return (
    <svg
      class="icon"
      width={size ?? shape.size}
      height={size ?? shape.size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      stroke-width={shape.stroke}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {shape.lines}
    </svg>
  );
}
