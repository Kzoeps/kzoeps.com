import { defineConfig } from 'astro/config';
import rehypeFigures from './src/lib/rehypeFigures.mjs';

export default defineConfig({
  site: 'https://www.kzoeps.com',
  markdown: {
    rehypePlugins: [rehypeFigures],
  },
});
