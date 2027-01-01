import { MAX_NAME } from '../../plan/content';
import type { Part } from '../../view';
import { Dialog } from '../ui/Dialog';
import { LabelledField } from '../ui/fields';
import { Question } from './Question';

export function World({ world }: { world: Part<'world'> }) {
  const { question, form } = world;
  if (question) return <Question question={question} />;
  const submit = form.submit ?? undefined;
  return (
    <Dialog title={form.title} width={440} scrolls>
      <div class="dialog-page">
        {form.text && <p class="soft">{form.text}</p>}
        <LabelledField
          label="World name"
          field={{ text: form.name, type: form.type }}
          takesFocus
          onEnter={submit}
          maxLength={MAX_NAME}
        />
        <div class="stack choice-buttons">
          <button type="button" class="primary wide-button" onClick={submit} disabled={!submit}>
            {form.label}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
