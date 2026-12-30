// Fails the build if the site drifts away from "lean": total output size,
// single-asset weight and per-asset counts. Tune deliberately, not casually.
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

const DIST = 'dist';
const LIMITS = {
  totalMB: 40,
  largestAssetKB: 3200,
  htmlFiles: 60,
};

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}

let total = 0;
let largest = { size: 0, path: '' };
let html = 0;
for await (const file of walk(DIST)) {
  const { size } = await stat(file);
  total += size;
  if (size > largest.size) largest = { size, path: file };
  if (file.endsWith('.html')) html++;
}

const failures = [];
if (total / 1e6 > LIMITS.totalMB) failures.push(`dist is ${(total / 1e6).toFixed(1)} MB (limit ${LIMITS.totalMB} MB)`);
if (largest.size / 1024 > LIMITS.largestAssetKB) failures.push(`largest asset ${largest.path} is ${(largest.size / 1024) | 0} KB (limit ${LIMITS.largestAssetKB} KB)`);
if (html > LIMITS.htmlFiles) failures.push(`${html} HTML pages (limit ${LIMITS.htmlFiles})`);

console.log(`budget: ${(total / 1e6).toFixed(1)} MB total, largest ${(largest.size / 1024) | 0} KB (${largest.path}), ${html} pages`);
if (failures.length) {
  console.error('budget exceeded:\n - ' + failures.join('\n - '));
  process.exit(1);
}
