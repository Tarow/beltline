import { useEffect, useRef, useState } from 'preact/hooks';
import type { Face } from '../view/people';

/** Says that the world is opened or closed elsewhere, to people who can't see the dots. Several at once are one message. */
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
      const isMissing = (from: Face[], list: Face[]) => from.some((face) => !list.some((f) => f.id === face.id));
      const news = [
        isMissing(now.current, before.current) && 'Opened on another device.',
        isMissing(before.current, now.current) && 'Closed on another device.',
      ].filter(Boolean);
      before.current = now.current;
      if (news.length) say(news.join(' '));
    }, 1500);
    return () => clearTimeout(timer);
  }, [here]);
  return (
    <span class="only-said" role="status">
      {text}
    </span>
  );
}
