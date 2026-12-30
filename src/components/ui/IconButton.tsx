import { Icon, type IconName } from './Icon';

interface IconButtonProps {
  icon: IconName;
  label: string;
  /** Null shows it, but disabled. */
  onClick: (() => void) | null;
  title?: string;
  class?: string;
}

export function IconButton({ icon, label, onClick, title, class: className = '' }: IconButtonProps) {
  return (
    <button
      type="button"
      class={`icon-button ghost ${className}`}
      onClick={onClick ?? undefined}
      disabled={!onClick}
      aria-label={label}
      title={title}
    >
      <Icon name={icon} />
    </button>
  );
}
