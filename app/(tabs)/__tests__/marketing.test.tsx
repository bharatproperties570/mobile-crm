import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import MarketingScreen from '../marketing';
import { marketingService } from '@/services/marketing.service';
import api from '@/services/api';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

jest.mock('react-native-safe-area-context', () => {
  const ReactLib = require('react');
  const { View } = require('react-native');
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: ({ children, style }: any) => ReactLib.createElement(View, { style }, children),
  };
});

jest.mock('@react-native-community/datetimepicker', () => () => null);
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({
    isDarkMode: false,
    theme: {
      background: '#F8FAFC',
      card: '#FFFFFF',
      border: '#E2E8F0',
      text: '#0F172A',
      textSecondary: '#475569',
      textLight: '#64748B',
      primary: '#2563EB',
    },
  }),
}));

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

jest.mock('@/services/lookups.service', () => ({
  getLookups: jest.fn().mockResolvedValue({ data: [] }),
}));

jest.mock('@/services/projects.service', () => ({
  getProjects: jest.fn().mockResolvedValue({ data: [] }),
}));

jest.mock('@/context/LookupContext', () => ({
  useLookup: () => ({
    getLookupsByType: jest.fn().mockReturnValue([]),
    getLookupValue: jest.fn((_type: string, val: any) => String(val || '—')),
  }),
}));

jest.mock('@/context/ProjectContext', () => ({
  useProjects: () => ({ projects: [] }),
}));

describe('MarketingScreen UI & SMS Status Fallback', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.get as jest.Mock).mockImplementation((url: string) => {
      if (url === '/marketing/stats') {
        return Promise.resolve({
          data: {
            kpiCards: [{ label: 'TOTAL PIPELINE', val: '₹12 Cr', sub: 'Active' }],
            waMetrics: { sent: 100, read: 82 },
          },
        });
      }
      if (url === '/sms-gateway/status') {
        return Promise.reject(new Error('Request failed with status code 500'));
      }
      if (url === '/marketing/campaign-runs') {
        return Promise.resolve({
          data: {
            data: [{ id: 'camp-1', name: 'Sector 7 Launch', status: 'Completed', sent: 100, delivered: 95, read: 80 }],
          },
        });
      }
      if (url === '/marketing/scheduled') {
        return Promise.resolve({
          data: {
            delayed: [{ id: 'sched-1', name: 'Weekend Blast', type: 'delayed', scheduledAt: '2026-12-25T10:00:00.000Z' }],
            repeatable: [],
          },
        });
      }
      return Promise.resolve({ data: { templates: [] } });
    });
  });

  it('renders Lead-style Marketing OS hero, tabs, KPIs, channels, reports, and handles SMS 500 without console.error', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const { getByLabelText, getByText } = render(<MarketingScreen />);

    await waitFor(() => expect(getByText('Marketing OS')).toBeTruthy(), { timeout: 4000 });

    expect(getByText('Real-time AI Command Center')).toBeTruthy();
    expect(getByText('AI AUTO-PILOT IS ORCHESTRATING CAMPAIGNS')).toBeTruthy();
    expect(getByText('Overview')).toBeTruthy();
    expect(getByText('Campaigns (1)')).toBeTruthy();
    expect(getByText('Scheduled (1)')).toBeTruthy();
    expect(getByText('LAUNCH NEW CAMPAIGN')).toBeTruthy();
    expect(getByText('Omnichannel Command')).toBeTruthy();
    expect(getByText('Sector 7 Launch')).toBeTruthy();
    expect(getByText('Weekend Blast')).toBeTruthy();

    fireEvent.press(getByText('Campaigns (1)'));
    expect(getByText('Sector 7 Launch')).toBeTruthy();

    fireEvent.press(getByLabelText('Launch campaign'));
    await waitFor(() => expect(getByText('Campaign Engine v4.0')).toBeTruthy());

    // marketingService.getSmsStatus degrades via console.warn, never console.error
    const smsRes = await marketingService.getSmsStatus();
    expect(smsRes).toEqual({ success: false, status: 'DISCONNECTED', balance: '0' });
    expect(warnSpy).toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
