import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const pensieve = defineCollection({
  loader: glob({ pattern: '*.md', base: './content/pensieve' }),
  schema: z.object({
    title: z.string(),
    summary: z.string().optional(),
    description: z.string().optional(),
    date: z.coerce.date(),
    tags: z.array(z.string()).optional(),
    toc: z.boolean().optional(),
    hideBackToTop: z.boolean().optional(),
    hidePagination: z.boolean().optional(),
    readTime: z.boolean().optional(),
    autonumber: z.boolean().optional(),
    math: z.boolean().optional(),
    showTags: z.boolean().optional(),
  }).passthrough(),
});

export const collections = { pensieve };
