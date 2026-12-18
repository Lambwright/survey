import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Writes the list of built files into dist/sw.js, so the whole app is saved for offline use on the first visit.
function offlineFiles() {
  let out;
  return {
    name: 'offline-files',
    apply: 'build',
    configResolved(c) { out = path.resolve(c.root, c.build.outDir); },
    closeBundle() {
      const files = fs.readdirSync(out, { recursive: true, withFileTypes: true })
        .filter(f => f.isFile())
        .map(f => path.relative(out, path.join(f.parentPath ?? f.path, f.name)).replaceAll('\\', '/'))
        .filter(f => f !== 'sw.js' && !f.startsWith('forms/')) // forms/ only exists on a dev PC, never on the site
        .sort();
      const sw = path.join(out, 'sw.js');
      const src = fs.readFileSync(sw, 'utf8');
      if (!src.includes("['__FILES__']") || !src.includes('__VERSION__')) throw new Error('sw.js placeholders missing');
      const hash = createHash('sha256').update(src);
      for (const f of files) hash.update(f).update(fs.readFileSync(path.join(out, f)));
      fs.writeFileSync(sw, src
        .replace("['__FILES__']", JSON.stringify(files.map(f => `./${f}`)))
        .replace('__VERSION__', hash.digest('hex').slice(0, 12)));
    },
  };
}

// Served from GitHub Pages at https://lambwright.github.io/survey/; `base` matches that path.
export default defineConfig({
  base: '/survey/',
  plugins: [react(), offlineFiles()],
  server: {
    port: 5179,
    // Same-origin in dev: the workers only allow https://lambwright.github.io.
    proxy: {
      '/auth/': { target: 'https://auth.ben-a90.workers.dev', changeOrigin: true },
      '^/(r|i)/': { target: 'https://survey-worker.ben-a90.workers.dev', changeOrigin: true },
    },
  },
  test: { environment: 'node' },
});
