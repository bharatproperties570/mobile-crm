import { Platform } from 'react-native';
import api from './api';
import { safeApiCallSingle, safeApiCall, SafeApiResponse, SafeApiSingleResponse } from './api.helpers';
import { validateUploadAsset, UploadAssetCandidate } from '@/utils/uploadPolicy';

export interface DocumentMetadata {
    documentCategory?: string;
    documentType?: string;
    documentName?: string;
    documentNo?: string;
    documentNumber?: string;
    projectName?: string;
    block?: string;
    unitNumber?: string;
    linkedContactId?: string | null;
    linkedContactMobile?: string;
    approvalAuthority?: string;
    registrationNo?: string;
    name?: string;
    type?: string;
}

export interface Phase11Document {
    documentId: string;
    entityType: string;
    entityId: string;
    state: string;
    metadata: DocumentMetadata;
    currentVersion: string | null;
    versionNumber: number | null;
    mimeType: string | null;
    sizeBytes: number | null;
    createdAt: string;
    updatedAt: string;
}

export interface Phase11Version {
    versionId: string;
    documentId: string;
    versionNumber: number;
    mimeType: string;
    sizeBytes: number;
    checksum: string;
    checksumAlgorithm: string;
    createdAt: string;
}

export interface CreateDocumentRequest {
    entityType: string;
    entityId: string;
    metadata?: DocumentMetadata;
}

export interface CreateDocumentResponse {
    document: Phase11Document;
    version?: Phase11Version;
}

export interface UploadDocumentResponse {
    document: Phase11Document;
    version: Phase11Version;
}

export interface DownloadUrlResponse {
    url: string;
    expiresAt: string;
    documentId: string;
    versionId: string;
}

/**
 * 1. Create a logical Document
 */
export async function createDocument(payload: CreateDocumentRequest): Promise<SafeApiSingleResponse<CreateDocumentResponse>> {
    return safeApiCallSingle(() => api.post('/documents', payload));
}

/**
 * 1b. Create a new Version on an existing Document (resets state to PENDING safely)
 */
export async function createDocumentVersion(
    documentId: string,
    payload: { providerInstanceId?: string; logicalKey?: string } = {}
): Promise<SafeApiSingleResponse<Phase11Version>> {
    return safeApiCallSingle(() => api.post(`/documents/${encodeURIComponent(documentId)}/versions`, payload));
}

/**
 * 2. Upload File Payload directly
 */
export async function uploadContent(documentId: string, formData: FormData): Promise<SafeApiSingleResponse<UploadDocumentResponse>> {
    const config = Platform.OS === 'web'
        ? undefined
        : {
            headers: {
                'Content-Type': 'multipart/form-data',
            },
        };
    return safeApiCallSingle(() => api.post(`/documents/${documentId}/upload`, formData, config as any));
}

/**
 * 3. Get Presigned Download URL
 */
export async function getDownloadUrl(documentId: string, versionId?: string): Promise<SafeApiSingleResponse<DownloadUrlResponse>> {
    const params = versionId ? `?versionId=${encodeURIComponent(versionId)}` : '';
    return safeApiCallSingle(() => api.get(`/documents/${documentId}/download-url${params}`));
}

/**
 * 4. List Documents for Entity
 */
export async function listDocuments(entityType: string, entityId: string): Promise<SafeApiResponse<Phase11Document>> {
    return safeApiCall(() => api.get(`/documents?entityType=${encodeURIComponent(entityType)}&entityId=${encodeURIComponent(entityId)}`));
}

/**
 * 5. Logical Delete Document
 */
export async function deleteDocument(documentId: string): Promise<SafeApiSingleResponse<any>> {
    return safeApiCallSingle(() => api.delete(`/documents/${documentId}`));
}

export const ALLOWED_PHASE11_ENTITY_TYPES = [
    'Contact',
    'Lead',
    'Deal',
    'Inventory',
    'Project',
    'RentalInspection',
    'RentalHandover',
    'RentalMandate',
] as const;

export type Phase11EntityType = (typeof ALLOWED_PHASE11_ENTITY_TYPES)[number];

const OBJECT_ID_HEX_RE = /^[a-f0-9]{24}$/i;
const SCAN_PENDING_STATES = new Set([
    'PENDING',
    'UPLOADING',
    'PROCESSING',
    'CONTENT_VALIDATION',
    'MALWARE_POLICY',
]);

export function isValidPhase11Entity(
    entityType: unknown,
    entityId: unknown
): entityType is Phase11EntityType {
    const cleanType = typeof entityType === 'string' ? entityType.trim() : '';
    const cleanId = typeof entityId === 'string' ? entityId.trim() : '';
    return (
        (ALLOWED_PHASE11_ENTITY_TYPES as readonly string[]).includes(cleanType) &&
        OBJECT_ID_HEX_RE.test(cleanId)
    );
}

export interface Phase11DocumentUploadResult {
    documentId: string;
    versionId: string | null;
    state: string;
    mimeType: string;
    fileName: string;
    isClean: boolean;
    isScanPending: boolean;
}

export interface Phase11DocumentUploadOptions {
    imagesOnly?: boolean;
    docCategory?: string;
    docType?: string;
    name?: string;
    existingDocumentId?: string | null;
}

/**
 * Shared Phase 11 upload helper reusing `createDocument`, `uploadContent`,
 * `deleteDocument`, and `validateUploadAsset`.
 * - Enforces uploadPolicy (MIME, extension, 25 MB limit, no video/audio).
 * - Reuses `existingDocumentId` on retry to avoid creating duplicate Documents.
 * - Cleans up a newly created PENDING orphan document if byte upload fails.
 */
export async function uploadPhase11Document(
    entityType: Phase11EntityType,
    entityId: string,
    asset: UploadAssetCandidate,
    options: Phase11DocumentUploadOptions = {}
): Promise<Phase11DocumentUploadResult> {
    const cleanEntityId = String(entityId || '').trim();
    if (!isValidPhase11Entity(entityType, cleanEntityId)) {
        throw new Error(`Valid ${entityType || 'entity'} ID is required for Phase 11 document upload.`);
    }

    const check = validateUploadAsset(asset, { imagesOnly: options.imagesOnly });
    if (!check.valid || !check.normalizedMimeType || !check.normalizedFileName) {
        throw new Error(check.message || 'Unsupported file for Phase 11 upload.');
    }

    const requestedExistingId = String(options.existingDocumentId || '').trim();
    let reusedExisting = false;
    let documentId = '';

    const docMetadata: DocumentMetadata = {
        documentCategory: options.docCategory || 'Document',
        documentType: options.docType || (check.normalizedMimeType.startsWith('image/') ? 'Image' : 'File'),
        documentName: check.normalizedFileName,
        name: options.name || check.normalizedFileName,
    };

    if (requestedExistingId) {
        // Create a fresh version when updating/retrying an existing Document so we never collide
        // with ACTIVE / UPLOADING lifecycle state transitions on the previous version.
        const versionRes = await createDocumentVersion(requestedExistingId);
        if (!versionRes.error && versionRes.data?.versionId) {
            documentId = requestedExistingId;
            reusedExisting = true;
        } else if (versionRes.httpStatus === 404 || versionRes.httpStatus === 409) {
            // Existing document not found or locked in a terminal/scanning lifecycle state: allocate a fresh document record
            documentId = '';
        } else {
            throw new Error(versionRes.backendMessage || versionRes.error || 'Failed to create document version for retry.');
        }
    }

    if (!documentId) {
        const createRes = await createDocument({
            entityType,
            entityId: cleanEntityId,
            metadata: docMetadata,
        });
        if (createRes.error || !createRes.data?.document?.documentId) {
            throw new Error(createRes.backendMessage || createRes.error || 'Failed to initialize document record.');
        }
        documentId = createRes.data.document.documentId;
    }

    const formData = new FormData();
    if (Platform.OS === 'web') {
        const nativeFile = (asset as any).file;
        if (nativeFile) {
            formData.append('file', nativeFile);
        } else {
            const resp = await fetch(String(asset.uri));
            const blob = await resp.blob();
            formData.append('file', blob, check.normalizedFileName);
        }
    } else {
        const fileUri = Platform.OS === 'android' ? String(asset.uri) : String(asset.uri).replace('file://', '');
        formData.append('file', {
            uri: fileUri,
            name: check.normalizedFileName,
            type: check.normalizedMimeType,
        } as any);
    }

    const uploadRes = await uploadContent(documentId, formData);
    if (uploadRes.error || !uploadRes.data?.document) {
        if (!reusedExisting) {
            try {
                await deleteDocument(documentId);
            } catch {
                // Best-effort orphan cleanup; preserve original upload error
            }
        }
        throw new Error(uploadRes.backendMessage || uploadRes.error || 'Failed to upload document content.');
    }

    const uploadedDoc = uploadRes.data.document;
    const state = String(uploadedDoc.state || 'PENDING').toUpperCase();
    return {
        documentId: uploadedDoc.documentId || documentId,
        versionId: uploadRes.data.version?.versionId || uploadedDoc.currentVersion || null,
        state,
        mimeType: check.normalizedMimeType,
        fileName: check.normalizedFileName,
        isClean: state === 'ACTIVE',
        isScanPending: SCAN_PENDING_STATES.has(state),
    };
}

export interface QuoteDocumentResolution {
    status: 'ready' | 'processing' | 'rejected' | 'legacy' | 'missing' | 'error';
    documentId?: string;
    versionId?: string | null;
    downloadUrl?: string;
    expiresAt?: string | number;
    legacyUrl?: string;
    state?: string;
    code?: string;
    error?: string;
}

/**
 * Resolves the authorized Quote PDF download state for a Deal via
 * `GET /deals/:id/quote-document`. Never caches or persists signed URLs.
 */
export async function getDealQuoteDocument(dealId: string): Promise<QuoteDocumentResolution> {
    const cleanId = String(dealId || '').trim();
    if (!OBJECT_ID_HEX_RE.test(cleanId)) {
        return { status: 'error', error: 'Invalid deal ID.' };
    }
    try {
        const res = await api.get(`/deals/${encodeURIComponent(cleanId)}/quote-document`);
        const data = res.data || {};
        if (data.status === 'ready' && data.downloadUrl) {
            return {
                status: 'ready',
                documentId: data.documentId,
                versionId: data.versionId ?? null,
                downloadUrl: data.downloadUrl,
                expiresAt: data.expiresAt,
                state: data.state || 'ACTIVE',
            };
        }
        if (data.status === 'legacy' && data.legacyUrl) {
            return { status: 'legacy', legacyUrl: data.legacyUrl };
        }
        return { status: 'missing', error: data.error || 'No quote document attached.' };
    } catch (err: any) {
        const status = err?.response?.status;
        const data = err?.response?.data || {};
        if (status === 409 || data.status === 'processing' || data.code === 'DOCUMENT_SCAN_PENDING') {
            return {
                status: 'processing',
                documentId: data.documentId,
                state: data.state,
                code: data.code || 'DOCUMENT_SCAN_PENDING',
                error: data.error || 'Quote PDF is still being scanned for malware. Please retry shortly.',
            };
        }
        if (status === 403 || data.status === 'rejected' || data.code === 'DOCUMENT_SECURITY_BLOCKED') {
            return {
                status: 'rejected',
                documentId: data.documentId,
                state: data.state,
                code: data.code || 'DOCUMENT_SECURITY_BLOCKED',
                error: data.error || 'Quote PDF was blocked by security screening.',
            };
        }
        if (status === 404) {
            return { status: 'missing', error: data.error || 'No quote document attached.' };
        }
        return {
            status: 'error',
            code: data.code,
            error: data.error || err?.message || 'Unable to retrieve quote document.',
        };
    }
}
