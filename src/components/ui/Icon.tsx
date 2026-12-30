import type { ComponentChildren } from 'preact';

interface Shape {
  size: number;
  stroke: number;
  lines: ComponentChildren;
}

const SHAPES = {
  chevron: { size: 14, stroke: 2.4, lines: <path d="M5 8l5 5 5-5" /> },
  back: { size: 14, stroke: 2.4, lines: <path d="M12 5l-5 5 5 5" /> },
  tick: { size: 14, stroke: 2.8, lines: <path d="M4.5 10.5l3.6 3.6 7.4-8" /> },
  minus: { size: 16, stroke: 2, lines: <path d="M5 10h10" /> },
  plus: { size: 16, stroke: 2, lines: <path d="M10 5v10M5 10h10" /> },
  cross: { size: 18, stroke: 2, lines: <path d="M5.5 5.5l9 9M14.5 5.5l-9 9" /> },
  undo: { size: 18, stroke: 2, lines: <path d="M7 4L3 8l4 4M3 8h9a4 4 0 010 8H8" /> },
  redo: { size: 18, stroke: 2, lines: <path d="M13 4l4 4-4 4M17 8H8a4 4 0 000 8h4" /> },
  more: { size: 18, stroke: 3, lines: <path d="M4.5 10h.01M10 10h.01M15.5 10h.01" /> },
  world: { size: 18, stroke: 1.7, lines: <path d="M2.5 5l5-2 5 2 5-2v12l-5 2-5-2-5 2zM7.5 3v12M12.5 5v12" /> },
  plans: { size: 18, stroke: 1.7, lines: <path d="M3 4h5v4H3zM12 12h5v4h-5zM5.5 8v6H12" /> },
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
  pencil: {
    size: 18,
    stroke: 1.7,
    lines: <path d="M4 16l.8-3.4L13.4 4a1.6 1.6 0 012.3 0l.3.3a1.6 1.6 0 010 2.3L7.4 15.2z" />,
  },
  copy: {
    size: 18,
    stroke: 1.7,
    lines: (
      <>
        <rect x="7" y="7" width="9.5" height="9.5" rx="2" />
        <path d="M13 4.5A1.5 1.5 0 0011.5 3.5H5A1.5 1.5 0 003.5 5v6.5A1.5 1.5 0 004.5 13" />
      </>
    ),
  },
  pin: {
    size: 18,
    stroke: 1.7,
    lines: (
      <>
        <path d="M10 17.5c3.6-4 5.4-6.9 5.4-9.3a5.4 5.4 0 00-10.8 0c0 2.4 1.8 5.3 5.4 9.3z" />
        <circle cx="10" cy="8.2" r="1.8" />
      </>
    ),
  },
  bin: { size: 18, stroke: 1.7, lines: <path d="M4 5.5h12M8 5.5V3.8h4v1.7M5.5 5.5l.7 11h7.6l.7-11" /> },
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
