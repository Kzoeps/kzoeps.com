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

const nowItem = z.object({
  name: z.string(),
  text: z.string(),
  href: z.url().optional(),
  tag: z.string().optional(),
});

const now = defineCollection({
  loader: glob({ pattern: 'now.md', base: './content' }),
  schema: z.object({
    title: z.string(),
    intro: z.string(),
    roles: z.array(
      z.object({
        name: z.string(),
        logo: z.string(),
        role: z.string(),
        text: z.string(),
        href: z.url().optional(),
      }),
    ),
    thinking: z.array(nowItem).default([]),
    archive: z.array(nowItem).default([]),
  }),
});

const home = defineCollection({
  loader: glob({ pattern: 'home.md', base: './content' }),
  schema: z.object({ title: z.string() }),
});

const notebook = defineCollection({
  loader: glob({ pattern: 'notebook.md', base: './content' }),
  schema: z.object({ title: z.string(), intro: z.string() }),
});

const namthar = defineCollection({
  loader: glob({ pattern: 'namthar.md', base: './content' }),
  schema: z.object({ title: z.string(), subtitle: z.string(), intro: z.string() }),
});

export const collections = { pensieve, now, home, notebook, namthar };
