import { maxGalleryVideoBytes } from '../src/content/galleryTypes';

const maxImageBytes = 5 * 1024 * 1024;
const formats = new Map([
  ['image/jpeg', { extension: 'jpg', signature: [255, 216, 255], offset: 0 }],
  ['image/png', { extension: 'png', signature: [137, 80, 78, 71, 13, 10, 26, 10], offset: 0 }],
  ['image/webp', { extension: 'webp', signature: [87, 69, 66, 80], offset: 8 }],
  ['video/mp4', { extension: 'mp4', signature: [102, 116, 121, 112], offset: 4 }],
  ['video/webm', { extension: 'webm', signature: [26, 69, 223, 163], offset: 0 }],
]);

export class GalleryRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function storeUpload(request: Request, bucket: R2Bucket, baseKey: string, kind: 'image' | 'video') {
  const contentType = request.headers.get('Content-Type') ?? '';
  const format = formats.get(contentType);
  if (!format || !contentType.startsWith(kind + '/')) {
    throw new GalleryRequestError(415, 'Dieses Dateiformat wird nicht unterstützt.');
  }
  const lengthHeader = request.headers.get('Content-Length');
  const length = Number(lengthHeader);
  const headerSize = Math.max(12, format.offset + format.signature.length);
  if (!lengthHeader || !/^\d+$/.test(lengthHeader)) {
    throw new GalleryRequestError(411, 'Die Dateigröße fehlt.');
  }
  if (length > (kind === 'video' ? maxGalleryVideoBytes : maxImageBytes)) {
    throw new GalleryRequestError(413, 'Die Datei ist zu groß.');
  }
  if (length < headerSize || !request.body) {
    throw new GalleryRequestError(400, 'Die Datei ist ungültig.');
  }

  const reader = request.body.getReader();
  const prefix: Uint8Array[] = [];
  const header = new Uint8Array(headerSize);
  let filled = 0;
  try {
    while (filled < headerSize) {
      const { done, value } = await reader.read();
      if (done) throw new GalleryRequestError(400, 'Die Datei ist unvollständig.');
      prefix.push(value);
      const part = value.subarray(0, headerSize - filled);
      header.set(part, filled);
      filled += part.length;
    }
    const validSignature = format.signature.every((byte, i) => header[format.offset + i] === byte);
    const validWebp = format.extension !== 'webp' ||
      [82, 73, 70, 70].every((byte, i) => header[i] === byte);
    if (!validSignature || !validWebp) {
      throw new GalleryRequestError(400, 'Die Datei entspricht dem angegebenen Format nicht.');
    }

    const source = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const chunk = prefix.shift();
        if (chunk) {
          controller.enqueue(chunk);
          return;
        }
        const { value, done } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      },
      cancel: reason => reader.cancel(reason),
    });
    const stream = new FixedLengthStream(length);
    const key = `${baseKey}.${format.extension}`;
    const streaming = source.pipeTo(stream.writable);
    const upload = bucket.put(key, stream.readable, { httpMetadata: { contentType } }).catch(async error => {
      await reader.cancel(error).catch(() => {});
      throw error;
    });
    await Promise.all([streaming, upload]);
    return key;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
