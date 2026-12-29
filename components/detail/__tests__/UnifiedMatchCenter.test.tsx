import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { UnifiedMatchCenter } from '../UnifiedMatchCenter';
import api from '@/services/api';
import { createCuratedPortfolio, pinLeadMatch, snoozeLeadMatch } from '@/services/leads.service';
import { shareContent } from '@/utils/share';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({
    isDarkMode: false,
    theme: {
      background: '#FFFFFF',
      card: '#F8FAFC',
      border: '#E2E8F0',
      text: '#0F172A',
      textSecondary: '#475569',
      textLight: '#64748B',
      textMuted: '#64748B',
      primary: '#2563EB',
    },
  }),
}));

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: {
    post: jest.fn(),
  },
}));

jest.mock('@/services/leads.service', () => ({
  pinLeadMatch: jest.fn(),
  snoozeLeadMatch: jest.fn(),
  createCuratedPortfolio: jest.fn(),
}));

jest.mock('@/utils/share', () => ({
  shareContent: jest.fn(),
}));

describe('UnifiedMatchCenter', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
    (api.post as jest.Mock).mockResolvedValue({ data: { success: true, message: 'Sent!' } });
    (pinLeadMatch as jest.Mock).mockResolvedValue({ success: true });
    (snoozeLeadMatch as jest.Mock).mockResolvedValue({ success: true });
    (createCuratedPortfolio as jest.Mock).mockResolvedValue({
      data: { url: 'https://bharatproperties.co/public/portfolio/tok-123' },
    });
    (shareContent as jest.Mock).mockResolvedValue(true);
  });

  const sampleLeadMatches = [
    {
      _id: 'lead-1',
      firstName: 'Sahil',
      lastName: 'Goel',
      mobile: '9812345678',
      stage: { lookup_value: 'Hot' },
      budgetMin: 7500000,
      budgetMax: 12000000,
      score: 88,
      isPreferredMatch: true,
      matchDetails: ['Location Match', 'Budget Fit'],
      scoreBreakdown: { location: 95, type: 85, budget: 90, size: 80 },
      lastDispatch: { date: '2026-12-20T10:00:00.000Z' },
    },
    {
      _id: 'lead-2',
      firstName: 'Rohit',
      lastName: 'Sharma',
      mobile: '9876500000',
      stage: 'Warm',
      budgetMax: 6000000,
      score: 62,
      isPreferredMatch: false,
      matchDetails: ['Size Near Fit'],
    },
  ];

  const sampleExcluded = [
    {
      _id: 'lead-ex-1',
      firstName: 'Karan',
      lastName: 'Verma',
      excludeReason: 'Budget mismatch beyond tolerance',
    },
  ];

  it('supports Deal mode filter chips, Tune Engine parameters, Site Visit navigation, and Privacy-protected 4-channel dispatch', async () => {
    const onRefreshMatches = jest.fn();
    const onPostDispatch = jest.fn();

    const { getByText, getByLabelText, queryByText } = render(
      <UnifiedMatchCenter
        mode="deal"
        entityId="deal-101"
        entity={{ _id: 'deal-101', unitNo: 'E-31' }}
        matches={sampleLeadMatches}
        excluded={sampleExcluded}
        suggestions={[
          {
            type: 'missing_location',
            icon: 'fa-map-marker-alt',
            severity: 'medium',
            title: '3 Leads Have No Location Set',
            message: 'Enable Show Other Cities to unlock 3 additional nearby buyers.',
            action: 'Update Lead Locations',
          },
        ] as any}
        onRefreshMatches={onRefreshMatches}
        onPostDispatch={onPostDispatch}
      />
    );

    expect(getByText('Matched Leads')).toBeTruthy();
    expect(getByText('Sahil Goel')).toBeTruthy();
    expect(getByText('Rohit Sharma')).toBeTruthy();
    expect(getByText('88% Match')).toBeTruthy();
    expect(getByText('Location Match')).toBeTruthy();
    expect(getByText('Enable Show Other Cities to unlock 3 additional nearby buyers.')).toBeTruthy();

    // Filter tabs: Preferred -> Excluded -> All
    fireEvent.press(getByText('Preferred (1)'));
    expect(getByText('Sahil Goel')).toBeTruthy();
    expect(queryByText('Rohit Sharma')).toBeNull();

    fireEvent.press(getByText('Excluded (1)'));
    expect(getByText('Karan Verma')).toBeTruthy();
    expect(getByText('Budget mismatch beyond tolerance')).toBeTruthy();

    fireEvent.press(getByText('All (2)'));
    expect(getByText('Rohit Sharma')).toBeTruthy();

    // Quick Other Cities toggle calls onRefreshMatches
    fireEvent.press(getByText('Other Cities'));
    await waitFor(() => {
      expect(onRefreshMatches).toHaveBeenCalledWith(
        expect.objectContaining({
          budgetFlexibility: 20,
          sizeFlexibility: 20,
          showOtherCities: true,
        })
      );
    });

    // Tune Modal: adjust budget tolerance to ±35% & Apply
    fireEvent.press(getByText('Tune'));
    fireEvent.press(getByLabelText('Budget ±35%'));
    fireEvent.press(getByText('Apply & Re-Sync'));
    await waitFor(() => {
      expect(onRefreshMatches).toHaveBeenCalledWith(
        expect.objectContaining({
          budgetFlexibility: 35,
        })
      );
    });

    // Select a match -> sticky bar Visit & Send
    fireEvent.press(getByLabelText('Select Sahil Goel'));
    fireEvent.press(getByText('Visit'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/add-activity',
      params: expect.objectContaining({
        entityType: 'Deal',
        entityId: 'deal-101',
        activityType: 'Site Visit',
      }),
    });

    // Open Dispatch Modal -> toggle Privacy & SMS -> send-manual
    fireEvent.press(getByLabelText('Dispatch Selected Matches'));
    fireEvent(getByLabelText('Hide Exact Price / Budget'), 'valueChange', true);
    fireEvent.press(getByLabelText('SMS'));
    fireEvent.press(getByText('Dispatch Now'));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/marketing/send-manual', {
        dealId: 'deal-101',
        leadIds: ['lead-1'],
        toggles: { whatsapp: true, email: true, sms: true, rcs: false },
        hidePrice: true,
        hideUnit: false,
        hideLocation: false,
      });
      expect(onPostDispatch).toHaveBeenCalled();
    });
  });

  it('supports Lead mode ScoreBreakdown toggle, Pin/Snooze actions, Weight tuning, and Curated Portfolio Share', async () => {
    const onRefreshMatches = jest.fn();

    const sampleDealMatches = [
      {
        _id: 'deal-55',
        inventoryId: 'inv-55',
        unitNo: 'A-101',
        projectName: 'Skyline Residency',
        stage: 'Open',
        price: 9500000,
        size: '4 Marla',
        location: 'Sector 29',
        score: 91,
        isPreferredMatch: true,
        matchDetails: ['Exact Sector', 'Budget Match'],
        scoreBreakdown: {
          location: { earned: 30, max: 30, label: 'Within 5km radius' },
          type: { earned: 18, max: 20, label: 'Category match' },
          budget: 85,
          size: 88,
        },
      },
    ];

    const { getByText, getByLabelText, queryByText } = render(
      <UnifiedMatchCenter
        mode="lead"
        entityId="lead-500"
        entity={{ _id: 'lead-500', firstName: 'Aarav', lastName: 'Mehta' }}
        matches={sampleDealMatches}
        onRefreshMatches={onRefreshMatches}
      />
    );

    expect(getByText('Intelligent Deal Matches')).toBeTruthy();
    expect(getByText('A-101 • Skyline Residency')).toBeTruthy();

    // Expand ScoreBreakdown
    expect(queryByText('100%')).toBeNull();
    fireEvent.press(getByText('91% Match'));
    expect(getByText('100%')).toBeTruthy();
    expect(getByText('85%')).toBeTruthy();

    // Pin & Snooze
    fireEvent.press(getByLabelText('Pin A-101 • Skyline Residency'));
    await waitFor(() => {
      expect(pinLeadMatch).toHaveBeenCalledWith('lead-500', 'inv-55');
    });

    fireEvent.press(getByLabelText('Snooze A-101 • Skyline Residency'));
    await waitFor(() => {
      expect(snoozeLeadMatch).toHaveBeenCalledWith('inv-55', { leadId: 'lead-500', days: 7 });
      expect(onRefreshMatches).toHaveBeenCalled();
    });

    // Weight tuning in Lead mode
    fireEvent.press(getByText('Tune'));
    expect(getByText('ENGINE WEIGHTING')).toBeTruthy();
    fireEvent.press(getByText('Apply & Re-Sync'));
    await waitFor(() => {
      expect(onRefreshMatches).toHaveBeenCalledWith(
        expect.objectContaining({
          weights: { location: 30, type: 25, budget: 25, size: 20 },
        })
      );
    });

    // Curated Portfolio Share inside Dispatch modal
    (createCuratedPortfolio as jest.Mock).mockResolvedValueOnce({
      data: { token: 'tok-123', shareUrl: 'https://bharatproperties.co/p/tok-123' },
    });
    fireEvent.press(getByLabelText('Send to A-101 • Skyline Residency'));
    fireEvent.press(getByText('Share Curated Portfolio Link'));
    await waitFor(() => {
      expect(createCuratedPortfolio).toHaveBeenCalledWith({
        leadId: 'lead-500',
        dealIds: ['deal-55'],
        inventoryIds: ['inv-55'],
        title: 'Curated Properties for Aarav Mehta',
      });
      expect(shareContent).toHaveBeenCalledWith(
        expect.objectContaining({
          url: 'https://bharatproperties.co/p/tok-123',
        })
      );
    });
  });

  it('keeps Dispatch Strategy modal open with inline error on validation, HTTP 200 success:false, or all-channel failure, and renders toast on partial/success dispatch', async () => {
    const onPostDispatch = jest.fn();
    const sampleDealMatches = [
      {
        _id: 'deal-77',
        inventoryId: 'inv-77',
        unitNo: 'B-204',
        projectName: 'Crown Plaza',
        stage: 'Open',
        price: 8200000,
        score: 84,
      },
    ];

    const { getByText, getAllByText, getByLabelText, queryByText } = render(
      <UnifiedMatchCenter
        mode="lead"
        entityId="lead-700"
        entity={{ _id: 'lead-700', firstName: 'Riya', lastName: 'Kapoor' }}
        matches={sampleDealMatches}
        onPostDispatch={onPostDispatch}
      />
    );

    // Open Dispatch Strategy via checkbox + sticky Send button
    fireEvent.press(getByLabelText('Select B-204 • Crown Plaza'));
    const sendButtons = getAllByText('Send (1)');
    fireEvent.press(sendButtons[sendButtons.length - 1]);
    expect(getByText('Dispatch Strategy')).toBeTruthy();

    // 1. Validation error when no channels are selected
    fireEvent.press(getByLabelText('WhatsApp API'));
    fireEvent.press(getByLabelText('Email'));
    fireEvent.press(getByLabelText('Dispatch Now'));
    expect(getByText('Select Channel')).toBeTruthy();
    expect(getByText('Please select at least one communication channel.')).toBeTruthy();
    expect(api.post).not.toHaveBeenCalled();

    // 2. Backend HTTP 200 with all channels failed stays open and shows exact channel failure
    fireEvent.press(getByLabelText('WhatsApp API'));
    (api.post as jest.Mock).mockResolvedValueOnce({
      status: 200,
      data: {
        success: true,
        results: [
          {
            leadId: 'lead-700',
            results: [{ channel: 'whatsapp', status: 'failed', error: 'Template rejected' }],
          },
        ],
      },
    });
    fireEvent.press(getByLabelText('Dispatch Now'));
    await waitFor(() => {
      expect(getByText('Dispatch Failed')).toBeTruthy();
      expect(getByText('WHATSAPP: Template rejected')).toBeTruthy();
    });
    expect(getByText('Dispatch Strategy')).toBeTruthy();
    expect(onPostDispatch).not.toHaveBeenCalled();

    // 3. Backend HTTP 200 with success:false & message stays open and surfaces message
    (api.post as jest.Mock).mockResolvedValueOnce({
      status: 200,
      data: { success: false, message: 'No properties found.' },
    });
    fireEvent.press(getByLabelText('Dispatch Now'));
    await waitFor(() => {
      expect(getByText('No properties found.')).toBeTruthy();
    });

    // 4. Partial channel success closes modal, refreshes matches, and shows inline banner
    fireEvent.press(getByLabelText('Email'));
    (api.post as jest.Mock).mockResolvedValueOnce({
      status: 200,
      data: {
        success: true,
        results: [
          {
            leadId: 'lead-700',
            results: [
              { channel: 'whatsapp', status: 'success' },
              { channel: 'email', status: 'skipped', error: 'Lead email missing' },
            ],
          },
        ],
      },
    });
    fireEvent.press(getByLabelText('Dispatch Now'));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledTimes(3);
      expect(onPostDispatch).toHaveBeenCalled();
      expect(getByText('Partially Dispatched')).toBeTruthy();
      expect(getByText(/Sent via WHATSAPP\. Failed\/skipped: EMAIL: Lead email missing/)).toBeTruthy();
      expect(queryByText('Dispatch Strategy')).toBeNull();
    });
  });

  it('opens AddActivity directly on Site Visit with selected matched deals pre-filled in visitedProperties when Visit is tapped', () => {
    const sampleMatches = [
      {
        _id: 'deal-88',
        inventoryId: 'inv-88',
        unitNo: 'C-301',
        block: 'C Block',
        projectName: 'Skyline Residency',
        stage: 'Open',
        price: 9500000,
        score: 91,
      },
      {
        _id: 'deal-89',
        inventoryId: 'inv-89',
        unitNo: 'D-402',
        block: 'D Block',
        projectName: 'Green Heights',
        stage: 'Quote',
        price: 11200000,
        score: 86,
      },
    ];

    const { getByText, getByLabelText } = render(
      <UnifiedMatchCenter
        mode="lead"
        entityId="lead-888"
        entity={{ _id: 'lead-888', firstName: 'Karan', lastName: 'Malhotra' }}
        matches={sampleMatches}
      />
    );

    fireEvent.press(getByLabelText('Select C-301 • Skyline Residency'));
    fireEvent.press(getByLabelText('Select D-402 • Green Heights'));
    fireEvent.press(getByText('Visit'));

    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/add-activity',
      params: expect.objectContaining({
        id: 'lead-888',
        type: 'Lead',
        actType: 'Site Visit',
        entityId: 'lead-888',
        entityType: 'Lead',
        activityType: 'Site Visit',
        visitedProperties: JSON.stringify([
          {
            project: 'Skyline Residency',
            block: 'C Block',
            unitNo: 'C-301',
            property: 'C-301',
            inventoryId: 'inv-88',
            dealId: 'deal-88',
            result: '',
            feedback: '',
            interestLevel: 'Warm',
            nextAction: 'None',
          },
          {
            project: 'Green Heights',
            block: 'D Block',
            unitNo: 'D-402',
            property: 'D-402',
            inventoryId: 'inv-89',
            dealId: 'deal-89',
            result: '',
            feedback: '',
            interestLevel: 'Warm',
            nextAction: 'None',
          },
        ]),
      }),
    });
  });

  it('supports Local Phone WhatsApp send with privacy redaction and shows fallback button on server dispatch failure', async () => {
    const { Linking } = require('react-native');
    const openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValueOnce(true);

    (api.post as jest.Mock).mockResolvedValueOnce({
      data: {
        success: true,
        results: [{ leadId: 'lead-1', results: [{ channel: 'whatsapp', status: 'failed', error: 'Meta billing issue' }] }],
      },
    });

    const { getByLabelText, getByText, queryAllByText } = render(
      <UnifiedMatchCenter
        mode="lead"
        entityId="lead-1"
        entity={{ _id: 'lead-1', firstName: 'Aarav', mobile: '9876543210', email: 'aarav@example.com' }}
        matches={[
          {
            _id: 'deal-55',
            unitNo: 'A-101',
            projectName: 'Skyline Enclave',
            price: 9000000,
            score: 92,
          },
        ]}
      />
    );

    // Must NOT render local device send buttons on match cards before Dispatch Strategy modal opens
    expect(queryAllByText('Phone WA')).toHaveLength(0);
    expect(queryAllByText('Phone Email')).toHaveLength(0);
    expect(queryAllByText('Phone SMS')).toHaveLength(0);

    fireEvent.press(getByLabelText('Select A-101 • Skyline Enclave'));
    fireEvent.press(getByLabelText('Dispatch Selected Matches'));
    expect(getByText('Phone WA')).toBeTruthy();
    expect(getByText('Phone Email')).toBeTruthy();
    expect(getByText('Phone SMS')).toBeTruthy();

    fireEvent.press(getByLabelText('Dispatch Now'));
    await waitFor(() => expect(getByLabelText('Send via Phone WhatsApp Instead')).toBeTruthy());

    fireEvent.press(getByLabelText('Send via Phone WhatsApp Instead'));
    await waitFor(() =>
      expect(openUrlSpy).toHaveBeenCalledWith(expect.stringContaining('https://wa.me/919876543210?text='))
    );
  });
});
