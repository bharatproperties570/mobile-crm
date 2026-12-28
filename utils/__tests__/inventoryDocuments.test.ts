import type { NormalizedDocument } from '@/hooks/useDocumentManager';
import {
  getDocumentLifecycleInfo,
  isIncompletePhase11Document,
  isInventoryMediaVideo,
  isPhase11MediaDocument,
  partitionInventoryDocuments,
  tagLegacyInventoryMedia,
} from '../inventoryDocuments';

const MEDIA_CAT_ID = '64a000000000000000000001';
const LEGAL_CAT_ID = '64a000000000000000000002';
const KYC_CAT_ID = '64a000000000000000000003';
const IMAGE_TYPE_ID = '64b000000000000000000001';
const VIDEO_TYPE_ID = '64b000000000000000000002';
const REGISTRY_TYPE_ID = '64b000000000000000000003';

const lookupMap: Record<string, string> = {
  [MEDIA_CAT_ID]: 'Media',
  [LEGAL_CAT_ID]: 'Legal',
  [KYC_CAT_ID]: 'KYC',
  [IMAGE_TYPE_ID]: 'Image',
  [VIDEO_TYPE_ID]: 'Video',
  [REGISTRY_TYPE_ID]: 'Registry',
};

const resolveLookup = (_type: string, value: any): string => {
  if (typeof value === 'object' && value !== null) {
    return value.lookup_value || value.name || '—';
  }
  const str = String(value ?? '');
  if (lookupMap[str]) return lookupMap[str];
  if (/^[a-f0-9]{24}$/i.test(str)) return '—';
  return str;
};

const makePhase11Doc = (overrides: Partial<NormalizedDocument> & { metadata?: any } = {}): NormalizedDocument => {
  const { metadata = {}, ...rest } = overrides;
  return {
    id: rest.id || 'doc-1',
    name: rest.name || 'Document',
    mimeType: rest.mimeType !== undefined ? rest.mimeType : 'image/jpeg',
    size: rest.size !== undefined ? rest.size : 1024,
    source: 'phase11',
    entityType: 'Inventory',
    entityId: 'inv-1',
    createdAt: '2026-01-01T00:00:00.000Z',
    versionId: rest.versionId !== undefined ? rest.versionId : 'v1',
    legacyUrl: null,
    originalData: {
      documentId: rest.id || 'doc-1',
      metadata,
    },
  };
};

describe('inventoryDocuments Phase 11 media classification', () => {
  it('classifies Phase 11 image with Document-Category ObjectId resolving to Media as displayMedia', () => {
    const imgDoc = makePhase11Doc({
      id: 'p11-img-1',
      name: 'Living Room',
      mimeType: 'image/jpeg',
      metadata: {
        documentCategory: MEDIA_CAT_ID,
        documentName: 'Media',
        documentType: IMAGE_TYPE_ID,
        type: 'Image',
        name: 'living_room.jpg',
      },
    });

    const { displayDocs, displayMedia } = partitionInventoryDocuments([imgDoc], resolveLookup);
    expect(displayMedia.map((d) => d.id)).toEqual(['p11-img-1']);
    expect(displayDocs).toHaveLength(0);
    expect(isInventoryMediaVideo(imgDoc, resolveLookup)).toBe(false);
  });

  it('classifies Phase 11 video with Document-Category ObjectId resolving to Media as displayMedia video', () => {
    const vidDoc = makePhase11Doc({
      id: 'p11-vid-1',
      name: 'Unit Walkthrough',
      mimeType: 'video/mp4',
      metadata: {
        documentCategory: MEDIA_CAT_ID,
        documentType: VIDEO_TYPE_ID,
        name: 'walkthrough.mp4',
      },
    });

    const { displayDocs, displayMedia } = partitionInventoryDocuments([vidDoc], resolveLookup);
    expect(displayMedia.map((d) => d.id)).toEqual(['p11-vid-1']);
    expect(displayDocs).toHaveLength(0);
    expect(isInventoryMediaVideo(vidDoc, resolveLookup)).toBe(true);
  });

  it('falls back to metadata.documentName="Media" when lookup cache is cold (ObjectId unresolved)', () => {
    const coldResolver = () => '—';
    const imgDoc = makePhase11Doc({
      id: 'p11-cold-img',
      mimeType: 'image/png',
      metadata: {
        documentCategory: MEDIA_CAT_ID,
        documentName: 'Media',
        type: 'Image',
      },
    });

    expect(isPhase11MediaDocument(imgDoc, coldResolver)).toBe(true);
  });

  it('supports populated lookup objects for documentCategory and documentType', () => {
    const populatedVid = makePhase11Doc({
      id: 'p11-pop-vid',
      mimeType: null,
      metadata: {
        documentCategory: { _id: MEDIA_CAT_ID, lookup_value: 'Media' },
        documentType: { _id: VIDEO_TYPE_ID, lookup_value: 'Videos' },
      },
    });

    expect(isPhase11MediaDocument(populatedVid, resolveLookup)).toBe(true);
    expect(isInventoryMediaVideo(populatedVid, resolveLookup)).toBe(true);
  });

  it('keeps ordinary Phase 11 documents (including scanned image/* KYC/Legal docs) out of Media Gallery', () => {
    const legalPdf = makePhase11Doc({
      id: 'p11-pdf',
      mimeType: 'application/pdf',
      metadata: {
        documentCategory: LEGAL_CAT_ID,
        documentName: 'Legal',
        documentType: REGISTRY_TYPE_ID,
        type: 'Registry',
      },
    });
    const kycScan = makePhase11Doc({
      id: 'p11-kyc-jpg',
      mimeType: 'image/jpeg',
      metadata: {
        documentCategory: KYC_CAT_ID,
        documentName: 'KYC',
        type: 'Aadhaar',
      },
    });
    const mislabelledLegal = makePhase11Doc({
      id: 'p11-mislabelled',
      mimeType: 'image/jpeg',
      metadata: {
        documentCategory: LEGAL_CAT_ID,
        documentName: 'Media', // authoritative lookup ID resolves to Legal -> must NOT be treated as Media
      },
    });
    const unknownImage = makePhase11Doc({
      id: 'p11-unknown-img',
      mimeType: 'image/jpeg',
      metadata: {
        documentCategory: '64a999999999999999999999',
      },
    });

    const { displayDocs, displayMedia } = partitionInventoryDocuments(
      [legalPdf, kycScan, mislabelledLegal, unknownImage],
      resolveLookup
    );
    expect(displayMedia).toHaveLength(0);
    expect(displayDocs.map((d) => d.id)).toEqual([
      'p11-pdf',
      'p11-kyc-jpg',
      'p11-mislabelled',
      'p11-unknown-img',
    ]);
  });

  it('preserves legacy images/videos (objects and URL strings) and legacy documents', () => {
    const taggedLegacy = [
      ...tagLegacyInventoryMedia([{ url: 'https://legacy/doc.pdf', documentType: 'Deed' }], 'doc'),
      ...tagLegacyInventoryMedia(['https://legacy/photo.jpg'], 'image'),
      ...tagLegacyInventoryMedia([{ url: 'https://legacy/tour.mp4', title: 'Tour' }], 'video'),
    ].map((item, idx) => ({
      id: `legacy-${idx}`,
      name: `legacy-${idx}`,
      mimeType: null,
      size: null,
      source: 'legacy' as const,
      entityType: 'Inventory',
      entityId: 'inv-1',
      createdAt: '2025-01-01T00:00:00.000Z',
      versionId: null,
      legacyUrl: item.url,
      originalData: item,
    }));

    const { displayDocs, displayMedia } = partitionInventoryDocuments(taggedLegacy, resolveLookup);
    expect(displayDocs.map((d) => d.id)).toEqual(['legacy-0']);
    expect(displayMedia.map((d) => d.id)).toEqual(['legacy-1', 'legacy-2']);
    expect(isInventoryMediaVideo(displayMedia[0], resolveLookup)).toBe(false);
    expect(isInventoryMediaVideo(displayMedia[1], resolveLookup)).toBe(true);
  });

  it('evaluates Phase 11 completeness against verified backend lifecycle and upload contract (M16-R2.9)', () => {
    const withState = (state: string | undefined, overrides: Partial<NormalizedDocument> = {}): NormalizedDocument => {
      const doc = makePhase11Doc({
        ...overrides,
        metadata: { documentCategory: MEDIA_CAT_ID, documentName: 'Media' },
      });
      if (state !== undefined) {
        doc.originalData.state = state;
      }
      return doc;
    };

    // Explicit PENDING / UPLOADING with populated versionId (real createDocument() behavior)
    expect(isIncompletePhase11Document(withState('PENDING', { versionId: 'ver-1', mimeType: null, size: null }))).toBe(true);
    expect(isIncompletePhase11Document(withState('PENDING', { versionId: 'ver-1', mimeType: 'image/jpeg', size: 2048 }))).toBe(true);
    expect(isIncompletePhase11Document(withState('UPLOADING', { versionId: 'ver-1', mimeType: null, size: null }))).toBe(true);

    // Explicit ACTIVE and other post-upload states with full or partial DTO fields
    expect(isIncompletePhase11Document(withState('ACTIVE', { versionId: 'ver-1', mimeType: 'image/jpeg', size: 2048 }))).toBe(false);
    expect(isIncompletePhase11Document(withState('ACTIVE', { versionId: 'ver-1', mimeType: null, size: null }))).toBe(false);
    expect(isIncompletePhase11Document(withState('ACTIVE', { versionId: 'ver-1', mimeType: 'image/jpeg', size: null }))).toBe(false);
    expect(isIncompletePhase11Document(withState('PROCESSING', { versionId: 'ver-1', mimeType: null, size: null }))).toBe(false);
    expect(isIncompletePhase11Document(withState('CONTENT_VALIDATION', { versionId: 'ver-1', mimeType: null, size: 1024 }))).toBe(false);
    expect(isIncompletePhase11Document(withState('MALWARE_POLICY', { versionId: 'ver-1', mimeType: 'image/jpeg', size: 2048 }))).toBe(false);
    expect(isIncompletePhase11Document(withState('MALWARE_POLICY', { versionId: 'ver-1', mimeType: null, size: null }))).toBe(false);

    // State absent: requires BOTH non-empty mimeType AND finite size > 0
    expect(isIncompletePhase11Document(withState(undefined, { versionId: 'ver-1', mimeType: 'image/jpeg', size: 2048 }))).toBe(false);
    expect(isIncompletePhase11Document(withState(undefined, { versionId: 'ver-1', mimeType: 'image/jpeg', size: 0 }))).toBe(true);
    expect(isIncompletePhase11Document(withState(undefined, { versionId: 'ver-1', mimeType: 'image/jpeg', size: -10 }))).toBe(true);
    expect(isIncompletePhase11Document(withState(undefined, { versionId: 'ver-1', mimeType: 'image/jpeg', size: Number.NaN }))).toBe(true);
    expect(isIncompletePhase11Document(withState(undefined, { versionId: 'ver-1', mimeType: 'image/jpeg', size: Number.POSITIVE_INFINITY }))).toBe(true);
    expect(isIncompletePhase11Document(withState(undefined, { versionId: 'ver-1', mimeType: null, size: 1024 }))).toBe(true);
    expect(isIncompletePhase11Document(withState(undefined, { versionId: 'ver-1', mimeType: '   ', size: 1024 }))).toBe(true);
    expect(isIncompletePhase11Document(withState(undefined, { versionId: 'ver-1', mimeType: 'image/jpeg', size: null }))).toBe(true);
    expect(isIncompletePhase11Document(withState(undefined, { versionId: 'ver-1', mimeType: null, size: null }))).toBe(true);
    expect(isIncompletePhase11Document(withState(undefined, { versionId: null, mimeType: null, size: null }))).toBe(true);

    // Unknown/unrecognized state falls back to the same verified upload contract
    expect(isIncompletePhase11Document(withState('UNKNOWN_STATE', { versionId: 'ver-1', mimeType: 'image/jpeg', size: 0 }))).toBe(true);
    expect(isIncompletePhase11Document(withState('UNKNOWN_STATE', { versionId: 'ver-1', mimeType: null, size: 1024 }))).toBe(true);
    expect(isIncompletePhase11Document(withState('UNKNOWN_STATE', { versionId: 'ver-1', mimeType: 'image/jpeg', size: 2048 }))).toBe(false);

    // Legacy records are never flagged as incomplete Phase 11 records
    expect(
      isIncompletePhase11Document({
        ...withState(undefined, { versionId: null, mimeType: null, size: null }),
        source: 'legacy',
      })
    ).toBe(false);
  });

  it('classifies every backend Phase 11 lifecycle state distinctly and fails closed when uncertain (M16-R2.22)', () => {
    const docWithState = (state: string | undefined, overrides: Partial<NormalizedDocument> = {}): NormalizedDocument => {
      const doc = makePhase11Doc(overrides);
      if (state !== undefined) {
        doc.originalData.state = state;
      }
      return doc;
    };

    for (const s of ['PENDING', 'UPLOADING']) {
      const info = getDocumentLifecycleInfo(docWithState(s, { mimeType: null, size: null }));
      expect(info.category).toBe('incomplete');
      expect(info.previewable).toBe(false);
      expect(info.badgeLabel).toBe('Incomplete');
    }

    for (const s of ['PROCESSING', 'CONTENT_VALIDATION', 'MALWARE_POLICY']) {
      const info = getDocumentLifecycleInfo(docWithState(s));
      expect(info.category).toBe('pending_scan');
      expect(info.previewable).toBe(false);
      expect(info.badgeLabel).toBe('Scan Pending');
      expect(info.alertTitle).toBe('Security Scan Pending');
    }

    const activeInfo = getDocumentLifecycleInfo(docWithState('ACTIVE'));
    expect(activeInfo.category).toBe('active');
    expect(activeInfo.previewable).toBe(true);
    expect(activeInfo.badgeLabel).toBeNull();

    expect(getDocumentLifecycleInfo(docWithState('REJECTED'))).toEqual(
      expect.objectContaining({ category: 'blocked_security', previewable: false, badgeLabel: 'Rejected' })
    );
    expect(getDocumentLifecycleInfo(docWithState('QUARANTINED'))).toEqual(
      expect.objectContaining({ category: 'blocked_security', previewable: false, badgeLabel: 'Quarantined' })
    );

    for (const s of ['DELETED', 'PURGE_ELIGIBLE', 'PURGED', 'MIGRATION_FAILED', 'UNKNOWN_STATE']) {
      const info = getDocumentLifecycleInfo(docWithState(s));
      expect(info.category).toBe('unavailable');
      expect(info.previewable).toBe(false);
      expect(info.badgeLabel).toBe('Unavailable');
    }

    const migratingInfo = getDocumentLifecycleInfo(docWithState('MIGRATING'));
    expect(migratingInfo.category).toBe('unavailable');
    expect(migratingInfo.previewable).toBe(false);
    expect(migratingInfo.badgeLabel).toBe('Migrating');

    // Missing state with populated upload evidence still fails closed rather than bypassing lifecycle
    const missingStateInfo = getDocumentLifecycleInfo(docWithState(undefined, { mimeType: 'image/jpeg', size: 2048 }));
    expect(missingStateInfo.category).toBe('unavailable');
    expect(missingStateInfo.previewable).toBe(false);
  });
});
