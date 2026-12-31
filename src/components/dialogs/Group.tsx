import { useContext, useRef } from 'preact/hooks';
import { MAX_NAME } from '../../plan/content';
import { MAX_PERSON_NAME } from '../../planner/presence';
import type { Part } from '../../view';
import { PanelContext } from '../PanelContext';
import { Dialog } from '../ui/Dialog';
import { Problem } from '../ui/Problem';
import { Faces } from '../ui/Faces';
import { onKey, textOf } from '../ui/events';

type GroupView = Part<'group'>;
type Manage = NonNullable<GroupView['manage']>;

/** Sharing plans with friends, joining theirs, and what can be done with it after that. */
export function Group({ group }: { group: GroupView }) {
  const { join, share, manage, question } = group;
  if (question) return <Question question={question} group={group} />;
  if (manage) return <ManageGroup manage={manage} group={group} />;
  const form = share ?? join;
  if (!form) return null;
  const submit = () => form.canSubmit && form.submit();
  return (
    <Dialog title={share ? 'Plan together' : 'Join shared plans'} width={520} scrolls>
      <div class="dialog-page">
        <p class="soft">
          {share
            ? 'Puts your plans on this server. Anyone with the link can edit them.'
            : 'Everyone edits the same plans. Your own stay separate.'}
        </p>
        <Field label="Your name" field={group.me} takesFocus onEnter={submit} maxLength={MAX_PERSON_NAME} />
        {share && (
          <>
            <Field label="Group name" field={share.name} onEnter={submit} maxLength={MAX_NAME} />
            <Field
              label="Server password"
              hint="Ask whoever runs the server"
              isSecret
              field={share.password}
              onEnter={submit}
            />
          </>
        )}
        {share?.backupNote && <p class="soft small">{share.backupNote}</p>}
        <Problem text={group.error} />
        <div class="stack choice-buttons">
          <button type="button" class="primary wide-button" onClick={submit} disabled={!form.canSubmit}>
            {form.label}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function ManageGroup({ manage, group }: { manage: Manage; group: GroupView }) {
  const link = useRef<HTMLInputElement>(null);
  return (
    <Dialog title={manage.title} width={520} scrolls>
      <div class="dialog-page">
        <p class={manage.connection.isBad ? 'alert-text' : 'soft'}>{manage.connection.text}</p>
        {manage.invite && (
          <>
            <div class="field-row is-tight">
              <input type="text" readOnly ref={link} value={manage.invite} aria-label="Invite link" />
              <button type="button" class="primary" onClick={() => void manage.copy(link.current)}>
                Copy link
              </button>
            </div>
            <p class="soft small">Anyone with the link can edit these plans.</p>
          </>
        )}
        <div role="status" class="share-note">
          {manage.note}
        </div>
        {manage.people.length > 0 && (
          <>
            <p class="field-label">Online</p>
            {manage.people.map((person) => (
              <div key={person.id} class="person">
                <Faces faces={[person]} />
                <span class="grow">
                  <span class="block clip strong">{person.name}</span>
                  <span class="soft small">{person.where}</span>
                </span>
                {person.visit && (
                  <button
                    type="button"
                    class="filled go-there"
                    onClick={person.visit}
                    aria-label={`Go to ${person.name}`}
                  >
                    Go there
                  </button>
                )}
              </div>
            ))}
          </>
        )}
        <Field label="Your name" field={group.me} maxLength={MAX_PERSON_NAME} />
        <Field label="Group name" field={manage.name} maxLength={MAX_NAME} />
        <Problem text={group.error} />
        <div class="dialog-acts">
          {manage.renew && (
            <button type="button" onClick={manage.renew}>
              New link
            </button>
          )}
          <button type="button" onClick={manage.leave}>
            Leave group
          </button>
          {manage.destroy && (
            <button type="button" onClick={manage.destroy}>
              Delete for everyone
            </button>
          )}
        </div>
      </div>
    </Dialog>
  );
}

function Question({ question, group }: { question: NonNullable<GroupView['question']>; group: GroupView }) {
  return (
    <Dialog title={question.title} width={480} scrolls>
      <div class="dialog-page">
        <p>{question.text}</p>
        <Problem text={group.error} />
        <div class="stack choice-buttons">
          {question.buttons.map(({ label, run }, i) => (
            <button
              key={label}
              type="button"
              class={`${i ? 'filled' : 'primary'} wide-button`}
              onClick={run}
              disabled={group.isBusy}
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

interface FieldProps {
  label: string;
  hint?: string;
  field: { text: string; type: (text: string) => void; commit?: () => void };
  isSecret?: boolean;
  takesFocus?: boolean;
  maxLength?: number;
  onEnter?: () => void;
}
function Field({ label, hint, field, isSecret = false, takesFocus = false, maxLength, onEnter }: FieldProps) {
  const { focus } = useContext(PanelContext);
  const input = {
    ref: takesFocus ? focus.inputRef : undefined,
    autocomplete: 'off',
    maxLength,
    value: field.text,
    'aria-label': label,
    onInput: (e: Event) => field.type(textOf(e)),
    onBlur: field.commit,
    onKeyDown: onKey('Enter', () => (onEnter ?? field.commit)?.()),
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
