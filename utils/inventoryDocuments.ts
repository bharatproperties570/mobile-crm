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

const INCOMPLETE_UPLOAD_STATES = new Set(['PENDING', 'UPLOADING']);
const SCAN_PENDING_STATES = new Set(['PROCESSING', 'CONTENT_VALIDATION', 'MALWARE_POLICY']);
const SECURITY_BLOCKED_STATES = new Set(['REJECTED', 'QUARANTINED']);
const TERMINAL_UNAVAILABLE_STATES = new Set([
    'DELETED',
    'PURGE_ELIGIBLE',
    'PURGED',
    'MIGRATING',
    'MIGRATION_FAILED',
]);
const UPLOADED_OR_LATER_STATES = new Set([
    'PROCESSING',
    'CONTENT_VALIDATION',
    'MALWARE_POLICY',
    'ACTIVE',
    'REJECTED',
    'QUARANTINED',
    'DELETED',
    'PURGE_ELIGIBLE',
    'PURGED',
    'MIGRATING',
    'MIGRATION_FAILED',
]);

export type Phase11LifecycleCategory =
    | 'active'
    | 'incomplete'
    | 'pending_scan'
    | 'blocked_security'
    | 'unavailable';

export interface DocumentLifecycleInfo {
    state: string | null;
    category: Phase11LifecycleCategory;
    previewable: boolean;
    badgeLabel: string | null;
    statusHint: string | null;
    alertTitle: string;
    alertMessage: string;
    iconName: 'document-text' | 'warning-outline' | 'time-outline' | 'shield-outline' | 'ban-outline';
    tintColor: string;
}

/**
 * Classifies Phase 11 Document lifecycle states for truthful UX presentation
 * and fail-closed preview gating against backend DocumentAccessService policy.
 */
export function getDocumentLifecycleInfo(doc: NormalizedDocument): DocumentLifecycleInfo {
    if (doc.source !== 'phase11') {
        return {
            state: null,
            category: 'active',
            previewable: Boolean(doc.legacyUrl),
            badgeLabel: null,
            statusHint: null,
            alertTitle: '',
            alertMessage: '',
            iconName: 'document-text',
            tintColor: '',
        };
    }

    const rawState = doc.originalData?.state;
    const state = typeof rawState === 'string' && rawState.trim() ? rawState.trim().toUpperCase() : null;

    if (state === 'ACTIVE') {
        return {
            state,
            category: 'active',
            previewable: true,
            badgeLabel: null,
            statusHint: null,
            alertTitle: '',
            alertMessage: '',
            iconName: 'document-text',
            tintColor: '',
        };
    }

    if ((state && INCOMPLETE_UPLOAD_STATES.has(state)) || (!state && isIncompletePhase11Document(doc))) {
        return {
            state,
            category: 'incomplete',
            previewable: false,
            badgeLabel: 'Incomplete',
            statusHint: 'Upload incomplete — please re-upload',
            alertTitle: 'Incomplete Upload',
            alertMessage: 'This document record does not have an uploaded file yet. Please re-upload it.',
            iconName: 'warning-outline',
            tintColor: '#F59E0B',
        };
    }

    if (state && SCAN_PENDING_STATES.has(state)) {
        return {
            state,
            category: 'pending_scan',
            previewable: false,
            badgeLabel: 'Scan Pending',
            statusHint: 'Processing & security scan in progress',
            alertTitle: 'Security Scan Pending',
            alertMessage: 'This file is currently being processed and scanned for malware. Preview will become available once the scan passes.',
            iconName: 'time-outline',
            tintColor: '#D97706',
        };
    }

    if (state && SECURITY_BLOCKED_STATES.has(state)) {
        const label = state === 'QUARANTINED' ? 'Quarantined' : 'Rejected';
        return {
            state,
            category: 'blocked_security',
            previewable: false,
            badgeLabel: label,
            statusHint: `Unavailable — ${label.toLowerCase()} by security review`,
            alertTitle: 'Document Unavailable',
            alertMessage: `This file is ${label.toLowerCase()} after security review and cannot be previewed.`,
            iconName: 'shield-outline',
            tintColor: '#DC2626',
        };
    }

    if (state && TERMINAL_UNAVAILABLE_STATES.has(state)) {
        const label = state === 'MIGRATING' ? 'Migrating' : 'Unavailable';
        return {
            state,
            category: 'unavailable',
            previewable: false,
            badgeLabel: label,
            statusHint: state === 'MIGRATING'
                ? 'Storage migration in progress'
                : 'File is no longer available',
            alertTitle: 'Document Unavailable',
            alertMessage: state === 'MIGRATING'
                ? 'This document is currently migrating storage providers and cannot be previewed right now.'
                : 'This document is no longer available for preview.',
            iconName: 'ban-outline',
            tintColor: '#64748B',
        };
    }

    // Fail closed for unrecognized or missing non-ACTIVE Phase 11 lifecycle states
    return {
        state,
        category: 'unavailable',
        previewable: false,
        badgeLabel: 'Unavailable',
        statusHint: 'Status unavailable — preview blocked',
        alertTitle: 'Document Unavailable',
        alertMessage: 'The security status of this document cannot be verified yet. Please refresh and try again.',
        iconName: 'ban-outline',
        tintColor: '#64748B',
    };
}

/**
 * Determines whether a Phase 11 document is a metadata-only / incomplete upload
 * that never finished storing file bytes.
 *
 * Verified backend contract (Document.js, DocumentVersion.js, DocumentService.js,
 * DocumentUploadPolicy.js):
 * - POST /documents creates the Document with state='PENDING' AND immediately
 *   creates DocumentVersion v1 (setting currentVersionId -> non-null versionId),
 *   while leaving version.mimeType and version.sizeBytes unset until uploadFile() runs.
 * - POST /documents/:id/upload validates non-empty mimeType and finite sizeBytes > 0
 *   (DocumentUploadPolicy.validateFileSize rejects sizeBytes <= 0), persists BOTH
 *   version.mimeType and version.sizeBytes (> 0) only after adapter.put() succeeds,
 *   then transitions state from UPLOADING through PROCESSING -> CONTENT_VALIDATION
 *   -> MALWARE_POLICY (and asynchronously ACTIVE).
 * - Therefore:
 *   1. Non-Phase 11 (legacy) documents always return false.
 *   2. Explicit state 'PENDING' or 'UPLOADING' is always incomplete, even when
 *      versionId is already populated on v1.
 *   3. Explicit post-upload backend states (PROCESSING, CONTENT_VALIDATION,
 *      MALWARE_POLICY, ACTIVE, etc.) indicate bytes progressed past metadata-only
 *      creation and return false even if optional fields are absent in a partial DTO.
 *   4. When state is absent or unrecognized, require BOTH a non-empty mimeType AND
 *      a finite positive size (size > 0) to consider the upload complete; missing,
 *      zero, negative, NaN, or infinite size — or missing either upload field —
 *      is treated as insufficient evidence of a completed byte upload.
 *
 * Note: DocumentAccessService blocks GET /download-url until state === 'ACTIVE'.
 * This helper strictly distinguishes metadata-only/incomplete uploads from records
 * whose bytes have been uploaded; download-time lifecycle checks remain backend-enforced.
 */
export function isIncompletePhase11Document(doc: NormalizedDocument): boolean {
    if (doc.source !== 'phase11') return false;

    const rawState = doc.originalData?.state;
    const state = typeof rawState === 'string' ? rawState.trim().toUpperCase() : '';
    if (state) {
        if (INCOMPLETE_UPLOAD_STATES.has(state)) return true;
        if (UPLOADED_OR_LATER_STATES.has(state)) return false;
    }

    const hasValidMimeType = typeof doc.mimeType === 'string' && doc.mimeType.trim().length > 0;
    const hasPositiveSize = typeof doc.size === 'number' && Number.isFinite(doc.size) && doc.size > 0;

    return !(hasValidMimeType && hasPositiveSize);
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
