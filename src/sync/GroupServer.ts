import { SharingError } from '../planner/sharing';
import { API_PATH, SYNC_PATH, type NewGroup } from './protocol';

const TIMEOUT_MS = 15_000;

/** The server that the app came from. */
export class GroupServer {
  /** @param page the address of the app. The server answers right next to it, wherever that is. */
  constructor(readonly page: string) {}

  /** Where the changes go back and forth. */
  get syncAddress() {
    const url = new URL(SYNC_PATH, this.page);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    return url.href;
  }

  create = (password: string) => this.ask<NewGroup>('POST', 'groups', { body: { password } });
  renewKey = (id: string, owner: string) => this.ask<{ key: string }>('POST', `groups/${id}/key`, { secret: owner });
  remove = (id: string, owner: string) => this.ask('DELETE', `groups/${id}`, { secret: owner });
  versions = async (id: string, key: string) =>
    (await this.ask<{ versions: number[] }>('GET', `groups/${id}/versions`, { secret: key })).versions;
  version = async (id: string, key: string, version: number) => {
    const response = await this.send('GET', `groups/${id}/versions/${version}`, { secret: key });
    return new Uint8Array(await response.arrayBuffer());
  };

  private async ask<T>(method: string, path: string, options: Options): Promise<T> {
    const response = await this.send(method, path, options);
    return (await response.json().catch(() => fail())) as T;
  }
  private async send(method: string, path: string, { body, secret }: Options) {
    let response: Response;
    try {
      response = await fetch(new URL(API_PATH + path, this.page), {
        method,
        headers: {
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(secret ? { Authorization: `Bearer ${secret}` } : {}),
        },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new SharingError("The server didn't answer. Check your connection and try again.");
    }
    if (response.ok) return response;
    const answer = (await response.json().catch(() => null)) as { error?: string } | null;
    return fail(answer?.error);
  }
}

interface Options {
  body?: object;
  /** The key of the group, or that of its owner. */
  secret?: string;
}
const fail = (error = "The server didn't answer the way it should. Try again later."): never => {
  throw new SharingError(error);
};
