import { formatMoment } from '../core/format';
import type { SavedPlan } from '../plan/content';
import { mergePlanLists } from '../store/content';
import type { Planner } from './Planner';
import { describeProblem, type Sharing } from './sharing';
import type { HistoryView } from './state';

/** What everyone in a group did, and the way back to how the plans were. */
export class GroupHistory {
  /** The last thing that was asked of the server. What comes later for an older one is dropped. */
  private asking: symbol | null = null;

  constructor(
    private readonly planner: Planner,
    private readonly sharing: Sharing,
  ) {}

  private patch(patch: Partial<HistoryView>) {
    this.planner.setState({ history: { ...this.planner.state.history, ...patch } });
  }
  /** Runs what needs the server, and says in the dialog what went wrong. */
  private async ask<T>(question: () => Promise<T>, use: (answer: T) => void) {
    const asking = (this.asking = Symbol('history'));
    const isWanted = () => this.asking === asking && this.planner.state.dialog === 'history';
    this.patch({ isBusy: true, error: '' });
    try {
      const answer = await question();
      if (!isWanted()) return;
      this.patch({ isBusy: false });
      use(answer);
    } catch (problem) {
      const error = describeProblem(problem);
      if (isWanted()) this.patch({ isBusy: false, error });
    }
  }

  open() {
    this.planner.flush();
    this.planner.openDialog('history');
    return this.ask(this.sharing.versions, (versions) => this.patch({ versions, picked: versions[0] ?? null }));
  }
  pick(at: number) {
    this.asking = null;
    this.patch({ picked: at, earlier: null, isBusy: false });
  }
  /** Gets the plans as they were, to see what would change. */
  look(at: number) {
    return this.ask(
      () => this.sharing.contentAt(at),
      (content) => this.patch({ earlier: { at, content } }),
    );
  }

  /** Makes the plans what they were. What is unlocked stays as it is. */
  restore() {
    const { planner } = this;
    const { earlier } = planner.state.history;
    if (!earlier) return;
    planner.flush();
    const before = planner.store.load().plans;
    const put = (plans: SavedPlan[]) => {
      planner.flush();
      planner.store.save({ ...planner.store.load(), plans });
      planner.followStore();
    };
    this.sharing.returnTo(earlier.at, () => put(earlier.content.plans));
    const after = planner.store.load().plans;
    planner.openPage('plans');
    const isOnline = this.sharing.open?.connection === 'online';
    const when = `Restored the plans from ${formatMoment(earlier.at)}.`;
    planner.say(isOnline ? when : `${when} The others get this once you are connected again.`, {
      label: 'Undo',
      run: () => {
        planner.flush();
        put(mergePlanLists(after, before, planner.store.load().plans));
      },
    });
  }
}
