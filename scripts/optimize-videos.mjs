// Transcodes the originals in media/videos into web-ready mp4 (+ webm when
// ffmpeg supports it) plus a poster frame, all under public/videos, and writes
// src/data/videos.json so markdown images pointing at those paths render as
// <figure><video><figcaption>.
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
const MAX_WIDTH = 1600;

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
  const webm = `${base}.webm`;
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
    const rot = Math.abs(Number(stream.stream_side_data?.[0]?.rotation ?? 0)) % 180;
    let w = Number(stream.width) || 1280;
    let h = Number(stream.height) || 720;
    if (rot === 90) [w, h] = [h, w];
    outWidth = Math.min(MAX_WIDTH, w);
    width = outWidth;
    height = Math.round((h / w) * outWidth / 2) * 2;
  }

  if (fresh) {
    skipped++;
  } else if (!hasFfmpeg) {
    throw new Error(
      `videos: ${rel} needs transcoding but ffmpeg is not on PATH. Install ffmpeg or commit the generated files in public/videos.`,
    );
  } else {
    await mkdir(outDir, { recursive: true });

    // h264 mp4: universally playable, faststart for progressive load
    await exec('ffmpeg', [
      '-y', '-loglevel', 'error', '-i', file,
      '-vf', `scale=${outWidth}:-2:flags=lanczos`,
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-profile:v', 'high',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
      '-c:a', 'aac', '-b:a', '128k', '-ac', '2',
      mp4,
    ]);

    // poster frame one second in (falls back to the first frame for short clips)
    await exec('ffmpeg', [
      '-y', '-loglevel', 'error', '-ss', '1', '-i', file,
      '-frames:v', '1', '-vf', `scale=${outWidth}:-2:flags=lanczos`,
      '-q:v', '3', poster,
    ]);

    // vp9 webm as a smaller alternative where it's cheap to make
    let hasWebm = false;
    try {
      await exec('ffmpeg', [
        '-y', '-loglevel', 'error', '-i', file,
        '-vf', `scale=${outWidth}:-2:flags=lanczos`,
        '-c:v', 'libvpx-vp9', '-crf', '34', '-b:v', '0', '-row-mt', '1', '-cpu-used', '2',
        '-c:a', 'libopus', '-b:a', '96k',
        webm,
      ]);
      hasWebm = true;
    } catch {
      hasWebm = false;
    }

    built++;
  }

  manifest[key] = {
    mp4: `/videos/${dir ? dir + '/' : ''}${name}.mp4`,
    webm: (await exists(webm)) ? `/videos/${dir ? dir + '/' : ''}${name}.webm` : undefined,
    poster: `/videos/${dir ? dir + '/' : ''}${name}.jpg`,
    width,
    height,
  };
}

await writeFile(MANIFEST, JSON.stringify(manifest, null, 1) + '\n');
console.log(`videos: ${Object.keys(manifest).length} in manifest, ${built} built, ${skipped} up to date`);
