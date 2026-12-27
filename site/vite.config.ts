import { cpSync, createReadStream, existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const data = resolve(import.meta.dirname, '../data');

/** Serves ../data at /data while developing, and copies it into the finished site. */
function dataFolder(): Plugin {
  let out = '';
  return {
    name: 'data-folder',
    configResolved(config) { out = resolve(config.root, config.build.outDir); },
    configureServer(server) {
      server.middlewares.use('/data', (request, response, next) => {
        const file = resolve(data, '.' + decodeURIComponent((request.url ?? '/').split('?')[0]));
        if (!file.startsWith(data + sep) || !existsSync(file)) return next();
        response.setHeader('Content-Type', file.endsWith('.json') ? 'application/json' : 'image/webp');
        createReadStream(file).pipe(response);
      });
    },
    closeBundle() { cpSync(data, resolve(out, 'data'), { recursive: true }); },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), dataFolder()],
  server: { fs: { allow: ['..'] } },
  define: { __REPOSITORY__: JSON.stringify(process.env.GITHUB_REPOSITORY ?? '') },
});
