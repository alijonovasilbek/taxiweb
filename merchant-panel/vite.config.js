import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Do'kon kabineti (Chortoq Market): gateway /merchant/ manzilida beradi
export default defineConfig({
  plugins: [react()],
  base: '/merchant/',
  server: { port: 5176, proxy: { '/api': 'http://localhost:3000', '/uploads': 'http://localhost:3000', '/socket.io': { target: 'http://localhost:3000', ws: true } } },
  build: { outDir: 'dist' },
});
