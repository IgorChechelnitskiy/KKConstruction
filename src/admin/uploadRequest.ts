export type ReportUploadProgress = (percent: number) => void;

export function uploadRequest<T>(
  url: string,
  body: Blob | string,
  headers: Record<string, string>,
  report: ReportUploadProgress,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const fallback = 'Der Upload ist fehlgeschlagen. Melden Sie sich gegebenenfalls erneut an.';
    request.open('POST', url);
    request.responseType = 'json';
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);

    request.upload.onprogress = event => {
      if (event.lengthComputable && event.total > 0) {
        report(Math.min(99, Math.floor(event.loaded / event.total * 100)));
      }
    };
    request.upload.onload = () => report(100);
    request.onload = () => {
      if (request.status >= 200 && request.status < 300 && request.response !== null) {
        resolve(request.response as T);
      } else {
        const error: unknown = request.response?.error;
        reject(new Error(typeof error === 'string' ? error : fallback));
      }
    };
    request.onerror = () => reject(new Error(fallback));
    request.onabort = () => reject(new Error('Der Upload wurde abgebrochen.'));
    request.send(body);
  });
}
