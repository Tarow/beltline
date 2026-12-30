import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { Plugin } from 'vite';
import { defineConfig, type ViteUserConfig } from 'vitest/config';
import { version } from './package.json';

/** Everything the server needs ends up in here, next to each other. */
const SYNC_DIR = 'dist-sync';

/** For hosts that can't set headers, such as GitHub Pages. Browsers only take `frame-ancestors` from a header. */
const rulesInPage: Plugin = {
  name: 'rules-in-page',
  apply: 'build',
  transformIndexHtml: () => {
    const [, rules] = /Content-Security-Policy: (.+)/.exec(readFileSync('public/_headers', 'utf8'))!;
    const content = rules.replace(/; frame-ancestors [^;]+/, '');
    return [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content }, injectTo: 'head-prepend' },
      { tag: 'meta', attrs: { name: 'referrer', content: 'no-referrer' }, injectTo: 'head-prepend' },
    ];
  },
};

/** The server sends these to browsers that can unpack them, which all can. */
const packedFiles: Plugin = {
  name: 'packed-files',
  apply: 'build',
  writeBundle: ({ dir }, files) =>
    Object.keys(files)
      .filter((name) => /\.(js|css)$/.test(name))
      .forEach((name) => writeFileSync(join(dir!, `${name}.gz`), gzipSync(readFileSync(join(dir!, name))))),
};

/**
 * One app, built in two ways. The plain build only has files that any web host can serve. With `--mode sync` it can
 * also share plans, and `--mode server` builds the server for that.
 */
export default defineConfig(({ mode }): ViteUserConfig => {
  if (mode === 'server') return serverBuild;
  const hasSync = mode === 'sync' || mode === 'test';
  return {
    // Relative paths, so the built site works at any address.
    base: './',
    plugins: [hasSync ? packedFiles : rulesInPage],
    oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
    define: { __SYNC__: JSON.stringify(hasSync), __VERSION__: JSON.stringify(version) },
    build: { target: 'es2022', outDir: hasSync ? `${SYNC_DIR}/site` : 'dist', emptyOutDir: true },
    // While developing, the server runs next to it.
    server: { proxy: hasSync ? { '/api': { target: 'http://localhost:8080', ws: true } } : undefined },
    test: {
      setupFiles: ['test/setup.ts'],
      environment: 'jsdom',
      include: ['test/**/*.test.{ts,tsx}'],
      restoreMocks: true,
      coverage: {
        include: ['src/**', 'server/**'],
        exclude: ['src/data/**', 'src/main.tsx', 'src/env.d.ts', 'server/main.ts'],
        // A little below what the tests reach, so that new code can't come without any.
        thresholds: { lines: 87, functions: 83, branches: 77 },
      },
    },
  };
});

/** One file with everything in it, so there is nothing to install where it runs. */
const serverBuild: ViteUserConfig = {
  publicDir: false,
  build: {
    ssr: 'server/main.ts',
    target: 'node22',
    outDir: SYNC_DIR,
    emptyOutDir: false,
    minify: false,
    rollupOptions: { output: { entryFileNames: 'server.mjs' } },
  },
  ssr: { noExternal: true },
};
