import fs from 'fs';
import path from 'path';
import api from '@/services/api';
import {
  isValidPhase11Entity,
  uploadPhase11Document,
  getDealQuoteDocument,
} from '@/services/documents.service';
import { sendReply } from '@/services/activities.service';

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  },
}));

const mockedApi = api as jest.Mocked<typeof api>;
const DEAL_ID = '507f1f77bcf86cd799439011';
const INV_ID = '507f1f77bcf86cd799439012';
const LEAD_ID = '507f1f77bcf86cd799439013';

describe('M16-R2.39: Mobile Phase 11 Document Migration Contracts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('isValidPhase11Entity', () => {
    it('accepts backend-supported entity types with valid 24-hex ObjectIds', () => {
      expect(isValidPhase11Entity('Lead', LEAD_ID)).toBe(true);
      expect(isValidPhase11Entity('Deal', DEAL_ID)).toBe(true);
      expect(isValidPhase11Entity('Inventory', INV_ID)).toBe(true);
      expect(isValidPhase11Entity('RentalInspection', INV_ID)).toBe(true);
    });

    it('rejects unsupported entity types and invalid ObjectIds', () => {
      expect(isValidPhase11Entity('Conversation', LEAD_ID)).toBe(false);
      expect(isValidPhase11Entity('Activity', LEAD_ID)).toBe(false);
      expect(isValidPhase11Entity('Deal', 'not-an-object-id')).toBe(false);
      expect(isValidPhase11Entity(undefined, DEAL_ID)).toBe(false);
    });
  });

  describe('uploadPhase11Document', () => {
    it('creates a document and uploads bytes for valid JPEG image (Built-Up Details)', async () => {
      mockedApi.post
        .mockResolvedValueOnce({
          data: { success: true, data: { document: { documentId: 'doc-bu-1', state: 'PENDING' } } },
        })
        .mockResolvedValueOnce({
          data: {
            success: true,
            data: {
              document: { documentId: 'doc-bu-1', state: 'MALWARE_POLICY', currentVersion: 'v1' },
              version: { versionId: 'v1' },
            },
          },
        });

      const res = await uploadPhase11Document(
        'Inventory',
        INV_ID,
        { uri: 'file:///tmp/floor.jpg', name: 'floor.jpg', mimeType: 'image/jpeg', size: 1024 },
        { imagesOnly: true, docCategory: 'Built-Up', docType: 'Image' }
      );

      expect(res.documentId).toBe('doc-bu-1');
      expect(res.state).toBe('MALWARE_POLICY');
      expect(res.isScanPending).toBe(true);
      expect(res.isClean).toBe(false);
      expect(mockedApi.post).toHaveBeenCalledTimes(2);
      expect(mockedApi.post.mock.calls[0][0]).toBe('/documents');
      expect(mockedApi.post.mock.calls[1][0]).toBe('/documents/doc-bu-1/upload');
    });

    it('reuses existingDocumentId on retry without creating a duplicate Document', async () => {
      mockedApi.post
        .mockResolvedValueOnce({
          data: {
            success: true,
            data: { versionId: 'v2', documentId: 'doc-existing-1', versionNumber: 2 },
          },
        })
        .mockResolvedValueOnce({
          data: {
            success: true,
            data: {
              document: { documentId: 'doc-existing-1', state: 'PROCESSING' },
              version: { versionId: 'v2' },
            },
          },
        });

      const res = await uploadPhase11Document(
        'Deal',
        DEAL_ID,
        { uri: 'file:///tmp/quote.pdf', name: 'quote.pdf', mimeType: 'application/pdf', size: 4096 },
        { docCategory: 'Quotation', docType: 'PDF', existingDocumentId: 'doc-existing-1' }
      );

      expect(res.documentId).toBe('doc-existing-1');
      expect(mockedApi.post).toHaveBeenCalledTimes(2);
      expect(mockedApi.post.mock.calls[0][0]).toBe('/documents/doc-existing-1/versions');
      expect(mockedApi.post.mock.calls[1][0]).toBe('/documents/doc-existing-1/upload');
    });

    it('cleans up newly created orphan PENDING document when upload fails', async () => {
      mockedApi.post
        .mockResolvedValueOnce({
          data: { success: true, data: { document: { documentId: 'doc-orphan-1', state: 'PENDING' } } },
        })
        .mockRejectedValue(new Error('Network timeout'));
      mockedApi.delete.mockResolvedValueOnce({ data: { success: true } });

      await expect(
        uploadPhase11Document(
          'Inventory',
          INV_ID,
          { uri: 'file:///tmp/floor.png', name: 'floor.png', mimeType: 'image/png', size: 2048 },
          { imagesOnly: true }
        )
      ).rejects.toThrow('Network timeout');

      expect(mockedApi.delete).toHaveBeenCalledWith('/documents/doc-orphan-1');
    });

    it('does NOT delete existingDocumentId when retrying upload fails', async () => {
      mockedApi.post
        .mockResolvedValueOnce({
          data: {
            success: true,
            data: { versionId: 'v2', documentId: 'doc-existing-1', versionNumber: 2 },
          },
        })
        .mockRejectedValue({
          response: { status: 400, data: { error: 'Transient failure' } },
          message: 'Transient failure',
        });

      await expect(
        uploadPhase11Document(
          'Deal',
          DEAL_ID,
          { uri: 'file:///tmp/quote.pdf', name: 'quote.pdf', mimeType: 'application/pdf', size: 4096 },
          { existingDocumentId: 'doc-existing-1' }
        )
      ).rejects.toThrow('Transient failure');

      expect(mockedApi.delete).not.toHaveBeenCalled();
    });

    it('blocks unsupported video/audio files and oversized payloads before calling API', async () => {
      await expect(
        uploadPhase11Document(
          'Inventory',
          INV_ID,
          { uri: 'file:///tmp/tour.mp4', name: 'tour.mp4', mimeType: 'video/mp4', size: 1024 },
          { imagesOnly: true }
        )
      ).rejects.toThrow(/Video uploads are currently unavailable/i);

      await expect(
        uploadPhase11Document(
          'Deal',
          DEAL_ID,
          { uri: 'file:///tmp/memo.m4a', name: 'memo.m4a', mimeType: 'audio/m4a', size: 1024 }
        )
      ).rejects.toThrow(/Audio uploads are not supported/i);

      await expect(
        uploadPhase11Document(
          'Deal',
          DEAL_ID,
          { uri: 'file:///tmp/huge.pdf', name: 'huge.pdf', mimeType: 'application/pdf', size: 30 * 1024 * 1024 }
        )
      ).rejects.toThrow(/maximum allowed size/i);

      expect(mockedApi.post).not.toHaveBeenCalled();
    });
  });

  describe('getDealQuoteDocument', () => {
    it('returns ready with fresh downloadUrl for ACTIVE PDF', async () => {
      mockedApi.get.mockResolvedValueOnce({
        data: {
          success: true,
          status: 'ready',
          documentId: 'doc-quote-1',
          versionId: 'v1',
          downloadUrl: 'https://storage.internal/doc-quote-1?sig=fresh',
          expiresAt: Date.now() + 300000,
          state: 'ACTIVE',
        },
      });

      const res = await getDealQuoteDocument(DEAL_ID);
      expect(res.status).toBe('ready');
      expect(res.downloadUrl).toBe('https://storage.internal/doc-quote-1?sig=fresh');
      expect(mockedApi.get).toHaveBeenCalledWith(`/deals/${DEAL_ID}/quote-document`);
    });

    it('returns processing on 409 DOCUMENT_SCAN_PENDING without exposing URL', async () => {
      mockedApi.get.mockRejectedValueOnce({
        response: {
          status: 409,
          data: { status: 'processing', code: 'DOCUMENT_SCAN_PENDING', state: 'MALWARE_POLICY', error: 'Scanning' },
        },
      });

      const res = await getDealQuoteDocument(DEAL_ID);
      expect(res.status).toBe('processing');
      expect(res.code).toBe('DOCUMENT_SCAN_PENDING');
      expect(res.downloadUrl).toBeUndefined();
    });

    it('returns rejected on 403 DOCUMENT_SECURITY_BLOCKED', async () => {
      mockedApi.get.mockRejectedValueOnce({
        response: {
          status: 403,
          data: { status: 'rejected', code: 'DOCUMENT_SECURITY_BLOCKED', state: 'REJECTED', error: 'Blocked' },
        },
      });

      const res = await getDealQuoteDocument(DEAL_ID);
      expect(res.status).toBe('rejected');
      expect(res.code).toBe('DOCUMENT_SECURITY_BLOCKED');
      expect(res.downloadUrl).toBeUndefined();
    });

    it('preserves legacy quoteUrl compatibility', async () => {
      mockedApi.get.mockResolvedValueOnce({
        data: { success: true, status: 'legacy', legacyUrl: '/uploads/old-quote.pdf' },
      });

      const res = await getDealQuoteDocument(DEAL_ID);
      expect(res.status).toBe('legacy');
      expect(res.legacyUrl).toBe('/uploads/old-quote.pdf');
    });
  });

  describe('sendReply Phase 11 attachment contract', () => {
    it('sends documentId with X-Idempotency-Key and no client URL', async () => {
      mockedApi.post.mockResolvedValueOnce({ data: { success: true } });

      const res = await sendReply({
        phoneNumber: '+919999999999',
        channel: 'whatsapp',
        entityType: 'Lead',
        entityId: LEAD_ID,
        idempotencyKey: 'msg_idem_1',
        attachment: {
          type: 'document',
          documentId: 'doc-msg-1',
          filename: 'brochure.pdf',
        },
      });

      expect(res.success).toBe(true);
      expect(mockedApi.post).toHaveBeenCalledWith(
        '/activities/messaging/reply',
        {
          phoneNumber: '+919999999999',
          channel: 'whatsapp',
          entityType: 'Lead',
          entityId: LEAD_ID,
          attachment: {
            type: 'document',
            documentId: 'doc-msg-1',
            filename: 'brochure.pdf',
          },
        },
        { headers: { 'X-Idempotency-Key': 'msg_idem_1' } }
      );
    });

    it('preserves legacy text-only message calls', async () => {
      mockedApi.post.mockResolvedValueOnce({ data: { success: true } });
      await sendReply({ phoneNumber: '+919999999999', message: 'Hello', channel: 'whatsapp' });
      expect(mockedApi.post).toHaveBeenCalledWith('/activities/messaging/reply', {
        phoneNumber: '+919999999999',
        message: 'Hello',
        channel: 'whatsapp',
      });
    });
  });

  describe('Caller source-level hygiene guards', () => {
    const repoRoot = path.resolve(__dirname, '../..');

    it('conversation.tsx, add-builtup-details.tsx, and add-quote.tsx no longer call legacy /upload', () => {
      for (const rel of ['app/conversation.tsx', 'app/add-builtup-details.tsx', 'app/add-quote.tsx']) {
        const src = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
        expect(src).not.toMatch(/api\.post\(\s*['"]\/upload['"]/);
        expect(src).toMatch(/uploadPhase11Document/);
      }
    });

    it('outcome.tsx remains excluded from Phase 11 migration', () => {
      const src = fs.readFileSync(path.join(repoRoot, 'app/outcome.tsx'), 'utf8');
      expect(src).not.toMatch(/uploadPhase11Document/);
    });
  });
});
