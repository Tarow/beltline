import * as Y from 'yjs';

function sizeAfter(group: Y.Doc, change: Uint8Array) {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(group));
  Y.applyUpdate(copy, change);
  const size = Y.encodeStateAsUpdate(copy).byteLength;
  copy.destroy();
  return size;
}

/** Keeps groups from growing without end, since everyone with an invite link can add to them. */
export class GroupSizes {
  /** At most this large. What changes replace still counts, until it is measured again. */
  private readonly known = new WeakMap<Y.Doc, number>();

  constructor(private readonly most: number) {}

  /** Whether a change still fits. If so, it counts from then on. */
  hasRoom(group: Y.Doc, change: Uint8Array) {
    let size = (this.known.get(group) ?? Y.encodeStateAsUpdate(group).byteLength) + change.byteLength;
    // It can also take something away.
    if (size > this.most) size = sizeAfter(group, change);
    if (size > this.most) return false;
    this.known.set(group, size);
    return true;
  }
}
