import type { GalleryOrigin } from '../src/content/galleryTypes';

export interface GalleryMedia {
  id: string;
  mediaKey: string;
  posterKey: string | null;
  mediaType: 'image' | 'video';
  alt: string;
  origin: GalleryOrigin;
  position: number;
}

export async function readGallery(db: D1Database) {
  const { results } = await db.prepare(`
    SELECT id, media_key AS mediaKey, poster_key AS posterKey, media_type AS mediaType,
           alt, origin, position
    FROM gallery_media
    ORDER BY position, id
  `).all<GalleryMedia>();
  return results;
}
