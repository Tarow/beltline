import type { Face } from '../../view/people';

interface FacesProps {
  faces: Face[];
  /** More than this become a number. */
  most?: number;
}
/** Where else this is open, as colored dots. The text next to them has to say it too. */
export function Faces({ faces, most = 3 }: FacesProps) {
  if (!faces.length) return null;
  // A number for one would take as much room as its dot.
  const shown = faces.length === most + 1 && most > 1 ? faces : faces.slice(0, most);
  return (
    <span class="faces" aria-hidden="true">
      {shown.map((face) => (
        <span key={face.id} class={`face ${face.isAway ? 'is-away' : ''}`} style={{ background: face.color }} />
      ))}
      {faces.length > shown.length && <span class="face is-more">+{faces.length - shown.length}</span>}
    </span>
  );
}
