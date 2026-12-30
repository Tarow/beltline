import { INVITE_TOKEN } from '../planner/address';

const INVITE = new RegExp(`#${INVITE_TOKEN}([\\w-]{6,40})\\.([\\w-]{16,80})`);

/** @param page the address of the app */
export const writeInvite = (page: string, { id, key }: { id: string; key: string }) => {
  const url = new URL(page);
  url.hash = `${INVITE_TOKEN}${id}.${key}`;
  return url.href;
};
/** Also true for one that was cut off. */
export const isInvite = (text: string) => text.includes(`#${INVITE_TOKEN}`);
/** Null if it isn't complete. */
export function readInvite(text: string) {
  const [, id, key] = INVITE.exec(text) ?? [];
  return id ? { id, key } : null;
}
