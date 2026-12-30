import { readConfig, type Config } from './config';
import { createServer } from './createServer';

/** Longest wait for a clean end. Docker gives up after ten seconds. */
const MAX_CLOSE_MS = 8000;

let config: Config;
try {
  config = readConfig(process.env, import.meta.dirname);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

const server = createServer(config);
const port = await server.listen();
console.log(`Beltline is running on port ${port}. Plans are kept in ${config.dataDir}.`);

let isClosing = false;
const close = () => {
  if (isClosing) return;
  isClosing = true;
  setTimeout(() => process.exit(1), MAX_CLOSE_MS).unref();
  void server.close().then(() => process.exit(0));
};
process.on('SIGINT', close);
process.on('SIGTERM', close);
