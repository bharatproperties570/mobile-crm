import api from './api';
import { safeApiCallSingle, safeApiCall, SafeApiResponse, SafeApiSingleResponse } from './api.helpers';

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
 * 2. Upload File Payload directly
 */
export async function uploadContent(documentId: string, formData: FormData): Promise<SafeApiSingleResponse<UploadDocumentResponse>> {
    return safeApiCallSingle(() => api.post(`/documents/${documentId}/upload`, formData, {
        headers: {
            'Content-Type': 'multipart/form-data',
        },
    }));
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
