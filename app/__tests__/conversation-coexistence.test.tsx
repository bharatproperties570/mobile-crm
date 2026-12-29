import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import ConversationScreen from '../conversation';
import { getThreadHistory, getWhatsAppAccounts } from '@/services/communication.service';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({
    id: 'coex-thread-1',
    participant: 'Amit Coex Client',
    phone: '9812345678',
    via: 'WhatsApp_App',
    platform: 'WhatsApp App',
    businessPhoneNumberId: 'pn-coex-1',
    integrationId: 'int-coex-1',
    isHandedOff: 'true',
  }),
  Stack: { Screen: () => null },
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
      textMuted: '#64748B',
    },
  }),
}));

jest.mock('@/services/activities.service', () => ({
  getMessagingStream: jest.fn().mockResolvedValue([]),
  sendReply: jest.fn().mockResolvedValue({ success: true }),
}));

jest.mock('@/services/communication.service', () => ({
  getThreadHistory: jest.fn(),
  getConversationMessages: jest.fn(),
  markAiConversationRead: jest.fn().mockResolvedValue({}),
  updateAiConversationStatus: jest.fn(),
  getEmailContent: jest.fn(),
  sendEmail: jest.fn(),
  convertEmailToLead: jest.fn(),
  getWhatsAppAccounts: jest.fn(),
  getWhatsAppTemplates: jest.fn(),
  sendWhatsAppTemplateMessage: jest.fn(),
  getSmsTemplates: jest.fn(),
  sendSmsMessage: jest.fn(),
}));

jest.mock('@/services/documents.service', () => ({
  isValidPhase11Entity: () => false,
  uploadPhase11Document: jest.fn(),
}));

describe('ConversationScreen (Coexistence Parity)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getWhatsAppAccounts as jest.Mock).mockResolvedValue({
      accounts: [
        {
          _id: 'int-coex-1',
          provider: 'META',
          connectionType: 'COEXISTENCE',
          accountLabel: 'Bharat SMB App',
          displayPhoneNumber: '+91 99913 33570',
          status: 'ACTIVE',
        },
      ],
    });
    (getThreadHistory as jest.Mock).mockResolvedValue({
      aiStatus: 'handed_off',
      data: [
        {
          id: 'm1',
          text: 'Replied directly from my WhatsApp Business App',
          sender: 'agent',
          time: '2026-12-27T10:00:00.000Z',
          status: 'Failed',
          error: 'Meta WhatsApp billing window closed',
          source: 'smb_message_echo',
          edited: true,
        },
        {
          id: 'm2',
          text: 'Old phone message before onboarding',
          sender: 'customer',
          time: '2026-12-26T09:00:00.000Z',
          source: 'history_import',
        },
        {
          id: 'm3',
          text: '',
          sender: 'customer',
          time: '2026-12-27T10:05:00.000Z',
          revoked: true,
        },
      ],
    });
  });

  it('passes coexistence params, renders echo/history/edit/revoke indicators, AI paused banner, and phone account chip', async () => {
    const { getByText } = render(<ConversationScreen />);

    await waitFor(() =>
      expect(getThreadHistory).toHaveBeenCalledWith(
        '9812345678',
        expect.objectContaining({
          via: 'WhatsApp_App',
          businessPhoneNumberId: 'pn-coex-1',
          integrationId: 'int-coex-1',
        })
      )
    );

    await waitFor(() => expect(getByText('📱 Sent from WhatsApp Business App')).toBeTruthy());
    expect(getByText('🕒 Synced Phone History')).toBeTruthy();
    expect(getByText('Edited ·')).toBeTruthy();
    expect(getByText('Deleted ·')).toBeTruthy();
    expect(getByText('This message was deleted in WhatsApp')).toBeTruthy();
    expect(getByText('AI Paused — Manual human conversation active (WhatsApp Business App / CRM)')).toBeTruthy();
    expect(getByText('From: 📱 Bharat SMB App')).toBeTruthy();
    expect(getByText('Failed · Retry')).toBeTruthy();
    expect(getByText('Meta WhatsApp billing window closed')).toBeTruthy();
    expect(getByText('WA API')).toBeTruthy();
    expect(getByText('WA Web')).toBeTruthy();
    expect(getByText('SMS')).toBeTruthy();
    expect(getByText('Email')).toBeTruthy();
  });
});
