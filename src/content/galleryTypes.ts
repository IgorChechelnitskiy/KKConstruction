export const galleryOrigins = {
  generated: 'KI-generiert',
  edited: 'KI-bearbeitet',
  photo: 'Foto',
} as const;

export type GalleryOrigin = keyof typeof galleryOrigins;
export const maxGalleryVideoBytes = 100_000_000;

export type GalleryPhoto = {
  file: string;
  alt: string;
  origin: GalleryOrigin;
  poster?: string;
};

export function isGalleryVideo(file: string) {
  return /\.(?:mp4|webm)$/i.test(file);
}
