import { useRef } from 'preact/hooks';
import { MAX_NAME } from '../../plan/content';
import type { Part } from '../../view';
import { Dialog } from '../ui/Dialog';
import { Problem } from '../ui/Problem';
import { Faces } from '../ui/Faces';
import { LabelledField } from '../ui/fields';
import { Question } from './Question';

type GroupView = Part<'group'>;
type Manage = NonNullable<GroupView['manage']>;

/** Sharing a world, and what can be done with it after that. */
export function Group({ group }: { group: GroupView }) {
  const { share, manage, question } = group;
  if (question) return <Question question={question} error={group.error} isBusy={group.isBusy} />;
  if (manage) return <ManageGroup manage={manage} group={group} />;
  if (!share) return null;
  const submit = () => share.canSubmit && share.submit();
  return (
    <Dialog title="Share world" width={520} scrolls>
      <div class="dialog-page">
        <p class="soft">{share.text}</p>
        <LabelledField label="World name" field={share.name} takesFocus onEnter={submit} maxLength={MAX_NAME} />
        <LabelledField
          label="Server password"
          hint="Ask whoever runs the server"
          isSecret
          field={share.password}
          onEnter={submit}
        />
        {share.backupNote && <p class="soft small">{share.backupNote}</p>}
        <Problem text={group.error} />
        <div class="stack choice-buttons">
          <button type="button" class="primary wide-button" onClick={submit} disabled={!share.canSubmit}>
            {share.label}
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
            <p class="soft small">Anyone with the link can edit this world.</p>
          </>
        )}
        <div role="status" class="share-note">
          {manage.note}
        </div>
        {manage.people.length > 0 && (
          <>
            <p class="field-label">Also open now</p>
            {manage.people.map((person) => (
              <div key={person.id} class="person">
                <Faces faces={[person]} />
                <span class="grow">{person.where}</span>
                {person.visit && (
                  <button
                    type="button"
                    class="filled go-there"
                    onClick={person.visit}
                    aria-label={`Go there: ${person.where}`}
                  >
                    Go there
                  </button>
                )}
              </div>
            ))}
          </>
        )}
        <Problem text={group.error} />
        <div class="dialog-acts">
          {manage.renew && (
            <button type="button" onClick={manage.renew}>
              New link
            </button>
          )}
          <button type="button" onClick={manage.leave}>
            Leave world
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
