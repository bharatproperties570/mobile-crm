import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ProjectsScreen from '../projects';
import { getProjects } from '@/services/projects.service';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn() }),
  useFocusEffect: (cb: () => void) => {
    const ReactLib = require('react');
    ReactLib.useEffect(() => {
      cb();
    }, [cb]);
  },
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
      textLight: '#64748B',
      textMuted: '#64748B',
      primary: '#2563EB',
    },
  }),
}));

jest.mock('@/context/LookupContext', () => ({
  useLookup: () => ({
    getLookupValue: (_type: string, val: any) => String(val || 'Ready to Move'),
  }),
}));

jest.mock('@/context/UserContext', () => ({
  useUsers: () => ({ users: [] }),
}));

jest.mock('@/components/FilterModal', () => () => null);

jest.mock('@/services/projects.service', () => ({
  getProjects: jest.fn(),
  updateProject: jest.fn(),
}));

describe('ProjectsScreen UI & Functional Integrity', () => {
  const sampleProjects = [
    {
      _id: '65a1b2c3d4e5f60011223344',
      name: 'Skyline Enclave',
      status: 'Ready to Move',
      category: 'Residential',
      isPublished: true,
      locationSearch: 'Sector 17, Chandigarh',
      address: { city: 'Chandigarh', location: 'Sector 17' },
    },
    {
      _id: '65b9c8d7e6f5001122334455',
      name: 'Emerald Heights',
      status: 'Under Construction',
      category: 'Commercial',
      isPublished: false,
      locationSearch: 'Sector 82, Mohali',
      address: { city: 'Mohali', location: 'Sector 82' },
    },
  ];

  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    (getProjects as jest.Mock).mockResolvedValue({
      data: sampleProjects,
      totalPages: 1,
    });
  });

  it('renders Lead-style hero header, all project card fields, tabs, and action triggers without data loss', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const { getAllByText, getByLabelText, getByPlaceholderText, getByText, queryByText } = render(
      <ProjectsScreen />
    );

    await waitFor(() => expect(getByText('Skyline Enclave')).toBeTruthy(), { timeout: 4000 });

    // Hero & tabs parity
    expect(getByText('Projects')).toBeTruthy();
    expect(getByText('2 development sites')).toBeTruthy();
    expect(getByText('All')).toBeTruthy();
    expect(getByText('Live')).toBeTruthy();
    expect(getByText('Completed')).toBeTruthy();
    expect(getByText('In Progress')).toBeTruthy();

    // Preserved card fields
    expect(getByText('PRJ-65A1B2')).toBeTruthy();
    expect(getByText('LIVE')).toBeTruthy();
    expect(getByText('Ready to Move')).toBeTruthy();
    expect(getByText('Sector 17, Chandigarh')).toBeTruthy();
    expect(getByText('COMPLETED')).toBeTruthy();
    expect(getByText('Emerald Heights')).toBeTruthy();
    expect(getByText('65% BUILT')).toBeTruthy();

    // Live tab filters without breaking search/filters
    fireEvent.press(getByText('Live'));
    expect(getByText('Skyline Enclave')).toBeTruthy();
    expect(queryByText('Emerald Heights')).toBeNull();

    // Back to All & search works
    fireEvent.press(getByText('All'));
    fireEvent.changeText(getByPlaceholderText('Search Infrastructure or City...'), 'Mohali');
    expect(getByText('Emerald Heights')).toBeTruthy();
    expect(queryByText('Skyline Enclave')).toBeNull();

    // Navigation triggers work
    fireEvent.press(getByLabelText('Add project'));
    expect(mockPush).toHaveBeenCalledWith('/add-project');

    fireEvent.press(getByLabelText('Actions for Emerald Heights'));
    expect(getAllByText('Match Leads').length).toBeGreaterThanOrEqual(1);

    const errors = errorSpy.mock.calls.flat().map(String).join(' ');
    expect(errors).not.toContain('Unexpected text node');
    expect(errors).not.toContain('Objects are not valid as a React child');
  });
});
