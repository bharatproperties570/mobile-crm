import React from 'react';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import InventoryFeedbackScreen from '../inventory-feedback';
import { getInventoryById, updateInventory } from '@/services/inventory.service';
import { getSystemSettingsByKey } from '@/services/system-settings.service';
import {
    getSmsTemplates,
    getWhatsAppTemplates,
    sendWhatsAppTemplateMessage,
} from '@/services/communication.service';
import { addActivity } from '@/services/activities.service';
import api from '@/services/api';

jest.mock('expo-router', () => ({
    useLocalSearchParams: () => ({ id: 'inv-500' }),
    useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
}));

jest.mock('@expo/vector-icons', () => ({
    Ionicons: 'Ionicons',
}));

jest.mock('react-native-safe-area-context', () => {
    const { View } = require('react-native');
    return {
        SafeAreaView: ({ children, ...props }: any) => <View {...props}>{children}</View>,
        useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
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
            primary: '#2563EB',
        },
    }),
}));

jest.mock('@/context/AuthContext', () => ({
    useAuth: () => ({
        isAuthenticated: true,
        user: { _id: 'u-1', fullName: 'Suraj Sharma', mobile: '9991333570' },
        sessionGeneration: 1,
        lastCacheCleanup: { success: true },
    }),
}));

jest.mock('@/context/LookupContext', () => ({
    useLookup: () => ({
        getLookupValue: (_type: string, val: any) =>
            typeof val === 'object' ? val?.lookup_value || val?.name || '—' : String(val || '—'),
    }),
}));

jest.mock('@/services/encryptedCacheAdapter', () => ({
    PILOT_LOOKUP_CACHE_SPECS: { masterFields: { key: 'masterFields' } },
    readPilotCacheJson: jest.fn().mockResolvedValue({ value: null }),
    writePilotCacheJson: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@/services/inventory.service', () => ({
    getInventoryById: jest.fn(),
    updateInventory: jest.fn(),
}));

jest.mock('@/services/system-settings.service', () => ({
    getSystemSettingsByKey: jest.fn(),
}));

jest.mock('@/services/communication.service', () => ({
    getSmsTemplates: jest.fn(),
    getWhatsAppTemplates: jest.fn(),
    sendEmail: jest.fn().mockResolvedValue({ success: true }),
    sendWhatsAppTemplateMessage: jest.fn().mockResolvedValue({ success: true }),
}));

jest.mock('@/services/activities.service', () => ({
    addActivity: jest.fn().mockResolvedValue({ data: { _id: 'act-1' } }),
}));

jest.mock('@/services/offlineQueue.service', () => ({
    createIdempotencyKey: jest.fn(() => 'idem-fb-1'),
}));

jest.mock('@/services/api', () => ({
    __esModule: true,
    default: {
        get: jest.fn().mockResolvedValue({ data: [] }),
        post: jest.fn().mockResolvedValue({ data: { success: true } }),
    },
}));

describe('InventoryFeedbackScreen Web CRM Parity', () => {
    beforeEach(async () => {
        jest.clearAllMocks();
        await AsyncStorage.clear();
        jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());

        (getInventoryById as jest.Mock).mockResolvedValue({
            data: {
                _id: 'inv-500',
                unitNumber: '259',
                unitNo: '259',
                projectName: 'Sector 17 Kurukshetra',
                category: { lookup_value: 'Commercial' },
                subCategory: { lookup_value: 'Booth' },
                owners: [{ _id: 'contact-owner-1', name: 'Harish Verma', phones: [{ number: '9812345678' }], emails: [{ address: 'harish@example.com' }] }],
                status: 'Active',
            },
        });

        (getSystemSettingsByKey as jest.Mock).mockImplementation(async (key: string) => {
            if (key === 'masterFields') {
                return {
                    value: {
                        propertyOwnerFeedback: ['Interested / Hot', 'Not Interested'],
                        feedbackReasons: {
                            'Interested / Hot': ['Ready to Sell Now'],
                        },
                        triggers: {
                            'Feedback Received': { whatsapp: true, sms: false, email: false },
                        },
                    },
                };
            }
            if (key === 'crm_whatsapp_templates') {
                return {
                    value: [
                        {
                            id: 'tpl-owner-fb',
                            name: 'property_owner_feedback',
                            systemContext: ['feedback_form'],
                            body: 'Hello {{OwnerName}}, this is {{EmployeeName}} from Bharat Properties regarding {{PropertyType}}. Summary: {{DiscussionSummary}}. Call {{EmployeeMobile}}.',
                        },
                    ],
                };
            }
            return { value: null };
        });

        (getWhatsAppTemplates as jest.Mock).mockResolvedValue([]);
        (getSmsTemplates as jest.Mock).mockResolvedValue([]);
        (updateInventory as jest.Mock).mockResolvedValue({ success: true, _id: 'inv-500' });
    });

    it('loads live crm_whatsapp_templates feedback_form template, interpolates Web variables, and dispatches Meta template on save', async () => {
        const { getByText, getByDisplayValue } = render(<InventoryFeedbackScreen />);

        await waitFor(() => expect(getByText('Interested / Hot')).toBeTruthy(), { timeout: 5000 });

        fireEvent.press(getByText('Interested / Hot'));
        fireEvent.press(getByText('Ready to Sell Now'));

        await waitFor(() => {
            expect(
                getByDisplayValue(
                    /Hello Harish Verma, this is Suraj Sharma from Bharat Properties regarding Commercial in Booth in Sector 17 Kurukshetra \(Unit 259\)\. Summary: Interested \/ Hot \(Ready to Sell Now\)/
                )
            ).toBeTruthy();
        });

        fireEvent.press(getByText('Save Update'));

        await waitFor(() => {
            expect(updateInventory).toHaveBeenCalledWith(
                'inv-500',
                expect.objectContaining({ status: 'Active' })
            );
            expect(sendWhatsAppTemplateMessage).toHaveBeenCalledWith(
                expect.objectContaining({
                    mobile: '9812345678',
                    type: 'template',
                    templateId: 'property_owner_feedback',
                    headerImageUrl: '/uploads/whatsapp_feedback_header.jpg',
                    templateComponents: expect.arrayContaining([
                        { type: 'text', parameter_name: 'ownername', text: 'Harish Verma' },
                        { type: 'text', parameter_name: 'employeename', text: 'Suraj Sharma' },
                        { type: 'text', parameter_name: 'unitnumber', text: '259' },
                        { type: 'text', parameter_name: 'projectname', text: 'Sector 17 Kurukshetra' },
                    ]),
                })
            );
            expect(addActivity).toHaveBeenCalledWith(
                expect.objectContaining({
                    entityType: 'Inventory',
                    entityId: 'inv-500',
                    status: 'Pending',
                    relatedTo: expect.arrayContaining([
                        expect.objectContaining({ id: 'inv-500', model: 'Inventory' }),
                        expect.objectContaining({ id: 'contact-owner-1', model: 'Contact', mobile: '9812345678' }),
                    ]),
                    participants: expect.arrayContaining([
                        expect.objectContaining({ name: 'Harish Verma', mobile: '9812345678' }),
                    ]),
                }),
                expect.anything()
            );
            expect(api.post).not.toHaveBeenCalledWith('/sms-gateway/send', expect.anything());
        });
    }, 15000);

    it('allows manually toggling Schedule Follow-up switch OFF when auto-enabled and ON when auto-disabled', async () => {
        const { getByText, getByTestId, queryByText } = render(<InventoryFeedbackScreen />);

        await waitFor(() => expect(getByText('Interested / Hot')).toBeTruthy(), { timeout: 5000 });

        // Interested / Hot auto-enables Schedule Follow-up
        fireEvent.press(getByText('Interested / Hot'));
        await waitFor(() => expect(getByTestId('schedule-followup-switch').props.value).toBe(true));

        // Toggling OFF must stick and hide follow-up box
        fireEvent(getByTestId('schedule-followup-switch'), 'valueChange', false);
        await waitFor(() => {
            expect(getByTestId('schedule-followup-switch').props.value).toBe(false);
            expect(queryByText('ACTION TYPE')).toBeNull();
        });

        // Not Interested auto-disables Schedule Follow-up, and toggling ON must stick
        fireEvent.press(getByText('Not Interested'));
        await waitFor(() => expect(getByTestId('schedule-followup-switch').props.value).toBe(false));

        fireEvent(getByTestId('schedule-followup-switch'), 'valueChange', true);
        await waitFor(() => {
            expect(getByTestId('schedule-followup-switch').props.value).toBe(true);
            expect(getByText('ACTION TYPE')).toBeTruthy();
        });
    }, 15000);
});
