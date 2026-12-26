import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { reserveOf } from './scripts/reserve-of.mjs';

export default defineConfig({
  base: '/',
  plugins: [reserveOf()],
  build: {
    chunkSizeWarningLimit: 1500,
    // l'outil, l'espace client, l'administration, le catalogue 2D / 3D et la galerie
    rollupOptions: { input: { main: resolve(__dirname, 'index.html'), admin: resolve(__dirname, 'admin.html'), catalogue: resolve(__dirname, 'catalogue.html'), compte: resolve(__dirname, 'compte.html'), galerie: resolve(__dirname, 'galerie.html') } },
  },
  // en développement, l'API (npm run dev:api) tourne sur le port 3001
  server: { proxy: { '/api': 'http://localhost:3001' } },
  test: { environment: 'node' },
} as any);
