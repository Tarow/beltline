import type { InputHTMLAttributes, Ref } from 'preact';
import { useContext } from 'preact/hooks';
import { PanelContext } from '../PanelContext';
import { onKey, textOf } from './events';
import { Icon } from './Icon';

interface AmountFieldProps {
  text: string;
  label: string;
  placeholder?: string;
  onType: (text: string) => void;
  /** When typing is done: on Enter, or when the field loses the focus. */
  onCommit: () => void;
}

export function AmountField({ text, label, placeholder, onType, onCommit }: AmountFieldProps) {
  return (
    <input
      class="amount-field"
      type="text"
      inputMode="decimal"
      autocomplete="off"
      value={text}
      placeholder={placeholder}
      aria-label={label}
      onInput={(e) => onType(textOf(e))}
      onBlur={onCommit}
      onKeyDown={onKey('Enter', onCommit)}
    />
  );
}

interface SearchFieldProps {
  text: string;
  label: string;
  placeholder: string;
  onType: (text: string) => void;
}

export function SearchField(props: SearchFieldProps) {
  return (
    <label class="search-field">
      <span class="soft">
        <Icon name="search" />
      </span>
      <TextInput {...props} />
    </label>
  );
}

interface TextInputProps extends SearchFieldProps, Pick<InputHTMLAttributes<HTMLInputElement>, 'autocomplete'> {
  onEnter?: () => void;
  inputRef?: Ref<HTMLInputElement>;
}

export function TextInput({ text, label, placeholder, onType, onEnter, inputRef, ...rest }: TextInputProps) {
  return (
    <input
      type="text"
      ref={inputRef}
      value={text}
      aria-label={label}
      placeholder={placeholder}
      onInput={(e) => onType(textOf(e))}
      onKeyDown={
        onEnter &&
        onKey('Enter', (e) => {
          e.preventDefault();
          onEnter();
        })
      }
      {...rest}
    />
  );
}

interface LabelledFieldProps {
  label: string;
  hint?: string;
  field: { text: string; type: (text: string) => void };
  isSecret?: boolean;
  takesFocus?: boolean;
  maxLength?: number;
  onEnter?: () => void;
}
export function LabelledField({
  label,
  hint,
  field,
  isSecret = false,
  takesFocus = false,
  maxLength,
  onEnter,
}: LabelledFieldProps) {
  const { focus } = useContext(PanelContext);
  const input = {
    ref: takesFocus ? focus.inputRef : undefined,
    autocomplete: 'off',
    maxLength,
    value: field.text,
    'aria-label': label,
    onInput: (e: Event) => field.type(textOf(e)),
    onKeyDown: onKey('Enter', () => onEnter?.()),
  };
  return (
    <label class="labelled-field">
      <span class="field-label">
        {label}
        {hint && <span class="soft small">{hint}</span>}
      </span>
      {isSecret ? <input type="password" {...input} /> : <input type="text" {...input} />}
    </label>
  );
}
