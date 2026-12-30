interface ItemIconProps {
  /** Where the picture is in the sprite, from `itemIcon`. */
  at: string;
  size: number;
  /** For pictures without the name next to them. */
  label?: string;
}

/** The picture of an item or a machine. */
export function ItemIcon({ at, size, label }: ItemIconProps) {
  return (
    <span
      class="item-icon"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : 'true'}
      style={{ width: `${size}px`, height: `${size}px`, backgroundPosition: at }}
    />
  );
}
