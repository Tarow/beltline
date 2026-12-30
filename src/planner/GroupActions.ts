import { MAX_NAME } from '../plan/content';
import type { Planner } from './Planner';
import { SharingError, type Sharing } from './sharing';
import { FRESH_SHARING_FORM, type SharingForm } from './state';

const MAX_PERSON_NAME = 24;
const COPIED = ' Its plans are among your own now.';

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
      if (!(problem instanceof SharingError)) console.error(problem);
      error = problem instanceof SharingError ? problem.message : 'Something went wrong. Try again.';
    }
    this.isBusy = false;
    this.patch({ isBusy: false, error });
    // Nobody sees it in a dialog that was closed in the meantime.
    if (error && !this.planner.state.dialog) this.planner.say(error);
  }

  /** Opens the dialog, right at a question if there is one. */
  ask(asking: SharingForm['asking'] = null) {
    const { open, me } = this.sharing;
    this.planner.flush();
    this.planner.openDialog('sharing', open ? 'panel' : 'input');
    const name = open ? null : '';
    this.patch({ ...FRESH_SHARING_FORM, me, name, asking, isBusy: this.isBusy });
  }
  type(patch: Partial<Pick<SharingForm, 'me' | 'name' | 'password'>>) {
    this.patch({ ...patch, error: '' });
  }
  askAgain(asking: SharingForm['asking']) {
    this.patch({ asking, error: '', note: '' });
    this.planner.focus.rescue();
  }
  say(note: string) {
    this.patch({ note });
  }

  private keepMe(me: string) {
    this.sharing.setMe(me.trim().slice(0, MAX_PERSON_NAME));
  }
  /** What was typed about a group that is open counts once the field is left. */
  commit() {
    if (!this.sharing.open) return;
    const { me, name } = this.planner.state.sharingForm;
    if (me.trim() && me !== this.sharing.me) this.keepMe(me);
    // Without a name, the old one stays.
    this.patch({ me: this.sharing.me });
    if (name === null) return;
    const next = name.trim().slice(0, MAX_NAME);
    this.patch({ name: null });
    if (next && next !== this.sharing.open.name) this.sharing.rename(next);
  }

  share = () =>
    this.run(async ({ me, name, password }) => {
      this.keepMe(me);
      await this.sharing.share((name ?? '').trim().slice(0, MAX_NAME), password);
      this.ask();
    });

  /** Someone followed an invite link, or pasted it. */
  invited(invite: string) {
    this.planner.openDialog('join', 'input');
    this.patch({ ...FRESH_SHARING_FORM, me: this.sharing.me, invite, isBusy: this.isBusy });
  }
  join = () =>
    this.run(async ({ me, invite }) => {
      this.keepMe(me);
      await this.sharing.join(invite);
      this.planner.close();
      this.planner.say(`You are in ${this.sharing.open?.name} now. Everyone there sees your changes.`);
    });

  /** @param id null is for the plans of this browser */
  switchTo = (id: string | null) =>
    this.run(async () => {
      await this.sharing.switchTo(id);
      this.planner.close();
    });

  leave = (keepCopy: boolean) =>
    this.run(() => {
      const name = this.sharing.open?.name;
      this.sharing.leave(keepCopy);
      this.planner.say(`You left ${name}.${keepCopy ? COPIED : ''}`);
    });
  destroy = (keepCopy: boolean) =>
    this.run(async () => {
      const name = this.sharing.open?.name;
      await this.sharing.destroy(keepCopy);
      this.planner.say(`${name} was deleted for everyone.${keepCopy ? COPIED : ''}`);
    });
  renewInvite = () =>
    this.run(async () => {
      await this.sharing.renewInvite();
      this.patch({ asking: null, note: 'This is the new link. Send it to your friends.' });
    });
}
