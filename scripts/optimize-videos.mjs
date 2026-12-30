// Transcodes the originals in media/videos into web-ready h264 mp4 plus a
// poster frame under public/videos, and writes src/data/videos.json so markdown
// images pointing at those paths render as <figure><video><figcaption>.
//
// Needs ffmpeg on PATH for new/changed clips. Generated files in public/videos
// are meant to be committed so hosts without ffmpeg (Vercel builders) can just
// serve them; the script skips work that is already up to date.
import { readdir, stat, mkdir, writeFile, readFile, access } from 'node:fs/promises';
import { join, relative, parse } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const SRC = 'media/videos';
const OUT = 'public/videos';
const MANIFEST = 'src/data/videos.json';
const EXT = /\.(mp4|mov|m4v|webm|mkv)$/i;
const MAX_EDGE = 1280;

const exists = (p) => access(p).then(() => true, () => false);

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (EXT.test(entry.name)) yield path;
  }
}

async function ffmpegAvailable() {
  try {
    await exec('ffmpeg', ['-version']);
    return true;
  } catch {
    return false;
  }
}

await mkdir(SRC, { recursive: true });

let previous = {};
try {
  previous = JSON.parse(await readFile(MANIFEST, 'utf8'));
} catch {}

const hasFfmpeg = await ffmpegAvailable();
const manifest = {};
let built = 0;
let skipped = 0;

for await (const file of walk(SRC)) {
  const rel = relative(SRC, file).replace(/\\/g, '/');
  const { dir, name } = parse(rel);
  const outDir = join(OUT, dir);
  const key = '/videos/' + rel; // how markdown references the original

  const base = join(outDir, name);
  const mp4 = `${base}.mp4`;
  const poster = `${base}.jpg`;

  const fresh =
    (await exists(mp4)) &&
    (await exists(poster)) &&
    (await stat(mp4)).mtimeMs >= (await stat(file)).mtimeMs;

  let width = previous[key]?.width ?? 0;
  let height = previous[key]?.height ?? 0;
  let outWidth = width;
  if (hasFfmpeg) {
    const { stdout: probeOut } = await exec('ffprobe', [
      '-v', 'error', '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height:stream_side_data=rotation',
      '-of', 'json', file,
    ]);
    const probe = JSON.parse(probeOut);
    const stream = probe.streams?.[0] ?? {};
    const rot = Math.abs(Number(stream.side_data_list?.[0]?.rotation ?? 0)) % 180;
    let w = Number(stream.width) || 1280;
    let h = Number(stream.height) || 720;
    if (rot === 90) [w, h] = [h, w];
    // long edge capped at 1280, both dimensions even for yuv420p
    const scale = Math.min(1, MAX_EDGE / Math.max(w, h));
    width = Math.round((w * scale) / 2) * 2;
    height = Math.round((h * scale) / 2) * 2;
  }

  if (fresh) {
    skipped++;
  } else if (!hasFfmpeg) {
    throw new Error(
      `videos: ${rel} needs transcoding but ffmpeg is not on PATH. Install ffmpeg or commit the generated files in public/videos.`,
    );
  } else {
    await mkdir(outDir, { recursive: true });

    // h264 mp4: universally playable, faststart for progressive load.
    // CRF 28 at 1280px keeps a phone clip around 1-3 MB for a few seconds.
    await exec('ffmpeg', [
      '-y', '-loglevel', 'error', '-i', file,
      '-vf', `scale=${width}:${height}:flags=lanczos`,
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '28', '-profile:v', 'high',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
      '-c:a', 'aac', '-b:a', '96k', '-ac', '2',
      mp4,
    ]);

    // poster frame one second in (falls back to the first frame for short clips)
    await exec('ffmpeg', [
      '-y', '-loglevel', 'error', '-ss', '1', '-i', file,
      '-frames:v', '1', '-vf', `scale=${width}:${height}:flags=lanczos`,
      '-q:v', '3', poster,
    ]);

    built++;
  }

  manifest[key] = {
    mp4: `/videos/${dir ? dir + '/' : ''}${name}.mp4`,
    poster: `/videos/${dir ? dir + '/' : ''}${name}.jpg`,
    width,
    height,
  };
}

await writeFile(MANIFEST, JSON.stringify(manifest, null, 1) + '\n');
console.log(`videos: ${Object.keys(manifest).length} in manifest, ${built} built, ${skipped} up to date`);
