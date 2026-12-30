import type { InputHTMLAttributes, Ref } from 'preact';
import { onKey, textOf } from './events';
import { Icon } from './Icon';

interface AmountFieldProps {
  text: string;
  label: string;
  placeholder?: string;
  /** Not only digits, such as a time. */
  isText?: boolean;
  onType: (text: string) => void;
  /** When typing is done: on Enter, or when the field loses the focus. */
  onCommit: () => void;
}

export function AmountField({ text, label, placeholder, isText, onType, onCommit }: AmountFieldProps) {
  return (
    <input
      class="amount-field"
      type="text"
      inputMode={isText ? 'text' : 'decimal'}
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
  onEnter?: () => void;
  inputRef?: Ref<HTMLInputElement>;
}

export function SearchField({ text, label, placeholder, onType, onEnter, inputRef }: SearchFieldProps) {
  return (
    <label class="search-field">
      <span class="soft">
        <Icon name="search" />
      </span>
      <TextInput
        text={text}
        label={label}
        placeholder={placeholder}
        onType={onType}
        onEnter={onEnter}
        inputRef={inputRef}
      />
    </label>
  );
}

type TextInputProps = SearchFieldProps &
  Pick<InputHTMLAttributes<HTMLInputElement>, 'autocomplete' | 'class' | 'onBlur'>;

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
