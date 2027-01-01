import React from 'react';
import { render } from '@testing-library/react-native';
import { UnifiedMatchCenter } from '@/components/detail/UnifiedMatchCenter';
import { extractScopedFloorMedia } from '@/utils/floorScope';

jest.mock('expo-router', () => ({
    useRouter: () => ({
        push: jest.fn(),
        back: jest.fn(),
        replace: jest.fn(),
    }),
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
            textMuted: '#64748B',
            primary: '#2563EB',
        },
    }),
}));

jest.mock('@/services/leads.service', () => ({
    createCuratedPortfolio: jest.fn(),
    pinLeadMatch: jest.fn(),
    snoozeLeadMatch: jest.fn(),
}));

jest.mock('@/utils/share', () => ({
    shareContent: jest.fn(),
}));

describe('Phase 3 Mobile CRM — Scoped Floor Media & Match Titles', () => {
    it('extractScopedFloorMedia isolates matching builtup images/videos for floor-scoped deals', () => {
        const inventory = {
            builtupDetails: [
                { floor: 'Ground Floor', imageUrl: 'https://cdn.example.com/gf.jpg', videoUrl: 'https://cdn.example.com/gf.mp4' },
                { floor: 'First Floor', imageUrl: 'https://cdn.example.com/ff.jpg', videoUrl: 'https://cdn.example.com/ff.mp4' },
            ],
        };

        const firstFloor = extractScopedFloorMedia(
            { intent: 'Lease', floor: 'First Floor', rentalScope: 'FLOOR_WISE' },
            inventory
        );
        expect(firstFloor.images).toEqual(['https://cdn.example.com/ff.jpg']);
        expect(firstFloor.videos).toEqual(['https://cdn.example.com/ff.mp4']);
        expect(firstFloor.primaryImage).toBe('https://cdn.example.com/ff.jpg');
    });

    it('renders floor label alongside unit number in UnifiedMatchCenter cards for Lead Mode', () => {
        const { getByText } = render(
            <UnifiedMatchCenter
                mode="lead"
                entityId="lead-1"
                entity={{ firstName: 'Rohan', lastName: 'Sharma' }}
                matches={[
                    {
                        _id: 'deal-gf-1',
                        unitNo: '101',
                        floor: 'Ground Floor',
                        projectName: 'Sector 8 Kothi',
                        price: 42000,
                        score: 92,
                    },
                    {
                        _id: 'deal-ff-1',
                        unitNo: '101',
                        floor: 'First Floor',
                        projectName: 'Sector 8 Kothi',
                        price: 30000,
                        score: 88,
                    },
                ]}
            />
        );

        expect(getByText('101 • Ground Floor • Sector 8 Kothi')).toBeTruthy();
        expect(getByText('101 • First Floor • Sector 8 Kothi')).toBeTruthy();
    });
});
