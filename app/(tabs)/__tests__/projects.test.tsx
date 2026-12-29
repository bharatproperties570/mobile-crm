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

jest.mock('@/components/MapComponent', () => ({
  MapView: () => null,
  Marker: () => null,
  Callout: () => null,
}));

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
      latitude: 30.7333,
      longitude: 76.7794,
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
    (getProjects as jest.Mock).mockImplementation(async (params: any = {}) => {
      const q = String(params?.search || '').toLowerCase();
      const rows = sampleProjects.filter((p) => {
        if (q) {
          const hit =
            p.name.toLowerCase().includes(q) ||
            (p.locationSearch || '').toLowerCase().includes(q) ||
            (p.address?.city || '').toLowerCase().includes(q);
          if (!hit) return false;
        }
        if (params?.isPublished === 'true' && !p.isPublished) return false;
        return true;
      });
      return {
        data: rows,
        totalPages: 1,
      };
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

    // Preserved card fields (PRJ prefix pill removed per request #77)
    expect(queryByText('PRJ-65A1B2')).toBeNull();
    expect(getByText('LIVE')).toBeTruthy();
    expect(getByText('Ready to Move')).toBeTruthy();
    expect(getByText('Sector 17, Chandigarh')).toBeTruthy();
    expect(getByText('COMPLETED')).toBeTruthy();
    expect(getByText('Emerald Heights')).toBeTruthy();
    expect(getByText('65% BUILT')).toBeTruthy();

    // Live tab triggers server filter & renders live project
    fireEvent.press(getByText('Live'));
    await waitFor(() => expect(queryByText('Emerald Heights')).toBeNull(), { timeout: 2000 });
    expect(getByText('Skyline Enclave')).toBeTruthy();

    // Back to All & debounced server search works
    fireEvent.press(getByText('All'));
    await waitFor(() => expect(getByText('Emerald Heights')).toBeTruthy(), { timeout: 3000 });
    fireEvent.changeText(getByPlaceholderText('Search Infrastructure or City...'), 'Mohali');
    await waitFor(
      () => expect(getProjects).toHaveBeenCalledWith(expect.objectContaining({ search: 'Mohali' }), expect.anything()),
      { timeout: 3000 }
    );
    await waitFor(() => expect(queryByText('Skyline Enclave')).toBeNull(), { timeout: 3000 });
    expect(getByText('Emerald Heights')).toBeTruthy();

    // Navigation triggers work
    fireEvent.press(getByLabelText('Add project'));
    expect(mockPush).toHaveBeenCalledWith('/add-project');

    fireEvent.press(getByLabelText('Actions for Emerald Heights'));
    expect(getAllByText('Match Leads').length).toBeGreaterThanOrEqual(1);

    const errors = errorSpy.mock.calls.flat().map(String).join(' ');
    expect(errors).not.toContain('Unexpected text node');
    expect(errors).not.toContain('Objects are not valid as a React child');
  });

  it('switches to Project Map View cleanly without crashing even with missing native Google Maps key', async () => {
    const { getByLabelText, getByText } = render(<ProjectsScreen />);
    await waitFor(() => expect(getByText('Skyline Enclave')).toBeTruthy(), { timeout: 4000 });

    fireEvent.press(getByLabelText('Map view'));
    await waitFor(() => expect(getByText(/1 of 2 projects mapped/i)).toBeTruthy(), { timeout: 3000 });
    expect(getByText('Skyline Enclave')).toBeTruthy();

    fireEvent.press(getByLabelText('List view'));
    await waitFor(() => expect(getByText('Emerald Heights')).toBeTruthy(), { timeout: 3000 });
  });
});
