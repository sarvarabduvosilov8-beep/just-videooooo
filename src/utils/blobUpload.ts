import {upload} from '@vercel/blob/client';

/**
 * Uploads a large audio/video blob directly from the browser to Vercel Blob,
 * bypassing Vercel's 4.5 MB serverless function body limit (supports up to 48 MB).
 * The server deletes the temporary blob immediately after Whisper/Telegram completes.
 */
export async function uploadTempBlobToVercel(
  blob: Blob,
  safeAsciiFileName: string,
  mimeType: string,
  onProgress?: (pct: number) => void
): Promise<string> {
  const uniquePrefix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const pathname = `kodlyric-tmp/${uniquePrefix}_${safeAsciiFileName}`;

  const result = await upload(pathname, blob, {
    access: 'public',
    handleUploadUrl: '/api/blob/upload-token',
    contentType: mimeType || 'application/octet-stream',
    multipart: blob.size > 4 * 1024 * 1024,
    onUploadProgress: (evt) => {
      if (onProgress && Number.isFinite(evt.percentage)) {
        onProgress(Math.round(evt.percentage));
      }
    },
  });

  return result.url;
}
