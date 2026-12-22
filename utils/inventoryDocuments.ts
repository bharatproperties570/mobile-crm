import type { NormalizedDocument } from '@/hooks/useDocumentManager';

export type LookupResolver = (type: string, value: any) => string;

const MEDIA_CATEGORY_LABEL = 'media';
const MEDIA_SUBTYPE_LABELS = new Set(['image', 'images', 'photo', 'photos', 'video', 'videos']);
const VIDEO_SUBTYPE_LABELS = new Set(['video', 'videos']);
const VIDEO_EXTENSION_REGEX = /\.(mp4|m4v|mov|webm|avi|mkv|3gp)(\?.*)?$/i;

function normalizeResolvedLabel(value: unknown): string {
    if (typeof value !== 'string') return '';
    const trimmed = value.trim();
    if (!trimmed || trimmed === '—' || trimmed === 'null' || trimmed === 'undefined') {
        return '';
    }
    return trimmed.toLowerCase();
}

function resolveMetadataLabel(
    type: string,
    rawValue: any,
    getLookupValue?: LookupResolver
): string {
    if (rawValue === null || rawValue === undefined || rawValue === '') return '';
    if (typeof rawValue === 'object') {
        const objVal =
            rawValue.lookup_value ||
            rawValue.name ||
            rawValue.label ||
            rawValue.value ||
            '';
        return normalizeResolvedLabel(typeof objVal === 'string' ? objVal : '');
    }
    if (getLookupValue) {
        return normalizeResolvedLabel(getLookupValue(type, rawValue));
    }
    const str = String(rawValue).trim();
    if (/^[a-f0-9]{24}$/i.test(str)) return '';
    return normalizeResolvedLabel(str);
}

/**
 * Classifies whether a Phase 11 NormalizedDocument belongs in the Inventory
 * Media Gallery rather than ordinary Documents.
 *
 * Resolution priority:
 * 1. Authoritative backend Document-Category lookup (`metadata.documentCategory`
 *    ObjectId or populated lookup object resolved via LookupContext). A resolved
 *    non-Media category (e.g. "KYC", "Legal") always returns false even if the
 *    file MIME type is `image/*`.
 * 2. When `documentCategory` cannot be resolved (e.g. cold lookup cache), checks
 *    `metadata.documentName` (set to the category lookup_value by CRM uploaders).
 * 3. When neither category field resolves, checks `metadata.documentType` /
 *    `metadata.type` against known media subtypes ("Image", "Images", "Photo",
 *    "Photos", "Video", "Videos").
 *
 * Never classifies solely by MIME type, preventing scanned image documents from
 * leaking into the Media Gallery.
 */
export function isPhase11MediaDocument(
    doc: NormalizedDocument,
    getLookupValue?: LookupResolver
): boolean {
    if (doc.source !== 'phase11') return false;
    const meta = doc.originalData?.metadata;
    if (!meta || typeof meta !== 'object') return false;

    const resolvedCategory = resolveMetadataLabel(
        'Document-Category',
        meta.documentCategory,
        getLookupValue
    );
    if (resolvedCategory) {
        return resolvedCategory === MEDIA_CATEGORY_LABEL;
    }

    const fallbackCategoryName = normalizeResolvedLabel(meta.documentName);
    if (fallbackCategoryName) {
        return fallbackCategoryName === MEDIA_CATEGORY_LABEL;
    }

    const resolvedDocType = resolveMetadataLabel(
        'Document-Type',
        meta.documentType,
        getLookupValue
    );
    if (resolvedDocType) {
        return MEDIA_SUBTYPE_LABELS.has(resolvedDocType);
    }

    const fallbackType = normalizeResolvedLabel(meta.type);
    if (fallbackType) {
        return MEDIA_SUBTYPE_LABELS.has(fallbackType);
    }

    return false;
}

export function isInventoryMediaVideo(
    doc: NormalizedDocument,
    getLookupValue?: LookupResolver
): boolean {
    if (doc.source === 'phase11') {
        const meta = doc.originalData?.metadata;
        const resolvedDocType = resolveMetadataLabel(
            'Document-Type',
            meta?.documentType,
            getLookupValue
        );
        if (VIDEO_SUBTYPE_LABELS.has(resolvedDocType)) return true;

        const fallbackType = normalizeResolvedLabel(meta?.type);
        if (VIDEO_SUBTYPE_LABELS.has(fallbackType)) return true;

        const mime = normalizeResolvedLabel(doc.mimeType);
        return mime.startsWith('video/');
    }

    if (doc.originalData?._mediaLegacyType === 'video') return true;
    const legacyUrl = doc.legacyUrl || doc.originalData?.url || '';
    return typeof legacyUrl === 'string' && VIDEO_EXTENSION_REGEX.test(legacyUrl);
}

export function isIncompletePhase11Document(doc: NormalizedDocument): boolean {
    if (doc.source !== 'phase11') return false;
    return !doc.versionId && !doc.mimeType && !doc.size;
}

export function tagLegacyInventoryMedia(
    items: any,
    mediaLegacyType: 'doc' | 'image' | 'video'
): any[] {
    if (!Array.isArray(items)) return [];
    return items.filter(Boolean).map((item) =>
        typeof item === 'string'
            ? { url: item, _mediaLegacyType: mediaLegacyType }
            : { ...item, _mediaLegacyType: mediaLegacyType }
    );
}

export function partitionInventoryDocuments(
    allDocs: NormalizedDocument[],
    getLookupValue?: LookupResolver
): {
    displayDocs: NormalizedDocument[];
    displayMedia: NormalizedDocument[];
} {
    const displayDocs: NormalizedDocument[] = [];
    const displayMedia: NormalizedDocument[] = [];

    for (const doc of allDocs) {
        if (doc.source === 'legacy') {
            const legacyType = doc.originalData?._mediaLegacyType;
            if (legacyType === 'image' || legacyType === 'video') {
                displayMedia.push(doc);
            } else {
                displayDocs.push(doc);
            }
        } else if (isPhase11MediaDocument(doc, getLookupValue)) {
            displayMedia.push(doc);
        } else {
            displayDocs.push(doc);
        }
    }

    return { displayDocs, displayMedia };
}
