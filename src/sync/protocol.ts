/** What the app and its server have to agree on. */

/** Goes up when an older version of the app could no longer read shared plans, or would lose something in it. */
export const FORMAT = 2;

/** Why the server doesn't let someone in. Anything else is a problem that can pass. */
export const REFUSED = 'refused';
export const OUTDATED = 'outdated';
/** Why the server ends a connection: a change would make the group larger than it keeps. That can pass too. */
export const FULL = 'full';

/** Sent every few seconds, so that a page in the background shows that it is still there. */
export const STILL_THERE = '?';

/** Where the app finds the server, seen from its own address. */
export const API_PATH = 'api/';
export const SYNC_PATH = `${API_PATH}sync`;

/** What the server hands out for a new group. */
export interface NewGroup {
  id: string;
  /** Goes into the invite link. Whoever has it can change its plans. */
  key: string;
  /** Stays with whoever made the group, who can also replace the key and delete it. */
  owner: string;
}

/** Sent when connecting. The version comes first, so that every version of the server can read at least that. */
export const toToken = (key: string) => `${FORMAT}.${key}`;
export function readToken(token: string) {
  const dot = token.indexOf('.');
  return { format: Number(token.slice(0, dot)), key: token.slice(dot + 1) };
}
