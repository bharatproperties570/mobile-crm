import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import ChangePasswordScreen, { evaluatePasswordRules } from '../change-password';
import api from '@/services/api';

const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockUpdateTokens = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, replace: mockReplace }),
  useNavigation: () => ({ canGoBack: () => true }),
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({
    isDarkMode: false,
    theme: {
      background: '#FFFFFF',
      card: '#FFFFFF',
      border: '#E2E8F0',
      text: '#0F172A',
      textSecondary: '#475569',
      textLight: '#64748B',
      primary: '#2563EB',
    },
  }),
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'u1', fullName: 'Suraj Sharma', email: 'suraj@bharatproperties.co' },
    updateSessionTokens: mockUpdateTokens,
  }),
}));

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: {
    post: jest.fn(),
  },
}));

describe('ChangePasswordScreen', () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
  });

  afterEach(() => {
    alertSpy.mockRestore();
  });

  it('evaluates password complexity rules accurately', () => {
    expect(evaluatePasswordRules('abc').allPassed).toBe(false);
    expect(evaluatePasswordRules('Strong@123')).toMatchObject({
      score: 5,
      allPassed: true,
      strengthLabel: 'Strong',
    });
  });

  it('submits valid password change, rotates tokens, and shows success alert', async () => {
    (api.post as jest.Mock).mockResolvedValueOnce({
      data: {
        success: true,
        message: 'Password updated successfully',
        token: 'new-jwt',
        refreshToken: 'new-refresh',
      },
    });

    const { getByLabelText, getByText } = render(<ChangePasswordScreen />);

    fireEvent.changeText(getByLabelText('Current password'), 'OldPass@123');
    fireEvent.changeText(getByLabelText('New password'), 'StrongNew@123');
    expect(getByText('Strong')).toBeTruthy();
    fireEvent.changeText(getByLabelText('Confirm new password'), 'StrongNew@123');
    fireEvent.press(getByLabelText('Update Password'));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/auth/change-password', {
        currentPassword: 'OldPass@123',
        newPassword: 'StrongNew@123',
      });
      expect(mockUpdateTokens).toHaveBeenCalledWith('new-jwt', 'new-refresh');
      expect(alertSpy).toHaveBeenCalledWith(
        'Password Updated',
        'Your account password has been changed securely.',
        expect.any(Array)
      );
    });
  });

  it('surfaces backend error message when current password is invalid', async () => {
    (api.post as jest.Mock).mockRejectedValueOnce({
      response: { data: { message: 'Current password is incorrect' } },
    });

    const { getByLabelText, getByText } = render(<ChangePasswordScreen />);

    fireEvent.changeText(getByLabelText('Current password'), 'WrongPass@1');
    fireEvent.changeText(getByLabelText('New password'), 'StrongNew@123');
    fireEvent.changeText(getByLabelText('Confirm new password'), 'StrongNew@123');
    fireEvent.press(getByLabelText('Update Password'));

    await waitFor(() => {
      expect(getByText('Current password is incorrect')).toBeTruthy();
    });
  });
});
