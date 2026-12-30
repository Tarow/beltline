import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Readable } from 'node:stream';
import sirv from 'sirv';

/** The same rules as in public/_headers, and the app may talk to its own server. */
export const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

/** Serves the built app. */
export function createSite(dir: string) {
  const serve = sirv(dir, {
    etag: true,
    // The build puts them next to the files.
    gzip: true,
    setHeaders: (response, path) => {
      // These have a hash in their name, so they never change. The page itself has to be the latest one.
      const isFixed = path.startsWith('/assets/');
      response.setHeader('Cache-Control', isFixed ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  });
  return (request: IncomingMessage, response: ServerResponse) => {
    // The app never asks for a part of a file, and sirv throws on one that ends before it starts.
    delete request.headers.range;
    // sirv leaves the file open when a download is broken off, and has no answer to one that can't be read.
    response.once('pipe', (file: Readable) => {
      file.on('error', () => response.destroy());
      response.once('close', () => file.destroy());
    });
    serve(request, response, () => {
      response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
    });
  };
}
