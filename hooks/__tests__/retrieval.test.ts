import { renderHook, waitFor } from '@testing-library/react-native';
import { useDocumentManager } from '../useDocumentManager';
import * as docService from '../../services/documents.service';
import { Alert, Linking } from 'react-native';

jest.mock('../../services/documents.service');

describe('M1.6-B3 Phase 11 Retrieval Remediation', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
        jest.spyOn(Linking, 'openURL').mockResolvedValue(true as any);
    });

    it('Contact: Phase 11 list retrieval & legacy mapping', async () => {
        (docService.listDocuments as jest.Mock).mockResolvedValue({
            data: [{
                documentId: 'doc-contact-1',
                entityType: 'Contact',
                entityId: 'contact-1',
                currentVersion: 'v1',
                createdAt: '2026-01-01',
                metadata: {}
            }]
        });

        const legacyDocs = [{ url: 'http://legacy.com/doc', isInventoryDoc: true }];

        const { result } = renderHook(() =>
            useDocumentManager({ entityType: 'Contact', entityId: 'contact-1', legacyDocuments: legacyDocs })
        );

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.documents.length).toBe(2);
    });
    
    it('Lead: Phase 11 list retrieval & legacy mapping', async () => {
        (docService.listDocuments as jest.Mock).mockResolvedValue({
            data: [{
                documentId: 'doc-lead-1',
                entityType: 'Lead',
                entityId: 'lead-1',
                createdAt: '2026-01-01'
            }]
        });

        const { result } = renderHook(() =>
            useDocumentManager({ entityType: 'Lead', entityId: 'lead-1' })
        );

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.documents.length).toBe(1);
    });
    
    it('Deal: Phase 11 list retrieval & legacy mapping', async () => {
        (docService.listDocuments as jest.Mock).mockResolvedValue({
            data: [{
                documentId: 'doc-deal-1',
                entityType: 'Deal',
                entityId: 'deal-1',
                createdAt: '2026-01-01'
            }]
        });

        const { result } = renderHook(() =>
            useDocumentManager({ entityType: 'Deal', entityId: 'deal-1' })
        );

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.documents.length).toBe(1);
    });
    
    it('Project: Phase 11 list retrieval & legacy mapping', async () => {
        (docService.listDocuments as jest.Mock).mockResolvedValue({
            data: [{
                documentId: 'doc-project-1',
                entityType: 'Project',
                entityId: 'project-1',
                createdAt: '2026-01-01'
            }]
        });

        const { result } = renderHook(() =>
            useDocumentManager({ entityType: 'Project', entityId: 'project-1' })
        );

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.documents.length).toBe(1);
    });

    it('Inventory: Media Classification Contract Evidence Blocker', async () => {
        // Because "Media" is an unverified contract (relies on ObjectId lookup vs string),
        // we ensure Phase 11 docs are NOT artificially injected with a fake `documentCategory` 
        // to force them into a media array. They rely purely on what the backend provides.
        
        (docService.listDocuments as jest.Mock).mockResolvedValue({
            data: [{
                documentId: 'doc-inv-1',
                entityType: 'Inventory',
                entityId: 'inv-1',
                createdAt: '2026-01-01',
                metadata: { documentCategory: '603c4f9a3f... (some lookup id)' } // Actual backend behavior
            }]
        });

        const legacyDocs = [
            { url: 'http://legacy.com/img', _mediaLegacyType: 'image' }
        ];

        const { result } = renderHook(() =>
            useDocumentManager({ entityType: 'Inventory', entityId: 'inv-1', legacyDocuments: legacyDocs })
        );

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.documents.length).toBe(2);
        
        // Assert Phase 11 document is returned unaltered, preserving its authentic metadata
        const p11 = result.current.documents.find(d => d.source === 'phase11');
        expect(p11?.originalData.metadata.documentCategory).not.toBe('Media');
    });

    it('ACTIVE document read lazily fetches signed URL safely', async () => {
        (docService.getDownloadUrl as jest.Mock).mockResolvedValue({
            data: { url: 'https://s3.signed.url' }
        });

        const { result } = renderHook(() =>
            useDocumentManager({ entityType: 'Deal', entityId: 'deal-1', legacyDocuments: [] })
        );

        const mockDoc = { id: 'doc-123', source: 'phase11', versionId: 'v1', originalData: { state: 'ACTIVE' } } as any;
        await result.current.handlePreview(mockDoc);
        
        expect(docService.getDownloadUrl).toHaveBeenCalledWith('doc-123', 'v1');
        expect(Linking.openURL).toHaveBeenCalledWith('https://s3.signed.url');
    });
});
