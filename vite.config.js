import { defineConfig } from 'vite';

// Relative asset paths, so the built site works from any sub-path (e.g. GitHub Pages project sites).
export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 900 },
});
