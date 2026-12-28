import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import ConnectedChannelsScreen from '../connected-channels';
import api from '@/services/api';

jest.mock('expo-web-browser', () => ({
  openBrowserAsync: jest.fn().mockResolvedValue({ type: 'dismiss' }),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
}));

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

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({
    isDarkMode: false,
    theme: {
      background: '#F8FAFC',
      card: '#FFFFFF',
      border: '#E2E8F0',
      text: '#0F172A',
      textSecondary: '#475569',
      textMuted: '#64748B',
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

describe('ConnectedChannelsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.get as jest.Mock).mockImplementation((url: string) => {
      if (url === '/social/status/unified') {
        return Promise.resolve({
          data: {
            success: true,
            whatsapp: { connected: true, metaConnected: true, baileysConnected: true, health: 'HEALTHY' },
            facebook: { connected: true, health: 'HEALTHY' },
            instagram: { connected: true, health: 'HEALTHY' },
            linkedin: { connected: true, health: 'HEALTHY' },
            twitter: { connected: false, health: 'DISCONNECTED' },
          },
        });
      }
      if (url === '/settings/google/status') {
        return Promise.resolve({ data: { success: true, connected: true, email: 'bharatproperties570@gmail.com' } });
      }
      if (url === '/sms-gateway/status') {
        return Promise.resolve({ data: { success: true, status: 'ACTIVE', balance: '14935' } });
      }
      if (url === '/marketing/omnichannel/telemetry') {
        return Promise.resolve({
          data: {
            telemetry: {
              smsHub: { senderHeader: 'BHRTPR', templates: [{}, {}], credits: 14935 },
              rcsHub: { status: 'UNCONFIGURED' },
            },
          },
        });
      }
      if (url === '/whatsapp-actions/accounts') {
        return Promise.resolve({
          data: {
            accounts: [
              { _id: 'm1', provider: 'META', accountLabel: 'WhatsApp Cloud API', displayPhoneNumber: '+91 99960 00570', status: 'ACTIVE' },
              { _id: 'b1', provider: 'BAILEYS', accountLabel: 'Bharat Properties', displayPhoneNumber: '919991333570', status: 'ACTIVE' },
            ],
          },
        });
      }
      if (url === '/marketing/portals/status') {
        return Promise.resolve({
          data: {
            success: true,
            total: 11,
            connectedCount: 1,
            portals: [{ id: '99acres', name: '99acres', connected: true, status: 'connected' }],
            statuses: { '99acres': { id: '99acres', connected: true, status: 'connected' } },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });
  });

  it('renders live status cards for all omnichannels from backend telemetry', async () => {
    const { getByText } = render(<ConnectedChannelsScreen />);

    await waitFor(() => expect(getByText('WhatsApp Cloud API (Official)')).toBeTruthy());

    expect(getByText('WhatsApp Web (Baileys)')).toBeTruthy();
    expect(getByText('WhatsApp Business App (Coexistence)')).toBeTruthy();
    expect(getByText('Email / Google Workspace')).toBeTruthy();
    expect(getByText('bharatproperties570@gmail.com')).toBeTruthy();
    expect(getByText('14935 CREDITS')).toBeTruthy();
    expect(getByText('1/11 CONFIGURED')).toBeTruthy();
    expect(getByText('Google Business Profile')).toBeTruthy();
    expect(getByText('QUOTA PENDING')).toBeTruthy();
  });

  it('renders active Coexistence card metrics and health check action', async () => {
    (api.get as jest.Mock).mockImplementation((url: string) => {
      if (url === '/whatsapp-actions/accounts') {
        return Promise.resolve({
          data: {
            accounts: [
              {
                _id: 'coex-1',
                provider: 'META',
                connectionType: 'COEXISTENCE',
                accountLabel: 'Bharat SMB App',
                displayPhoneNumber: '+91 99913 33570',
                status: 'ACTIVE',
                webhookStatus: 'SUBSCRIBED',
                coexistenceConfig: { historySyncStatus: 'COMPLETED' },
              },
            ],
          },
        });
      }
      if (url === '/whatsapp-actions/accounts/coex-1/health') {
        return Promise.resolve({
          data: {
            success: true,
            health: {
              status: 'ACTIVE',
              qualityRating: 'GREEN',
              webhookStatus: 'SUBSCRIBED',
              coexistenceConfig: { historySyncStatus: 'COMPLETED' },
            },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    const { getByText } = render(<ConnectedChannelsScreen />);
    await waitFor(() => expect(getByText('COEXISTENCE ACTIVE')).toBeTruthy());
    expect(getByText('+91 99913 33570')).toBeTruthy();

    fireEvent.press(getByText('Check Health'));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/whatsapp-actions/accounts/coex-1/health'));
  });

  it('renders HANDSHAKE_PENDING Coexistence state and polls session status', async () => {
    (api.get as jest.Mock).mockImplementation((url: string) => {
      if (url === '/whatsapp-onboarding/pending') {
        return Promise.resolve({
          data: {
            session: {
              sessionId: 'sess-99',
              onboardingStatus: 'HANDSHAKE_PENDING',
              displayPhoneNumber: '+91 99913 33570',
            },
          },
        });
      }
      if (url === '/whatsapp-onboarding/status/sess-99') {
        return Promise.resolve({ data: { session: { sessionId: 'sess-99', onboardingStatus: 'ACTIVE' } } });
      }
      return Promise.resolve({ data: {} });
    });

    const { getByText } = render(<ConnectedChannelsScreen />);
    await waitFor(() => expect(getByText('HANDSHAKE PENDING')).toBeTruthy());
    expect(getByText('Approve on +91 99913 33570')).toBeTruthy();

    fireEvent.press(getByText('Check Status Now'));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/whatsapp-onboarding/status/sess-99'));

    (api.post as jest.Mock).mockResolvedValue({ data: { success: true, cancelledCount: 1 } });
    fireEvent.press(getByText('Cancel Pending'));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/whatsapp-onboarding/cancel', { sessionId: 'sess-99' }));
  });
});
