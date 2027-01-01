/**
 * Helpers for conditional Referral Contact attribution and dynamic Sub-Source filtering
 * in the Mobile Add/Edit Lead flow and Lead Detail views.
 */

export interface ReferralContactFilterResolution {
    params: Record<string, string>;
    filterLabel: string;
    subSourceLabel: string;
}

const SUB_SOURCE_ROLE_RULES = [
    {
        pattern: /channel\s*partner|broker|realtor|real\s*estate\s*agent|^cp$/i,
        role: 'realEstateAgents',
        filterLabel: 'Real Estate Agents',
    },
    {
        pattern: /existing\s*client|customer|past\s*client|client|buyer/i,
        role: 'customers',
        filterLabel: 'Existing Clients',
    },
    {
        pattern: /property\s*owner|landlord|owner|seller/i,
        role: 'propertyOwners',
        filterLabel: 'Property Owners',
    },
    {
        pattern: /associate|partner/i,
        role: 'associates',
        filterLabel: 'Associates',
    },
    {
        pattern: /investor/i,
        role: 'investors',
        filterLabel: 'Investors',
    },
    {
        pattern: /prospect|existing\s*lead/i,
        role: 'prospects',
        filterLabel: 'Prospects',
    },
    {
        pattern: /sales\s*person|employee|staff|internal/i,
        role: 'salesPersons',
        filterLabel: 'Sales Persons',
    },
];

function extractLookupLabel(value: unknown): string {
    if (!value) return '';
    if (typeof value === 'object') {
        const obj = value as Record<string, unknown>;
        return String(obj.lookup_value || obj.name || obj.label || obj.value || '').trim();
    }
    return String(value).trim();
}

export function shouldShowReferralContactField(campaign: unknown, source: unknown): boolean {
    const srcLabel = extractLookupLabel(source);
    const campLabel = extractLookupLabel(campaign);
    if (!/refer/i.test(srcLabel)) return false;
    return !campLabel || /organic|refer/i.test(campLabel);
}

export function resolveReferralContactFilter(subSource: unknown): ReferralContactFilterResolution {
    const subSourceLabel = extractLookupLabel(subSource);
    if (!subSourceLabel) {
        return {
            params: {},
            filterLabel: 'All Contacts',
            subSourceLabel: '',
        };
    }

    for (const rule of SUB_SOURCE_ROLE_RULES) {
        if (rule.pattern.test(subSourceLabel)) {
            return {
                params: { role: rule.role },
                filterLabel: rule.filterLabel,
                subSourceLabel,
            };
        }
    }

    return {
        params: { professionSubCategory: subSourceLabel },
        filterLabel: subSourceLabel,
        subSourceLabel,
    };
}

export function buildReferralContactParams(
    subSource: unknown,
    options: { search?: string; limit?: number; page?: number } = {}
): Record<string, string | number> {
    const { params } = resolveReferralContactFilter(subSource);
    const cleanSearch = String(options.search || '').trim();
    return {
        ...params,
        limit: options.limit ?? 50,
        page: options.page ?? 1,
        ...(cleanSearch ? { search: cleanSearch } : {}),
    };
}

export function formatReferralContactName(contact: any): string {
    if (!contact || typeof contact !== 'object') return '';
    const title = extractLookupLabel(contact.title);
    const first = String(contact.name || contact.firstName || '').trim();
    const last = String(contact.surname || contact.lastName || '').trim();
    const combined = [title, first, last].filter(Boolean).join(' ').trim();
    if (combined) return combined;
    return String(contact.fullName || '').trim() || 'Unknown Contact';
}

export function getReferralContactPhone(contact: any): string {
    if (!contact || typeof contact !== 'object') return '';
    if (Array.isArray(contact.phones) && contact.phones.length > 0) {
        return String(contact.phones[0]?.number || '').trim();
    }
    return String(contact.mobile || '').trim();
}

export function getReferralContactSubtitle(contact: any): string {
    if (!contact || typeof contact !== 'object') return '';
    const subProf = extractLookupLabel(contact.professionSubCategory);
    const prof = extractLookupLabel(contact.professionCategory);
    const company = String(contact.company || '').trim();
    return [subProf || prof, company].filter(Boolean).join(' • ');
}
