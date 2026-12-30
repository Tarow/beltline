import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** Too long to guess, and short enough for a link. */
export const newSecret = () => randomBytes(18).toString('base64url');
export const newId = () => randomBytes(9).toString('base64url');

/** Keys are random, so a plain hash is enough to make them useless to whoever gets hold of a backup. */
export const hashOf = (secret: string) => createHash('sha256').update(secret).digest();

/** Takes as long for a wrong secret as for the right one. */
export const isSecret = (given: string, hash: Uint8Array) => timingSafeEqual(hashOf(given), hash);
