import { join } from 'node:path';

export interface Config {
  port: number;
  /** Where the plans and their backups are kept. */
  dataDir: string;
  /** The built app. */
  siteDir: string;
  /** Asked from whoever shares plans on this server. Friends who join only need the invite link. */
  sharePassword: string;
}

const MIN_PASSWORD = 8;

/** Throws when something is missing, so that the server never runs half set up. */
export function readConfig(env: NodeJS.ProcessEnv, home: string): Config {
  const port = Number(env.PORT || 8080);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT has to be a port number.');
  const sharePassword = env.SHARE_PASSWORD ?? '';
  if (sharePassword.length < MIN_PASSWORD)
    throw new Error(`Set SHARE_PASSWORD to a password of at least ${MIN_PASSWORD} characters.`);
  return {
    port,
    sharePassword,
    dataDir: env.DATA_DIR || join(home, 'data'),
    siteDir: env.SITE_DIR || join(home, 'site'),
  };
}
