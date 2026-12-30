import type { SharingForm } from '../../planner/state';
import { describeConnection } from '../connection';
import type { ViewContext } from '../context';
import { listPeople } from '../people';
import { copyText } from './sharing';

/** Sharing plans with friends, joining theirs, and what can be done with it after that. */
export function buildGroup(ctx: ViewContext) {
  const { planner, state } = ctx;
  const { sharing, group: actions } = planner;
  if (!sharing || !actions) return null;
  const { sharingForm: form, dialog } = state;
  const { open } = sharing;
  const { isBusy, error } = form;
  const me = { text: form.me, type: (text: string) => actions.type({ me: text }), commit: () => actions.commit() };
  const hasName = !!form.me.trim();

  const join = () => ({
    submit: () => void actions.join(),
    canSubmit: hasName && !isBusy,
    label: isBusy ? 'Joining' : 'Join',
  });
  const share = () => ({
    name: { text: form.name ?? '', type: (text: string) => actions.type({ name: text }) },
    password: { text: form.password, type: (text: string) => actions.type({ password: text }) },
    submit: () => void actions.share(),
    canSubmit: hasName && !!form.name?.trim() && !!form.password && !isBusy,
    label: isBusy ? 'Sharing' : 'Share it',
    backupNote:
      planner.backup.state.is === 'off'
        ? ''
        : 'Your automatic backup leaves out shared plans. “Save a backup” under Settings has them too.',
  });
  const manage = (group: NonNullable<typeof open>) => ({
    title: group.name,
    connection: describeConnection(planner)!,
    people: listPeople(ctx),
    /** Not once it stopped working. */
    invite: group.connection === 'refused' ? null : group.invite,
    /** @param field shows the link. Older browsers copy from there. */
    copy: async (field: HTMLInputElement | null) =>
      actions.say(
        (await copyText(group.invite, field)) ? 'Copied.' : 'Press Ctrl+C or Cmd+C to copy the selected text.',
      ),
    note: form.note,
    name: {
      text: form.name ?? group.name,
      type: (text: string) => actions.type({ name: text }),
      commit: () => actions.commit(),
    },
    renew: group.isOwner ? () => actions.askAgain('renew') : null,
    leave: () => actions.askAgain('leave'),
    destroy: group.isOwner ? () => actions.askAgain('destroy') : null,
  });

  /** What is asked before something that can't be taken back. */
  const question = (asking: NonNullable<SharingForm['asking']>) => {
    const cancel = () => actions.askAgain(null);
    if (asking === 'renew')
      return {
        title: 'Make a new link?',
        text: 'The old link stops working for everyone, also for friends who are in it already. Send them the new one.',
        buttons: [{ label: 'Make a new link', run: () => void actions.renewInvite() }],
        cancel,
      };
    const isLeaving = asking === 'leave';
    const run = (keepCopy: boolean) => () => void (isLeaving ? actions.leave(keepCopy) : actions.destroy(keepCopy));
    const verb = isLeaving ? 'Leave' : 'Delete';
    const isShutOut = open?.connection === 'refused';
    const describe = () => {
      if (!isLeaving) return 'This deletes the plans on the server, for you and all your friends.';
      if (isShutOut)
        return 'They were deleted, or their invite link was replaced. What you see here is the last copy you got.';
      const unsent = open?.isWaiting ? ' Your latest changes have not reached the server yet and would be lost.' : '';
      return `Your friends go on without you. With the invite link you can come back at any time.${unsent}`;
    };
    return {
      title: isLeaving ? 'Leave these plans?' : 'Delete them for everyone?',
      text: describe(),
      buttons: [
        { label: `${verb}, and keep a copy for myself`, run: run(true) },
        { label: isLeaving ? 'Leave' : 'Delete them', run: run(false) },
      ],
      cancel,
    };
  };

  return {
    me,
    isBusy,
    error,
    join: dialog === 'join' ? join() : null,
    share: dialog === 'sharing' && !open ? share() : null,
    manage: dialog === 'sharing' && open ? manage(open) : null,
    question: dialog === 'sharing' && open && form.asking ? question(form.asking) : null,
  };
}
