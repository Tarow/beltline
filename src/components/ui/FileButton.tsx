interface FileButtonProps {
  label: string;
  accept: string;
  isPrimary?: boolean;
  isBusy?: boolean;
  onPick: (file: File) => void;
}

/** Looks like a button, and opens the window of the system for choosing a file. */
export function FileButton({ label, accept, isPrimary = false, isBusy = false, onPick }: FileButtonProps) {
  const pick = (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file) onPick(file);
    // So that picking the same file again counts as a change.
    input.value = '';
  };
  return (
    <label class={`${isPrimary ? 'primary' : 'filled'} file-button ${isBusy ? 'is-busy' : ''}`}>
      {label}
      <input type="file" accept={accept} onChange={pick} disabled={isBusy} />
    </label>
  );
}
