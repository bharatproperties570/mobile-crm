import { MAX_UPLOAD_SIZE_BYTES, validateUploadAsset } from '../uploadPolicy';

describe('validateUploadAsset (M16-R2.31 WP4 client policy guard)', () => {
  it('accepts allowlisted document and image MIME types matching extensions within size ceiling', () => {
    expect(
      validateUploadAsset({
        uri: 'file:///docs/agreement.pdf',
        name: 'agreement.pdf',
        mimeType: 'application/pdf',
        size: 1024,
      })
    ).toEqual({
      valid: true,
      normalizedMimeType: 'application/pdf',
      normalizedFileName: 'agreement.pdf',
    });

    expect(
      validateUploadAsset(
        { uri: 'file:///img/plot.png', fileName: 'plot.png', mimeType: 'image/png', fileSize: 2048 },
        { imagesOnly: true }
      )
    ).toEqual({
      valid: true,
      normalizedMimeType: 'image/png',
      normalizedFileName: 'plot.png',
    });

    // Extension inference when picker omits mimeType
    expect(
      validateUploadAsset({ uri: 'file:///img/photo.jpg', name: 'photo.jpg' }, { imagesOnly: true })
    ).toEqual({
      valid: true,
      normalizedMimeType: 'image/jpeg',
      normalizedFileName: 'photo.jpg',
    });
  });

  it('blocks video, audio, octet-stream, SVG, and extension-mismatched files', () => {
    expect(
      validateUploadAsset({ uri: 'file:///clip.mp4', name: 'clip.mp4', mimeType: 'video/mp4' })
    ).toMatchObject({ valid: false, reason: 'VIDEO_NOT_SUPPORTED' });

    expect(
      validateUploadAsset({ uri: 'file:///clip.mov', name: 'clip.mov', mimeType: 'application/octet-stream' })
    ).toMatchObject({ valid: false, reason: 'VIDEO_NOT_SUPPORTED' });

    expect(
      validateUploadAsset({ uri: 'file:///memo.m4a', name: 'memo.m4a', mimeType: 'audio/m4a' })
    ).toMatchObject({ valid: false, reason: 'AUDIO_NOT_SUPPORTED' });

    expect(
      validateUploadAsset({ uri: 'file:///bin.exe', name: 'bin.exe', mimeType: 'application/octet-stream' })
    ).toMatchObject({ valid: false, reason: 'UNSUPPORTED_MIME_TYPE' });

    expect(
      validateUploadAsset({ uri: 'file:///xss.svg', name: 'xss.svg', mimeType: 'image/svg+xml' }, { imagesOnly: true })
    ).toMatchObject({ valid: false, reason: 'UNSUPPORTED_MIME_TYPE' });

    expect(
      validateUploadAsset({ uri: 'file:///fake.pdf', name: 'fake.pdf', mimeType: 'image/jpeg' })
    ).toMatchObject({ valid: false, reason: 'EXTENSION_MISMATCH' });

    expect(
      validateUploadAsset({ uri: 'file:///doc.pdf', name: 'doc.pdf', mimeType: 'application/pdf' }, { imagesOnly: true })
    ).toMatchObject({ valid: false, reason: 'UNSUPPORTED_MIME_TYPE' });
  });

  it('rejects empty, invalid-size, oversized (> 25 MB), and URI-less assets', () => {
    expect(validateUploadAsset({ uri: '' })).toMatchObject({ valid: false, reason: 'MISSING_URI' });

    expect(
      validateUploadAsset({ uri: 'file:///empty.pdf', name: 'empty.pdf', mimeType: 'application/pdf', size: 0 })
    ).toMatchObject({ valid: false, reason: 'INVALID_FILE_SIZE' });

    expect(
      validateUploadAsset({
        uri: 'file:///huge.pdf',
        name: 'huge.pdf',
        mimeType: 'application/pdf',
        size: MAX_UPLOAD_SIZE_BYTES + 1,
      })
    ).toMatchObject({ valid: false, reason: 'FILE_TOO_LARGE' });
  });
});
