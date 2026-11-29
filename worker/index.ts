import { isAdminRoute, requireAdminAccess, type AdminAccessConfig } from './adminAccess';
import { handleGalleryAdmin } from './galleryAdmin';
import { readGallery } from './galleryData';
import { serveGalleryMedia } from './galleryMedia';

interface Env extends AdminAccessConfig {
  ASSETS: Fetcher;
  GALLERY_DB: D1Database;
  GALLERY_MEDIA: R2Bucket;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    if (isAdminRoute(pathname)) {
      const denied = await requireAdminAccess(request, env);
      if (denied) return denied;
      if (pathname.startsWith('/api/')) {
        return handleGalleryAdmin(request, url, env.GALLERY_DB, env.GALLERY_MEDIA);
      }
      if (pathname === '/admin' || pathname === '/admin/') {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
        }
        url.pathname = '/admin/editor/';
      }
      const asset = await env.ASSETS.fetch(new Request(url, request));
      const response = new Response(asset.body, asset);
      response.headers.set('Cache-Control', 'no-store');
      return response;
    }
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    const mediaPrefix = '/api/gallery/media/';
    if (pathname.startsWith(mediaPrefix)) {
      return serveGalleryMedia(request, env.GALLERY_MEDIA, env.GALLERY_DB, pathname.slice(mediaPrefix.length));
    }
    if (pathname !== '/api/gallery') return Response.json({ error: 'Not found' }, { status: 404 });
    if (request.method !== 'GET') {
      return Response.json({ error: 'Method not allowed' }, { status: 405, headers: { Allow: 'GET' } });
    }

    try {
      return Response.json(await readGallery(env.GALLERY_DB), { headers: { 'Cache-Control': 'no-store' } });
    } catch (error) {
      console.error('Gallery query failed', error);
      return Response.json({ error: 'Gallery unavailable' }, { status: 503 });
    }
  },
} satisfies ExportedHandler<Env>;
