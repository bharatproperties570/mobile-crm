export const VIDEO_UPLOAD_UNAVAILABLE_MESSAGE =
  'Video upload is currently unavailable. Please select an image.';

const VIDEO_EXTENSION_REGEX =
  /\.(mp4|m4v|mov|avi|mkv|webm|3gp|3g2|wmv|flv|f4v|mpeg|mpg|ts|m2ts|ogv)(?:[?#].*)?$/i;

const EXTRA_VIDEO_MIME_TYPES = new Set([
  'application/mp4',
  'application/x-mpegurl',
  'application/vnd.apple.mpegurl',
]);

/**
 * Validates actual asset metadata (MIME type, web File.type, asset.type, data URI,
 * and filename/URI extension fallback) so video payloads cannot enter the Phase 11
 * upload pipeline while backend video scanning/policy remains disabled.
 */
export function isVideoMediaAsset(asset: any): boolean {
  if (!asset || typeof asset !== 'object') return false;

  const mimeCandidates = [asset.mimeType, asset.file?.type];
  for (const rawMime of mimeCandidates) {
    if (typeof rawMime === 'string') {
      const cleanMime = rawMime.split(';')[0].trim().toLowerCase();
      if (cleanMime.startsWith('video/') || EXTRA_VIDEO_MIME_TYPES.has(cleanMime)) {
        return true;
      }
    }
  }

  if (typeof asset.type === 'string' && asset.type.trim().toLowerCase() === 'video') {
    return true;
  }

  if (typeof asset.uri === 'string' && /^data:video\//i.test(asset.uri.trim())) {
    return true;
  }

  const nameCandidates = [asset.name, asset.fileName, asset.file?.name, asset.uri];
  for (const candidate of nameCandidates) {
    if (typeof candidate === 'string' && VIDEO_EXTENSION_REGEX.test(candidate.trim())) {
      return true;
    }
  }

  return false;
}

/**
 * Derives an accurate image MIME type when native pickers omit asset.mimeType.
 */
export function inferImageMimeType(asset: any): string {
  const rawMime = typeof asset?.mimeType === 'string' ? asset.mimeType.split(';')[0].trim() : '';
  if (rawMime.toLowerCase().startsWith('image/')) {
    return rawMime;
  }
  const filename = String(asset?.name || asset?.fileName || asset?.uri || '').toLowerCase();
  if (/\.png(?:[?#].*)?$/.test(filename)) {
    return 'image/png';
  }
  return 'image/jpeg';
}
