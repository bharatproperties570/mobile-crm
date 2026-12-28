/**
 * Client-side mirror of backend `services/storage/DocumentUploadPolicy.js`.
 * Prevents unsupported MIME types (including all video/* and audio/*), mismatched
 * extensions, zero-byte files, and oversized files (> 25 MB) from silently entering
 * upload pipelines. Backend remains the authoritative validator.
 */
export const MAX_UPLOAD_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

export const ALLOWED_DOCUMENT_MIME_TYPES: Readonly<Record<string, readonly string[]>> = {
  'application/pdf': ['.pdf'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
  'application/msword': ['.doc'],
  'application/vnd.ms-excel': ['.xls'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  'text/csv': ['.csv'],
  'text/plain': ['.txt'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
};

export const ALLOWED_IMAGE_MIME_TYPES: Readonly<Record<string, readonly string[]>> = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
};

const VIDEO_EXT_RE = /\.(mp4|mov|m4v|avi|mkv|webm|3gp|wmv|flv)$/i;
const AUDIO_EXT_RE = /\.(mp3|m4a|aac|wav|ogg|opus|amr|flac)$/i;

export interface UploadAssetCandidate {
  uri?: string | null;
  name?: string | null;
  fileName?: string | null;
  mimeType?: string | null;
  size?: number | null;
  fileSize?: number | null;
}

export interface UploadValidationResult {
  valid: boolean;
  reason?:
    | 'MISSING_URI'
    | 'VIDEO_NOT_SUPPORTED'
    | 'AUDIO_NOT_SUPPORTED'
    | 'UNSUPPORTED_MIME_TYPE'
    | 'EXTENSION_MISMATCH'
    | 'INVALID_FILE_SIZE'
    | 'FILE_TOO_LARGE';
  message?: string;
  normalizedMimeType?: string;
  normalizedFileName?: string;
}

const MIME_ALIASES: Readonly<Record<string, string>> = {
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'image/x-png': 'image/png',
};

function getLowercaseExtension(filename: string): string {
  const clean = filename.split(/[?#]/)[0].trim();
  const lastDot = clean.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === clean.length - 1) return '';
  return clean.slice(lastDot).toLowerCase();
}

export function validateUploadAsset(
  asset: UploadAssetCandidate | null | undefined,
  options?: {
    imagesOnly?: boolean;
    maxSizeBytes?: number;
  }
): UploadValidationResult {
  const uri = typeof asset?.uri === 'string' ? asset.uri.trim() : '';
  if (!uri) {
    return { valid: false, reason: 'MISSING_URI', message: 'Selected file is missing a valid URI.' };
  }

  const rawName = (asset?.fileName || asset?.name || uri.split('/').pop() || '').split(/[?#]/)[0].trim();
  const ext = getLowercaseExtension(rawName);
  const rawMimeLower = typeof asset?.mimeType === 'string' ? asset.mimeType.trim().toLowerCase() : '';
  const rawMime = MIME_ALIASES[rawMimeLower] || rawMimeLower;

  if (rawMime.startsWith('video/') || VIDEO_EXT_RE.test(rawName)) {
    return {
      valid: false,
      reason: 'VIDEO_NOT_SUPPORTED',
      message: 'Video uploads are currently unavailable until backend video scanning policy is enabled.',
    };
  }

  if (rawMime.startsWith('audio/') || AUDIO_EXT_RE.test(rawName)) {
    return {
      valid: false,
      reason: 'AUDIO_NOT_SUPPORTED',
      message: 'Audio uploads are not supported by the current Phase 11 document policy.',
    };
  }

  const allowMap = options?.imagesOnly ? ALLOWED_IMAGE_MIME_TYPES : ALLOWED_DOCUMENT_MIME_TYPES;

  // Infer MIME only from an explicitly allowlisted extension when picker omits mimeType
  let normalizedMime = rawMime;
  if (!normalizedMime && ext) {
    const matched = Object.entries(allowMap).find(([, exts]) => exts.includes(ext));
    if (matched) normalizedMime = matched[0];
  }

  const allowedExtensions = allowMap[normalizedMime];
  if (!normalizedMime || !allowedExtensions) {
    return {
      valid: false,
      reason: 'UNSUPPORTED_MIME_TYPE',
      message: options?.imagesOnly
        ? 'Only JPEG and PNG images are supported.'
        : 'Unsupported file type. Allowed: PDF, Word, Excel, CSV, TXT, JPEG, and PNG.',
    };
  }

  if (ext && !allowedExtensions.includes(ext)) {
    return {
      valid: false,
      reason: 'EXTENSION_MISMATCH',
      message: `File extension "${ext}" does not match type "${normalizedMime}".`,
    };
  }

  const rawSize = asset?.size ?? asset?.fileSize;
  const maxBytes =
    typeof options?.maxSizeBytes === 'number' && options.maxSizeBytes > 0
      ? options.maxSizeBytes
      : MAX_UPLOAD_SIZE_BYTES;

  if (rawSize !== undefined && rawSize !== null) {
    if (typeof rawSize !== 'number' || !Number.isFinite(rawSize) || rawSize <= 0) {
      return {
        valid: false,
        reason: 'INVALID_FILE_SIZE',
        message: 'Selected file appears to be empty or unreadable.',
      };
    }
    if (rawSize > maxBytes) {
      return {
        valid: false,
        reason: 'FILE_TOO_LARGE',
        message: `File exceeds the maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB.`,
      };
    }
  }

  const fallbackExt = allowedExtensions[0];
  const safeName = rawName || `upload_${Date.now()}${fallbackExt}`;
  return {
    valid: true,
    normalizedMimeType: normalizedMime,
    normalizedFileName: safeName,
  };
}
