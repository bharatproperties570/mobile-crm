import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { 
    listDocuments, 
    getDownloadUrl, 
    Phase11Document, 
    deleteDocument, 
    createDocument, 
    uploadContent 
} from '../services/documents.service';
import { Alert, Linking } from 'react-native';
import { getDocumentLifecycleInfo } from '../utils/inventoryDocuments';

export type DocumentSource = 'phase11' | 'legacy';

export interface NormalizedDocument {
    id: string; // phase11 documentId or legacy URL hash/index
    name: string;
    mimeType: string | null;
    size: number | null;
    source: DocumentSource;
    entityType: string;
    entityId: string;
    createdAt: string;
    versionId: string | null;
    legacyUrl: string | null;
    originalData: any; // Keep original for reference/operations
}

interface UseDocumentManagerProps {
    entityType: string;
    entityId: string;
    legacyDocuments?: any[]; // legacy string URLs or objects
    enabled?: boolean;
}

export function useDocumentManager({ entityType, entityId, legacyDocuments = [], enabled = true }: UseDocumentManagerProps) {
    const [phase11Docs, setPhase11Docs] = useState<Phase11Document[]>([]);
    const [loading, setLoading] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);
    const fallbackTimestamp = useRef(new Date().toISOString()).current;
    const lastFetchedAtRef = useRef<number>(0);

    // Feature Flag: Enable new document upload flow.
    const FEATURE_FLAG_NEW_DOCUMENTS = true;

    // Fetch Phase 11 documents ONLY when entityType or entityId changes (prevents infinite loops when callers pass inline legacy arrays)
    const fetchPhase11Documents = useCallback(async (force = false) => {
        if (!entityType || !entityId || entityId === 'undefined') return;
        const now = Date.now();
        if (!force && lastFetchedAtRef.current && now - lastFetchedAtRef.current < 15_000) return;

        setLoading(true);
        setError(null);
        
        try {
            if (FEATURE_FLAG_NEW_DOCUMENTS) {
                const res = await listDocuments(entityType, entityId);
                if (res.error) {
                    console.warn("[useDocumentManager] Error fetching Phase 11 docs:", res.error);
                    setError(res.backendMessage || res.error);
                } else if (res.data) {
                    setPhase11Docs(res.data);
                    lastFetchedAtRef.current = Date.now();
                }
            }
        } catch (err: any) {
            setError(err.message || "Failed to load documents");
        } finally {
            setLoading(false);
        }
    }, [entityType, entityId]);

    useEffect(() => {
        lastFetchedAtRef.current = 0;
    }, [entityType, entityId]);

    useEffect(() => {
        if (enabled) {
            fetchPhase11Documents();
        }
    }, [enabled, fetchPhase11Documents]);

    const documents = useMemo<NormalizedDocument[]>(() => {
        const mappedPhase11: NormalizedDocument[] = phase11Docs.map(doc => ({
            id: doc.documentId,
            name: doc.metadata?.documentName || doc.metadata?.name || doc.documentId,
            mimeType: doc.mimeType,
            size: doc.sizeBytes,
            source: 'phase11',
            entityType: doc.entityType,
            entityId: doc.entityId,
            createdAt: doc.createdAt,
            versionId: doc.currentVersion,
            legacyUrl: null,
            originalData: doc
        }));

        const safeLegacy = Array.isArray(legacyDocuments) ? legacyDocuments.filter(Boolean) : [];
        const mappedLegacy: NormalizedDocument[] = safeLegacy.map((item, index) => {
            const isString = typeof item === 'string';
            const url = isString ? item : (item?.url || item?.documentPicture || '');
            const name = isString
                ? (url ? url.split('/').pop() : null) || `Legacy Document ${index + 1}`
                : item?.name || item?.documentName || item?.documentType || `Legacy Document ${index + 1}`;

            return {
                id: `legacy-${index}-${url}`,
                name,
                mimeType: null,
                size: null,
                source: 'legacy',
                entityType,
                entityId,
                createdAt: (!isString && (item?.createdAt || item?.uploadedAt)) || fallbackTimestamp,
                versionId: null,
                legacyUrl: url || null,
                originalData: item
            };
        });

        const allDocs = [...mappedLegacy, ...mappedPhase11];
        allDocs.sort((a, b) => {
            const dateA = new Date(a.createdAt).getTime();
            const dateB = new Date(b.createdAt).getTime();
            return (isNaN(dateB) ? 0 : dateB) - (isNaN(dateA) ? 0 : dateA);
        });

        return allDocs;
    }, [phase11Docs, legacyDocuments, entityType, entityId, fallbackTimestamp]);

    /**
     * Safely resolve download URL without pre-fetching in lists
     */
    const getDocumentDownloadUrl = async (documentId: string, versionId?: string): Promise<string | null> => {
        const res = await getDownloadUrl(documentId, versionId);
        if (res.error || !res.data) {
            Alert.alert("Error", res.backendMessage || res.error || "Failed to get download link");
            return null;
        }
        return res.data.url;
    };

    /**
     * Preview or download handler (enforces backend Phase 11 lifecycle state before requesting download-url)
     */
    const handlePreview = async (doc: NormalizedDocument) => {
        if (doc.source === 'legacy' && doc.legacyUrl) {
            Linking.openURL(doc.legacyUrl).catch(() => Alert.alert("Error", "Cannot open link"));
            return;
        }

        if (doc.source === 'phase11') {
            const lifecycle = getDocumentLifecycleInfo(doc);
            if (!lifecycle.previewable) {
                Alert.alert(lifecycle.alertTitle, lifecycle.alertMessage);
                return;
            }
            const url = await getDocumentDownloadUrl(doc.id, doc.versionId || undefined);
            if (url) {
                Linking.openURL(url).catch(() => Alert.alert("Error", "Cannot open link"));
            }
        }
    };

    const refreshDocuments = useCallback((force = true) => {
        return fetchPhase11Documents(force);
    }, [fetchPhase11Documents]);

    return {
        documents,
        loading,
        error,
        refreshDocuments,
        getDocumentDownloadUrl,
        handlePreview,
        FEATURE_FLAG_NEW_DOCUMENTS
    };
}
