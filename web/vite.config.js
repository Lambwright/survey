import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Planned home: GitHub Pages project site https://lambwright.github.io/survey/ (not created yet;
// needs Ben's approval). `base` matches that path.
export default defineConfig({
  base: '/survey/',
  plugins: [react()],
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
