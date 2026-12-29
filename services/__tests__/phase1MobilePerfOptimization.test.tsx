import React from 'react';
import { Image } from 'react-native';
import { render, waitFor } from '@testing-library/react-native';
import api, { dedupedGet } from '../api';
import {
  clearObservabilityBuffers,
  flushMobileTelemetry,
  trackApiMetric,
} from '../observability.service';
import OptimizedImage from '@/components/common/OptimizedImage';
import { DashboardSkeleton } from '@/components/common/ListSkeleton';
import { ProjectProvider, useProjects } from '@/context/ProjectContext';

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    user: { _id: '507f1f77bcf86cd799439011' },
    sessionGeneration: 1,
    lastCacheCleanup: { success: true },
  }),
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({
    isDarkMode: false,
    theme: {
      background: '#F8FAFC',
      card: '#FFFFFF',
      border: '#E2E8F0',
    },
  }),
}));

jest.mock('@/services/encryptedCacheAdapter', () => ({
  PILOT_LOOKUP_CACHE_SPECS: { projects: 'projects' },
  readPilotCacheJson: jest.fn(async () => ({ value: null })),
  writePilotCacheJson: jest.fn(async () => {}),
}));

describe('Mobile CRM Phase 1 Performance Optimizations', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    clearObservabilityBuffers();
  });

  it('OptimizedImage sends WebP negotiation headers and renders gracefully on empty URI', () => {
    const { UNSAFE_getByType } = render(
      <OptimizedImage uri="https://api.bharatproperties.co/uploads/prop-1.jpg" style={{ width: 80, height: 80 }} />
    );
    const img = UNSAFE_getByType(Image);
    expect(img.props.source).toMatchObject({
      uri: 'https://api.bharatproperties.co/uploads/prop-1.jpg',
      headers: { Accept: 'image/webp,image/*;q=0.8' },
    });

    const emptyTree = render(<OptimizedImage uri={null} style={{ width: 80, height: 80 }} />);
    expect(emptyTree.UNSAFE_queryByType(Image)).toBeNull();
  });

  it('DashboardSkeleton renders shimmering placeholders without throwing', () => {
    const { getByLabelText } = render(<DashboardSkeleton />);
    expect(getByLabelText('Loading dashboard')).toBeTruthy();
  });

  it('flushMobileTelemetry reports sanitized slow API timings without ObjectId or query leakage', async () => {
    const fetchSpy = jest.fn(async (_url: string, _init: any) => ({ ok: true }));
    (globalThis as any).fetch = fetchSpy;

    trackApiMetric({
      method: 'get',
      url: '/deals/65f1a2b3c4d5e6f7a8b9c0d1?token=secret123',
      status: 200,
      durationMs: 3150,
      ok: true,
    });
    trackApiMetric({
      method: 'get',
      url: '/leads',
      status: 200,
      durationMs: 120,
      ok: true,
    });

    const flushed = await flushMobileTelemetry('https://api.bharatproperties.co/api/telemetry/vitals', {
      force: true,
      platform: 'android',
    });

    expect(flushed).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, reqInit] = fetchSpy.mock.calls[0];
    const body = JSON.parse(reqInit.body);
    expect(body.route).toBe('mobile-app');
    expect(body.metrics).toHaveLength(1);
    expect(body.metrics[0]).toMatchObject({
      name: 'API_SLOW',
      value: 3150,
      rating: 'needs-improvement',
      detail: 'GET /deals/:id (200)',
    });
    expect(JSON.stringify(body)).not.toContain('secret123');
    expect(JSON.stringify(body)).not.toContain('65f1a2b3c4d5e6f7a8b9c0d1');
  });

  it('dedupedGet coalesces concurrent identical GET requests into one network call', async () => {
    let resolveReq: (val: any) => void = () => {};
    const spy = jest.spyOn(api, 'get').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveReq = resolve;
        }) as any
    );

    const p1 = dedupedGet('/projects', { params: { view: 'compact', limit: '50' } });
    const p2 = dedupedGet('/projects', { params: { limit: '50', view: 'compact' } });

    expect(spy).toHaveBeenCalledTimes(1);
    resolveReq({ data: { success: true, records: [{ _id: 'p1', name: 'Sector 45' }] } });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBe(r2);
  });

  it('ProjectProvider requests compact project payload to avoid heavy boot aggregations', async () => {
    const spy = jest.spyOn(api, 'get').mockResolvedValue({
      data: { records: [{ _id: 'proj-1', id: 'proj-1', name: 'Royal Palms' }] },
    } as any);

    function Probe() {
      const { projects } = useProjects();
      return <>{projects.length}</>;
    }

    render(
      <ProjectProvider>
        <Probe />
      </ProjectProvider>
    );

    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith('/projects', {
        params: { limit: 500, view: 'compact', includeFacets: false },
      });
    });
  });
});
