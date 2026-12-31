import type { Socket } from 'node:net';
import { Server } from '@hocuspocus/server';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { API_PATH, FORMAT, FULL, OUTDATED, readToken, REFUSED, STILL_THERE } from '../src/sync/protocol';
import { createApi } from './api';
import { keepBackups } from './backups';
import type { Config } from './config';
import { createSite, SECURITY_HEADERS } from './site';
import { GroupDatabase } from './GroupDatabase';
import { GroupSizes } from './GroupSizes';

/**
 * The largest single message. A save with thousands of machines is far below this. Together with the number of
 * connections, it is also the most memory that someone without a key can take up.
 */
const MAX_MESSAGE_BYTES = 8 * 1024 * 1024;
/** The most that one group can hold, which is far more than plans and a save take. In memory it can be 50 times that. */
const MAX_GROUP_BYTES = 8 * 1024 * 1024;
/** Whoever hasn't shown a key yet has little to say, and not much time. */
const MAX_UNKNOWN_BYTES = 256 * 1024;
const MAX_UNKNOWN_MS = 10_000;
/** Far more than a group of friends needs. */
const MAX_CONNECTIONS = 200;
/** Changes are written down after a short pause, or at the latest after a longer while of steady work. */
export const STORE_DELAY_MS = 2000;
const STORE_LATEST_MS = 10_000;

/** Browsers slow down the timers of a page in the background, but not its messages. */
const PULSE_MS = 10_000;

/** Hocuspocus sends the reason to the app. It would write a message to the log, and this is nothing to worry about. */
const refusal = (reason: string) => Object.assign(new Error(), { reason });

/**
 * One process for everything: it serves the app, keeps the plans in a database, and passes the changes between the
 * people who work on the same one. Hocuspocus does the last part.
 */
export function createServer(
  { port, dataDir, siteDir, sharePassword }: Config,
  pulse = PULSE_MS,
  maxGroupBytes = MAX_GROUP_BYTES,
) {
  const database = new GroupDatabase(dataDir);
  const site = createSite(siteDir);
  const api = createApi({
    database,
    sharePassword,
    disconnect: (id) => server.hocuspocus.closeConnections(id),
  });
  const stopBackups = keepBackups(database, dataDir);
  const sizes = new GroupSizes(maxGroupBytes);

  const server = new Server({
    port,
    quiet: true,
    stopOnSignals: false,
    debounce: STORE_DELAY_MS,
    maxDebounce: STORE_LATEST_MS,
    websocketOptions: { maxPayload: MAX_MESSAGE_BYTES },
    maxUnauthenticatedQueueSize: MAX_UNKNOWN_BYTES,
    authenticationTimeout: MAX_UNKNOWN_MS,

    onRequest: async ({ request, response }) => {
      Object.entries(SECURITY_HEADERS).forEach(([name, value]) => response.setHeader(name, value));
      const path = (request.url ?? '/').split('?')[0].slice(1);
      if (path.startsWith(API_PATH)) await api(request, response, path.slice(API_PATH.length));
      else site(request, response);
      // This is how Hocuspocus is told that the request has been answered.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      return Promise.reject();
    },
    onAuthenticate: ({ token, documentName }) => {
      const { format, key } = readToken(token);
      if (format < FORMAT) return Promise.reject(refusal(OUTDATED));
      if (!database.isMember(documentName, key)) return Promise.reject(refusal(REFUSED));
      return Promise.resolve();
    },
    onLoadDocument: ({ documentName, document }) => {
      const data = database.load(documentName);
      if (data) Y.applyUpdate(document, data);
      return Promise.resolve();
    },
    beforeSync: ({ document, type, payload }) => {
      if (type === syncProtocol.messageYjsSyncStep1 || sizes.hasRoom(document, payload)) return Promise.resolve();
      return Promise.reject(Object.assign(new Error('The group is full'), { reason: FULL }));
    },
    onStoreDocument: ({ documentName, document }) => {
      database.store(documentName, Y.encodeStateAsUpdate(document));
      return Promise.resolve();
    },
  });

  const pulseTimer = setInterval(
    () => server.hocuspocus.documents.forEach((document) => document.broadcastStateless(STILL_THERE)),
    pulse,
  );

  const sockets = new Set<Socket>();
  server.httpServer.maxConnections = MAX_CONNECTIONS;
  server.httpServer.on('connection', (socket) => {
    sockets.add(socket);
    // Nothing else listens while a connection is being refused, and an error that nobody hears stops the server.
    socket.on('error', () => socket.destroy());
    socket.on('close', () => sockets.delete(socket));
  });

  return {
    listen: async () => {
      await server.listen();
      return server.address.port;
    },
    /** Writes down what is still open first. */
    close: async () => {
      clearInterval(pulseTimer);
      await stopBackups();
      await server.destroy();
      sockets.forEach((socket) => socket.destroy());
      database.close();
    },
  };
}
