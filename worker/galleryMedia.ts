function resolveRange(value: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value);
  if (!match || size === 0) return null;
  const [, first, last] = match;
  if (!first) {
    const length = Math.min(Number(last), size);
    return length > 0 ? { offset: size - length, length } : null;
  }
  const offset = Number(first);
  const end = last ? Math.min(Number(last), size - 1) : size - 1;
  return offset <= end ? { offset, length: end - offset + 1 } : null;
}

export async function serveGalleryMedia(request: Request, bucket: R2Bucket, db: D1Database, encodedKey: string) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  }

  let key: string;
  try {
    key = decodeURIComponent(encodedKey);
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!key || key.length > 512) return new Response(null, { status: 404 });
  const reference = await db.prepare('SELECT 1 FROM gallery_media WHERE media_key = ? OR poster_key = ? LIMIT 1')
    .bind(key, key).first();
  if (!reference) return new Response(null, { status: 404 });

  const rangeHeader = request.method === 'GET' ? request.headers.get('Range') : null;
  const metadata = rangeHeader || request.method === 'HEAD' ? await bucket.head(key) : null;
  if ((rangeHeader || request.method === 'HEAD') && !metadata) return new Response(null, { status: 404 });
  const ifRange = request.headers.get('If-Range');
  const useRange = rangeHeader && metadata && (!ifRange || ifRange === metadata.httpEtag);
  const range = useRange ? resolveRange(rangeHeader, metadata.size) : null;
  if (useRange && !range) {
    return new Response(null, {
      status: 416,
      headers: { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes */${metadata.size}` },
    });
  }

  const object = request.method === 'GET'
    ? await bucket.get(key, range ? { range } : undefined)
    : null;
  const media = request.method === 'GET' ? object : metadata;
  if (!media) return new Response(null, { status: 404 });
  const headers = new Headers();
  media.writeHttpMetadata(headers);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/octet-stream');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Accept-Ranges', 'bytes');
  headers.set('ETag', media.httpEtag);
  headers.set('Cache-Control', 'public, no-cache');
  headers.set('Content-Length', String(range?.length ?? media.size));
  if (range) {
    headers.set('Content-Range', `bytes ${range.offset}-${range.offset + range.length - 1}/${media.size}`);
  }
  return new Response(object?.body, { status: range ? 206 : 200, headers });
}
