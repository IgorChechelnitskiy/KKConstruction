import { galleryOrigins, type GalleryOrigin } from '../src/content/galleryTypes';
import { readGallery } from './galleryData';
import { GalleryRequestError, storeUpload } from './galleryUpload';

const galleryPath = '/api/admin/gallery';
const headers = { 'Cache-Control': 'no-store' };
const hostedVideoKey = /^hosted\/([a-f0-9-]{36})\.(?:mp4|webm)$/;

function galleryError(status: number, error: string, allow?: string) {
  return Response.json({ error }, { status, headers: allow ? { ...headers, Allow: allow } : headers });
}

async function deleteObjects(bucket: R2Bucket, keys: string[]) {
  if (!keys.length) return;
  try {
    await bucket.delete(keys);
  } catch (error) {
    console.error('Gallery object cleanup failed', keys, error);
  }
}

async function mutateGallery(request: Request, db: D1Database, bucket: R2Bucket) {
  if (request.headers.get('Content-Type') !== 'application/json') {
    throw new GalleryRequestError(415, 'Ungültiges Anfrageformat.');
  }
  // Metadata operations are small. Read only a bounded amount, including for chunked requests.
  const reader = request.body?.getReader();
  const decoder = new TextDecoder();
  let json = '';
  let size = 0;
  try {
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 4096) throw new GalleryRequestError(413, 'Die Anfrage ist zu groß.');
        json += decoder.decode(value, { stream: true });
      }
    }
  } finally {
    await reader?.cancel().catch(() => {});
    reader?.releaseLock();
  }
  let operation: Record<string, unknown> | null;
  try {
    operation = JSON.parse(json + decoder.decode());
  } catch {
    throw new GalleryRequestError(400, 'Ungültige Anfrage.');
  }
  if (!operation || typeof operation.file !== 'string' || operation.file.length > 512) {
    throw new GalleryRequestError(400, 'Ungültige Datei.');
  }
  const { action, file } = operation;
  if (action === 'remove') {
    const removed = await db.prepare(`
      DELETE FROM gallery_media WHERE media_key = ?
      RETURNING media_key AS mediaKey, poster_key AS posterKey
    `).bind(file).first<{ mediaKey: string; posterKey: string | null }>();
    if (!removed) throw new GalleryRequestError(409, 'Die Datei wurde bereits entfernt.');
    const unused: string[] = [];
    for (const key of new Set([removed.mediaKey, removed.posterKey])) {
      if (key && !await db.prepare('SELECT 1 FROM gallery_media WHERE media_key = ? OR poster_key = ? LIMIT 1')
        .bind(key, key).first()) unused.push(key);
    }
    await deleteObjects(bucket, unused);
    return;
  }
  if (action === 'edit') {
    const alt = typeof operation.alt === 'string' ? operation.alt.trim() : '';
    const origin = operation.origin;
    if (!alt || alt.length > 200 || typeof origin !== 'string' || !Object.hasOwn(galleryOrigins, origin)) {
      throw new GalleryRequestError(400, 'Bitte geben Sie einen Alternativtext und die Herkunft an.');
    }
    const result = await db.prepare('UPDATE gallery_media SET alt = ?, origin = ? WHERE media_key = ?')
      .bind(alt, origin as GalleryOrigin, file).run();
    if (!result.meta.changes) throw new GalleryRequestError(409, 'Die Datei wurde bereits entfernt.');
    return;
  }
  if (action === 'move' && (operation.direction === -1 || operation.direction === 1)) {
    const result = await db.prepare(`
      WITH ranked AS MATERIALIZED (
        SELECT id, media_key, ROW_NUMBER() OVER (ORDER BY position, id) - 1 AS rank FROM gallery_media
      ), target AS MATERIALIZED (
        SELECT a.id AS first, b.id AS second, a.rank AS first_rank, b.rank AS second_rank
        FROM ranked a JOIN ranked b ON b.rank = a.rank + ? WHERE a.media_key = ?
      )
      UPDATE gallery_media SET position = (
        SELECT CASE
          WHEN ranked.id = target.first THEN target.second_rank
          WHEN ranked.id = target.second THEN target.first_rank
          ELSE ranked.rank END
        FROM ranked CROSS JOIN target WHERE ranked.id = gallery_media.id
      ) WHERE EXISTS (SELECT 1 FROM target)
    `).bind(operation.direction, file).run();
    if (!result.meta.changes) throw new GalleryRequestError(409, 'Die Datei kann nicht verschoben werden.');
    return;
  }
  throw new GalleryRequestError(400, 'Unbekannte Aktion.');
}

async function uploadMedia(request: Request, db: D1Database, bucket: R2Bucket, kind: 'image' | 'video') {
  const id = crypto.randomUUID();
  const file = await storeUpload(request, bucket, `hosted/${id}`, kind);
  try {
    await db.batch([
      db.prepare('UPDATE gallery_media SET position = position + 1'),
      db.prepare(`
        INSERT INTO gallery_media (id, media_key, media_type, alt, origin, position)
        VALUES (?, ?, ?, ?, 'photo', 0)
      `).bind(id, file, kind, kind === 'video' ? 'Galerievideo' : 'Galeriefoto'),
    ]);
  } catch (error) {
    await deleteObjects(bucket, [file]);
    throw error;
  }
  return file;
}

async function uploadPoster(request: Request, url: URL, db: D1Database, bucket: R2Bucket) {
  const file = url.searchParams.get('file') ?? '';
  if (!hostedVideoKey.test(file)) throw new GalleryRequestError(400, 'Ungültiges Video.');
  const poster = await storeUpload(request, bucket, `hosted/${crypto.randomUUID()}-poster`, 'image');
  try {
    const result = await db.prepare(`
      UPDATE gallery_media SET poster_key = ?
      WHERE media_key = ? AND media_type = 'video' AND poster_key IS NULL
    `).bind(poster, file).run();
    if (!result.meta.changes) throw new GalleryRequestError(409, 'Das Video fehlt oder hat bereits eine Vorschau.');
  } catch (error) {
    await deleteObjects(bucket, [poster]);
    throw error;
  }
}

export async function handleGalleryAdmin(request: Request, url: URL, db: D1Database, bucket: R2Bucket) {
  const { pathname, origin } = url;
  const isGallery = pathname === galleryPath;
  const isImage = pathname === galleryPath + '/image';
  const isVideo = pathname === galleryPath + '/video';
  const isPoster = pathname === galleryPath + '/poster';
  if (!isGallery && !isImage && !isVideo && !isPoster) return galleryError(404, 'Nicht gefunden.');
  if (!(request.method === 'POST' || (isGallery && request.method === 'GET'))) {
    return galleryError(405, 'Methode nicht erlaubt.', isGallery ? 'GET, POST' : 'POST');
  }
  if (request.method === 'POST' && request.headers.get('Origin') !== origin) {
    return galleryError(403, 'Nur Anfragen von der Admin-Seite sind erlaubt.');
  }
  try {
    if (request.method === 'POST') {
      if (isImage || isVideo) {
        const file = await uploadMedia(request, db, bucket, isVideo ? 'video' : 'image');
        return Response.json({ file }, { status: 201, headers });
      }
      if (isPoster) {
        await uploadPoster(request, url, db, bucket);
        return new Response(null, { status: 204, headers });
      }
      await mutateGallery(request, db, bucket);
    }
    const entries = await readGallery(db);
    return Response.json(entries.map(({ mediaKey, posterKey, alt, origin }) => ({
      file: mediaKey, poster: posterKey ?? undefined, alt, origin,
    })), { headers });
  } catch (error) {
    if (error instanceof GalleryRequestError) return galleryError(error.status, error.message);
    console.error('Hosted gallery operation failed', error);
    return galleryError(500, 'Die Galerie konnte nicht gespeichert oder geladen werden.');
  }
}
