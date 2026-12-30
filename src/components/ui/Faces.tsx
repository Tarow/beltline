import type { Face } from '../../view/people';

interface FacesProps {
  faces: Face[];
  /** More people than this become a number. */
  most?: number;
}
/** Who is here, as colored dots with a letter. The text next to them has to say it too. */
export function Faces({ faces, most = 3 }: FacesProps) {
  if (!faces.length) return null;
  // A number for one person would take as much room as the person.
  const shown = faces.length === most + 1 && most > 1 ? faces : faces.slice(0, most);
  return (
    <span class="faces" aria-hidden="true">
      {shown.map((face) => (
        <span
          key={face.id}
          class={`face ${face.isAway ? 'is-away' : ''}`}
          style={{ background: face.color }}
          title={face.name}
        >
          {face.initials}
        </span>
      ))}
      {faces.length > shown.length && <span class="face is-more">+{faces.length - shown.length}</span>}
    </span>
  );
}
