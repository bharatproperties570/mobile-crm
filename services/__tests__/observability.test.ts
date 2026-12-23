import {
  clearObservabilityBuffers,
  getObservabilitySnapshot,
  redactSensitiveText,
  reportError,
  sanitizeContext,
  sanitizeUrlPath,
  trackApiMetric,
} from '../observability.service';

describe('Observability & Redaction Service (M13)', () => {
  beforeEach(() => {
    clearObservabilityBuffers();
  });

  it('redacts Bearer tokens, signed AWS query parameters, Mongo URIs, emails, and phones', () => {
    const raw =
      'Bearer eyJhbGciOi.payload.sig https://s3.amazonaws.com/b/k.pdf?X-Amz-Signature=deadbeef&AWSAccessKeyId=AKIA12345 user@example.com +919876543210 mongodb+srv://admin:secret@cluster0.mongodb.net/crm';
    const clean = redactSensitiveText(raw);

    expect(clean).not.toContain('eyJhbGciOi');
    expect(clean).not.toContain('deadbeef');
    expect(clean).not.toContain('AKIA12345');
    expect(clean).not.toContain('user@example.com');
    expect(clean).not.toContain('9876543210');
    expect(clean).not.toContain('secret');
    expect(clean).toContain('[REDACTED]');
    expect(clean).toContain('[REDACTED_EMAIL]');
    expect(clean).toContain('[REDACTED_PHONE]');
  });

  it('redacts sensitive keys deeply in structured context', () => {
    const sanitized = sanitizeContext({
      authToken: 'jwt-secret',
      signedUrl: 'https://s3.example.com/file?X-Amz-Signature=abc',
      nested: {
        mobile: '9876543210',
        entityType: 'Lead',
      },
    }) as any;

    expect(sanitized.authToken).toBe('[REDACTED]');
    expect(sanitized.signedUrl).toBe('[REDACTED]');
    expect(sanitized.nested.mobile).toBe('[REDACTED]');
    expect(sanitized.nested.entityType).toBe('Lead');
  });

  it('strips query parameters from API metric URLs and records slow warnings', () => {
    trackApiMetric({
      method: 'get',
      url: '/documents/123/download?token=secret123&X-Amz-Signature=xyz',
      status: 200,
      durationMs: 3250,
      ok: true,
    });
    reportError('crash', new Error('Token Bearer abc.def leaked'));

    const snapshot = getObservabilitySnapshot();
    expect(snapshot.apiMetrics[0].path).toBe('/documents/123/download');
    expect(JSON.stringify(snapshot)).not.toContain('secret123');
    expect(JSON.stringify(snapshot)).not.toContain('abc.def');
    expect(snapshot.summary.errorEvents).toBe(1);
    expect(sanitizeUrlPath('/a/b?token=1')).toBe('/a/b');
    expect(sanitizeUrlPath('https://user:supersecret@api.bharatproperties.co/api?a=1#frag')).toBe(
      'https://[REDACTED]@api.bharatproperties.co/api'
    );
  });

  it('strips embedded credentials and fragments when sanitizing arbitrary URLs', () => {
    const cleaned = redactSensitiveText('Failed connecting to https://alice:s3cr3tPass@example.com/path#access_token=abc');
    expect(cleaned).not.toContain('s3cr3tPass');
    expect(cleaned).not.toContain('alice');
    expect(sanitizeUrlPath('https://token123@example.com/v1#secretHash')).toBe(
      'https://[REDACTED]@example.com/v1'
    );
  });
});
