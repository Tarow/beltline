import { afterAll, afterEach, vi } from 'vitest';
import { Blob, File } from 'node:buffer';

// jsdom's own can't be read as a stream.
Object.assign(globalThis, { Blob, File });

// What jsdom doesn't have.
if (typeof window !== 'undefined') {
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }) as never;
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
  document.elementFromPoint = () => null;
  // The map is drawn on a canvas. Only what surrounds it is tested here.
  HTMLCanvasElement.prototype.getContext = () => null;
}

afterEach(() => {
  vi.useRealTimers();
  if (typeof localStorage !== 'undefined') localStorage.clear();
  if (typeof history !== 'undefined') history.replaceState(null, '', '/');
});

// Preact runs effects up to 35 ms later, which fails once the window is gone.
afterAll(() => new Promise((resolve) => setTimeout(resolve, 40)));
