import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import vercel from '@astrojs/vercel';
import node from '@astrojs/node';
import rehypeFigures from './src/lib/rehypeFigures.mjs';

export default defineConfig({
  site: 'https://www.kzoeps.com',
  integrations: [sitemap()],
  // Vercel adapter for deploys; node adapter locally / in CI so `astro preview`
  // serves the API routes too. Vercel sets VERCEL=1 during builds.
  adapter: process.env.VERCEL ? vercel() : node({ mode: 'standalone' }),
  // Astro's server entry imports `cookie` at runtime; Vercel's function packaging
  // does not reliably include pnpm-symlinked node_modules, so bundle it instead.
  vite: {
    ssr: { noExternal: ['cookie'] },
  },
  markdown: {
    rehypePlugins: [rehypeFigures],
  },
});
