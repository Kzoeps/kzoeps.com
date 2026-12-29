# kzoeps.com

Personal site for kzoeps — Astro static site, markdown content, deployed on Vercel.

## Run

```bash
pnpm install
pnpm dev        # http://localhost:4321
pnpm build      # static output in dist/
pnpm preview    # serve the built site
```

## Layout

- `content/pensieve/*.md` — blog posts (title, summary, date, tags, etc. in front matter). New post = new `.md` file.
- `src/pages/` — one file per page:
  - `index.astro` — front page, the drifting Currents board
  - `pensieve/index.astro` — post list
  - `pensieve/[slug].astro` — article view
  - `now.astro` — "what i'm up to" (includes `projects.astro` as a redirect for old links)
  - `notebook.astro` — clipping wall + Currents pinboard
  - `namthar.astro` — dream log
  - `tags/[tag].astro` — per-tag post lists
  - `404.astro`
- `src/styles/` — `site.css` is the shared shell (tokens, type, crumb, 50/50 split); each page imports its own stylesheet on top.
- `src/data/` — `notebook.json` (notebook entries), `namthar.json` (dream list).
- `public/images/`, `public/fonts/` — static assets referenced by markdown and pages.
- `src/lib/rehypeFigures.mjs` — turns markdown `![alt](/image "caption")` into `<figure><img><figcaption>`; `#small` on the URL gives the figure an `img-small` class.

## The Currents board

`index.astro` and `notebook.astro` read the owner's Currents saves live from the network:

1. `plc.directory/{did}` → PDS endpoint
2. `PDS/xrpc/com.atproto.repo.listRecords` for `is.currents.feed.save`
3. images from `cdn.bsky.app/img/feed_thumbnail/plain/{did}/{cid}@webp`

New saves show up on the next page load. The CID list is cached in `localStorage` as an offline fallback.
## Deploy

Vercel auto-detects Astro: build `pnpm build`, output `dist`. Domain: `https://www.kzoeps.com` (`site` in `astro.config.mjs`).

## Not yet built

- Comments (decided: anonymous name + comment, stored via the owner's atproto account).
- Pensieve-style transition when navigating into a post.
