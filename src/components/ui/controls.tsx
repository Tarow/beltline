import type { ComponentChildren } from 'preact';

/** The dot of a radio button. The button around it carries the state. */
export function RadioDot({ isOn, isSmall = false }: { isOn: boolean; isSmall?: boolean }) {
  return <span class={`radio-dot ${isOn ? 'is-on' : ''} ${isSmall ? 'is-small' : ''}`} />;
}

/** The drawing of a switch. The button around it carries the state. */
export function SwitchTrack({ isOn }: { isOn: boolean }) {
  return (
    <span class={`switch-track ${isOn ? 'is-on' : ''}`}>
      <span class="switch-thumb" />
    </span>
  );
}

/** A thin bar for a share of something, in percent. */
export function ShareBar({ percent, color = 'var(--accent)' }: { percent: number; color?: string }) {
  return (
    <span class="share-bar">
      <span style={{ width: `${percent}%`, background: color }} />
    </span>
  );
}

interface Choice {
  name: string;
  isOn: boolean;
  pick: () => void;
  label?: string;
}
interface ChoiceGroupProps<T extends Choice> {
  label: string;
  choices: T[];
  class?: string;
  /** What to show under the name. */
  children?: (choice: T) => ComponentChildren;
}

/** A few choices side by side, of which one is on. */
export function ChoiceGroup<T extends Choice>({
  label,
  choices,
  class: className = '',
  children,
}: ChoiceGroupProps<T>) {
  return (
    <div role="group" aria-label={label} class={`choice-group ${className}`}>
      {choices.map((c) => (
        <button key={c.name} type="button" onClick={c.pick} aria-pressed={c.isOn} aria-label={c.label}>
          {c.name}
          {children?.(c)}
        </button>
      ))}
    </div>
  );
}

/** Settings with what they are set to. Each opens its dialog. */
export function SettingButtons({ settings }: { settings: { name: string; value: string; open: () => void }[] }) {
  return (
    <>
      {settings.map(({ name, value, open }) => (
        <button key={name} type="button" class="ghost setting" onClick={open}>
          <span>{name}</span>
          <span class="soft small setting-value">{value}</span>
        </button>
      ))}
    </>
  );
}
