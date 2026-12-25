import {
    EMPTY_LEAD_FILTERS,
    buildLeadApiParams,
    countActiveLeadFilters,
    sanitizeLeadFilters,
} from '../leadFilterUtils';
import {
    EMPTY_CONTACT_FILTERS,
    buildContactApiParams,
    countActiveContactFilters,
    sanitizeContactFilters,
} from '../contactFilterUtils';
import {
    EMPTY_DEAL_FILTERS,
    buildDealApiParams,
    countActiveDealFilters,
    sanitizeDealFilters,
} from '../dealFilterUtils';
import {
    EMPTY_COMMUNICATION_FILTERS,
    buildCommunicationApiParams,
    countActiveCommunicationFilters,
    sanitizeCommunicationFilters,
} from '../communicationFilterUtils';
import {
    EMPTY_COMPANY_FILTERS,
    buildCompanyApiParams,
    countActiveCompanyFilters,
    sanitizeCompanyFilters,
} from '../companyFilterUtils';
import {
    EMPTY_PROJECT_FILTERS,
    buildProjectApiParams,
    countActiveProjectFilters,
    sanitizeProjectFilters,
} from '../projectFilterUtils';
import {
    DEFAULT_BOOKING_FILTERS,
    buildBookingApiParams,
} from '../bookingFilterUtils';
import {
    buildGenericFilterChips,
    filterCascadingLookups,
    toLookupOptions,
    toUserOptions,
} from '../filterOptionHelpers';

describe('Enterprise Web-CRM Parity Filter Utils (All 8 Modules)', () => {
    it('Lead filters sanitize, count, and serialize API params accurately', () => {
        const cleaned = sanitizeLeadFilters({
            intent: 'Buy',
            stage: ['Prospect', ''],
            budgetMin: '5000000',
            minSize: '200 sq',
            datePreset: 'last_7',
            showDormant: true,
        });
        expect(cleaned.minSize).toBe('200');
        expect(countActiveLeadFilters(cleaned)).toBe(6);

        const params = buildLeadApiParams(cleaned);
        expect(params.intent).toBe('Buy');
        expect(params.stage).toBe('Prospect');
        expect(params.budgetMin).toBe('5000000');
        expect(params.minSize).toBe('200');
        expect(params.showDormant).toBe('true');
        expect(params.createdFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(params.createdTo).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(countActiveLeadFilters(EMPTY_LEAD_FILTERS)).toBe(0);
    });

    it('Contact filters serialize role, cascading address, groups, and date presets', () => {
        const cleaned = sanitizeContactFilters({
            contactType: 'Buyer',
            role: 'propertyOwners',
            city: ['Kurukshetra'],
            crmLinkage: ['has_inventory', 'has_deals'],
            datePreset: 'today',
        });
        expect(countActiveContactFilters(cleaned)).toBe(5);
        const params = buildContactApiParams(cleaned);
        expect(params).toMatchObject({
            contactType: 'Buyer',
            role: 'propertyOwners',
            city: 'Kurukshetra',
            crmLinkage: 'has_inventory,has_deals',
            datePreset: 'today',
        });
        expect(params.createdFrom).toBe(params.createdTo);
        expect(countActiveContactFilters(EMPTY_CONTACT_FILTERS)).toBe(0);
    });

    it('Deal filters exclude default units from active count and attach units only when min/max range is set', () => {
        expect(countActiveDealFilters(EMPTY_DEAL_FILTERS)).toBe(0);
        expect(buildDealApiParams(EMPTY_DEAL_FILTERS)).toEqual({});

        const withRange = sanitizeDealFilters({
            intent: 'Sell',
            stage: ['Negotiation', 'Quote'],
            minPrice: '50',
            priceUnit: 'Lac',
            isPublished: 'published',
            datePreset: '30d',
        });
        expect(countActiveDealFilters(withRange)).toBe(5);
        const params = buildDealApiParams(withRange);
        expect(params.intent).toBe('Sell');
        expect(params.stage).toBe('Negotiation,Quote');
        expect(params.minPrice).toBe('50');
        expect(params.priceUnit).toBe('Lac');
        expect(params.isPublished).toBe('published');
        expect(params.createdFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('Communication filters emit only live backend-supported params and omit unbacked fields', () => {
        const cleaned = sanitizeCommunicationFilters({
            unreadOnly: true,
            hasAttachment: true,
            platform: ['WhatsApp API', 'Email'],
            direction: ['Incoming'],
            aiStatus: 'active',
            timeFrame: 'last_7',
        });
        expect(countActiveCommunicationFilters(cleaned)).toBe(6);
        const params = buildCommunicationApiParams(cleaned);
        expect(params.unreadOnly).toBe('true');
        expect(params.hasAttachment).toBe('true');
        expect(params.platform).toBe('WhatsApp API,Email');
        expect(params.direction).toBe('Incoming');
        expect(params.status).toBe('active');
        expect(params.dateFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(params.dateTo).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(countActiveCommunicationFilters(EMPTY_COMMUNICATION_FILTERS)).toBe(0);
    });

    it('Company filters handle broker flags, agreements, groups, and dates', () => {
        const cleaned = sanitizeCompanyFilters({
            relationshipType: ['Channel Partner'],
            isVerifiedBroker: 'true',
            commissionAgreementStatus: ['Active'],
            city: ['Kurukshetra'],
            datePreset: 'last_30',
        });
        expect(countActiveCompanyFilters(cleaned)).toBe(5);
        const params = buildCompanyApiParams(cleaned);
        expect(params).toMatchObject({
            relationshipType: 'Channel Partner',
            isVerifiedBroker: 'true',
            commissionAgreementStatus: 'Active',
            city: 'Kurukshetra',
            datePreset: 'last_30',
        });
        expect(countActiveCompanyFilters(EMPTY_COMPANY_FILTERS)).toBe(0);
    });

    it('Project filters serialize status, RERA, publication, health, deals, and readiness', () => {
        const cleaned = sanitizeProjectFilters({
            status: ['Ready to Move'],
            isPublished: 'true',
            reraStatus: 'registered',
            inventoryHealth: 'has_available',
            dealActivity: 'has_open_deals',
            readiness: ['has_master_plan', 'has_photos'],
        });
        expect(countActiveProjectFilters(cleaned)).toBe(6);
        const params = buildProjectApiParams(cleaned);
        expect(params).toEqual({
            status: 'Ready to Move',
            isPublished: 'true',
            reraStatus: 'registered',
            inventoryHealth: 'has_available',
            dealActivity: 'has_open_deals',
            readiness: 'has_master_plan,has_photos',
        });
        expect(countActiveProjectFilters(EMPTY_PROJECT_FILTERS)).toBe(0);
    });

    it('Booking filters populate dateFrom and dateTo for last_month, next_7, and next_30 presets', () => {
        for (const preset of ['last_month', 'next_7', 'next_30']) {
            const params = buildBookingApiParams({
                ...DEFAULT_BOOKING_FILTERS,
                datePreset: preset,
            });
            expect(params.datePreset).toBe(preset);
            expect(params.dateFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
            expect(params.dateTo).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        }
    });

    it('Filter option helpers filter cascading lookups, skip raw ObjectIds, and build removable chips', () => {
        const opts = toLookupOptions([
            { _id: '65a1b2c3d4e5f60011223344', lookup_value: 'Residential' },
            '65a1b2c3d4e5f60011223355',
            { _id: '2', lookup_value: 'Residential' },
        ]);
        expect(opts).toEqual([{ value: 'Residential', label: 'Residential' }]);

        const children = filterCascadingLookups(
            [
                { lookup_value: 'Plot', parent_lookup_value: 'Residential' },
                { lookup_value: 'SCO', parent_lookup_value: 'Commercial' },
            ],
            ['Commercial']
        );
        expect(children).toHaveLength(1);
        expect(children[0].lookup_value).toBe('SCO');

        expect(toUserOptions([{ _id: 'u1', fullName: 'Suraj', email: 's@test.com' }])).toHaveLength(1);

        const removed: string[] = [];
        const chips = buildGenericFilterChips(
            { ...EMPTY_DEAL_FILTERS, intent: 'Sell', stage: ['Open', 'Quote', 'Negotiation'] },
            EMPTY_DEAL_FILTERS,
            { intent: 'Intent', stage: 'Stage' },
            (k) => removed.push(String(k))
        );
        expect(chips.map((c) => c.label)).toEqual(['Intent: Sell', 'Stage: Open, Quote +1']);
        chips[0].onRemove();
        expect(removed).toEqual(['intent']);
    });
});
