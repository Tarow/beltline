/** What went wrong, also for screen readers. */
export function Problem({ text }: { text: string }) {
  if (!text) return null;
  return (
    <p role="alert" class="open-error">
      {text}
    </p>
  );
}
