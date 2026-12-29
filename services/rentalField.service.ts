import { Platform } from 'react-native';
import api from './api';
import {
    createIdempotencyKey,
    enqueueOfflineMutation,
    isNetworkOfflineError,
} from './offlineQueue.service';
import { validateUploadAsset } from '@/utils/uploadPolicy';
import { createDocument, deleteDocument, uploadContent } from './documents.service';

export interface GeoCaptureResult {
    latitude: number;
    longitude: number;
    accuracyMeters?: number;
    capturedAt: string;
}

export interface MobileFieldSummaryPayload {
    capabilities: Record<string, any>;
    maskContacts: boolean;
    pendingInspections: any[];
    mandatesForConsentAndHeartbeat: any[];
    todayVisitBatches: any[];
    pendingHandovers: any[];
    incentiveWallet: {
        total: number;
        accrued: number;
        eligible: number;
        released: number;
        fraudHold: number;
    };
    incentives: any[];
}

export async function getCurrentPositionBestEffort(): Promise<GeoCaptureResult | null> {
    try {
        const geo = (globalThis as any)?.navigator?.geolocation;
        if (!geo || typeof geo.getCurrentPosition !== 'function') {
            return null;
        }
        return await new Promise<GeoCaptureResult | null>((resolve) => {
            const timeoutId = setTimeout(() => resolve(null), 6000);
            geo.getCurrentPosition(
                (pos: any) => {
                    clearTimeout(timeoutId);
                    if (pos?.coords && Number.isFinite(pos.coords.latitude) && Number.isFinite(pos.coords.longitude)) {
                        resolve({
                            latitude: pos.coords.latitude,
                            longitude: pos.coords.longitude,
                            accuracyMeters: pos.coords.accuracy ?? undefined,
                            capturedAt: new Date().toISOString(),
                        });
                    } else {
                        resolve(null);
                    }
                },
                () => {
                    clearTimeout(timeoutId);
                    resolve(null);
                },
                { enableHighAccuracy: true, timeout: 5000, maximumAge: 60000 }
            );
        });
    } catch {
        return null;
    }
}

export async function uploadRentalEvidencePhoto(
    asset: {
        uri: string;
        fileName?: string | null;
        name?: string | null;
        mimeType?: string | null;
        size?: number | null;
        fileSize?: number | null;
    },
    meta: { entityType?: string; entityName?: string; docCategory?: string; docType?: string } = {}
): Promise<string> {
    const check = validateUploadAsset(asset, { imagesOnly: true });
    if (!check.valid || !check.normalizedMimeType || !check.normalizedFileName) {
        throw new Error(check.message || 'Unsupported rental evidence image.');
    }

    const formData = new FormData();
    const filename = check.normalizedFileName;
    const mimeType = check.normalizedMimeType;

    if (Platform.OS === 'web') {
        const resp = await fetch(asset.uri);
        const blob = await resp.blob();
        formData.append('file', blob, filename);
    } else {
        const fileUri = Platform.OS === 'android' ? asset.uri : asset.uri.replace('file://', '');
        formData.append('file', {
            uri: fileUri,
            name: filename,
            type: mimeType,
        } as any);
    }

    formData.append('entityType', meta.entityType || 'RentalInspection');
    formData.append('entityName', meta.entityName || 'Rental Field Evidence');
    formData.append('docCategory', meta.docCategory || 'Evidence');
    formData.append('docType', meta.docType || 'Image');

    const res = await api.post('/upload', formData, {
        headers: { Accept: 'application/json' },
    });

    const url =
        res.data?.url ||
        res.data?.data?.url ||
        res.data?.fileUrl ||
        res.data?.data?.fileUrl;
    if (!url) {
        throw new Error('Upload succeeded without a remote URL');
    }
    return String(url);
}

export interface RentalInspectionDocumentUploadResult {
    documentId: string;
    state: string;
    versionId: string | null;
    mimeType: string;
    fileName: string;
    isClean: boolean;
    isScanPending: boolean;
    /** Private Phase 11 logical reference — never a permanent public storage URL */
    reference: string;
}

const OBJECT_ID_HEX_RE = /^[a-f0-9]{24}$/i;
const SCAN_PENDING_STATES = new Set([
    'PENDING',
    'UPLOADING',
    'PROCESSING',
    'CONTENT_VALIDATION',
    'MALWARE_POLICY',
]);

export type Phase11RentalEntityType =
    | 'RentalInspection'
    | 'RentalHandover'
    | 'RentalMandate';

/**
 * Unified Phase 11 secure upload flow for supported Rental entities
 * (`RentalInspection`, `RentalHandover`, `RentalMandate`).
 * Requires backend M16-R2.33 / M16-R2.35 entity enum + `rentals` RBAC contract.
 * - Enforces image-only JPEG/PNG validation and 25 MB limit via `validateUploadAsset`.
 * - Prevents duplicate Document creation on retry when `existingDocumentId` is provided.
 * - Attempts orphaned PENDING cleanup if byte upload fails.
 * - Never reports a document as clean (`isClean`) unless server state is strictly `ACTIVE`.
 */
export async function uploadRentalEntityDocument(
    entityType: Phase11RentalEntityType,
    asset: {
        uri: string;
        fileName?: string | null;
        name?: string | null;
        mimeType?: string | null;
        size?: number | null;
        fileSize?: number | null;
    },
    entityId: string,
    meta: {
        entityName?: string;
        docCategory?: string;
        docType?: string;
        existingDocumentId?: string | null;
    } = {}
): Promise<RentalInspectionDocumentUploadResult> {
    const cleanEntityId = String(entityId || '').trim();
    if (!OBJECT_ID_HEX_RE.test(cleanEntityId)) {
        throw new Error(`Valid ${entityType} ID is required for Phase 11 document upload.`);
    }

    const check = validateUploadAsset(asset, { imagesOnly: true });
    if (!check.valid || !check.normalizedMimeType || !check.normalizedFileName) {
        throw new Error(check.message || 'Unsupported rental evidence image.');
    }

    let documentId = String(meta.existingDocumentId || '').trim();
    if (!documentId) {
        const createRes = await createDocument({
            entityType,
            entityId: cleanEntityId,
            metadata: {
                documentCategory: meta.docCategory || 'Evidence',
                documentType: meta.docType || 'Image',
                documentName: check.normalizedFileName,
                name: meta.entityName || `${entityType} Evidence`,
            },
        });
        if (createRes.error || !createRes.data?.document?.documentId) {
            throw new Error(createRes.error || `Failed to initialize ${entityType} document record.`);
        }
        documentId = createRes.data.document.documentId;
    }

    const formData = new FormData();
    if (Platform.OS === 'web') {
        const resp = await fetch(asset.uri);
        const blob = await resp.blob();
        formData.append('file', blob, check.normalizedFileName);
    } else {
        const fileUri = Platform.OS === 'android' ? asset.uri : asset.uri.replace('file://', '');
        formData.append('file', {
            uri: fileUri,
            name: check.normalizedFileName,
            type: check.normalizedMimeType,
        } as any);
    }

    const uploadRes = await uploadContent(documentId, formData);
    if (uploadRes.error || !uploadRes.data?.document) {
        let cleanupNote = '';
        if (!meta.existingDocumentId) {
            try {
                const delRes = await deleteDocument(documentId);
                if (delRes.error) {
                    cleanupNote = ` (pending record ${documentId} retained for retry)`;
                }
            } catch {
                cleanupNote = ` (pending record ${documentId} retained for retry)`;
            }
        }
        const err: any = new Error(
            (uploadRes.error || `${entityType} photo byte upload failed.`) + cleanupNote
        );
        err.documentId = documentId;
        throw err;
    }

    const uploadedDoc = uploadRes.data.document;
    const state = String(uploadedDoc.state || 'MALWARE_POLICY').toUpperCase();
    return {
        documentId: uploadedDoc.documentId || documentId,
        state,
        versionId: uploadRes.data.version?.versionId || uploadedDoc.currentVersion || null,
        mimeType: check.normalizedMimeType,
        fileName: check.normalizedFileName,
        isClean: state === 'ACTIVE',
        isScanPending: SCAN_PENDING_STATES.has(state),
        reference: `document:${uploadedDoc.documentId || documentId}`,
    };
}

export async function uploadRentalInspectionDocument(
    asset: {
        uri: string;
        fileName?: string | null;
        name?: string | null;
        mimeType?: string | null;
        size?: number | null;
        fileSize?: number | null;
    },
    inspectionId: string,
    meta: {
        entityName?: string;
        docCategory?: string;
        docType?: string;
        existingDocumentId?: string | null;
    } = {}
): Promise<RentalInspectionDocumentUploadResult> {
    return uploadRentalEntityDocument('RentalInspection', asset, inspectionId, {
        entityName: meta.entityName || 'Inspection Evidence',
        docCategory: meta.docCategory || 'InspectionPhoto',
        docType: meta.docType || 'Image',
        existingDocumentId: meta.existingDocumentId,
    });
}

export async function getFieldCommandSummary(): Promise<MobileFieldSummaryPayload> {
    const res = await api.get('/rental/mobile/field-summary');
    return res.data?.data;
}

// ─── Mandates & Heartbeat ─────────────────────────────────────────────────
export async function getMandates(params: Record<string, any> = {}) {
    const res = await api.get('/rental/mandates', { params });
    return res.data?.data || [];
}

export async function recordMandateConsent(
    mandateId: string,
    payload: {
        consentMethod: string;
        consentEvidenceUrl?: string;
        mandateDurationDays?: number;
        startDate?: string;
        expiryDate?: string;
    }
) {
    const res = await api.post(`/rental/mandates/${mandateId}/consent`, payload);
    return res.data;
}

export async function confirmMandateHeartbeat(
    dealOrMandateId: string,
    payload: { mandateId?: string; confirmedByOwner?: boolean; remarks?: string }
) {
    const res = await api.post(`/rental/heartbeat/${dealOrMandateId}/confirm`, payload);
    return res.data;
}

// ─── Physical Inspections (Online + Offline Outbox Fallback) ───────────────
export async function getInspections(params: Record<string, any> = {}) {
    const res = await api.get('/rental/inspections', { params });
    return res.data?.data || [];
}

export async function getInspection(inspectionId: string) {
    const res = await api.get(`/rental/inspections/${inspectionId}`);
    return res.data?.data;
}

export async function updateInspection(inspectionId: string, payload: Record<string, any>) {
    const res = await api.put(`/rental/inspections/${inspectionId}`, payload);
    return res.data;
}

export async function completeInspection(
    inspectionId: string,
    payload: Record<string, any>,
    entityLabel = 'Rental Inspection'
): Promise<{ queuedOffline: boolean; data?: any; outboxItem?: any }> {
    const idempotencyKey = payload.idempotencyKey || createIdempotencyKey('insp');
    const body = {
        ...payload,
        idempotencyKey,
        capturedAt: payload.capturedAt || new Date().toISOString(),
    };
    const endpoint = `/rental/inspections/${inspectionId}/complete`;

    try {
        const res = await api.post(endpoint, body, {
            headers: { 'X-Idempotency-Key': idempotencyKey },
        });
        return { queuedOffline: false, data: res.data?.data };
    } catch (err: any) {
        if (isNetworkOfflineError(err)) {
            const outboxItem = await enqueueOfflineMutation({
                actionType: 'COMPLETE_INSPECTION',
                url: endpoint,
                method: 'POST',
                payload: body,
                entityLabel,
                idempotencyKey,
            });
            return { queuedOffline: true, outboxItem };
        }
        throw err;
    }
}

export async function failInspection(
    inspectionId: string,
    payload: { failureReason: string; rescheduleDate?: string; idempotencyKey?: string; capturedAt?: string },
    entityLabel = 'Rental Inspection'
): Promise<{ queuedOffline: boolean; data?: any; outboxItem?: any }> {
    const idempotencyKey = payload.idempotencyKey || createIdempotencyKey('insp_fail');
    const body = {
        ...payload,
        idempotencyKey,
        capturedAt: payload.capturedAt || new Date().toISOString(),
    };
    const endpoint = `/rental/inspections/${inspectionId}/fail`;
    try {
        const res = await api.post(endpoint, body, {
            headers: { 'X-Idempotency-Key': idempotencyKey },
        });
        return { queuedOffline: false, data: res.data?.data };
    } catch (err: any) {
        if (isNetworkOfflineError(err)) {
            const outboxItem = await enqueueOfflineMutation({
                actionType: 'FAIL_INSPECTION',
                url: endpoint,
                method: 'POST',
                payload: body,
                entityLabel,
                idempotencyKey,
            });
            return { queuedOffline: true, outboxItem };
        }
        throw err;
    }
}

export async function addInspectionPhotos(
    inspectionId: string,
    photos: { url: string; category?: string; caption?: string }[]
) {
    const res = await api.post(`/rental/inspections/${inspectionId}/photos`, { photos });
    return res.data;
}

// ─── RM Multi-Property Visit Tours ─────────────────────────────────────────
export async function getVisitBatches(params: Record<string, any> = {}) {
    const res = await api.get('/rental/visit-batches', { params });
    return res.data?.data || [];
}

export async function getVisitBatch(batchId: string) {
    const res = await api.get(`/rental/visit-batches/${batchId}`);
    return res.data?.data;
}

export async function updateVisitStop(
    batchId: string,
    visitId: string,
    payload: Record<string, any>,
    entityLabel = 'Visit Stop'
): Promise<{ queuedOffline: boolean; data?: any; outboxItem?: any }> {
    const idempotencyKey = payload.idempotencyKey || createIdempotencyKey('visit');
    const body = {
        ...payload,
        idempotencyKey,
        capturedAt: payload.capturedAt || new Date().toISOString(),
    };
    const endpoint = `/rental/visit-batches/${batchId}/visits/${visitId}`;
    try {
        const res = await api.put(endpoint, body, {
            headers: { 'X-Idempotency-Key': idempotencyKey },
        });
        return { queuedOffline: false, data: res.data?.data };
    } catch (err: any) {
        if (isNetworkOfflineError(err)) {
            const outboxItem = await enqueueOfflineMutation({
                actionType: 'UPDATE_VISIT_STOP',
                url: endpoint,
                method: 'PUT',
                payload: body,
                entityLabel,
                idempotencyKey,
            });
            return { queuedOffline: true, outboxItem };
        }
        throw err;
    }
}

export async function selectVisitPropertyAndApply(
    batchId: string,
    payload: {
        propertyId: string;
        proposedRent?: number;
        proposedDeposit?: number;
        proposedMoveInDate?: string;
        leaseMonths?: number;
        tenantProfileSummary?: string;
    }
) {
    const res = await api.post(`/rental/visit-batches/${batchId}/select`, payload);
    return res.data;
}

export async function optimizeVisitStops(propertyIds: string[]) {
    const res = await api.post('/rental/visits/optimize-route', { propertyIds });
    return res.data?.data;
}

// ─── Masked Contact Reveal ─────────────────────────────────────────────────
export async function revealMaskedContact(
    contactId: string,
    payload: { entityType?: 'contact' | 'lead'; entityId?: string; purpose?: string } = {}
) {
    const res = await api.post(`/rental/contacts/${contactId}/reveal-contact`, {
        purpose: payload.purpose || 'Mobile Field Coordination',
        entityType: payload.entityType || 'contact',
        entityId: payload.entityId || null,
    });
    return res.data?.data;
}

// ─── Handovers (Move-In / Move-Out + Offline Fallback) ─────────────────────
export async function getTenancies(params: Record<string, any> = {}) {
    const res = await api.get('/rental/tenancies', { params });
    return res.data?.data || [];
}

export async function getHandovers(params: Record<string, any> = {}) {
    const res = await api.get('/rental/handovers', { params });
    return res.data?.data || [];
}

export async function saveMoveInHandover(
    payload: Record<string, any>,
    entityLabel = 'Move-In Handover'
): Promise<{ queuedOffline: boolean; data?: any; outboxItem?: any }> {
    const idempotencyKey = payload.idempotencyKey || createIdempotencyKey('movein');
    const body = {
        ...payload,
        idempotencyKey,
        capturedAt: payload.capturedAt || new Date().toISOString(),
    };
    const endpoint = '/rental/handovers/move-in';
    try {
        const res = await api.post(endpoint, body, {
            headers: { 'X-Idempotency-Key': idempotencyKey },
        });
        return { queuedOffline: false, data: res.data?.data };
    } catch (err: any) {
        if (isNetworkOfflineError(err)) {
            const outboxItem = await enqueueOfflineMutation({
                actionType: 'MOVE_IN_HANDOVER',
                url: endpoint,
                method: 'POST',
                payload: body,
                entityLabel,
                idempotencyKey,
            });
            return { queuedOffline: true, outboxItem };
        }
        throw err;
    }
}

export async function acknowledgeMoveInHandover(
    handoverId: string,
    payload: { party: 'Tenant' | 'Owner'; remarks?: string }
) {
    const res = await api.post(`/rental/handovers/${handoverId}/acknowledge-move-in`, payload);
    return res.data;
}

export async function recordMoveOutInspection(
    handoverId: string,
    payload: Record<string, any>,
    entityLabel = 'Move-Out Inspection'
): Promise<{ queuedOffline: boolean; data?: any; outboxItem?: any }> {
    const idempotencyKey = payload.idempotencyKey || createIdempotencyKey('moveout');
    const body = {
        ...payload,
        idempotencyKey,
        capturedAt: payload.capturedAt || new Date().toISOString(),
    };
    const endpoint = `/rental/handovers/${handoverId}/move-out`;
    try {
        const res = await api.post(endpoint, body, {
            headers: { 'X-Idempotency-Key': idempotencyKey },
        });
        return { queuedOffline: false, data: res.data?.data };
    } catch (err: any) {
        if (isNetworkOfflineError(err)) {
            const outboxItem = await enqueueOfflineMutation({
                actionType: 'MOVE_OUT_HANDOVER',
                url: endpoint,
                method: 'POST',
                payload: body,
                entityLabel,
                idempotencyKey,
            });
            return { queuedOffline: true, outboxItem };
        }
        throw err;
    }
}

// ─── Incentives Wallet ─────────────────────────────────────────────────────
export async function getMyIncentives(params: Record<string, any> = {}) {
    const query: Record<string, any> = { ...params };
    if (query.scope === 'team') {
        delete query.employeeId;
        delete query.scope;
    } else if (!query.employeeId) {
        query.employeeId = 'me';
    }
    const res = await api.get('/rental/incentives', {
        params: query,
    });
    return {
        items: res.data?.data || [],
        summary: res.data?.employeeSummary || [],
    };
}

// ─── Field Collections, KYC & Maintenance ──────────────────────────────────
export async function getRentObligations(params: Record<string, any> = {}) {
    const res = await api.get('/rental/obligations', { params });
    return res.data?.data || [];
}

export async function recordManualRentalPayment(payload: {
    tenancyId: string;
    obligationId?: string;
    expectedAmount?: number;
    amount?: number;
    purpose?: string;
    paymentMode?: string;
    receiptReference: string;
    evidenceRef: string;
    idempotencyKey?: string;
    remarks?: string;
}) {
    const res = await api.post('/rental/payments/manual', {
        ...payload,
        expectedAmount: payload.expectedAmount ?? payload.amount ?? 0,
    });
    return res.data;
}

export async function getKycCases(params: Record<string, any> = {}) {
    const res = await api.get('/rental/kyc', { params });
    return res.data?.data || [];
}

type KycDocUploadOpts = {
    partyRole?: 'Tenant' | 'Owner' | 'Co-Applicant' | 'Guarantor';
    partyName?: string;
    docCategory?: 'Identity' | 'Address' | 'IncomeProof' | 'OwnershipTitle' | 'AuthorityNOC' | 'GuaranteeDeed' | 'Other';
    title?: string;
    uploadRemarks?: string;
};

export async function uploadRentalKycDocument(
    kycId: string,
    fileUri: string,
    fileName: string,
    mimeType = 'image/jpeg',
    opts: KycDocUploadOpts | string = {}
) {
    const normalized: KycDocUploadOpts = typeof opts === 'string' ? { docCategory: opts as KycDocUploadOpts['docCategory'] } : opts;
    const formData = new FormData();
    formData.append('partyRole', normalized.partyRole || 'Tenant');
    formData.append('docCategory', normalized.docCategory || 'Identity');
    formData.append('title', normalized.title || fileName || 'KYC Document');
    if (normalized.partyName) formData.append('partyName', normalized.partyName);
    if (normalized.uploadRemarks) formData.append('uploadRemarks', normalized.uploadRemarks);
    if (Platform.OS === 'web' && typeof fetch === 'function') {
        try {
            const resp = await fetch(fileUri);
            const blob = await resp.blob();
            const f = typeof File !== 'undefined' ? new File([blob], fileName, { type: mimeType || blob.type }) : blob;
            formData.append('file', f as any);
        } catch {
            formData.append('file', { uri: fileUri, name: fileName, type: mimeType } as any);
        }
    } else {
        formData.append('file', { uri: fileUri, name: fileName, type: mimeType } as any);
    }
    const res = await api.post(`/rental/kyc/${encodeURIComponent(kycId)}/documents`, formData, { timeout: 60000 });
    return res.data;
}

export async function getMaintenanceRequests(params: Record<string, any> = {}) {
    const res = await api.get('/rental/maintenance', { params });
    return res.data?.data || [];
}

export async function createMaintenanceRequest(payload: Record<string, any>) {
    const res = await api.post('/rental/maintenance', payload);
    return res.data;
}

export async function authorizeMaintenanceWork(id: string, payload: Record<string, any> = {}) {
    const res = await api.post(`/rental/maintenance/${encodeURIComponent(id)}/authorize`, payload);
    return res.data;
}

export async function completeMaintenanceWork(id: string, payload: Record<string, any> = {}) {
    const res = await api.post(`/rental/maintenance/${encodeURIComponent(id)}/complete`, payload);
    return res.data;
}

// ─── Rental Parity: Search, Matching, Tenancies, Settlements, Agreements & Police ──
export async function searchRentalProperties(params: Record<string, any> = {}) {
    const res = await api.get('/rental/search', { params });
    return res.data?.data || [];
}

export async function getRentalTenantLeads(params: Record<string, any> = {}) {
    const res = await api.get('/rental/tenant-leads', { params });
    return res.data?.data || [];
}

export async function matchPropertiesForTenantLead(leadId: string) {
    const res = await api.get(`/rental/match/lead/${encodeURIComponent(leadId)}`);
    return res.data?.data || { lead: null, matches: [], shortlistedPropertyIds: [] };
}

export async function compareRentalProperties(ids: string[]) {
    const res = await api.get('/rental/compare', { params: { ids: ids.join(',') } });
    return res.data?.data || [];
}

export async function shortlistRentalProperty(leadId: string, propertyId: string, notes = '') {
    const res = await api.post(`/rental/shortlist/${encodeURIComponent(leadId)}`, { propertyId, notes });
    return res.data?.data;
}

export async function removeShortlistedRentalProperty(leadId: string, propertyId: string) {
    const res = await api.delete(`/rental/shortlist/${encodeURIComponent(leadId)}/${encodeURIComponent(propertyId)}`);
    return res.data?.data;
}

export async function getAvailableRentalRms() {
    const res = await api.get('/rental/visit-batches/rms');
    return res.data?.data || [];
}

export async function createRentalVisitBatch(payload: {
    tenantLeadId: string;
    rmId?: string;
    scheduledDate: string;
    timeSlot?: string;
    propertyIds: string[];
    optimizeRoute?: boolean;
}) {
    const res = await api.post('/rental/visit-batches', payload);
    return res.data?.data || res.data;
}

export async function createRentalTenancyBooking(payload: Record<string, any>) {
    const res = await api.post('/rental/tenancies', payload);
    return res.data?.data || res.data;
}

export async function activateRentalTenancy(tenancyId: string) {
    const res = await api.post(`/rental/tenancies/${encodeURIComponent(tenancyId)}/activate`, {});
    return res.data?.data || res.data;
}

export async function terminateRentalTenancy(tenancyId: string, payload: Record<string, any> = {}) {
    const res = await api.post(`/rental/tenancies/${encodeURIComponent(tenancyId)}/terminate`, payload);
    return res.data?.data || res.data;
}

export async function getRentalTenancyLedger(tenancyId: string) {
    const res = await api.get(`/rental/tenancies/${encodeURIComponent(tenancyId)}/ledger`);
    return res.data?.data || null;
}

export async function generateRentObligations(horizonMonths = 1) {
    const res = await api.post('/rental/obligations/generate', { horizonMonths });
    return res.data?.data || res.data;
}

export async function getRentalSettlements(params: Record<string, any> = {}) {
    const res = await api.get('/rental/settlements', { params });
    return res.data?.data || [];
}

export async function getRentalSettlementEligibility(tenancyId: string) {
    const res = await api.get(`/rental/settlements/eligibility/${encodeURIComponent(tenancyId)}`);
    return res.data?.data || null;
}

export async function createRentalSettlement(payload: Record<string, any>) {
    const res = await api.post('/rental/settlements', payload);
    return res.data?.data || res.data;
}

export async function approveRentalSettlement(settlementId: string, checkerRemarks = 'Approved via Mobile CRM') {
    const res = await api.post(`/rental/settlements/${encodeURIComponent(settlementId)}/approve`, { checkerRemarks });
    return res.data?.data || res.data;
}

export async function rejectRentalSettlement(settlementId: string, reason: string) {
    const res = await api.post(`/rental/settlements/${encodeURIComponent(settlementId)}/reject`, { reason });
    return res.data?.data || res.data;
}

export async function disburseRentalSettlement(settlementId: string, bankTransferRef: string) {
    const res = await api.post(`/rental/settlements/${encodeURIComponent(settlementId)}/disburse`, { bankTransferRef });
    return res.data?.data || res.data;
}

export async function settleMaintenanceVendorPayable(payload: {
    tenancyId: string;
    amount: number;
    vendorName?: string;
    bankTransferRef: string;
}) {
    const res = await api.post('/rental/settlements/vendor-payable', payload);
    return res.data?.data || res.data;
}

export async function getRentalOwnerStatements(params: Record<string, any> = {}) {
    const res = await api.get('/rental/statements', { params });
    return res.data?.data || [];
}

export async function generateRentalOwnerStatement(tenancyId: string, periodKey: string) {
    const res = await api.post('/rental/statements/generate', { tenancyId, periodKey });
    return res.data?.data || res.data;
}

export async function approveRentalOwnerStatement(statementId: string) {
    const res = await api.post(`/rental/statements/${encodeURIComponent(statementId)}/approve`, {
        remarks: 'Verified against RentalLedger',
    });
    return res.data?.data || res.data;
}

export async function getRentalAgreements(params: Record<string, any> = {}) {
    const res = await api.get('/rental/agreements', { params });
    return res.data?.data || [];
}

export async function createRentalAgreement(payload: Record<string, any>) {
    const res = await api.post('/rental/agreements', payload);
    return res.data?.data || res.data;
}

export async function transitionRentalAgreement(
    agreementId: string,
    action: 'approve' | 'send-for-signature' | 'sign' | 'execute' | 'registration' | 'revise',
    payload: Record<string, any> = {}
) {
    const res = await api.post(`/rental/agreements/${encodeURIComponent(agreementId)}/${action}`, payload);
    return res.data?.data || res.data;
}

export async function reviewRentalKycCaseDecision(
    kycId: string,
    decision: 'Verified' | 'Rejected',
    reviewerRemarks: string
) {
    const res = await api.post(`/rental/kyc/${encodeURIComponent(kycId)}/decision`, { decision, reviewerRemarks });
    return res.data?.data || res.data;
}

export async function getRentalPoliceVerifications(params: Record<string, any> = {}) {
    const res = await api.get('/rental/police-verifications', { params });
    return res.data?.data || [];
}

export async function createRentalPoliceVerification(payload: {
    tenancyId: string;
    district?: string;
    policeStationName: string;
    submissionChannel?: string;
}) {
    const res = await api.post('/rental/police-verifications', payload);
    return res.data?.data || res.data;
}

export async function submitRentalPoliceVerification(id: string, payload: {
    haryanaPoliceRefNo: string;
    acknowledgementRef?: string;
}) {
    const res = await api.post(`/rental/police-verifications/${encodeURIComponent(id)}/submit`, {
        ...payload,
        submittedDate: new Date().toISOString(),
    });
    return res.data?.data || res.data;
}

export async function decideRentalPoliceVerification(
    id: string,
    decision: 'Verified' | 'Rejected' | 'Not Required',
    notes: string
) {
    const res = await api.post(`/rental/police-verifications/${encodeURIComponent(id)}/decision`, {
        decision,
        rejectionReason: decision === 'Rejected' ? notes : undefined,
        exemptionReason: decision === 'Not Required' ? notes : undefined,
        followUpNotes: notes,
    });
    return res.data?.data || res.data;
}

export async function refreshOverdueRentSchedules() {
    const res = await api.post('/rental/tenancies/refresh-overdue', {});
    return res.data?.data || res.data;
}

export async function expireOverdueReservations() {
    const res = await api.post('/rental/tenancies/expire-overdue', {});
    return res.data?.data || res.data;
}

export async function getRentalTenancyTimeline(tenancyId: string) {
    const res = await api.get(`/rental/tenancies/${encodeURIComponent(tenancyId)}/timeline`);
    return res.data?.data || [];
}

export async function getRentalSettings() {
    const res = await api.get('/rental/settings');
    return res.data?.data || res.data;
}

export async function saveRentalSettings(payload: Record<string, any>) {
    const res = await api.put('/rental/settings', payload);
    return res.data?.data || res.data;
}

export async function getOwnerBankProfile(contactId: string) {
    const res = await api.get(`/rental/owner-bank/${encodeURIComponent(contactId)}`);
    return res.data?.data || null;
}

export async function upsertOwnerBankProfile(contactId: string, payload: Record<string, any>) {
    const res = await api.put(`/rental/owner-bank/${encodeURIComponent(contactId)}`, payload);
    return res.data?.data || res.data;
}

export async function verifyOwnerBankProfile(
    contactId: string,
    decision: 'Verified' | 'Rejected' = 'Verified',
    waiveCooling = false
) {
    const res = await api.post(`/rental/owner-bank/${encodeURIComponent(contactId)}/verify`, {
        decision,
        method: 'CancelledCheque_Manual',
        waiveCooling,
    });
    return res.data?.data || res.data;
}

export async function waiveOwnerBankCooling(contactId: string, reason = 'Approved by manager') {
    const res = await api.post(`/rental/owner-bank/${encodeURIComponent(contactId)}/waive-cooling`, { reason });
    return res.data?.data || res.data;
}

export async function getExitSettlements(params: Record<string, any> = {}) {
    const res = await api.get('/rental/exit-settlements', { params });
    return res.data?.data || [];
}

export async function proposeExitSettlement(payload: Record<string, any>) {
    const res = await api.post('/rental/exit-settlements', payload);
    return res.data?.data || res.data;
}

export async function sendRentalPortalInvite(
    contactId: string,
    portalRole: 'owner' | 'tenant' = 'owner',
    channel: 'sms' | 'email' | 'whatsapp' = 'sms'
) {
    const res = await api.post('/rental/portal-invites', {
        contactId,
        portalRole,
        actionType: 'portal_login',
        channel,
    });
    return res.data?.data || res.data;
}

export async function updateTenantRentalPreferences(leadId: string, preferences: Record<string, any>) {
    const res = await api.put(`/rental/tenant-leads/${encodeURIComponent(leadId)}/preferences`, preferences);
    return res.data?.data || res.data;
}

export async function scheduleMandateInspection(mandateId: string) {
    const res = await api.post('/rental/inspections', {
        mandateId,
        scheduledDate: new Date().toISOString(),
    });
    return res.data?.data || res.data;
}

