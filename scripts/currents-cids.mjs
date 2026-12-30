// Build-time snapshot of the Currents saves. For each save it also pulls the
// CDN thumbnail once and writes a small local copy to public/currents/<cid>.webp,
// so a visit loads the boards from our own origin instead of waiting on
// plc.directory -> PDS -> cdn.bsky.app. Pages still re-check the network after
// paint and fall back to the CDN for saves that are newer than the build.
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile as readFileBuf, rm } from 'node:fs/promises';

const exec = promisify(execFile);

const DID = 'did:plc:u7h3dstby64di67bxaotzxcz';
const COLLECTION = 'is.currents.feed.save';
const OUT = 'src/data/currents.json';
const THUMBS = 'public/currents';
const THUMB_WIDTHS = [480, 720, 960];

async function fetchJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

const exists = (p) => access(p).then(() => true, () => false);

async function fetchThumb(cid) {
  const outs = THUMB_WIDTHS.map((w) => join(THUMBS, `${cid}-${w}.webp`));
  if ((await Promise.all(outs.map(exists))).every(Boolean)) return true;
  const tmp = join(THUMBS, `${cid}.src`);
  try {
    // node's fetch can't reach cdn.bsky.app from every network; curl works
    // feed_fullsize, not feed_thumbnail: the thumbnail caps the long side at
    // 1000px, so portrait saves came out ~500-670px wide and looked mushy on
    // hi-dpi screens once scaled. Fullsize gives the real resolution to
    // downscale from; retry once on a slow/timeout response.
    const url = `https://cdn.bsky.app/img/feed_fullsize/plain/${DID}/${cid}@webp`;
    let ok = false;
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      const { stdout } = await exec('curl', ['-sSL', '-m', '90', '-o', tmp, '-w', '%{http_code}', url]);
      ok = stdout.trim() === '200';
    }
    if (!ok) throw new Error('http failed');
    const buf = await readFileBuf(tmp);
    for (const [i, w] of THUMB_WIDTHS.entries()) {
      const webp = await sharp(buf).resize({ width: w, withoutEnlargement: true }).webp({ quality: w <= 480 ? 66 : w <= 720 ? 66 : 64, effort: 4 }).toBuffer();
      await writeFile(outs[i], webp);
    }
    return true;
  } catch (err) {
    console.warn(`currents: thumb ${cid.slice(0, 12)}… failed (${err.message})`);
    return false;
  } finally {
    await rm(tmp, { force: true });
  }
}

await mkdir(THUMBS, { recursive: true });

let cids = [];
try {
  const doc = await fetchJson(`https://plc.directory/${DID}`);
  const pds = doc.service?.find((s) => s.id.endsWith('atproto_pds'))?.serviceEndpoint;
  if (!pds) throw new Error('no atproto_pds in DID doc');
  let cursor;
  do {
    const q = new URLSearchParams({ repo: DID, collection: COLLECTION, limit: '100', ...(cursor ? { cursor } : {}) });
    const page = await fetchJson(`${pds}/xrpc/com.atproto.repo.listRecords?${q}`);
    for (const rec of page.records || []) {
      const cid = rec.value?.content?.image?.ref?.$link;
      if (cid) cids.push(cid);
    }
    cursor = page.cursor;
  } while (cursor);
  if (!cids.length) throw new Error('empty list');
  await writeFile(OUT, JSON.stringify({ fetchedAt: new Date().toISOString(), cids }, null, 1) + '\n');
  console.log(`currents: ${cids.length} cids snapshotted`);
} catch (err) {
  try {
    cids = JSON.parse(await readFile(OUT, 'utf8')).cids;
    console.warn(`currents: live fetch failed (${err.message}), keeping ${cids.length} cached cids`);
  } catch {
    console.warn(`currents: live fetch failed (${err.message}) and no snapshot exists`);
    process.exit(0);
  }
}

let done = 0;
let missing = 0;
const queue = [...cids];
await Promise.all(
  Array.from({ length: 6 }, async () => {
    while (queue.length) {
      const cid = queue.shift();
      if (await fetchThumb(cid)) done++;
      else missing++;
    }
  }),
);
console.log(`currents: ${done} thumbs ready, ${missing} failed`);
