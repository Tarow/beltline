import type { IncomingMessage, ServerResponse } from 'node:http';
import { hashOf, isSecret } from './secrets';
import type { GroupDatabase } from './GroupDatabase';

const MAX_BODY_BYTES = 10_000;
/** Wrong passwords a minute, from one address and from everywhere. A proxy in front has to pass the address on. */
const MAX_WRONG = 10;
const MAX_WRONG_IN_ALL = 200;
const MINUTE = 60_000;

interface ApiOptions {
  database: GroupDatabase;
  sharePassword: string;
  /** Everyone has to show their key again. */
  disconnect: (id: string) => void;
}

/** An answer other than success. */
class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** The few things that aren't about the plans of a group. That goes through the WebSocket. */
export function createApi({ database, sharePassword, disconnect }: ApiOptions) {
  const passwordHash = hashOf(sharePassword);
  let minute = 0;
  const wrong = new Map<string, number>();
  /** Counted in memory, which starts over every minute. */
  const checkGuesses = (address: string) => {
    const now = Math.floor(Date.now() / MINUTE);
    if (now !== minute) wrong.clear();
    minute = now;
    const inAll = [...wrong.values()].reduce((sum, n) => sum + n, 0);
    if ((wrong.get(address) ?? 0) >= MAX_WRONG || inAll >= MAX_WRONG_IN_ALL)
      throw new Refusal(429, 'Too many wrong passwords. Wait a minute.');
  };

  const create = async (request: IncomingMessage) => {
    const { password } = await readBody(request);
    const address = addressOf(request);
    checkGuesses(address);
    if (typeof password !== 'string' || !isSecret(password, passwordHash)) {
      wrong.set(address, (wrong.get(address) ?? 0) + 1);
      throw new Refusal(403, 'Wrong password.');
    }
    return database.create();
  };
  const renewKey = (id: string, owner: string) => {
    const key = database.renewKey(id, owner);
    if (!key) throw new Refusal(403, 'Not your group.');
    disconnect(id);
    return { key };
  };
  const remove = (id: string, owner: string) => {
    if (!database.remove(id, owner)) throw new Refusal(403, 'Not your group.');
    disconnect(id);
    return {};
  };

  const readVersions = (id: string, key: string, version?: string) => {
    if (!database.isMember(id, key)) throw new Refusal(403, 'This invite link no longer works.');
    if (version === undefined) return { versions: database.versions(id) };
    const data = database.version(id, Number(version));
    if (!data) throw new Refusal(404, 'The server no longer has this one. Pick another.');
    return data;
  };

  const answer = (request: IncomingMessage, path: string): object | Promise<object> => {
    const route = `${request.method} ${path}`;
    if (route === 'GET health') {
      database.check();
      return { ok: true };
    }
    if (route === 'POST groups') return create(request);
    const [, id, action = '', version] = /^groups\/([\w-]+)(?:\/(\w+)(?:\/(\d+))?)?$/.exec(path) ?? [];
    /** The key of the group, or that of its owner. */
    const secret = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1] ?? '';
    if (id && request.method === 'POST' && action === 'key') return renewKey(id, secret);
    if (id && request.method === 'GET' && action === 'versions') return readVersions(id, secret, version);
    if (id && request.method === 'DELETE' && !action) return remove(id, secret);
    throw new Refusal(404, 'Not found.');
  };

  /** @param path what comes after /api/ */
  return async (request: IncomingMessage, response: ServerResponse, path: string) => {
    let status = 200;
    let body: object;
    try {
      body = await answer(request, path);
    } catch (error) {
      if (!(error instanceof Refusal)) console.error(error);
      status = error instanceof Refusal ? error.status : 500;
      body = { error: error instanceof Refusal ? error.message : 'Something went wrong on the server.' };
    }
    const isRaw = body instanceof Uint8Array;
    response.writeHead(status, {
      'Content-Type': isRaw ? 'application/octet-stream' : 'application/json',
      'Cache-Control': 'no-store',
    });
    response.end(isRaw ? body : JSON.stringify(body));
  };
}

/** The proxy adds the address it was asked from at the end. */
const addressOf = ({ headers, socket }: IncomingMessage) => {
  const passedOn = String(headers['x-forwarded-for'] ?? '').split(',');
  return passedOn[passedOn.length - 1].trim() || (socket.remoteAddress ?? '');
};

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Refusal(413, 'Too long.');
    chunks.push(chunk);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString());
    if (body && typeof body === 'object') return body as Record<string, unknown>;
  } catch {
    /* The same answer as for anything else that isn't an object. */
  }
  throw new Refusal(400, 'That is not what this expects.');
}
