import { useEffect, useRef, useState } from 'preact/hooks';
import type { Face } from '../view/people';

/** Says who comes and goes to people who can't see the dots. Several at once are one message. */
export function Arrivals({ faces }: { faces: Face[] }) {
  const [text, say] = useState('');
  const before = useRef(faces);
  const now = useRef(faces);
  now.current = faces;
  // The faces are new objects with every change. Only who is there counts.
  const here = faces.map((f) => f.id).join(' ');
  useEffect(() => {
    // Someone who loads the page again is only gone for a moment.
    const timer = setTimeout(() => {
      const missingIn = (list: Face[]) => (face: Face) => !list.some((f) => f.id === face.id);
      const came = now.current.filter(missingIn(before.current)).map((f) => `${f.name} came in.`);
      const left = before.current.filter(missingIn(now.current)).map((f) => `${f.name} left.`);
      before.current = now.current;
      if (came.length + left.length) say([...came, ...left].join(' '));
    }, 1500);
    return () => clearTimeout(timer);
  }, [here]);
  return (
    <span class="only-said" role="status">
      {text}
    </span>
  );
}
