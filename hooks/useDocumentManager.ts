import { useState, useCallback, useEffect } from 'react';
import { 
    listDocuments, 
    getDownloadUrl, 
    Phase11Document, 
    deleteDocument, 
    createDocument, 
    uploadContent 
} from '../services/documents.service';
import { Alert, Linking } from 'react-native';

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
}

export function useDocumentManager({ entityType, entityId, legacyDocuments = [] }: UseDocumentManagerProps) {
    const [documents, setDocuments] = useState<NormalizedDocument[]>([]);
    const [loading, setLoading] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);

    // Feature Flag: Enable new document upload flow.
    const FEATURE_FLAG_NEW_DOCUMENTS = true;

    const fetchAndMergeDocuments = useCallback(async () => {
        if (!entityType || !entityId) return;
        
        setLoading(true);
        setError(null);
        
        try {
            // 1. Fetch Phase 11
            let phase11Docs: Phase11Document[] = [];
            if (FEATURE_FLAG_NEW_DOCUMENTS) {
                const res = await listDocuments(entityType, entityId);
                if (res.error) {
                    console.warn("[useDocumentManager] Error fetching Phase 11 docs:", res.error);
                } else if (res.data) {
                    phase11Docs = res.data;
                }
            }

            // 2. Map Phase 11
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

            // 3. Map Legacy
            // Legacy docs are often arrays of URL strings.
            const mappedLegacy: NormalizedDocument[] = legacyDocuments.map((item, index) => {
                const isString = typeof item === 'string';
                const url = isString ? item : item.url;
                const name = isString ? url.split('/').pop() || `Legacy Document ${index + 1}` : item.name || `Legacy Document ${index + 1}`;
                
                return {
                    id: `legacy-${index}-${url}`,
                    name,
                    mimeType: null,
                    size: null,
                    source: 'legacy',
                    entityType,
                    entityId,
                    createdAt: new Date().toISOString(), // Fallback if unavailable
                    versionId: null,
                    legacyUrl: url,
                    originalData: item
                };
            });

            // 4. Merge & Deduplicate (simple identity)
            const allDocs = [...mappedLegacy, ...mappedPhase11];
            
            // Sort by newest first (naive approach since legacy might lack timestamps)
            allDocs.sort((a, b) => {
                const dateA = new Date(a.createdAt).getTime();
                const dateB = new Date(b.createdAt).getTime();
                return dateB - dateA;
            });

            setDocuments(allDocs);
        } catch (err: any) {
            setError(err.message || "Failed to load documents");
        } finally {
            setLoading(false);
        }
    }, [entityType, entityId, legacyDocuments]);

    useEffect(() => {
        fetchAndMergeDocuments();
    }, [fetchAndMergeDocuments]);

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
     * Preview or download handler
     */
    const handlePreview = async (doc: NormalizedDocument) => {
        if (doc.source === 'legacy' && doc.legacyUrl) {
            Linking.openURL(doc.legacyUrl).catch(e => Alert.alert("Error", "Cannot open link"));
            return;
        }

        if (doc.source === 'phase11') {
            const url = await getDocumentDownloadUrl(doc.id, doc.versionId || undefined);
            if (url) {
                Linking.openURL(url).catch(e => Alert.alert("Error", "Cannot open link"));
            }
        }
    };

    return {
        documents,
        loading,
        error,
        refreshDocuments: fetchAndMergeDocuments,
        getDocumentDownloadUrl,
        handlePreview,
        FEATURE_FLAG_NEW_DOCUMENTS
    };
}
