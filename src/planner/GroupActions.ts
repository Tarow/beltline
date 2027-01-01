import { MAX_NAME } from '../plan/content';
import type { Planner } from './Planner';
import { describeProblem, type Sharing } from './sharing';
import { FRESH_SHARING_FORM, type SharingForm } from './state';

const copied = (isCopied: boolean) => (isCopied ? ' You still have a copy.' : '');

/** The dialogs about sharing: what is typed there, and what the buttons do. */
export class GroupActions {
  /** Something is on its way, also when its dialog has been closed. */
  private isBusy = false;

  constructor(
    private readonly planner: Planner,
    private readonly sharing: Sharing,
  ) {}

  private patch(patch: Partial<SharingForm>) {
    this.planner.setState({ sharingForm: { ...this.planner.state.sharingForm, ...patch } });
  }
  /** Does one thing at a time, and says what went wrong. */
  private async run(task: (form: SharingForm) => void | Promise<void>) {
    if (this.isBusy) return;
    const form = this.planner.state.sharingForm;
    this.isBusy = true;
    this.patch({ isBusy: true, error: '', note: '' });
    let error = '';
    try {
      await task(form);
    } catch (problem) {
      error = describeProblem(problem);
    }
    this.isBusy = false;
    this.patch({ isBusy: false, error });
    // Nobody sees it in a dialog that was closed in the meantime.
    if (error && !this.planner.state.dialog) this.planner.say(error);
  }

  /** Opens the dialog, right at a question if there is one. */
  ask(asking: SharingForm['asking'] = null) {
    const { open } = this.sharing;
    const { worlds } = this.planner;
    this.planner.flush();
    this.planner.openDialog('sharing', open ? 'panel' : 'input');
    this.patch({ ...FRESH_SHARING_FORM, name: worlds.open.name, asking, isBusy: this.isBusy });
  }
  type(patch: Partial<Pick<SharingForm, 'name' | 'password'>>) {
    this.patch({ ...patch, error: '' });
  }
  askAgain(asking: SharingForm['asking']) {
    this.patch({ asking, error: '', note: '' });
    this.planner.focus.rescue();
  }
  say(note: string) {
    this.patch({ note });
  }

  share = () =>
    this.run(async ({ name, password }) => {
      await this.sharing.share(name.trim().slice(0, MAX_NAME), password);
      // Another world may have been opened in the meantime.
      if (this.sharing.open) this.ask();
    });

  /** Someone followed an invite link, or pasted it. */
  join = (invite: string) =>
    this.run(async () => {
      const { planner, sharing } = this;
      const isPasted = () => ['open', 'invite'].includes(planner.state.dialog ?? '');
      planner.setState({ isOpeningWorld: true, openError: '' });
      try {
        await sharing.join(invite);
        if (isPasted()) planner.close();
        planner.say(`Joined ${sharing.open?.name}.`);
      } catch (problem) {
        const error = describeProblem(problem);
        if (isPasted()) planner.setState({ openError: error });
        else planner.say(error, { label: 'Try again', run: () => void this.join(invite) });
      } finally {
        planner.setState({ isOpeningWorld: false });
      }
    });

  leave = (keepCopy: boolean) =>
    this.run(() => {
      const name = this.sharing.open?.name;
      this.sharing.leave(keepCopy);
      this.planner.say(`You left ${name}.${copied(keepCopy)}`);
    });
  destroy = (keepCopy: boolean) =>
    this.run(async () => {
      const name = this.sharing.open?.name;
      await this.sharing.destroy(keepCopy);
      this.planner.say(`${name} was deleted for everyone.${copied(keepCopy)}`);
    });
  renewInvite = () =>
    this.run(async () => {
      await this.sharing.renewInvite();
      this.patch({ asking: null, note: 'This is the new link.' });
    });
}
