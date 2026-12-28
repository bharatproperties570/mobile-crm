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
    countActiveBookingFilters,
} from '../bookingFilterUtils';
import {
    DEFAULT_INVENTORY_FILTERS,
    buildInventoryFilterParams,
    countActiveInventoryFilters,
    sanitizeInventoryFilters,
} from '../inventoryFilterUtils';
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

    it('Every single filter field across all 8 modules serializes non-empty backend query params accurately', () => {
        // 1. Lead (all fields)
        const fullLead = sanitizeLeadFilters({
            intent: 'Buy',
            stage: ['Prospect'],
            status: ['Hot'],
            source: ['MagicBricks'],
            subSource: ['Featured'],
            campaign: ['Winter26'],
            category: ['Residential'],
            subCategory: ['Plot'],
            unitType: ['Corner'],
            sizeType: ['1 Kanal'],
            minSize: '100',
            maxSize: '500',
            budgetMin: '5000000',
            budgetMax: '20000000',
            locCity: ['Kurukshetra'],
            location: 'Sector 29',
            project: ['Emerald Greens'],
            direction: ['North'],
            roadWidth: ['18m'],
            facing: ['Park Facing'],
            teams: ['team-1'],
            assignedTo: ['user-1'],
            visibleTo: ['Public'],
            scoreBand: ['hot'],
            leadClassification: ['Serious Buyer'],
            funding: ['Home Loan'],
            timeline: ['within_1_month'],
            tags: ['VIP'],
            reachability: ['has_mobile'],
            consentOptOut: ['reachable'],
            crmLinkage: ['has_contact'],
            atRisk: 'true',
            nri: 'true',
            activityFilter: 'untouched',
            createdFrom: '2026-12-01',
            createdTo: '2026-12-26',
            showDormant: true,
        });
        expect(countActiveLeadFilters(fullLead)).toBe(34);
        const leadParams = buildLeadApiParams(fullLead);
        for (const k of [
            'intent', 'stage', 'status', 'source', 'subSource', 'campaign', 'category', 'subCategory',
            'unitType', 'sizeType', 'minSize', 'maxSize', 'budgetMin', 'budgetMax', 'locCity', 'location',
            'project', 'direction', 'roadWidth', 'facing', 'teams', 'assignedTo', 'visibleTo', 'scoreBand',
            'leadClassification', 'funding', 'timeline', 'tags', 'reachability', 'consentOptOut',
            'crmLinkage', 'atRisk', 'nri', 'activityFilter', 'createdFrom', 'createdTo', 'showDormant',
        ]) {
            expect(leadParams[k]).toBeTruthy();
        }

        // 2. Contact (all fields)
        const fullContact = sanitizeContactFilters({
            contactType: 'Investor',
            role: 'investors',
            status: ['Active'],
            source: ['Referral'],
            subSource: ['Client'],
            campaign: ['HNI'],
            professionCategory: ['Business'],
            professionSubCategory: ['Real Estate'],
            designation: ['Director'],
            company: 'Ansal',
            country: ['India'],
            state: ['Haryana'],
            city: ['Kurukshetra'],
            location: ['Sector 13'],
            tehsil: ['Thanesar'],
            postOffice: ['Main PO'],
            pincode: ['136118'],
            groups: ['grp-1'],
            teams: ['team-1'],
            assignedTo: ['user-1'],
            visibleTo: ['Team'],
            tags: ['HNI'],
            reachability: ['has_phone'],
            consentOptOut: ['whatsapp_optout'],
            crmLinkage: ['has_deals'],
            activityFilter: 'active_7',
            createdFrom: '2026-12-01',
            createdTo: '2026-12-26',
        });
        expect(countActiveContactFilters(fullContact)).toBe(27);
        const contactParams = buildContactApiParams(fullContact);
        expect(Object.keys(contactParams)).toEqual(
            expect.arrayContaining([
                'contactType', 'role', 'status', 'source', 'subSource', 'campaign',
                'professionCategory', 'professionSubCategory', 'designation', 'company',
                'country', 'state', 'city', 'location', 'tehsil', 'postOffice', 'pincode',
                'groups', 'teams', 'assignedTo', 'visibleTo', 'tags', 'reachability',
                'consentOptOut', 'crmLinkage', 'activityFilter', 'createdFrom', 'createdTo',
            ])
        );

        // 3. Deal (all fields)
        const fullDeal = sanitizeDealFilters({
            intent: 'Sell',
            stage: ['Quote'],
            scoreBand: ['Hot'],
            activityFilter: ['stale_7'],
            hasLeads: 'with_leads',
            negotiable: 'true',
            isPublished: 'published',
            verificationStatus: ['confirmed'],
            assignedTo: ['u1'],
            team: ['t1'],
            category: ['Residential'],
            subCategory: ['Plot'],
            unitType: ['Corner'],
            builtupType: ['Single Storey'],
            sizeType: ['10 Marla'],
            minSize: '200',
            maxSize: '400',
            sizeUnit: 'Sq.Yd.',
            project: ['Sector 29'],
            block: ['Block A'],
            location: 'Kurukshetra',
            direction: ['East'],
            roadWidth: ['12m'],
            facing: ['Park Facing'],
            minPrice: '50',
            maxPrice: '150',
            priceUnit: 'Lac',
            minRate: '40000',
            maxRate: '80000',
            dealType: ['Resale'],
            transactionType: ['Full White'],
            source: ['Direct'],
            tags: ['Hot'],
            mandateType: ['Exclusive'],
            heartbeatStatus: ['Active'],
            tenantType: ['Family'],
            createdFrom: '2026-12-01',
            createdTo: '2026-12-26',
        });
        expect(countActiveDealFilters(fullDeal)).toBe(32);
        const dealParams = buildDealApiParams(fullDeal);
        expect(Object.keys(dealParams).length).toBeGreaterThanOrEqual(37);

        // 4. Inventory (all fields)
        const fullInv = sanitizeInventoryFilters({
            status: ['Available'],
            intent: ['For Sale'],
            dealLink: 'with_deal',
            ownerStatus: ['has_owner'],
            category: ['Residential'],
            subCategory: ['Plot'],
            unitType: ['Corner'],
            builtupType: ['Vacant'],
            sizeType: ['1 Kanal'],
            minSize: '250',
            maxSize: '500',
            sizeUnit: 'Sq.Yd.',
            location: 'Sector 4',
            range: 'Within 2 km',
            project: ['Alpha City'],
            block: ['B'],
            direction: ['North'],
            roadWidth: ['18m'],
            facing: ['Park Facing'],
            minPrice: '1',
            maxPrice: '3',
            priceUnit: 'Cr',
            feedbackOutcome: ['Interested / Hot'],
            feedbackReason: ['Good Price'],
            activityFilter: ['contacted_7'],
            followUpFrom: '2026-12-26',
            followUpTo: '2026-12-31',
            createdFrom: '2026-12-01',
            createdTo: '2026-12-26',
            assignedTo: ['u1'],
            team: ['t1'],
            tags: ['Hot'],
            authorityStatus: ['verified'],
            mediaStatus: ['has_photos'],
            rentalStatus: ['Live'],
            hasMandate: 'yes',
        });
        expect(countActiveInventoryFilters(fullInv)).toBe(34);
        expect(Object.keys(buildInventoryFilterParams(fullInv)).length).toBeGreaterThanOrEqual(35);

        // 5. Project, Company, Booking, Communication full coverage
        const fullProj = sanitizeProjectFilters({
            status: ['Ready to Move'],
            hasBlocks: 'true',
            reraStatus: 'registered',
            isPublished: 'true',
            inventoryHealth: 'has_available',
            dealActivity: 'has_open_deals',
            category: ['Residential'],
            subCategory: ['Flat'],
            developer: ['Ansal'],
            city: ['Kurukshetra'],
            locality: ['Sector 29'],
            location: 'NH-44',
            readiness: ['has_photos'],
            teams: ['t1'],
            assignedTo: ['u1'],
        });
        expect(countActiveProjectFilters(fullProj)).toBe(15);
        expect(Object.keys(buildProjectApiParams(fullProj))).toHaveLength(15);

        const fullComp = sanitizeCompanyFilters({
            groups: ['g1'],
            industry: ['Real Estate'],
            companyType: ['Pvt Ltd'],
            source: ['Direct'],
            subSource: ['Walk-in'],
            employeesCount: ['20+'],
            state: ['Haryana'],
            city: ['Karnal'],
            location: ['Sector 12'],
            pincode: ['132001'],
            teams: ['t1'],
            assignedTo: ['u1'],
            relationshipType: ['Developer'],
            commissionAgreementStatus: ['Active'],
            isVerifiedBroker: 'true',
            isPreferredPartner: 'true',
            reachability: ['has_gst'],
            visibleTo: ['Public'],
            activityFilter: 'active_7',
            createdFrom: '2026-12-01',
            createdTo: '2026-12-26',
        });
        expect(countActiveCompanyFilters(fullComp)).toBe(20);
        expect(Object.keys(buildCompanyApiParams(fullComp))).toHaveLength(21);

        const fullBooking = {
            ...DEFAULT_BOOKING_FILTERS,
            type: 'Sale',
            status: ['Booked'],
            rentalStatus: ['Active'],
            health: ['At Risk'],
            paymentStatus: ['partial'],
            commissionStatus: ['pending'],
            closingStatus: ['open'],
            dealLink: 'deal_linked',
            project: ['Alpha'],
            salesAgent: ['u1'],
            channelPartner: ['cp1'],
            teams: ['t1'],
            dateField: 'registryDate',
            dateFrom: '2026-12-01',
            dateTo: '2026-12-31',
            minValue: '5000000',
            maxValue: '15000000',
        };
        expect(countActiveBookingFilters(fullBooking)).toBe(16);
        const bookingParams = buildBookingApiParams(fullBooking);
        expect(bookingParams.dateField).toBe('registryDate');
        expect(bookingParams.minValue).toBe('5000000');
        expect(bookingParams.maxValue).toBe('15000000');

        const fullComm = sanitizeCommunicationFilters({
            unreadOnly: true,
            hasAttachment: true,
            direction: ['Incoming'],
            platform: ['WhatsApp API'],
            outcome: ['Unread'],
            entityType: ['Lead'],
            assignedTo: ['u1'],
            teams: ['t1'],
            dateFrom: '2026-12-01',
            dateTo: '2026-12-26',
            aiStatus: 'active',
        });
        expect(countActiveCommunicationFilters(fullComm)).toBe(10);
        expect(Object.keys(buildCommunicationApiParams(fullComm))).toHaveLength(11);
        expect(countActiveInventoryFilters(DEFAULT_INVENTORY_FILTERS)).toBe(0);
    });
});
