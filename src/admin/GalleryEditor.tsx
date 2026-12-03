import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { galleryOrigins, isGalleryVideo, maxGalleryVideoBytes, type GalleryPhoto } from '../content/galleryTypes';
import { uploadRequest, type ReportUploadProgress } from './uploadRequest';

const hosted = import.meta.env.PROD;
const galleryEndpoint = hosted ? '/api/admin/gallery' : '/admin/gallery';
const mediaUrl = (file: string) => hosted ? `/api/gallery/media/${encodeURIComponent(file)}` : `/images/${file}`;

async function checkResponse(response: Response) {
  if (response.ok && (response.status === 204 || response.headers.get('Content-Type')?.includes('application/json'))) return;
  const result = await response.json().catch(() => null);
  throw new Error(result?.error ?? 'Die Galerie-Anfrage ist fehlgeschlagen. Melden Sie sich gegebenenfalls erneut an.');
}

async function galleryRequest(operation?: Record<string, unknown>): Promise<GalleryPhoto[]> {
  const response = await fetch(galleryEndpoint, operation ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(operation),
  } : undefined);
  await checkResponse(response);
  return response.json();
}

async function uploadHostedMedia(file: File, video: boolean, report: ReportUploadProgress) {
  const contentType = video ? (/\.webm$/i.test(file.name) ? 'video/webm' : 'video/mp4') : file.type;
  const { file: key } = await uploadRequest<{ file: string }>(
    `${galleryEndpoint}/${video ? 'video' : 'image'}`, file, { 'Content-Type': contentType }, report,
  );
  return key;
}

async function uploadHostedPoster(file: string, poster: Blob) {
  const response = await fetch(`${galleryEndpoint}/poster?file=${encodeURIComponent(file)}`, {
    method: 'POST', headers: { 'Content-Type': poster.type }, body: poster,
  });
  await checkResponse(response);
}

function captureVideoPoster(file: File): Promise<Blob | null> {
  const video = document.createElement('video');
  const url = URL.createObjectURL(file);
  return new Promise(resolve => {
    let finished = false;
    const finish = (poster: Blob | null) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeout);
      URL.revokeObjectURL(url);
      video.removeAttribute('src');
      video.load();
      resolve(poster);
    };
    const timeout = window.setTimeout(() => finish(null), 4000);
    video.preload = 'auto';
    video.muted = true;
    video.addEventListener('error', () => finish(null), { once: true });
    video.addEventListener('loadeddata', () => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(video.videoWidth, 480);
      canvas.height = Math.round(canvas.width * video.videoHeight / video.videoWidth);
      const context = canvas.getContext('2d');
      if (!context || !canvas.width || !canvas.height) return finish(null);
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(finish, 'image/jpeg', .78);
    }, { once: true });
    video.src = url;
  });
}

async function sendVideo(file: File, report: ReportUploadProgress): Promise<GalleryPhoto[]> {
  const poster = await captureVideoPoster(file);
  return uploadRequest('/admin/gallery/video', poster ? new Blob([poster, file]) : file, {
    'Content-Type': /\.webm$/i.test(file.name) ? 'video/webm' : 'video/mp4',
    'X-Gallery-Poster-Size': String(poster?.size ?? 0),
  }, report);
}

function uploadLocalImages(images: string[], report: ReportUploadProgress) {
  return uploadRequest<GalleryPhoto[]>(galleryEndpoint, JSON.stringify({ action: 'add', images }), {
    'Content-Type': 'application/json',
  }, report);
}

function encodeImage(image: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('Das Bild konnte nicht gelesen werden.'));
    reader.readAsDataURL(image);
  });
}

function OriginOptions({ file }: { file: string }) {
  return Object.entries(galleryOrigins).map(([value, label]) => (
    <option key={value} value={value}>{value === 'photo' && isGalleryVideo(file) ? 'Video' : label}</option>
  ));
}

function GalleryEditor() {
  const [photos, setPhotos] = useState<GalleryPhoto[]>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [selectedImages, setSelectedImages] = useState<File[]>([]);
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);
  const [uploadProgress, setUploadProgress] = useState<{ label: string; percent?: number }>();
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const [photoToDelete, setPhotoToDelete] = useState<GalleryPhoto>();

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(''), 2000);
    return () => window.clearTimeout(timer);
  }, [message]);

  useEffect(() => {
    const urls = selectedImages.map(image => URL.createObjectURL(image));
    setPreviewUrls(urls);
    return () => urls.forEach(url => URL.revokeObjectURL(url));
  }, [selectedImages]);

  useEffect(() => {
    void galleryRequest().then(setPhotos).catch(failure => setError(failure.message));
  }, []);

  async function save(request: () => Promise<GalleryPhoto[]>, success: string) {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      setPhotos(await request());
      setMessage(success);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Die Änderung konnte nicht gespeichert werden.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function upload(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!selectedImages.length) return;
    const total = selectedImages.length;
    function trackUpload(label: string): ReportUploadProgress {
      setUploadProgress({ label });
      return percent => setUploadProgress({ label, percent });
    }

    const queue = [...selectedImages].reverse().entries();
    const saved = await save(async () => {
      if (hosted) {
        let gallery = photos ?? [];
        let posterFailed = false;
        for (const [index, file] of queue) {
          const report = trackUpload(`Datei ${index + 1} von ${total}`);
          const video = isGalleryVideo(file.name);
          const poster = video ? await captureVideoPoster(file) : null;
          const key = await uploadHostedMedia(file, video, report);
          setSelectedImages(files => files.filter(selected => selected !== file));
          if (poster) {
            try {
              await uploadHostedPoster(key, poster);
            } catch {
              posterFailed = true;
            }
          }
          gallery = await galleryRequest();
          setPhotos(gallery);
        }
        if (posterFailed) setError('Mindestens eine Videovorschau konnte nicht gespeichert werden.');
        return gallery;
      }
      if (!selectedImages.some(file => isGalleryVideo(file.name))) {
        const report = trackUpload(`Dateien: ${total}`);
        return uploadLocalImages(await Promise.all(selectedImages.map(encodeImage)), report);
      }
      let gallery: GalleryPhoto[] = [];
      // Each saved item is prepended by the server.
      for (const [index, file] of queue) {
        const report = trackUpload(`Datei ${index + 1} von ${total}`);
        gallery = isGalleryVideo(file.name)
          ? await sendVideo(file, report)
          : await uploadLocalImages([await encodeImage(file)], report);
        setPhotos(gallery);
        setSelectedImages(files => files.filter(selected => selected !== file));
      }
      return gallery;
    }, 'Dateien hinzugefügt.');
    setUploadProgress(undefined);
    if (saved) {
      form.reset();
      setSelectedImages([]);
    }
  }

  function edit(event: SubmitEvent<HTMLFormElement>, file: string) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void save(() => galleryRequest({ action: 'edit', file, alt: fields.get('alt'), origin: fields.get('origin') }), 'Bilddaten gespeichert.');
  }

  return (
    <main className="wrap section legal-page gallery-editor">
      <a className="button gallery-editor-back" href="/"><span aria-hidden="true" />Zur Startseite</a>
      <h1>Galerie bearbeiten</h1>
      <p>{hosted ? 'Die Änderungen werden direkt in der Online-Galerie gespeichert.' : 'Die Änderungen werden in diesem Projekt gespeichert.'}</p>
      {message && <div className="form-toast form-toast-success">
        <p role="status">{message}</p>
        <button type="button" aria-label="Meldung schließen" onClick={() => setMessage('')}>×</button>
      </div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <form className="form-card gallery-upload" onSubmit={upload}>
        <fieldset disabled={busy || !photos}>
          <legend className="gallery-upload-heading">
            <span>Dateien hinzufügen</span>
            <span id="gallery-upload-help">Bis zu 5 Dateien. Bilder: JPEG, PNG oder WebP (5 MB). Videos: MP4 oder WebM (100 MB).</span>
          </legend>
          <label className="gallery-upload-file">
            {selectedImages.length > 0 && <span aria-hidden="true">Dateien auswählen</span>}
            <input type="file" aria-label="Dateien auswählen" aria-describedby="gallery-upload-help"
              accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,.mp4,.webm" multiple onChange={event => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = '';
              if (files.length === 0) return;
              if (selectedImages.length + files.length > 5) {
                setError('Bitte wählen Sie höchstens 5 Dateien aus.');
                return;
              }
              const oversized = files.find(file => file.size > (isGalleryVideo(file.name) ? maxGalleryVideoBytes : 5 * 1024 * 1024));
              if (oversized) {
                setError(isGalleryVideo(oversized.name) ? 'Videos dürfen höchstens 100 MB groß sein.' : 'Bilder dürfen höchstens 5 MB groß sein.');
                return;
              }
              setError('');
              setSelectedImages(images => [...images, ...files]);
            }} />
          </label>
          {selectedImages.length > 0 && (
            <ul className="gallery-upload-previews">
              {selectedImages.map((image, index) => (
                <li key={index}>
                  {previewUrls[index] && (isGalleryVideo(image.name)
                    ? <video className="gallery-upload-preview" src={previewUrls[index]} controls playsInline preload="metadata" aria-label={image.name} />
                    : <img className="gallery-upload-preview" src={previewUrls[index]} alt={image.name} />)}
                  <button className="gallery-preview-remove" type="button" aria-label={image.name + ' entfernen'}
                    onClick={() => setSelectedImages(images => images.filter((_, position) => position !== index))}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button className="button" disabled={!selectedImages.length}>Dateien hochladen</button>
          {uploadProgress && (
            <div className="gallery-upload-progress">
              <div className="gallery-upload-progress-label">
                <span role="status">{uploadProgress.label} · {uploadProgress.percent === undefined
                  ? 'Wird vorbereitet …'
                  : uploadProgress.percent === 100 ? 'Wird gespeichert …' : 'Wird hochgeladen …'}</span>
                {uploadProgress.percent !== undefined && <span aria-hidden="true">{uploadProgress.percent} %</span>}
              </div>
              <progress max={100} value={uploadProgress.percent} aria-label={`Uploadfortschritt: ${uploadProgress.label}`} />
            </div>
          )}
        </fieldset>
      </form>
      <h2>Bilder in der Galerie</h2>
      {photos?.length === 0 && <p>Die Galerie ist leer.</p>}
      <ol className="gallery-editor-list">
        {photos?.map(({ file, alt, origin, poster }, index) => (
          <li key={file}>
            {isGalleryVideo(file) && !poster ? (
              <video className="gallery-video-thumbnail" src={mediaUrl(file) + '#t=0.1'} preload="auto" muted playsInline aria-label={alt} />
            ) : <img src={mediaUrl(poster ?? file)} alt={alt} loading="lazy" />}
            <form className="form-card" onSubmit={event => edit(event, file)}>
              <fieldset disabled={busy}>
                <label>Alternativtext<input name="alt" defaultValue={alt} maxLength={200} required /></label>
                <label>Bildherkunft<select name="origin" defaultValue={origin}><OriginOptions file={file} /></select></label>
                <div className="gallery-editor-actions">
                  <button type="submit">Speichern</button>
                  <button type="button" disabled={index === 0} onClick={() => void save(() => galleryRequest({ action: 'move', file, direction: -1 }), 'Reihenfolge gespeichert.')}>Nach oben</button>
                  <button type="button" disabled={index === photos.length - 1} onClick={() => void save(() => galleryRequest({ action: 'move', file, direction: 1 }), 'Reihenfolge gespeichert.')}>Nach unten</button>
                  <button type="button" onClick={() => {
                    setPhotoToDelete({ file, alt, origin });
                    deleteDialog.current?.showModal();
                  }}>Entfernen</button>
                </div>
              </fieldset>
            </form>
          </li>
        ))}
      </ol>
      <dialog ref={deleteDialog} className="gallery-delete-dialog" aria-labelledby="gallery-delete-title"
        aria-describedby="gallery-delete-description" onClose={() => setPhotoToDelete(undefined)}
        onClick={event => {
          if (event.target !== event.currentTarget) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX >= bounds.right ||
            event.clientY < bounds.top || event.clientY >= bounds.bottom) {
            event.currentTarget.close();
          }
        }}>
        <button className="gallery-preview-remove gallery-delete-close" type="button" aria-label="Dialog schließen"
          onClick={() => deleteDialog.current?.close()}>×</button>
        <h2 id="gallery-delete-title">Bild entfernen?</h2>
        <p id="gallery-delete-description">Das Bild wird aus der Galerie entfernt.</p>
        {photoToDelete && !isGalleryVideo(photoToDelete.file) && <img src={mediaUrl(photoToDelete.file)} alt={photoToDelete.alt} />}
        <div className="gallery-editor-actions">
          <button type="button" autoFocus onClick={() => deleteDialog.current?.close()}>Abbrechen</button>
          <button className="gallery-delete-confirm" type="button" onClick={() => {
            if (!photoToDelete) return;
            const { file } = photoToDelete;
            deleteDialog.current?.close();
            void save(() => galleryRequest({ action: 'remove', file }), 'Datei aus der Galerie entfernt.');
          }}>Bild entfernen</button>
        </div>
      </dialog>
    </main>
  );
}

const root = document.getElementById('admin-root');
if (root) createRoot(root).render(<GalleryEditor />);
