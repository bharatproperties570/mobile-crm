import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import CommunicationHub from '../communication';
import { getMessagingStream } from '@/services/activities.service';
import {
  getEmails,
  getAiConversations,
  getUnreadConversations,
  updateAiConversationStatus,
} from '@/services/communication.service';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn() }),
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

jest.mock('expo-linking', () => ({
  openURL: jest.fn(),
}));

jest.mock('@/services/CallSyncService', () => ({
  __esModule: true,
  default: { syncLogs: jest.fn().mockResolvedValue(undefined) },
}));

jest.mock('@/services/api.helpers', () => ({
  safeApiCall: async (fn: () => Promise<any>) => {
    try {
      const data = await fn();
      return { data: Array.isArray(data) ? data : (data?.data ?? []), error: null };
    } catch (e: any) {
      return { data: null, error: e?.message || 'Error' };
    }
  },
  safeApiCallSingle: async (fn: () => Promise<any>) => {
    try {
      const data = await fn();
      return { data, error: null };
    } catch (e: any) {
      return { data: null, error: e?.message || 'Error' };
    }
  },
}));

const mockUseTheme = jest.fn(() => ({
  isDarkMode: false,
  theme: {
    background: '#F8FAFC',
    card: '#FFFFFF',
    border: '#F1F5F9',
    text: '#0F172A',
    textSecondary: '#475569',
    textLight: '#94A3B8',
    textMuted: '#64748B',
    primary: '#2563EB',
  },
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => mockUseTheme(),
}));

jest.mock('@/services/activities.service', () => ({
  getMessagingStream: jest.fn(),
}));

jest.mock('@/services/communication.service', () => ({
  getEmails: jest.fn(),
  getAiConversations: jest.fn(),
  getOAuthUrl: jest.fn(),
  getUnreadConversations: jest.fn(),
  updateAiConversationStatus: jest.fn(),
  convertEmailToLead: jest.fn(),
  getWhatsAppAccounts: jest.fn().mockResolvedValue({ accounts: [] }),
  getBaileysGroups: jest.fn().mockResolvedValue({ groups: [] }),
  requestActivityStreamTicket: jest.fn().mockResolvedValue({ ticket: null }),
}));

describe('CommunicationHub (Inbox)', () => {
  const nowIso = new Date().toISOString();

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});

    mockUseTheme.mockReturnValue({
      isDarkMode: false,
      theme: {
        background: '#F8FAFC',
        card: '#FFFFFF',
        border: '#F1F5F9',
        text: '#0F172A',
        textSecondary: '#475569',
        textLight: '#94A3B8',
        textMuted: '#64748B',
        primary: '#2563EB',
      },
    });

    const msgRows = [
      {
        _id: 'msg-1',
        participant: 'Rajesh Sharma',
        via: 'WhatsApp',
        subject: 'Interested in 3BHK Golf Course Road',
        outcome: 'Delivered',
        date: nowIso,
        entityId: 'lead-123',
        phone: '9876543210',
      },
      {
        _id: 'msg-2',
        participant: 'Unknown Caller',
        via: 'SMS',
        subject: 'Please share brochure PDF',
        outcome: 'Failed',
        date: nowIso,
        phone: '9988776655',
      },
    ];
    (getMessagingStream as jest.Mock).mockImplementation(async (params: any = {}) => {
      const q = String(params?.search || '').toLowerCase();
      return q ? msgRows.filter((r) => `${r.participant} ${r.subject}`.toLowerCase().includes(q)) : msgRows;
    });

    const aiRows = [
      {
        _id: 'ai-1',
        lead: { firstName: 'Neha', lastName: 'Verma' },
        messages: [{ content: 'Scheduled site visit for Saturday' }],
        updatedAt: nowIso,
        status: 'Active',
      },
    ];
    (getAiConversations as jest.Mock).mockImplementation(async (params: any = {}) => {
      const q = String(params?.search || '').toLowerCase();
      return q ? aiRows.filter((r) => `${r.lead.firstName} ${r.lead.lastName}`.toLowerCase().includes(q)) : aiRows;
    });

    const emailRows = [
      {
        id: 'email-1',
        fromName: 'Vikram Mehta',
        subject: 'LOI for Commercial Plot',
        date: nowIso,
        associated: true,
      },
    ];
    (getEmails as jest.Mock).mockImplementation(async (params: any = {}) => {
      const q = String(params?.search || '').toLowerCase();
      return {
        emails: q ? emailRows.filter((e) => `${e.fromName} ${e.subject}`.toLowerCase().includes(q)) : emailRows,
      };
    });

    (getUnreadConversations as jest.Mock).mockResolvedValue([
      {
        _id: 'unread-1',
        lead: { _id: 'lead-123', firstName: 'Rajesh', lastName: 'Sharma', mobile: '9876543210' },
        messages: [{ content: 'Unread reply from Rajesh' }],
        unreadCount: 2,
        updatedAt: nowIso,
        status: 'active',
      },
    ]);
    (updateAiConversationStatus as jest.Mock).mockResolvedValue({ success: true });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders navy hero header, KPIs, all channels, and preserves all InboxRow data', async () => {
    const { getByText, getAllByText } = render(<CommunicationHub />);

    await waitFor(() => expect(getByText('Rajesh Sharma')).toBeTruthy());

    expect(getByText('Communication Hub')).toBeTruthy();
    expect(getByText('Unified Enterprise Stream')).toBeTruthy();
    expect(getByText('Total')).toBeTruthy();
    expect(getAllByText('Matched').length).toBeGreaterThanOrEqual(1);
    expect(getByText('AI')).toBeTruthy();
    // Appears in KPI bar and as outcome badge
    expect(getAllByText('Failed').length).toBeGreaterThanOrEqual(2);

    // Inbox card fields preserved
    expect(getByText('Interested in 3BHK Golf Course Road')).toBeTruthy();
    expect(getByText('Delivered')).toBeTruthy();
    expect(getByText('Unknown Caller')).toBeTruthy();
    expect(getByText('Please share brochure PDF')).toBeTruthy();
    expect(getByText('Neha Verma')).toBeTruthy();
    expect(getByText('Vikram Mehta')).toBeTruthy();
    expect(getAllByText('CRM').length).toBeGreaterThanOrEqual(2);
    expect(console.error).not.toHaveBeenCalledWith(expect.stringContaining('[CommHub]'), expect.anything());
  });

  it('renders cleanly in Black/Dark theme (#121212)', async () => {
    mockUseTheme.mockReturnValue({
      isDarkMode: true,
      theme: {
        background: '#121212',
        card: '#181818',
        border: 'rgba(255, 255, 255, 0.08)',
        text: '#FFFFFF',
        textSecondary: '#D1D1D1',
        textLight: '#A0A0A0',
        textMuted: '#A0A0A0',
        primary: '#1DB954',
      } as any,
    });

    const { getByText } = render(<CommunicationHub />);
    await waitFor(() => expect(getByText('Rajesh Sharma')).toBeTruthy());

    expect(getByText('Communication Hub')).toBeTruthy();
    expect(console.error).not.toHaveBeenCalledWith(expect.stringContaining('[CommHub]'), expect.anything());
  });

  it('filters by channel/subTab/search, navigates on tap, and opens Quick Action Sheet on long press', async () => {
    const { getByText, getAllByText, getByPlaceholderText, queryByText } = render(<CommunicationHub />);
    await waitFor(() => expect(getByText('Rajesh Sharma')).toBeTruthy());

    // Server-driven debounced search filter
    fireEvent.changeText(getByPlaceholderText('Search conversations, name, message...'), 'Vikram');
    await waitFor(
      () => expect(getMessagingStream).toHaveBeenCalledWith(expect.objectContaining({ search: 'Vikram' }), expect.anything()),
      { timeout: 3000 }
    );
    await waitFor(() => expect(queryByText('Rajesh Sharma')).toBeNull(), { timeout: 3000 });
    expect(getByText('Vikram Mehta')).toBeTruthy();

    // Clear search (note: emails also reload when search clears -> Unknown Caller returns)
    fireEvent.changeText(getByPlaceholderText('Search conversations, name, message...'), '');
    await waitFor(
      () => {
        const lastCall = (getMessagingStream as jest.Mock).mock.calls.slice(-1)[0]?.[0] || {};
        expect(lastCall.search).toBeUndefined();
      },
      { timeout: 3000 }
    );
    await waitFor(() => expect(getByText('Unknown Caller')).toBeTruthy(), { timeout: 3000 });

    // SubTab filter: Unmatched
    fireEvent.press(getByText('Unmatched'));
    expect(getByText('Unknown Caller')).toBeTruthy();
    expect(queryByText('Rajesh Sharma')).toBeNull();

    // Long press opens quick action sheet for unmatched contact
    fireEvent(getByText('Unknown Caller'), 'longPress');
    expect(getByText('Open Thread')).toBeTruthy();
    expect(getByText('Create New Lead')).toBeTruthy();
    expect(getByText('Add as Inventory Owner')).toBeTruthy();
    expect(getByText('Open New Deal')).toBeTruthy();
    expect(getByText('Call')).toBeTruthy();
    expect(getByText('WhatsApp')).toBeTruthy();
    expect(getAllByText('SMS').length).toBeGreaterThanOrEqual(2);

    fireEvent.press(getByText('Create New Lead'));
    expect(mockPush).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: '/add-lead',
        params: expect.objectContaining({ mobile: '9988776655', firstName: 'Unknown', lastName: 'Caller' }),
      })
    );

    // SubTab back to All ([1] is SubTab, [0] is Channel 'All') & Channel WA API
    fireEvent.press(getAllByText('All')[1]);
    fireEvent.press(getByText('WA API'));
    expect(getByText('Rajesh Sharma')).toBeTruthy();
    // Long press on matched contact shows full CRM + quick communication grid (not a single button)
    fireEvent(getByText('Rajesh Sharma'), 'longPress');
    expect(getByText('View Details in CRM')).toBeTruthy();
    expect(getByText('Log Activity')).toBeTruthy();
    expect(getByText('Open New Deal')).toBeTruthy();
    expect(getByText('Call')).toBeTruthy();
    fireEvent.press(getByText('View Details in CRM'));
    expect(mockPush).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: '/lead-detail',
        params: { id: 'lead-123' },
      })
    );

    fireEvent.press(getByText('Rajesh Sharma'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/conversation',
      params: expect.objectContaining({
        id: 'msg-1',
        participant: 'Rajesh Sharma',
        phone: '9876543210',
        via: 'WhatsApp_API',
      }),
    });

    // Real AI Takeover triggers updateAiConversationStatus
    fireEvent.press(getByText('AI Bot'));
    fireEvent(getByText('Neha Verma'), 'longPress');
    fireEvent.press(getByText('AI Takeover'));
    await waitFor(() => expect(updateAiConversationStatus).toHaveBeenCalledWith('ai-1', 'handed_off'));
  });

  it('shows Email OAuth reconnect card when email API returns error', async () => {
    (getEmails as jest.Mock).mockRejectedValue(new Error('401 Unauthorized'));

    const { getByText } = render(<CommunicationHub />);
    await waitFor(() => expect(getByText('Rajesh Sharma')).toBeTruthy());

    fireEvent.press(getByText('Email'));
    expect(getByText('Email Session Expired')).toBeTruthy();
    expect(getByText('Reconnect Google')).toBeTruthy();
  });

  it('normalizes WhatsApp Business App Coexistence stream items with AI Paused badge and filters by WA App pill', async () => {
    (getMessagingStream as jest.Mock).mockResolvedValue([
      {
        _id: 'coex-msg-1',
        participant: 'Amit Coex Client',
        via: 'WhatsApp',
        platform: 'WhatsApp App',
        businessPhoneNumberId: 'pn-coex-1',
        whatsappIntegrationId: 'int-coex-1',
        isHandedOff: true,
        subject: 'Sent from mobile phone',
        outcome: 'Sent',
        date: nowIso,
        phone: '9812345678',
        details: { source: 'smb_message_echo', connectionType: 'COEXISTENCE' },
      },
    ]);
    (getEmails as jest.Mock).mockResolvedValue({ emails: [] });
    (getAiConversations as jest.Mock).mockResolvedValue([]);
    (getUnreadConversations as jest.Mock).mockResolvedValue([]);

    const { getAllByText, getByText } = render(<CommunicationHub />);
    await waitFor(() => expect(getByText('Amit Coex Client')).toBeTruthy());

    expect(getByText('AI Paused')).toBeTruthy();
    fireEvent.press(getAllByText('WA App')[0]);
    expect(getByText('Amit Coex Client')).toBeTruthy();

    fireEvent.press(getByText('Amit Coex Client'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/conversation',
      params: expect.objectContaining({
        id: 'coex-msg-1',
        via: 'WhatsApp_App',
        platform: 'WhatsApp App',
        businessPhoneNumberId: 'pn-coex-1',
        integrationId: 'int-coex-1',
        isHandedOff: 'true',
      }),
    });
  });
});
