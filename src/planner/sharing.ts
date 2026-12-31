import type { LogEntry } from '../store/log';
import type { GroupContent, SharedPlans } from '../store/shared';
import type { Planner } from './Planner';
import type { Colleague, Presence } from './presence';

/** People who plan together: one of the groups that this browser has joined. */
export interface Group {
  id: string;
  name: string;
}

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

export interface OpenGroup extends Group {
  connection: Connection;
  /** Some changes haven't reached the server yet. */
  isWaiting: boolean;
  /** Whether this browser shared it, and so can replace the link and delete it. */
  isOwner: boolean;
  invite: string;
}

/** What went wrong, in words that can be shown. */
export class SharingError extends Error {}

export const describeProblem = (problem: unknown) => {
  if (problem instanceof SharingError) return problem.message;
  console.error(problem);
  return 'Something went wrong. Try again.';
};

/**
 * Plans that several people work on. The app only knows this much about them, so that it can be built without: all of
 * it lives in src/sync.
 */
export interface Sharing {
  /** Links it with the app, and gives the plans of the group that was open last, if there was one. */
  start: (planner: Planner) => SharedPlans | null;
  readonly groups: Group[];
  readonly open: OpenGroup | null;
  /** The group that this browser shared and another tab has open, while this one shows the plans of this browser. */
  readonly sharedElsewhere: Group | null;
  rename: (name: string) => void;
  /** What this person is called for the others. */
  readonly me: string;
  /** Tells this person apart from others with the same name. */
  readonly myId: string;
  setMe: (name: string) => void;
  /** Who else has the open group on screen, or at least open. */
  readonly people: Colleague[];
  /** Tells them what this person does. */
  tell: (presence: Presence) => void;
  /** Calls back whenever a pointer has moved. Everything else comes as a change of the state. */
  watchPointers: (listener: () => void) => () => void;
  /** What everyone did in the open group, the oldest first. */
  readonly log: LogEntry[];
  /** When the server kept how the plans were, the latest first. */
  versions: () => Promise<number[]>;
  contentAt: (version: number) => Promise<GroupContent>;
  /** Runs a change that makes the plans what they were then, so that the history says so. */
  returnTo: (version: number, change: () => void) => void;
  /** Null goes back to the plans of this browser. */
  switchTo: (id: string | null) => Promise<void>;
  /** Puts the plans of this browser on the server, where they live from then on. */
  share: (name: string, password: string) => Promise<void>;
  /** Whether a text is an invite link. */
  isInvite: (text: string) => boolean;
  join: (invite: string) => Promise<void>;
  /** Takes it off the list of this browser. The others keep it. A copy goes to the plans of this browser. */
  leave: (keepCopy: boolean) => void;
  /** Locks out everyone who only has the old link. */
  renewInvite: () => Promise<void>;
  /** Deletes it for everyone, and leaves it. */
  destroy: (keepCopy: boolean) => Promise<void>;
}
