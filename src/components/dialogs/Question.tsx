import { Dialog } from '../ui/Dialog';
import { Problem } from '../ui/Problem';

interface QuestionProps {
  question: { title: string; text: string; buttons: { label: string; run: () => void }[]; cancel: () => void };
  error?: string;
  isBusy?: boolean;
}

/** Asked before something that can't be taken back. */
export function Question({ question, error = '', isBusy = false }: QuestionProps) {
  return (
    <Dialog title={question.title} width={480} scrolls>
      <div class="dialog-page">
        <p>{question.text}</p>
        <Problem text={error} />
        <div class="stack choice-buttons">
          {question.buttons.map(({ label, run }, i) => (
            <button
              key={label}
              type="button"
              class={`${i ? 'filled' : 'primary'} wide-button`}
              onClick={run}
              disabled={isBusy}
            >
              {label}
            </button>
          ))}
          <button type="button" class="ghost wide-button" onClick={question.cancel}>
            Cancel
          </button>
        </div>
      </div>
    </Dialog>
  );
}
