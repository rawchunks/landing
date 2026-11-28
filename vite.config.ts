import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: { main: 'index.html', brand: 'brand/index.html' },
    },
  },
  server: {
    port: 3000,
    proxy: {
      '/blog': {
        target: 'http://localhost:3002',
        changeOrigin: true,
      },
    },
  },
});
