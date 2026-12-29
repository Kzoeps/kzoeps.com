// Turns the full-size originals in media/images into right-sized webp variants
// in public/images and writes src/data/images.json so the markdown renderer can
// emit srcset + width/height for every post image.
import { readdir, stat, mkdir, writeFile } from 'node:fs/promises';
import { join, relative, parse } from 'node:path';
import sharp from 'sharp';

const SRC = 'media/images';
const OUT = 'public/images';
const MANIFEST = 'src/data/images.json';
const WIDTHS = [480, 800, 1200, 2000];
const EXT = /\.(jpe?g|png|webp)$/i;

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (EXT.test(entry.name)) yield path;
  }
}

const manifest = {};
let built = 0;

for await (const file of walk(SRC)) {
  const rel = relative(SRC, file);
  // key matches how markdown references the image: /images/<path with original extension>
  const key = '/images/' + rel.replace(/\\/g, '/');
  const { dir, name } = parse(key);
  const outDir = join(OUT, rel, '..');
  const base = join(dir, name);
  await mkdir(outDir, { recursive: true });

  const meta = await sharp(file).metadata();
  const width = meta.width;
  const height = meta.height;
  const widths = [...new Set([...WIDTHS.filter((w) => w < width), Math.min(width, 2000)])].sort((a, b) => a - b);

  const variants = [];
  for (const w of widths) {
    const out = join(OUT, dir.replace(/^\/images/, ''), `${name}-${w}.webp`);
    variants.push({ w, out });
  }

  const manifestKey = base + '-';
  let fresh = false;
  try {
    const newest = Math.max(...(await Promise.all(variants.map((v) => stat(v.out).then((s) => s.mtimeMs)))));
    const original = (await stat(file)).mtimeMs;
    fresh = newest >= original;
  } catch {}

  if (!fresh) {
    for (const { w, out } of variants) {
      await sharp(file)
        .resize({ width: w, withoutEnlargement: true })
        .webp({ quality: w <= 800 ? 78 : 74, effort: 5 })
        .toFile(out);
    }
    built++;
  }

  manifest[key] = {
    width,
    height,
    base: manifestKey,
    widths: variants.map((v) => v.w),
  };
}

await writeFile(MANIFEST, JSON.stringify(manifest, null, 1) + '\n');
console.log(`images: ${Object.keys(manifest).length} in manifest, ${built} rebuilt`);
