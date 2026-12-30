# kzoeps.com

Personal site for kzoeps — Astro static site, markdown content, deployed on Vercel.

## Run

To check performance, always run the built site — `pnpm dev` is not representative:

```bash
pnpm build && pnpm preview   # http://localhost:4321
```


```bash
pnpm install
pnpm dev        # http://localhost:4321 (predev optimises images + snapshots Currents)
pnpm build      # static output in dist/ (prebuild + size budget in postbuild)
pnpm preview    # serve the built site
pnpm check      # astro check (types)
pnpm exec lhci autorun  # Lighthouse CI, expects a fresh dist/
```

## Lean by default

- **Images**: originals live in `media/images/` (never served). `scripts/optimize-images.mjs` writes right-sized webp variants to `public/images/` plus `src/data/images.json`; `src/lib/rehypeFigures.mjs` turns markdown images into `<figure>` with `srcset`, `sizes`, `width`/`height` and a `<figcaption>`. Page art goes through `astro:assets` as AVIF (420/720/1080, quality ~37-42) with a `<link rel="preload" as="image">`; the Now art ships from the 1365×2048 original.
- **Currents**: `scripts/currents-cids.mjs` snapshots the save list at build time and keeps two local thumb sizes per save (480 and 720 webp) in `public/currents/`, so the boards load from our origin with a `srcset` (mobile picks 480, desktop 720). Pages still check the network after paint and fall back to `cdn.bsky.app` for saves newer than the build. Notebook clippings keep their varied aspect ratios (loose absolute collage), the home board uses fixed ratios with 3:4 / 4:5 / 1:1 variety.
- **Fonts**: only the three used faces ship, preloaded. No external JS; the two board scripts are inline.
- **Budget**: `scripts/check-budget.mjs` (`postbuild`) fails the build if `dist/` exceeds 22 MB, any single asset exceeds 800 KB, or the site exceeds 60 HTML pages.

## CI

`.github/workflows/ci.yml` runs on push/PR: frozen install → `pnpm check` → `pnpm build` (image optimisation, Currents snapshot, size budget) → `lhci autorun`. `lighthouserc.json` asserts **100** in performance, accessibility, best-practices and SEO (mobile, 3 runs per URL, 7 URLs). Lighthouse reports are uploaded as a workflow artifact.

## Layout

- `content/*.md` — every page's words live here, templates just render them:
  - `content/pensieve/*.md` — blog posts (title, summary, date, tags, etc. in front matter). New post = new `.md` file.
  - `content/home.md` — front page title + intro paragraphs (markdown).
  - `content/now.md` — "what i'm up to": title, intro, and `roles` / `thinking` / `archive` lists in front matter. Empty `thinking` drops that section.
  - `content/notebook.md` — title + intro in front matter; body is the clipping list: blank-line separated blocks of `[Name](url)` then the note on the next line(s).
  - `content/namthar.md` — title, subtitle, intro in front matter; body is one `- dream` per bullet.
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
- `src/lib/rehypeFigures.mjs` — turns markdown `![alt](/image "caption")` into `<figure><img><figcaption>`; `#small` on the URL gives the figure an `img-small` class. The same syntax with a video path renders a `<figure><video>`.
- `media/videos/` — video originals (e.g. `media/videos/bangkok/clip.mp4`). `scripts/optimize-videos.mjs` (prebuild) transcodes to h264 mp4 (long edge ≤1280, CRF 28), grabs a poster frame and writes `src/data/videos.json`. Generated files in `public/videos/` are committed so hosts without ffmpeg can serve them. In markdown:

  ```md
  ![alt text](/videos/bangkok/clip.mp4 "caption under the video")
  ![looping](/videos/bangkok/clip.mp4#autoplay#small "muted loop, narrow")
  ```
  Plain = controls + poster + metadata preload; `#autoplay` = muted, looping, no controls; `#small` = narrow figure. Needs `ffmpeg`/`ffprobe` on PATH when a clip is new or changed.

## The Currents board

`index.astro` and `notebook.astro` read the owner's Currents saves live from the network:

1. `plc.directory/{did}` → PDS endpoint
2. `PDS/xrpc/com.atproto.repo.listRecords` for `is.currents.feed.save`
3. images from `cdn.bsky.app/img/feed_thumbnail/plain/{did}/{cid}@webp`

New saves show up on the next page load. The CID list is cached in `localStorage` as an offline fallback.
## Comments

Anonymous comments with one level of replies (nested deeper if people keep replying), stored as
[`com.kzoeps.comment`](/lexicons/com.kzoeps.comment.json) records in the owner's PDS repo.

- `GET /api/comments?post=<slug>` — reads `com.atproto.repo.listRecords` from the PDS (public), filters by `post`, returns a reply tree.
- `POST /api/comments` — `{ post, name, text, parent?, website? }`. Honeypot field `website`, 5/minute/IP best-effort limit, name ≤ 40 chars, text ≤ 1000 chars. Writes a record with `com.atproto.repo.createRecord` using an app password.
- UI: `src/components/Comments.astro` + `src/styles/comments.css`, included at the bottom of every article. Text is rendered with `textContent` only.
- Adapter: `astro.config.mjs` uses `@astrojs/vercel` when `VERCEL=1`, otherwise `@astrojs/node` so `pnpm build && pnpm preview` runs the API locally.

### Setup (needed to post comments)

1. Create an app password on the PDS account (Bluesky → Settings → App passwords).
2. Set `ATPROTO_HANDLE` (e.g. `kzoeps.com`) and `ATPROTO_APP_PASSWORD` in Vercel env vars and, for local dev, in `.env` (see `.env.example`). Optional: `ATPROTO_DID`, `ATPROTO_PDS`.
3. Until those exist `POST /api/comments` answers 503; reading still works.

To moderate, delete the record from the PDS repo (e.g. with an atproto repo tool) — there is no hidden flag.

For local UI work without real credentials: `node scripts/stub-pds.mjs 4999` and point `ATPROTO_PDS` at it (`ATPROTO_HANDLE`/`ATPROTO_APP_PASSWORD` can be anything). `scripts/lhci-server.mjs` does the same for Lighthouse CI.

## Deploy

Vercel auto-detects Astro: build `pnpm build`, output `dist`. Domain: `https://www.kzoeps.com` (`site` in `astro.config.mjs`).

## Not yet built

- Comments (decided: anonymous name + comment, stored via the owner's atproto account).
- Pensieve-style transition when navigating into a post.
