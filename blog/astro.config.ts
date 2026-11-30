import { defineConfig, sessionDrivers } from 'astro/config';
import mdx from '@astrojs/mdx';
import node from '@astrojs/node';
import react from '@astrojs/react';

export default defineConfig({
  site: 'https://www.rawchunks.space',
  base: '/blog',
  trailingSlash: 'never',
  output: 'server',
  adapter: node({ mode: 'middleware' }),
  session: { driver: sessionDrivers.lruCache() },
  integrations: [mdx(), react()],
  vite: {
    envPrefix: ['PUBLIC_', 'VITE_'],
  },
  markdown: {
    shikiConfig: {
      theme: 'github-dark',
      wrap: true,
    },
  },
});
