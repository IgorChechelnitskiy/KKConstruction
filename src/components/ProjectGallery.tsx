import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { A11y, Keyboard, Navigation, Pagination } from 'swiper/modules';
import { Swiper, SwiperSlide } from 'swiper/react';
import 'swiper/css';
import 'swiper/css/navigation';
import 'swiper/css/pagination';
import { gallery as bundledGallery, projectImage, sectionIds } from '../content/landingPage';
import { galleryOrigins, isGalleryVideo, type GalleryOrigin } from '../content/galleryTypes';

type GalleryEntry = {
  file: string;
  poster?: string;
  alt: string;
  origin: GalleryOrigin;
  video: boolean;
};

type GalleryResponseEntry = {
  mediaKey: string;
  posterKey: string | null;
  mediaType: 'image' | 'video';
  alt: string;
  origin: GalleryOrigin;
};

const localGallery = bundledGallery.map(({ file, poster, alt, origin }): GalleryEntry => ({
  file: projectImage(file),
  poster: poster ? projectImage(poster) : undefined,
  alt,
  origin,
  video: isGalleryVideo(file),
}));

const mediaUrl = (key: string) => `/api/gallery/media/${encodeURIComponent(key)}`;

function isBackdropClick(event: MouseEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget) return false;
  const bounds = event.currentTarget.getBoundingClientRect();
  return event.clientX < bounds.left || event.clientX >= bounds.right ||
    event.clientY < bounds.top || event.clientY >= bounds.bottom;
}

export function ProjectGallery() {
  const [loadedGallery, setLoadedGallery] = useState(localGallery);
  const [dialogGallery, setDialogGallery] = useState<GalleryEntry[] | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [activePhoto, setActivePhoto] = useState(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const startedOnBackdrop = useRef(false);
  const gallery = dialogGallery ?? loadedGallery;
  const photo = gallery[activePhoto];

  useEffect(() => {
    const controller = new AbortController();
    async function loadGallery() {
      try {
        const response = await fetch('/api/gallery', { signal: controller.signal });
        if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json')) return;
        const entries: GalleryResponseEntry[] = await response.json();
        if (!controller.signal.aborted) {
          setLoadedGallery(entries.map(({ mediaKey, posterKey, mediaType, alt, origin }) => ({
            file: mediaUrl(mediaKey),
            poster: posterKey ? mediaUrl(posterKey) : undefined,
            video: mediaType === 'video',
            alt,
            origin,
          })));
        }
      } catch {
        // Keep the bundled gallery when the API is unavailable.
      }
    }
    void loadGallery();
    return () => controller.abort();
  }, []);

  function movePhoto(direction: number) {
    setActivePhoto(index => (index + direction + gallery.length) % gallery.length);
  }

  function renderPhoto({ file, alt, origin, poster, video }: GalleryEntry, index: number) {
    return (
      <button key={file} type="button" className="project-photo" aria-haspopup="dialog"
        aria-label={`${video ? 'Video ansehen' : 'Bild vergrößern'}: ${alt}`} onClick={() => {
          flushSync(() => {
            setDialogGallery(gallery);
            setActivePhoto(index);
          });
          dialogRef.current?.showModal();
          if (video) void videoRef.current?.play().catch(() => {
            // Leave the playback controls available if the browser blocks play().
          });
        }}>
        {video && !poster ? (
          <video className="gallery-video-thumbnail" src={file + '#t=0.1'} preload="auto" muted playsInline aria-hidden="true" />
        ) : <img src={poster ?? file} alt="" loading="lazy" />}
        {video && <span className="gallery-video-play" aria-hidden="true">▶</span>}
        <span className="gallery-photo-origin">{galleryOrigins[origin]}</span>
      </button>
    );
  }

  return (
    <section className="gallery-section" id={sectionIds.visualizations} aria-labelledby="visualizations-title" aria-describedby="visualizations-note" lang="de">
      <div className="wrap section">
        <span className="eyebrow">Visualisierungen</span>
        <h2 id="visualizations-title">Architektur &amp; Raumkonzepte</h2>
        {gallery.length === 0 && <p className="gallery-image-note">Derzeit sind keine Visualisierungen verfügbar.</p>}
        <div id="visualizations-images">
          {gallery.length > 0 && (!expanded ? (
            <Swiper
              modules={[A11y, Keyboard, Navigation, Pagination]}
              a11y={{ containerMessage: 'Architektur & Raumkonzepte', prevSlideMessage: 'Vorheriges Bild', nextSlideMessage: 'Nächstes Bild' }}
              slidesPerView={3}
              spaceBetween={8}
              breakpoints={{ 601: { spaceBetween: 16 }, 1025: { slidesPerView: 4, spaceBetween: 16 } }}
              keyboard={{ enabled: true }}
              navigation
              pagination={{ clickable: true }}
              watchOverflow
              rewind
            >
              {gallery.map((entry, index) => (
                <SwiperSlide key={entry.file}>
                  {renderPhoto(entry, index)}
                </SwiperSlide>
              ))}
            </Swiper>
          ) : (
            <div className="project-grid project-grid-expanded">
              {gallery.map(renderPhoto)}
            </div>
          ))}
        </div>
        {gallery.length > 0 && <button
          className="project-gallery-toggle"
          type="button"
          aria-expanded={expanded}
          aria-controls="visualizations-images"
          onClick={() => setExpanded(previous => !previous)}
        >
          {expanded ? 'Kompakte Ansicht anzeigen' : 'Alle Visualisierungen ansehen'}
        </button>}
        <p className="visualizations-note" id="visualizations-note">
          Die gezeigten Bilder dienen der Veranschaulichung möglicher Bau- und Gestaltungskonzepte. Sie stellen keine tatsächlich von KK Construction GbR ausgeführten Referenzprojekte dar.
        </p>
        {photo && <dialog ref={dialogRef} className="project-dialog" aria-label="Visualisierungen"
          onClose={() => {
            videoRef.current?.pause();
            setDialogGallery(null);
            setActivePhoto(0);
          }}
          onPointerDown={event => { startedOnBackdrop.current = isBackdropClick(event); }}
          onClick={event => {
            if (startedOnBackdrop.current && isBackdropClick(event)) event.currentTarget.close();
            startedOnBackdrop.current = false;
          }}
          onKeyDown={event => {
            if (event.target === videoRef.current) return;
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault();
              event.stopPropagation();
              movePhoto(event.key === 'ArrowLeft' ? -1 : 1);
            }
          }}>
          <div className="project-dialog-header">
            <span className="gallery-image-note">{galleryOrigins[photo.origin]}</span>
            <button type="button" autoFocus aria-label="Galerie schließen" onClick={() => dialogRef.current?.close()}>×</button>
          </div>
          {photo.video ? (
            <video key={photo.file} ref={videoRef} className="project-dialog-image" src={photo.file}
              poster={photo.poster} aria-label={photo.alt} controls playsInline preload="none" />
          ) : <img className="project-dialog-image" src={photo.file} alt={photo.alt} loading="lazy" />}
          {gallery.length > 1 && <div className="project-dialog-controls">
            <button type="button" aria-label="Vorheriges Bild" onClick={() => movePhoto(-1)}>‹</button>
            <span role="status">{activePhoto + 1} / {gallery.length}</span>
            <button type="button" aria-label="Nächstes Bild" onClick={() => movePhoto(1)}>›</button>
          </div>}
        </dialog>}
      </div>
    </section>
  );
}
