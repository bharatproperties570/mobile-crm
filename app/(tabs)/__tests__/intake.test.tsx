import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import IntakeScreen from '../intake';
import * as DocumentPicker from 'expo-document-picker';
import { parsingService } from '@/services/parsing.service';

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

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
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
    textMuted: '#94A3B8',
    primary: '#2563EB',
  },
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => mockUseTheme(),
}));

jest.mock('@/services/parsing.service', () => ({
  parsingService: {
    getRules: jest.fn(),
    createIntake: jest.fn(),
    processOCR: jest.fn(),
    processZip: jest.fn(),
    processPdf: jest.fn(),
  },
}));

jest.mock('@/utils/importParsers', () => ({
  parseWhatsAppZip: jest.fn(),
}));

describe('IntakeScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});

    mockUseTheme.mockReturnValue({
      isDarkMode: false,
      theme: {
        background: '#F8FAFC',
        card: '#FFFFFF',
        border: '#F1F5F9',
        text: '#0F172A',
        textSecondary: '#475569',
        textLight: '#94A3B8',
        textMuted: '#94A3B8',
        primary: '#2563EB',
      },
    });

    (parsingService.getRules as jest.Mock).mockResolvedValue({
      success: true,
      data: [{ _id: '1', type: 'CITY', value: 'Mohali' }],
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders Deal Intake hero header and empty state in light mode', async () => {
    const { getByText, getByLabelText } = render(<IntakeScreen />);

    await waitFor(() => expect(parsingService.getRules).toHaveBeenCalled());

    expect(getByText('Deal Intake')).toBeTruthy();
    expect(getByText('AI-powered automated parsing engine')).toBeTruthy();
    expect(getByText('0')).toBeTruthy();
    expect(getByText('No Intakes Yet')).toBeTruthy();
    expect(getByText('Paste Content')).toBeTruthy();
    expect(getByText('Import File')).toBeTruthy();
    expect(getByLabelText('Scan photo')).toBeTruthy();
    expect(getByLabelText('Import file')).toBeTruthy();
    expect(getByLabelText('Paste raw deal')).toBeTruthy();
    expect(console.error).not.toHaveBeenCalled();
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

    const { getByText } = render(<IntakeScreen />);
    await waitFor(() => expect(parsingService.getRules).toHaveBeenCalled());

    expect(getByText('Deal Intake')).toBeTruthy();
    expect(getByText('No Intakes Yet')).toBeTruthy();
    expect(console.error).not.toHaveBeenCalled();
  });

  it('parses pasted deal content, preserves all IntakeItemCard data, clears all, and navigates to /add-lead', async () => {
    (parsingService.createIntake as jest.Mock).mockResolvedValue({
      success: true,
      data: {
        meta: {
          parsedData: {
            intent: 'BUYER',
            confidenceScore: 88,
            location: 'Sector 82, Mohali',
            category: 'Residential',
            type: 'Plot',
            specs: { size: '10 Marla', price: '2.4 Cr' },
            address: { unitNumber: '404' },
            remarks: 'Urgent genuine buyer ready for token',
            contacts: [{ name: 'Amit', mobile: '9876543210' }],
            tags: ['URGENT', 'PLOT'],
          },
        },
      },
    });

    const { getByText, getByPlaceholderText, queryByText } = render(<IntakeScreen />);
    await waitFor(() => expect(parsingService.getRules).toHaveBeenCalled());

    fireEvent.press(getByText('Paste Content'));

    const input = getByPlaceholderText('Paste your WhatsApp message or deal text here...');
    fireEvent.changeText(input, 'Required 10 Marla Plot in Sector 82 Mohali budget 2.4 Cr call 9876543210');
    fireEvent.press(getByText('Detect & Split Deals'));

    await waitFor(() => expect(getByText('1 ITEMS EXTRACTED')).toBeTruthy());

    expect(getByText('BUYER')).toBeTruthy();
    expect(getByText('88% Confidence')).toBeTruthy();
    expect(getByText('Sector 82, Mohali')).toBeTruthy();
    expect(getByText('Residential • Plot')).toBeTruthy();
    expect(getByText('10 Marla')).toBeTruthy();
    expect(getByText('2.4 Cr')).toBeTruthy();
    expect(getByText('"Urgent genuine buyer ready for token"')).toBeTruthy();
    expect(getByText('9876543210')).toBeTruthy();
    expect(getByText('URGENT')).toBeTruthy();
    expect(getByText('PLOT')).toBeTruthy();

    fireEvent.press(getByText('Process'));
    expect(mockPush).toHaveBeenCalledWith(expect.stringContaining('/add-lead?'));
    expect(mockPush).toHaveBeenCalledWith(expect.stringContaining('unitNo=404'));
    expect(mockPush).toHaveBeenCalledWith(expect.stringContaining('mobile=9876543210'));

    fireEvent.press(getByText('Clear All'));
    expect(queryByText('1 ITEMS EXTRACTED')).toBeNull();
    expect(getByText('No Intakes Yet')).toBeTruthy();
  });

  it('handles OCR photo scan for SELLER deal and routes to /add-deal', async () => {
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///tmp/board.jpg', name: 'board.jpg' }],
    });

    (parsingService.processOCR as jest.Mock).mockResolvedValue({
      success: true,
      data: {
        meta: {
          parsedData: {
            intent: 'SELLER',
            confidenceScore: 92,
            location: 'Aerocity Block F, Mohali',
            category: 'Commercial',
            type: 'Showroom',
            specs: { size: '200 Sq Yd', price: '5.5 Cr' },
            address: { unitNumber: 'SCO-12' },
            remarks: 'Direct owner available for sale',
            contacts: [{ name: 'Harpreet', mobile: '9988776655' }],
            tags: ['DIRECT'],
          },
        },
      },
    });

    const { getByLabelText, getByText } = render(<IntakeScreen />);
    await waitFor(() => expect(parsingService.getRules).toHaveBeenCalled());

    fireEvent.press(getByLabelText('Scan photo'));

    await waitFor(() => expect(getByText('SELLER')).toBeTruthy());
    expect(getByText('92% Confidence')).toBeTruthy();
    expect(getByText('Aerocity Block F, Mohali')).toBeTruthy();
    expect(getByText('Commercial • Showroom')).toBeTruthy();

    fireEvent.press(getByText('Process'));
    expect(mockPush).toHaveBeenCalledWith(expect.stringContaining('/add-deal?'));
    expect(mockPush).toHaveBeenCalledWith(expect.stringContaining('unitNo=SCO-12'));
  });
});
