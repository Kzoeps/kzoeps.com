import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import rehypeFigures from './src/lib/rehypeFigures.mjs';

export default defineConfig({
  site: 'https://www.kzoeps.com',
  integrations: [sitemap()],
  markdown: {
    rehypePlugins: [rehypeFigures],
  },
});
