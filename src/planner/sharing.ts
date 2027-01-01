import type { LogEntry } from '../store/log';
import type { WorldContent, WorldPlans } from '../store/world';
import type { ListedWorld, WorldIndex } from '../store/WorldIndex';
import type { Planner } from './Planner';
import type { Colleague, Presence } from './presence';

export type Connection =
  /** Not there yet, or trying again. Changes are kept and sent later. */
  | 'connecting'
  | 'online'
  /** The invite link was replaced, or the group was deleted by its owner. */
  | 'refused'
  /** The server has a newer version of the app than this tab. */
  | 'outdated'
  /** The server doesn't keep that much for one group. */
  | 'full';

/** The shared world that is open. */
export interface OpenGroup {
  /** The same for everyone in it. */
  id: string;
  name: string;
  connection: Connection;
  /** Some changes haven't reached the server yet. */
  isWaiting: boolean;
  /** Whether this browser shared it, and so can replace the link and delete it. */
  isOwner: boolean;
  invite: string;
}

/** A shared world that is ready to be opened. */
export interface Connected {
  plans: WorldPlans;
  close: () => void;
}

/** What went wrong, in words that can be shown. */
export class SharingError extends Error {}

export const describeProblem = (problem: unknown) => {
  if (problem instanceof SharingError) return problem.message;
  console.error(problem);
  return 'Something went wrong. Try again.';
};

/**
 * Worlds that several people work on. The app only knows this much about them, so that it can be built without: all of
 * it lives in src/sync.
 */
export interface Sharing {
  readonly index: WorldIndex;
  /** Links it with the app, and gives the plans of the shared world to begin with, if it is one. */
  start: (planner: Planner) => { world: ListedWorld; plans: WorldPlans } | null;
  readonly open: OpenGroup | null;
  rename: (name: string) => void;
  /** Tells this browser apart from the others. */
  readonly myId: string;
  /** Who else has the open world on screen, or at least open. */
  readonly people: Colleague[];
  /** Tells them what this person does. */
  tell: (presence: Presence) => void;
  /** Calls back whenever a pointer has moved. Everything else comes as a change of the state. */
  watchPointers: (listener: () => void) => () => void;
  /** What everyone did in the open group, the oldest first. */
  readonly log: LogEntry[];
  /** When the server kept how the plans were, the latest first. */
  versions: () => Promise<number[]>;
  contentAt: (version: number) => Promise<WorldContent>;
  /** Runs a change that makes the plans what they were then, so that the history says so. */
  returnTo: (version: number, change: () => void) => void;
  /** Gets a shared world ready. Throws if that isn't possible right now. */
  connect: (group: string) => Promise<Connected>;
  /**
   * Takes the place of the one before, which is closed.
   *
   * @param isGone also deletes the copy of that one in this browser
   */
  use: (room: Connected | null, isGone: boolean) => void;
  /** Another tab may have a new key for the open one. */
  followKey: () => void;
  /** Puts the open world on the server, where it lives from then on. */
  share: (name: string, password: string) => Promise<void>;
  /** Whether a text is an invite link. */
  isInvite: (text: string) => boolean;
  join: (invite: string) => Promise<void>;
  /** Takes it off the list of this browser. The others keep it. A copy becomes a world of its own. */
  leave: (keepCopy: boolean) => void;
  /** Locks out everyone who only has the old link. */
  renewInvite: () => Promise<void>;
  /** Deletes it for everyone, and leaves it. */
  destroy: (keepCopy: boolean) => Promise<void>;
}
