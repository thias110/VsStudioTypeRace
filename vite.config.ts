import { defineConfig } from 'vitest/config';

export default defineConfig({
  server: {
    port: 5173,
    // `npm run dev` + `npm run multi:serve` in another terminal: the multiplayer page reaches
    // the WebSocket of the LAN server through Vite.
    proxy: { '/ws': { target: 'ws://localhost:4173', ws: true, changeOrigin: true } },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
