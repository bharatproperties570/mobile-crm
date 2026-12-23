import { renderHook, waitFor } from '@testing-library/react-native';
import { useDocumentManager } from '../useDocumentManager';
import * as docService from '../../services/documents.service';
import { Alert, Linking } from 'react-native';

// Mock the services
jest.mock('../../services/documents.service', () => ({
    listDocuments: jest.fn(),
    getDownloadUrl: jest.fn(),
}));

describe('useDocumentManager', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
        jest.spyOn(Linking, 'openURL').mockResolvedValue(true as any);
    });

    it('A. Phase 11 list success & C. Phase11 + legacy merge', async () => {
        const mockPhase11Docs = [{
            documentId: 'doc-123',
            entityType: 'Contact',
            entityId: 'ent-456',
            metadata: { name: 'My Phase11 Doc' },
            createdAt: '2026-01-01T00:00:00.000Z',
            mimeType: 'application/pdf',
            sizeBytes: 1024,
            currentVersion: 'v1'
        }];
        
        (docService.listDocuments as jest.Mock).mockResolvedValue({
            data: mockPhase11Docs,
            error: null
        });

        const legacyDocs = ['https://legacy.com/old.pdf'];

        const { result } = renderHook(() =>
            useDocumentManager({ entityType: 'Contact', entityId: 'ent-456', legacyDocuments: legacyDocs })
        );

        await waitFor(() => expect(result.current.loading).toBe(false));

        expect(result.current.documents.length).toBe(2);
        
        // Assert Phase 11 doc
        const phase11 = result.current.documents.find(d => d.source === 'phase11');
        expect(phase11).toBeTruthy();
        expect(phase11?.id).toBe('doc-123');
        expect(phase11?.name).toBe('My Phase11 Doc');

        // Assert Legacy doc
        const legacy = result.current.documents.find(d => d.source === 'legacy');
        expect(legacy).toBeTruthy();
        expect(legacy?.legacyUrl).toBe('https://legacy.com/old.pdf');
    });

    it('B. Legacy-only list', async () => {
        (docService.listDocuments as jest.Mock).mockResolvedValue({
            data: [],
            error: null
        });

        const legacyDocs = ['https://legacy.com/one.jpg', 'https://legacy.com/two.jpg'];

        const { result } = renderHook(() =>
            useDocumentManager({ entityType: 'Contact', entityId: 'ent-456', legacyDocuments: legacyDocs })
        );

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.documents.length).toBe(2);
        expect(result.current.documents[0].source).toBe('legacy');
    });

    it('D. duplicate-safe merge (preserves source info)', async () => {
        // Simple identity test: same URL string in legacy is handled safely by map
        (docService.listDocuments as jest.Mock).mockResolvedValue({
            data: [],
            error: null
        });

        const legacyDocs = ['https://dup.com', 'https://dup.com'];

        const { result } = renderHook(() =>
            useDocumentManager({ entityType: 'Contact', entityId: 'ent-456', legacyDocuments: legacyDocs })
        );

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.documents.length).toBe(2);
        expect(result.current.documents[0].id).not.toBe(result.current.documents[1].id); // Uses index internally
    });

    it('E. Phase11 download URL request (lazy loading)', async () => {
        (docService.listDocuments as jest.Mock).mockResolvedValue({ data: [], error: null });
        (docService.getDownloadUrl as jest.Mock).mockResolvedValue({
            data: { url: 'https://s3.signed.url' },
            error: null
        });

        const { result } = renderHook(() =>
            useDocumentManager({ entityType: 'Contact', entityId: 'ent-456', legacyDocuments: [] })
        );

        await waitFor(() => expect(result.current.loading).toBe(false));
        
        const url = await result.current.getDocumentDownloadUrl('doc-123');
        expect(url).toBe('https://s3.signed.url');
        expect(docService.getDownloadUrl).toHaveBeenCalledWith('doc-123', undefined);
    });

    it('F. API error propagation', async () => {
        (docService.listDocuments as jest.Mock).mockResolvedValue({
            data: [],
            error: "Network failed",
            httpStatus: undefined,
            backendMessage: "Network failed"
        });

        const { result } = renderHook(() =>
            useDocumentManager({ entityType: 'Contact', entityId: 'ent-456', legacyDocuments: [] })
        );

        await waitFor(() => expect(result.current.loading).toBe(false));
        // Hook swallows list fetch error into console.warn but continues rendering legacy if any
        expect(result.current.documents.length).toBe(0);
        
        // Let's test error propagation on download URL
        (docService.getDownloadUrl as jest.Mock).mockResolvedValue({
            data: null,
            error: "Unauthorized",
            httpStatus: 403,
            backendMessage: "No access"
        });

        const url = await result.current.getDocumentDownloadUrl('doc-123');
        expect(url).toBeNull();
        expect(Alert.alert).toHaveBeenCalledWith("Error", "No access");
    });

    it('G. Inline legacyDocuments array rerenders do NOT trigger infinite listDocuments loops', async () => {
        (docService.listDocuments as jest.Mock).mockResolvedValue({ data: [], error: null });

        const { result, rerender } = renderHook(
            ({ tick }: { tick: number }) =>
                useDocumentManager({
                    entityType: 'Lead',
                    entityId: 'lead-stable-1',
                    legacyDocuments: [{ url: `https://legacy.com/${tick > -1 ? 'a' : 'b'}.pdf`, documentPicture: 'https://legacy.com/pic.jpg' }],
                }),
            { initialProps: { tick: 0 } }
        );

        await waitFor(() => expect(result.current.loading).toBe(false));
        rerender({ tick: 1 });
        rerender({ tick: 2 });

        await waitFor(() => expect(docService.listDocuments).toHaveBeenCalledTimes(1));
        expect(result.current.documents.length).toBe(1);
    });

    it('H. M16-R2.22 enforces lifecycle fail-closed preview gating: only ACTIVE invokes getDownloadUrl', async () => {
        const docsByState = [
            'PENDING',
            'UPLOADING',
            'PROCESSING',
            'CONTENT_VALIDATION',
            'MALWARE_POLICY',
            'REJECTED',
            'QUARANTINED',
            'DELETED',
            'PURGE_ELIGIBLE',
            'PURGED',
            'MIGRATING',
            'MIGRATION_FAILED',
            'ACTIVE',
        ].map((state, idx) => ({
            documentId: `doc-${state.toLowerCase()}`,
            entityType: 'Deal',
            entityId: 'deal-1',
            state,
            metadata: { name: `Doc ${state}` },
            createdAt: `2026-02-01T00:00:0${idx % 10}.000Z`,
            mimeType: 'application/pdf',
            sizeBytes: 2048,
            currentVersion: `v-${state}`,
        }));

        (docService.listDocuments as jest.Mock).mockResolvedValue({ data: docsByState, error: null });
        (docService.getDownloadUrl as jest.Mock).mockResolvedValue({
            data: { url: 'https://signed.example.com/active.pdf' },
            error: null,
        });

        const { result } = renderHook(() =>
            useDocumentManager({ entityType: 'Deal', entityId: 'deal-1', legacyDocuments: [] })
        );

        await waitFor(() => expect(result.current.documents).toHaveLength(13));

        // Non-ACTIVE states MUST block preview and never request getDownloadUrl
        for (const doc of result.current.documents.filter((d) => d.originalData.state !== 'ACTIVE')) {
            await result.current.handlePreview(doc);
        }
        expect(docService.getDownloadUrl).not.toHaveBeenCalled();
        expect(Linking.openURL).not.toHaveBeenCalled();
        expect(Alert.alert).toHaveBeenCalledWith('Security Scan Pending', expect.stringContaining('malware'));
        expect(Alert.alert).toHaveBeenCalledWith('Incomplete Upload', expect.stringContaining('re-upload'));
        expect(Alert.alert).toHaveBeenCalledWith('Document Unavailable', expect.stringContaining('quarantined'));

        // ACTIVE state triggers signed download URL preview normally
        const activeDoc = result.current.documents.find((d) => d.originalData.state === 'ACTIVE')!;
        await result.current.handlePreview(activeDoc);
        expect(docService.getDownloadUrl).toHaveBeenCalledTimes(1);
        expect(docService.getDownloadUrl).toHaveBeenCalledWith('doc-active', 'v-ACTIVE');
        expect(Linking.openURL).toHaveBeenCalledWith('https://signed.example.com/active.pdf');
    });
});
