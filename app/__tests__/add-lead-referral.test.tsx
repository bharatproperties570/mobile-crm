import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import AddLeadScreen from '../add-lead';
import { getContacts } from '../../services/contacts.service';
import { addLead } from '../../services/leads.service';

const mockBack = jest.fn();
const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, replace: mockReplace, canGoBack: () => true }),
  useLocalSearchParams: () => ({}),
}));

jest.mock('expo-contacts', () => ({
  requestPermissionsAsync: jest.fn().mockResolvedValue({ status: 'denied' }),
  presentContactPickerAsync: jest.fn(),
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

jest.mock('../../components/GooglePlacesAutocompleteFixed', () => 'GooglePlacesAutocompleteFixed');

jest.mock('../../context/ThemeContext', () => ({
  useTheme: () => ({
    theme: {
      background: '#FFFFFF',
      text: '#0F172A',
      textPrimary: '#0F172A',
      textSecondary: '#475569',
      textMuted: '#94A3B8',
      cardBg: '#FFFFFF',
      inputBg: '#F8FAFC',
      border: '#CBD5E1',
      primary: '#2563EB',
    },
    isDark: false,
  }),
  SPACING: { field: 16, inputHeight: 52 },
}));

jest.mock('../../context/LookupContext', () => ({
  useLookup: () => ({
    getLookupValue: (_t: string, v: any) => (typeof v === 'object' ? v?.lookup_value || '' : String(v || '')),
    getLookupsByType: () => [],
    refreshLookups: jest.fn(),
    loading: false,
    propertyConfig: {},
    leadMasterFields: {
      campaigns: [
        {
          name: 'Organic Campaign',
          sources: [
            { name: 'Website SEO', mediums: ['Google Search'] },
            { name: 'Referral', mediums: ['Existing Client', 'Channel Partner'] },
          ],
        },
        {
          name: 'Online Campaign',
          sources: [{ name: 'Google Ads', mediums: ['Search Ad'] }],
        },
      ],
    },
  }),
}));

jest.mock('../../context/UserContext', () => ({
  useUsers: () => ({
    users: [{ _id: 'user-1', fullName: 'Suraj Keshwar', teams: ['team-1'] }],
    teams: [{ _id: 'team-1', name: 'Kurukshetra Team' }],
    loading: false,
    findUser: jest.fn(),
    refreshUsers: jest.fn(),
  }),
}));

jest.mock('../../context/ProjectContext', () => ({
  useProjects: () => ({ projects: [], loading: false }),
}));

jest.mock('../../services/teams.service', () => ({
  getTeams: jest.fn().mockResolvedValue([]),
  getTeamMembers: jest.fn().mockResolvedValue([]),
}));

jest.mock('../../services/field-rules.service', () => ({
  validateWithFieldRules: jest.fn().mockResolvedValue({ isValid: true, errors: {} }),
}));

jest.mock('../../services/leads.service', () => ({
  getLeadById: jest.fn(),
  addLead: jest.fn(),
  updateLead: jest.fn(),
  checkDuplicates: jest.fn().mockResolvedValue({ success: true, data: [], blockAction: false }),
}));

jest.mock('../../services/contacts.service', () => ({
  getContactById: jest.fn(),
  getContacts: jest.fn(),
}));

describe('Mobile AddLead Referral Contact Filtering by Sub Source', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (addLead as jest.Mock).mockResolvedValue({ success: true, data: { _id: 'lead-mob-1' } });
    (getContacts as jest.Mock).mockImplementation((params: any) => {
      if (params?.role === 'realEstateAgents') {
        return Promise.resolve({
          records: [
            {
              _id: 'agent-1',
              name: 'Rakesh',
              surname: 'Realtor',
              phones: [{ number: '9811100001' }],
              professionSubCategory: { lookup_value: 'Real Estate Agent' },
            },
          ],
        });
      }
      if (params?.role === 'customers') {
        return Promise.resolve({
          records: [
            {
              _id: 'client-1',
              name: 'Suresh',
              surname: 'Client',
              phones: [{ number: '9811100003' }],
              professionCategory: { lookup_value: 'Existing Client' },
            },
          ],
        });
      }
      return Promise.resolve({ records: [] });
    });
  });

  it('shows filtered Referral Contact picker for Organic + Referral and submits referredBy', async () => {
    const screen = render(<AddLeadScreen />);

    // Enter mandatory contact details on Step 2 (Contact)
    fireEvent.press(screen.getByText('Contact'));
    const { TextInput } = require('react-native');
    const textInputs = screen.UNSAFE_getAllByType(TextInput);
    fireEvent.changeText(textInputs[1], 'Vikram');
    fireEvent.changeText(textInputs[3], '9876543210');

    // Move to Step 3 (System)
    fireEvent.press(screen.getByText('System'));

    expect(screen.queryByTestId('referral-contact-field')).toBeNull();

    // Pick Organic Campaign -> Referral
    fireEvent.press(screen.getByText('Organic Campaign'));
    fireEvent.press(screen.getByText('Referral'));

    expect(screen.getByTestId('referral-contact-field')).toBeTruthy();

    // Select Channel Partner -> role=realEstateAgents
    fireEvent.press(screen.getByText('Channel Partner'));
    expect(screen.getByTestId('referral-filter-badge').props.children).toContain('Real Estate Agents');

    fireEvent.press(screen.getByTestId('referral-contact-trigger'));
    await waitFor(() => {
      expect(getContacts).toHaveBeenCalledWith(
        expect.objectContaining({ role: 'realEstateAgents' })
      );
    });

    fireEvent.press(await screen.findByTestId('referral-contact-option-agent-1'));

    // Switching Sub Source to Existing Client resets previous agent and filters customers
    fireEvent.press(screen.getByText('Existing Client'));
    expect(screen.getByTestId('referral-filter-badge').props.children).toContain('Existing Clients');
    expect(screen.queryByText('Rakesh Realtor')).toBeNull();

    fireEvent.press(screen.getByTestId('referral-contact-trigger'));
    await waitFor(() => {
      expect(getContacts).toHaveBeenCalledWith(
        expect.objectContaining({ role: 'customers' })
      );
    });

    fireEvent.press(await screen.findByTestId('referral-contact-option-client-1'));

    fireEvent.press(screen.getByText('Create Lead'));

    await waitFor(() => {
      expect(addLead).toHaveBeenCalled();
    });

    const submitted = (addLead as jest.Mock).mock.calls[0][0];
    expect(submitted.campaign).toBe('Organic Campaign');
    expect(submitted.source).toBe('Referral');
    expect(submitted.subSource).toBe('Existing Client');
    expect(submitted.referredBy).toBe('client-1');
  }, 20000);
});
