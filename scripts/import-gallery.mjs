import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const entries = JSON.parse(readFileSync(join(root, 'src/content/gallery.json'), 'utf8'));
const args = process.argv.slice(2);
const targets = new Map([
  ['--staging', 'staging'],
  ['--production', 'production'],
]);
const target = args.length === 0 ? 'local' : targets.get(args[0]);
if (!target || args.length > 1) {
  throw new Error('Usage: node scripts/import-gallery.mjs [--staging|--production]');
}
const configPath = `wrangler.${target}.jsonc`;
const config = JSON.parse(readFileSync(join(root, configPath), 'utf8'));
const bucket = config.r2_buckets.find(entry => entry.binding === 'GALLERY_MEDIA').bucket_name;
const contentTypes = new Map([
  ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.png', 'image/png'],
  ['.webp', 'image/webp'], ['.mp4', 'video/mp4'], ['.webm', 'video/webm'],
]);
const uploads = new Map();
const mediaKeys = new Set();

function addUpload(key) {
  if (typeof key !== 'string' || !/^(?:[\w-]+\/)*[\w.-]+\.[\w]+$/.test(key)) {
    throw new Error(`Invalid gallery file key: ${key}`);
  }
  const path = join(root, 'public/images', key);
  const contentType = contentTypes.get(extname(key).toLowerCase());
  if (!contentType || !statSync(path).isFile()) throw new Error(`Invalid gallery file: ${key}`);
  uploads.set(key, { path, contentType });
  return contentType;
}

function wrangler(...args) {
  execFileSync(process.execPath, [
    join(root, 'node_modules/wrangler/bin/wrangler.js'), ...args, target === 'local' ? '--local' : '--remote', '--config', configPath,
  ], { cwd: root, stdio: 'inherit' });
}

const sql = value => "'" + value.replaceAll("'", "''") + "'";
const rows = entries.map(({ file, poster, alt, origin }, position) => {
  if (mediaKeys.has(file)) throw new Error(`Duplicate gallery entry: ${file}`);
  mediaKeys.add(file);
  const [mediaType] = addUpload(file).split('/');
  if (poster && !addUpload(poster).startsWith('image/')) throw new Error(`Invalid poster: ${poster}`);
  if (typeof alt !== 'string' || !alt.trim() || [...alt.trim()].length > 200 ||
      !['generated', 'edited', 'photo'].includes(origin)) {
    throw new Error(`Invalid gallery metadata: ${file}`);
  }
  return `(${sql(file)}, ${sql(file)}, ${poster ? sql(poster) : 'NULL'}, ${sql(mediaType)}, ${sql(alt)}, ${sql(origin)}, ${position})`;
});

if (rows.length) {
  const temp = mkdtempSync(join(tmpdir(), 'kk-gallery-'));
  try {
    for (const [key, { path, contentType }] of uploads) {
      wrangler('r2', 'object', 'put', `${bucket}/${key}`, '--file', path, '--content-type', contentType);
    }
    const sqlPath = join(temp, 'import.sql');
    writeFileSync(sqlPath, `
      INSERT INTO gallery_media (id, media_key, poster_key, media_type, alt, origin, position)
      VALUES ${rows.join(',\n')}
      ON CONFLICT (media_key) DO UPDATE SET
        poster_key = excluded.poster_key, media_type = excluded.media_type,
        alt = excluded.alt, origin = excluded.origin, position = excluded.position;
    `);
    wrangler('d1', 'execute', 'GALLERY_DB', '--file', sqlPath);
  } finally {
    rmSync(temp, { recursive: true });
  }
}

console.log(`Imported ${rows.length} gallery entries and ${uploads.size} files into ${target}.`);
