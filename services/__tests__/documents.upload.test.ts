import { createDocument, createDocumentVersion, uploadContent, uploadPhase11Document } from '../documents.service';
import api from '../api';
import fs from 'fs';
import path from 'path';

jest.mock('../api');

describe('Phase 11 Document Uploads', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('1. metadata creation success & 6. correct entityType', async () => {
        const mockResponse = { data: { document: { documentId: 'doc-123' } } };
        (api.post as jest.Mock).mockResolvedValue(mockResponse);

        const res = await createDocument({
            entityType: 'Inventory',
            entityId: 'inv-456',
            metadata: { name: 'Test' }
        });

        expect(api.post).toHaveBeenCalledWith('/documents', {
            entityType: 'Inventory',
            entityId: 'inv-456',
            metadata: { name: 'Test' }
        });
        expect(res.data?.document.documentId).toBe('doc-123');
    });

    it('3. metadata creation failure & 5. network failure', async () => {
        (api.post as jest.Mock).mockRejectedValue({ message: 'Network error' });
        const res = await createDocument({
            entityType: 'Inventory',
            entityId: 'inv-456'
        });
        expect(res.error).toBe('Network error');
    });

    it('2. upload success & 7. multipart file field', async () => {
        const mockResponse = { data: { success: true } };
        (api.post as jest.Mock).mockResolvedValue(mockResponse);

        const formData = new FormData();
        formData.append('file', { name: 'test.pdf', uri: 'file://test.pdf' } as any);

        const res = await uploadContent('doc-123', formData);
        
        expect(api.post).toHaveBeenCalledWith('/documents/doc-123/upload', formData, {
            headers: { 'Content-Type': 'multipart/form-data' }
        });
        expect(res.error).toBeNull();
    });

    it('4. upload failure after metadata creation', async () => {
        (api.post as jest.Mock).mockRejectedValue({ response: { data: { error: 'Upload Failed' }, status: 500 } });
        const formData = new FormData();
        const res = await uploadContent('doc-123', formData);
        expect(res.backendError).toBe('Upload Failed');
        expect(res.httpStatus).toBe(500);
    });

    it('8. legacy arrays remain untouched & 9. no /api/upload call from migrated paths', () => {
        // We will statistically verify the source files
        const addDocContent = fs.readFileSync(path.join(__dirname, '../../app/add-document.tsx'), 'utf8');
        const uploadMediaContent = fs.readFileSync(path.join(__dirname, '../../app/upload-media.tsx'), 'utf8');

        // Should not have the old parent update logic
        expect(addDocContent).not.toMatch(/updateInventory\(id, \{ inventoryImages/);
        expect(addDocContent).not.toMatch(/updateContact\(id, \{ documents:/);
        
        // Should not have the old /upload endpoint active usage
        // Note: we can use negative lookahead or simple regex for api.post("/upload")
        expect(addDocContent).not.toMatch(/api\.post\s*\(\s*['"]\/upload['"]/);
        expect(uploadMediaContent).not.toMatch(/api\.post\s*\(\s*['"]\/upload['"]/);
        
        // Should use Phase 11
        expect(addDocContent).toMatch(/createDocument\(/);
        expect(addDocContent).toMatch(/uploadContent\(/);
        expect(uploadMediaContent).toMatch(/createDocument\(/);
        expect(uploadMediaContent).toMatch(/uploadContent\(/);
    });

    it('10. uploadPhase11Document creates a new version when updating existingDocumentId and falls back cleanly if locked', async () => {
        (api.post as jest.Mock)
            // First try createDocumentVersion -> succeeds
            .mockResolvedValueOnce({ data: { success: true, data: { versionId: 'ver-2', versionNumber: 2 } } })
            // Upload content -> succeeds
            .mockResolvedValueOnce({
                data: {
                    success: true,
                    data: {
                        document: { documentId: 'doc-existing', state: 'MALWARE_POLICY', currentVersion: 'ver-2' },
                        version: { versionId: 'ver-2', versionNumber: 2 },
                    },
                },
            });

        const res = await uploadPhase11Document(
            'Deal',
            '65d111111111111111111111',
            { uri: 'file:///builtup.jpg', name: 'builtup.jpg', mimeType: 'image/jpeg' },
            { imagesOnly: true, existingDocumentId: 'doc-existing' }
        );

        expect(api.post).toHaveBeenNthCalledWith(1, '/documents/doc-existing/versions', {});
        expect(api.post).toHaveBeenNthCalledWith(
            2,
            '/documents/doc-existing/upload',
            expect.any(FormData),
            expect.objectContaining({ headers: { 'Content-Type': 'multipart/form-data' } })
        );
        expect(res.documentId).toBe('doc-existing');
        expect(res.versionId).toBe('ver-2');

        jest.clearAllMocks();

        // Fallback path when existing document is locked (e.g. 409 MALWARE_POLICY)
        (api.post as jest.Mock)
            .mockRejectedValueOnce({ response: { status: 409, data: { error: 'Access denied due to document lifecycle state: MALWARE_POLICY' } } })
            .mockResolvedValueOnce({ data: { success: true, data: { document: { documentId: 'doc-fresh-99' } } } })
            .mockResolvedValueOnce({
                data: {
                    success: true,
                    data: {
                        document: { documentId: 'doc-fresh-99', state: 'ACTIVE', currentVersion: 'ver-1' },
                        version: { versionId: 'ver-1', versionNumber: 1 },
                    },
                },
            });

        const fallbackRes = await uploadPhase11Document(
            'Deal',
            '65d111111111111111111111',
            { uri: 'file:///quote.pdf', name: 'quote.pdf', mimeType: 'application/pdf' },
            { existingDocumentId: 'doc-locked-1' }
        );

        expect(api.post).toHaveBeenNthCalledWith(1, '/documents/doc-locked-1/versions', {});
        expect(api.post).toHaveBeenNthCalledWith(2, '/documents', expect.objectContaining({ entityType: 'Deal' }));
        expect(fallbackRes.documentId).toBe('doc-fresh-99');
        expect(fallbackRes.isClean).toBe(true);
    });
});

describe('M1.7-1 Media Lookup Contract', () => {
    it('1, 4, 5. payload does NOT contain "Media" and uses ObjectId from lookup', () => {
        const uploadMediaContent = fs.readFileSync(path.join(__dirname, '../../app/upload-media.tsx'), 'utf8');
        
        // Ensure "Media" is not hardcoded in the metadata payload
        expect(uploadMediaContent).not.toMatch(/documentCategory:\s*["']Media["']/);
        
        // Ensure the lookup logic is used
        expect(uploadMediaContent).toMatch(/const catRes = await getHierarchicalDocs\(\)/);
        expect(uploadMediaContent).toMatch(/\.lookup_value === "Media"/);
        expect(uploadMediaContent).toMatch(/documentCategory:\s*mediaCat\._id/);
    });

    it('2, 3. lookup does not contain Media or fails → upload blocked', () => {
        const uploadMediaContent = fs.readFileSync(path.join(__dirname, '../../app/upload-media.tsx'), 'utf8');
        
        // Ensure block logic exists
        expect(uploadMediaContent).toMatch(/if \(!mediaCat \|\| !mediaCat\._id\)/);
        expect(uploadMediaContent).toMatch(/Alert\.alert\("Error"/);
        expect(uploadMediaContent).toMatch(/setUploading\(false\)/);
        expect(uploadMediaContent).toMatch(/return;/); // prevents further upload
    });

    it('6. legacy inventory arrays remain untouched', () => {
        const uploadMediaContent = fs.readFileSync(path.join(__dirname, '../../app/upload-media.tsx'), 'utf8');
        
        // Ensure no push into legacy array
        expect(uploadMediaContent).toMatch(/DO NOT manually push the resulting document URL into inventory.media/);
        // Specifically check that `media` state is NOT updated with Phase 11 URLs
        expect(uploadMediaContent).not.toMatch(/setMedia\(\[\.\.\.media,\s*\{/);
    });
});
