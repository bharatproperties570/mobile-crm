import {
    BUILT_IN_ACTIVITY_PRESETS,
    EMPTY_ACTIVITY_FILTERS,
    buildActivityApiParams,
    countActiveActivityFilters,
    formatActivityFilterChipValue,
    getIstActivityPresetDateRange,
    normalizeActivityTypeKey,
    sanitizeActivityFilters,
} from '../activityFilterUtils';

describe('activityFilterUtils (Web CRM 1:1 parity)', () => {
    it('sanitizes array fields, excludes "All" activityType, and counts active filters accurately', () => {
        const cleaned = sanitizeActivityFilters({
            origin: ['Manual Follow-up', 'Mobile Sync'],
            activityType: ['All', 'Feedback', 'Site Visit'],
            status: ['Overdue', 'Pending'],
            priority: ['High'],
            googleSyncedOnly: 'true',
        });

        expect(cleaned.activityType).toEqual(['Feedback', 'Site Visit']);
        expect(cleaned.origin).toEqual(['Manual Follow-up', 'Mobile Sync']);
        expect(countActiveActivityFilters(cleaned)).toBe(5);
        expect(countActiveActivityFilters(EMPTY_ACTIVITY_FILTERS)).toBe(0);
    });

    it('builds Web CRM compatible GET /api/activities query params across all sections', () => {
        const params = buildActivityApiParams(
            {
                ...EMPTY_ACTIVITY_FILTERS,
                origin: ['Mobile Sync'],
                activityType: ['Call', 'Feedback'],
                status: ['Overdue'],
                priority: ['High'],
                entityType: ['Deal', 'Lead'],
                assignedTo: ['unassigned'],
                teams: ['team-1'],
                outcome: ['Interested'],
                purpose: ['Price Negotiation'],
                sentiment: 'positive',
                project: ['Sector 29 Green Homes'],
                datePreset: 'today',
                startDate: '2026-12-26',
                endDate: '2026-12-26',
                createdFrom: '2026-12-01',
                createdTo: '2026-12-26',
                googleSyncedOnly: 'true',
                rentalBatchOnly: 'true',
                starredOnly: 'true',
            },
            { sortBy: 'dueDate', sortOrder: 1, search: 'Sharma' }
        );

        expect(params).toEqual({
            origin: 'Mobile Sync',
            activityType: 'Call,Feedback',
            status: 'Overdue',
            priority: 'High',
            entityType: 'Deal,Lead',
            assignedTo: 'unassigned',
            teams: 'team-1',
            outcome: 'Interested',
            purpose: 'Price Negotiation',
            sentiment: 'positive',
            project: 'Sector 29 Green Homes',
            datePreset: 'today',
            startDate: '2026-12-26',
            endDate: '2026-12-26',
            createdFrom: '2026-12-01',
            createdTo: '2026-12-26',
            googleSyncedOnly: 'true',
            rentalBatchOnly: 'true',
            starredOnly: 'true',
            sortBy: 'dueDate',
            sortOrder: '1',
            search: 'Sharma',
        });
    });

    it('provides all 6 Web CRM built-in presets and IST date preset ranges', () => {
        expect(BUILT_IN_ACTIVITY_PRESETS.map((p) => p.label)).toEqual([
            'Overdue Tasks',
            'Inventory Feedback',
            'High Priority',
            'Unassigned Tasks',
            'Mobile Call Sync',
            'Site Visits & Deals',
        ]);

        const next7 = getIstActivityPresetDateRange('next_7');
        expect(next7.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(next7.to).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('formats assigned user, team, sentiment, and flag chip labels cleanly', () => {
        expect(
            formatActivityFilterChipValue('assignedTo', ['65a1b2c3d4e5f60011223344', 'unassigned'], {
                users: [{ _id: '65a1b2c3d4e5f60011223344', fullName: 'Suraj Kushwaha' }],
            })
        ).toBe('Suraj Kushwaha, Unassigned');
        expect(formatActivityFilterChipValue('sentiment', 'positive')).toBe('Positive Outcome');
        expect(formatActivityFilterChipValue('googleSyncedOnly', 'true')).toBe('Yes');
    });

    it('maps quick status "Today" to datePreset="today" and normalizes legacy activity types', () => {
        const todayParams = buildActivityApiParams(EMPTY_ACTIVITY_FILTERS, { statusFilter: 'Today' });
        expect(todayParams).toEqual({ datePreset: 'today' });

        expect(normalizeActivityTypeKey('Followup')).toBe('follow up');
        expect(normalizeActivityTypeKey('follow_up')).toBe('follow up');
        expect(normalizeActivityTypeKey('site_visit')).toBe('site visit');
        expect(normalizeActivityTypeKey('Callback')).toBe('call back');
    });
});
