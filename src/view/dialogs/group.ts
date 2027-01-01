import type { SharingForm } from '../../planner/state';
import { countOf } from '../../core/format';
import { describeConnection } from '../connection';
import type { ViewContext } from '../context';
import { listPeople } from '../people';
import { copyText } from './sharing';

/** Sharing a world, and what can be done with it after that. */
export function buildGroup(ctx: ViewContext) {
  const { planner, state } = ctx;
  const { sharing, group: actions } = planner;
  if (!sharing || !actions) return null;
  const { sharingForm: form, dialog } = state;
  const { open } = sharing;
  const { isBusy, error } = form;

  const share = () => ({
    text: `Puts this world on the server, with ${countOf(state.plans.length, 'plan')}, unlocked recipes and gear. Anyone with the link can edit it.`,
    name: { text: form.name, type: (text: string) => actions.type({ name: text }) },
    password: { text: form.password, type: (text: string) => actions.type({ password: text }) },
    submit: () => void actions.share(),
    canSubmit: !!form.name.trim() && !!form.password && !isBusy,
    label: isBusy ? 'Sharing' : 'Share',
    backupNote: planner.backup.state.is === 'off' ? '' : 'Auto backup leaves out shared worlds.',
  });
  const manage = (group: NonNullable<typeof open>) => ({
    title: group.name,
    connection: describeConnection(planner)!,
    people: listPeople(ctx),
    /** Not once it stopped working. */
    invite: group.connection === 'refused' ? null : group.invite,
    /** @param field shows the link. Older browsers copy from there. */
    copy: async (field: HTMLInputElement | null) => actions.say(await copyText(group.invite, field)),
    note: form.note,
    renew: group.isOwner ? () => actions.askAgain('renew') : null,
    leave: () => actions.askAgain('leave'),
    destroy: group.isOwner ? () => actions.askAgain('destroy') : null,
  });

  /** What is asked before something that can't be taken back. */
  const question = (asking: NonNullable<SharingForm['asking']>) => {
    const cancel = () => actions.askAgain(null);
    if (asking === 'renew')
      return {
        title: 'New link?',
        text: 'The old link stops working everywhere, also where this world is open already. Open the new one there.',
        buttons: [{ label: 'New link', run: () => void actions.renewInvite() }],
        cancel,
      };
    const isLeaving = asking === 'leave';
    const run = (keepCopy: boolean) => () => void (isLeaving ? actions.leave(keepCopy) : actions.destroy(keepCopy));
    const verb = isLeaving ? 'Leave' : 'Delete';
    const isShutOut = open?.connection === 'refused';
    const describe = () => {
      if (!isLeaving) return 'This deletes the world on the server, for everyone who has it.';
      if (isShutOut)
        return 'It was deleted, or its invite link was replaced. What you see here is the last copy you got.';
      const unsent = open?.isWaiting ? ' Your latest changes have not reached the server yet and would be lost.' : '';
      return `You can come back with the invite link.${unsent}`;
    };
    return {
      title: isLeaving ? `Leave ${open!.name}?` : 'Delete for everyone?',
      text: describe(),
      buttons: [
        { label: `${verb} and keep a copy`, run: run(true) },
        { label: isLeaving ? 'Leave' : 'Delete', run: run(false) },
      ],
      cancel,
    };
  };

  return {
    isBusy,
    error,
    share: dialog === 'sharing' && !open ? share() : null,
    manage: dialog === 'sharing' && open ? manage(open) : null,
    question: dialog === 'sharing' && open && form.asking ? question(form.asking) : null,
  };
}
