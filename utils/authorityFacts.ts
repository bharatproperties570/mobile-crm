export const AUTHORITY_FIELD_META: Readonly<Record<string, { label: string; group: 'identity' | 'compliance' }>> = {
    estateOffice: { label: 'Estate Office', group: 'identity' },
    urbanEstate: { label: 'Urban Estate', group: 'identity' },
    sectorNumber: { label: 'Sector Number', group: 'identity' },
    phaseCode: { label: 'Phase', group: 'identity' },
    blockCode: { label: 'Block', group: 'identity' },
    schemeName: { label: 'Scheme Name', group: 'identity' },
    propertyId: { label: 'Plot / Property ID', group: 'identity' },
    propertyCategory: { label: 'Property Category', group: 'identity' },
    propertyType: { label: 'Property Type / Size', group: 'identity' },
    propertySize: { label: 'Property Size', group: 'identity' },
    propertyAreaValue: { label: 'Verified Area Value', group: 'identity' },
    propertyAreaUnit: { label: 'Verified Area Unit', group: 'identity' },
    authorityStatus: { label: 'Authority Status', group: 'compliance' },
    allotmentStatus: { label: 'Allotment Status', group: 'compliance' },
    fileNumber: { label: 'File / Memo No.', group: 'compliance' },
    formNumber: { label: 'Form No.', group: 'compliance' },
    allotmentDate: { label: 'Allotment Date', group: 'compliance' },
    allotmentMode: { label: 'Allotment Mode', group: 'compliance' },
    transferDate: { label: 'Last Transfer Date', group: 'compliance' },
    possessionStatus: { label: 'Possession Status', group: 'compliance' },
    possessionDate: { label: 'Possession Date', group: 'compliance' },
    mortgageStatus: { label: 'Mortgage / Loan Status', group: 'compliance' },
    litigationStatus: { label: 'Litigation Status', group: 'compliance' },
    duesStatus: { label: 'Pending Dues Status', group: 'compliance' },
    leaseRentStatus: { label: 'Lease / Rent Status', group: 'compliance' },
    buildingPlanApproved: { label: 'Building Plan Approved', group: 'compliance' },
    occupancyCertificate: { label: 'OC / Completion Cert.', group: 'compliance' },
};

const DATE_FIELDS = new Set(['allotmentDate', 'transferDate', 'possessionDate', 'lastVerifiedAt']);
const BOOLEAN_FIELDS = new Set(['buildingPlanApproved', 'occupancyCertificate']);
const SYNTHETIC_PROVENANCES = new Set(['SYNTHETIC_FIXTURE', 'DEMONSTRATION']);
const SENTINEL_TOKENS = new Set([
    'NOT_AVAILABLE',
    'NOT_APPLICABLE',
    'UNKNOWN',
    'RESTRICTED',
    'ERROR',
    'SENTINEL',
    'N/A',
    'NA',
    'NULL',
    'UNDEFINED',
]);

const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;

export function cleanAuthorityFieldKey(fieldName: string): string {
    return String(fieldName || '').replace(/^authorityVerification\./, '');
}

export function getAuthorityFieldLabel(fieldName: string): string {
    const clean = cleanAuthorityFieldKey(fieldName);
    return AUTHORITY_FIELD_META[clean]?.label || clean;
}

export function isSyntheticSnapshot(snapshot: any): boolean {
    if (!snapshot || typeof snapshot !== 'object') return false;
    if (snapshot.isSynthetic === true) return true;
    const prov = String(snapshot.provenance || '').trim().toUpperCase();
    return SYNTHETIC_PROVENANCES.has(prov);
}

export function unwrapAuthorityValue(raw: any): any {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === 'object' && !(raw instanceof Date)) {
        if (raw.sentinel || raw._sentinel) return null;
        if ('value' in raw) return unwrapAuthorityValue(raw.value);
        return null;
    }
    if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (!trimmed || SENTINEL_TOKENS.has(trimmed.toUpperCase())) return null;
        return trimmed;
    }
    return raw;
}

export function formatAuthorityFactValue(fieldName: string, rawVal: any): string {
    const val = unwrapAuthorityValue(rawVal);
    if (val === null || val === undefined || val === '') return '—';
    const key = cleanAuthorityFieldKey(fieldName);

    if (BOOLEAN_FIELDS.has(key)) {
        const lower = String(val).trim().toLowerCase();
        if (val === true || lower === 'yes' || lower === 'true') return 'Yes';
        if (val === false || lower === 'no' || lower === 'false') return 'No';
    }

    if (DATE_FIELDS.has(key)) {
        let parsed: Date | null = null;
        if (val instanceof Date) {
            parsed = val;
        } else if (typeof val === 'string') {
            const dmy = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(val.trim());
            if (dmy) {
                parsed = new Date(`${dmy[3]}-${dmy[2]}-${dmy[1]}T00:00:00Z`);
            } else {
                const candidate = new Date(val);
                if (!Number.isNaN(candidate.getTime())) parsed = candidate;
            }
        }
        if (parsed && !Number.isNaN(parsed.getTime())) {
            return parsed.toLocaleDateString('en-IN', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                timeZone: 'UTC',
            });
        }
    }

    return String(val);
}

export function formatSyncTimestamp(dateInput: any): string {
    if (!dateInput) return 'Never';
    const dt = new Date(dateInput);
    if (Number.isNaN(dt.getTime())) return 'Never';
    return dt.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
    });
}

function resolveLookupText(
    val: any,
    lookupType: string,
    getLookupValue?: (t: string, v: any) => string
): string {
    if (!val) return '';
    if (typeof val === 'object' && val !== null) {
        const txt = val.lookup_value || val.name || val.fullName || val.label || val.value || '';
        if (txt && typeof txt !== 'object') {
            const s = String(txt).trim();
            if (s && s !== '—' && s !== '-' && !OBJECT_ID_RE.test(s)) return s;
        }
    }
    if (typeof getLookupValue === 'function') {
        const looked = getLookupValue(lookupType, val);
        if (looked && looked !== '—' && looked !== '-' && !OBJECT_ID_RE.test(String(looked).trim())) {
            return String(looked).trim();
        }
    }
    const s = String(val).trim();
    if (!s || s === '—' || s === '-' || OBJECT_ID_RE.test(s)) return '';
    return s;
}

export function extractSectorFromProject(projectName?: string): string {
    if (!projectName || typeof projectName !== 'string') return '';
    const match = /\bsector[\s.-]*([a-z0-9-]+)\b/i.exec(projectName);
    return match ? match[1] : '';
}

export function resolveInventoryCityText(
    inventory: any,
    getLookupValue?: (t: string, v: any) => string
): string {
    if (!inventory) return '';
    const candidates = [inventory.city, inventory.address?.city, inventory.location];
    for (const val of candidates) {
        const resolved = resolveLookupText(val, 'City', getLookupValue);
        if (resolved) return resolved;
    }
    return '';
}

export function resolveCrmCoreValues(
    inventory: any,
    getLookupValue?: (t: string, v: any) => string
) {
    if (!inventory) {
        return { unitNo: '', sector: '', city: '', category: '', subCategory: '', sizeLabel: '' };
    }

    const unitNo = String(inventory.unitNo || inventory.unitNumber || '').trim();
    const sector = String(inventory.sector || extractSectorFromProject(inventory.projectName) || '').trim();
    const city = resolveInventoryCityText(inventory, getLookupValue);
    const category = resolveLookupText(inventory.category, 'Category', getLookupValue);
    const subCategory = resolveLookupText(inventory.subCategory, 'SubCategory', getLookupValue);

    let sizeLabel = resolveLookupText(inventory.sizeLabel || inventory.sizeConfig, 'Size', getLookupValue);
    if (!sizeLabel && inventory.size) {
        if (typeof inventory.size === 'object' && inventory.size.value) {
            sizeLabel = `${inventory.size.value}${inventory.size.unit ? ` ${inventory.size.unit}` : ''}`.trim();
        } else if (typeof inventory.size !== 'object') {
            sizeLabel = `${inventory.size}${inventory.sizeUnit ? ` ${inventory.sizeUnit}` : ''}`.trim();
        }
    }

    return { unitNo, sector, city, category, subCategory, sizeLabel };
}

function normalizeToken(kind: string, raw: any): string {
    const str = String(raw || '').trim().toLowerCase();
    if (!str) return '';
    if (kind === 'sector') {
        const cleaned = str.replace(/\b(sector|sec|phase|block)\b/gi, '').replace(/[^a-z0-9]/g, '');
        return cleaned.replace(/^0+([0-9]+)$/, '$1');
    }
    if (kind === 'plot') {
        return str.replace(/\b(plot|no|number|house|booth|sco|scf|#)\b/gi, '').replace(/[^a-z0-9]/g, '');
    }
    return str.replace(/\s+/g, ' ');
}

function extractCanonicalSizeMeasure(raw: any): string | null {
    const match = /(\d+(?:\.\d+)?)\s*(marla|kanal|acre|sq\.?\s*(?:yd|yard|mtr|meter|ft|feet)|gaj|biswa)s?\b/i.exec(
        String(raw || '')
    );
    if (!match) return null;
    let unitNorm = match[2].toLowerCase().replace(/\./g, '').replace(/\s+/g, '');
    if (unitNorm === 'sqyard' || unitNorm === 'sqyd') unitNorm = 'sqyd';
    if (unitNorm === 'sqmeter' || unitNorm === 'sqmtr') unitNorm = 'sqm';
    if (unitNorm === 'sqfeet' || unitNorm === 'sqft') unitNorm = 'sqft';
    return `${parseFloat(match[1])}_${unitNorm}`;
}

export interface CoreMatchResult {
    key?: string;
    label?: string;
    crmValue: string | null;
    authorityValue: string;
    status: 'MATCHED' | 'DIFFERS' | 'NOT_IN_CRM';
}

function evaluateCoreMatch(kind: string, crmCandidates: any, authRaw: any): CoreMatchResult | null {
    const authStr = unwrapAuthorityValue(authRaw);
    if (!authStr) return null;
    const authDisplay = String(authStr);
    const candidates = (Array.isArray(crmCandidates) ? crmCandidates : [crmCandidates])
        .map((v) => String(v || '').trim())
        .filter(Boolean);

    if (candidates.length === 0) {
        return { crmValue: null, authorityValue: authDisplay, status: 'NOT_IN_CRM' };
    }

    const normAuth = normalizeToken(kind, authDisplay);
    const authSizeMeasure = kind === 'size' ? extractCanonicalSizeMeasure(authDisplay) : null;
    for (const cand of candidates) {
        const normCrm = normalizeToken(kind, cand);
        if (!normCrm || !normAuth) continue;
        if (normCrm === normAuth) {
            return { crmValue: cand, authorityValue: authDisplay, status: 'MATCHED' };
        }
        if (kind === 'size') {
            const crmSizeMeasure = extractCanonicalSizeMeasure(cand);
            if (crmSizeMeasure && authSizeMeasure && crmSizeMeasure === authSizeMeasure) {
                return { crmValue: cand, authorityValue: authDisplay, status: 'MATCHED' };
            }
            if (normCrm.includes(normAuth) || normAuth.includes(normCrm)) {
                return { crmValue: cand, authorityValue: authDisplay, status: 'MATCHED' };
            }
        }
    }

    return { crmValue: candidates[0], authorityValue: authDisplay, status: 'DIFFERS' };
}

export function compareCoreCrmWithAuthority(
    inventory: any,
    facts: Record<string, any> = {},
    getLookupValue?: (t: string, v: any) => string
): CoreMatchResult[] {
    const crm = resolveCrmCoreValues(inventory, getLookupValue);
    const rows: CoreMatchResult[] = [];

    const unitMatch = evaluateCoreMatch('plot', crm.unitNo, facts.propertyId);
    if (unitMatch) rows.push({ key: 'propertyId', label: 'Plot / Unit No.', ...unitMatch });

    const sectorMatch = evaluateCoreMatch('sector', crm.sector, facts.sectorNumber);
    if (sectorMatch) rows.push({ key: 'sectorNumber', label: 'Sector', ...sectorMatch });

    const cityMatch = evaluateCoreMatch('text', crm.city, facts.urbanEstate || facts.estateOffice);
    if (cityMatch) rows.push({ key: 'urbanEstate', label: 'Urban Estate / City', ...cityMatch });

    const catMatch = evaluateCoreMatch('text', crm.category, facts.propertyCategory);
    if (catMatch) rows.push({ key: 'propertyCategory', label: 'Category', ...catMatch });

    const areaFallback =
        unwrapAuthorityValue(facts.propertyAreaValue) && unwrapAuthorityValue(facts.propertyAreaUnit)
            ? `${unwrapAuthorityValue(facts.propertyAreaValue)} ${unwrapAuthorityValue(facts.propertyAreaUnit)}`
            : null;
    const typeOrSizeAuth =
        unwrapAuthorityValue(facts.propertyType) ||
        unwrapAuthorityValue(facts.propertySize) ||
        areaFallback;
    const typeMatch = evaluateCoreMatch('size', [crm.sizeLabel, crm.subCategory], typeOrSizeAuth);
    if (typeMatch) rows.push({ key: 'propertyType', label: 'Type / Size', ...typeMatch });

    return rows;
}

export function getCoreComparisonForField(
    fieldPath: string,
    inventory: any,
    proposedVal: any,
    getLookupValue?: (t: string, v: any) => string
): CoreMatchResult | null {
    const clean = cleanAuthorityFieldKey(fieldPath);
    const crm = resolveCrmCoreValues(inventory, getLookupValue);

    if (clean === 'propertyId') return evaluateCoreMatch('plot', crm.unitNo, proposedVal);
    if (clean === 'sectorNumber') return evaluateCoreMatch('sector', crm.sector, proposedVal);
    if (clean === 'urbanEstate' || clean === 'estateOffice') return evaluateCoreMatch('text', crm.city, proposedVal);
    if (clean === 'propertyCategory') return evaluateCoreMatch('text', crm.category, proposedVal);
    if (clean === 'propertyType' || clean === 'propertySize') {
        return evaluateCoreMatch('size', [crm.sizeLabel, crm.subCategory], proposedVal);
    }
    return null;
}

export function extractSnapshots(histData: any): any[] {
    if (Array.isArray(histData)) return histData;
    if (!histData || typeof histData !== 'object') return [];
    const list: any[] = [];
    for (const [authCode, entry] of Object.entries(histData as Record<string, any>)) {
        if (Array.isArray(entry?.snapshots)) {
            for (const s of entry.snapshots) {
                list.push({ ...s, authorityCode: s.authorityCode || authCode });
            }
        } else if (Array.isArray(entry)) {
            for (const s of entry) {
                list.push({ ...s, authorityCode: s.authorityCode || authCode });
            }
        }
    }
    return list.sort(
        (a, b) => new Date(b.observedAt || b.createdAt || 0).getTime() - new Date(a.observedAt || a.createdAt || 0).getTime()
    );
}

export function extractLatestLiveVerification(authorityHistory: any, inventory: any = null) {
    const liveCandidates: any[] = [];

    if (authorityHistory && typeof authorityHistory === 'object') {
        for (const [authCode, entry] of Object.entries(authorityHistory as Record<string, any>)) {
            const snaps = Array.isArray(entry?.snapshots) ? entry.snapshots : Array.isArray(entry) ? entry : [];
            for (const snap of snaps) {
                if (!snap || isSyntheticSnapshot(snap)) continue;
                const parsedData = snap.parsedData && typeof snap.parsedData === 'object' ? snap.parsedData : {};
                if (Object.keys(parsedData).length === 0) continue;
                liveCandidates.push({
                    authorityCode: snap.authorityCode || authCode || 'HSVP',
                    facts: parsedData,
                    lastSyncedAt: snap.observedAt || snap.createdAt || null,
                    sourceReferenceUrl: snap.sourceReferenceUrl || null,
                    snapshotContentHash: snap.contentHash || null,
                    matchStatus: snap.matchStatus || 'MATCHED',
                    dataQualityStatus: snap.dataQualityStatus || 'COMPLETE',
                    isProvisional: Boolean(snap.isProvisional),
                    disclaimer: snap.disclaimer || null,
                    isAppliedToInventory: Boolean(
                        inventory?.authorityVerification?.lastVerifiedAt &&
                            inventory?.authorityVerification?.snapshotContentHash === snap.contentHash
                    ),
                });
            }
        }
    }

    if (liveCandidates.length > 0) {
        liveCandidates.sort((a, b) => new Date(b.lastSyncedAt || 0).getTime() - new Date(a.lastSyncedAt || 0).getTime());
        return liveCandidates[0];
    }

    const stored = inventory?.authorityVerification;
    if (stored && typeof stored === 'object' && stored.lastVerifiedAt && !stored.isSynthetic) {
        const hasFacts = Object.keys(AUTHORITY_FIELD_META).some((k) => unwrapAuthorityValue(stored[k]) !== null);
        if (hasFacts) {
            return {
                authorityCode: stored.authorityCode || 'HSVP',
                facts: stored,
                lastSyncedAt: stored.lastVerifiedAt,
                sourceReferenceUrl: stored.sourceReferenceUrl || null,
                snapshotContentHash: stored.snapshotContentHash || null,
                matchStatus: stored.matchStatus || 'MATCHED',
                dataQualityStatus: stored.dataQualityStatus || 'COMPLETE',
                isProvisional: Boolean(stored.isProvisional),
                disclaimer: stored.disclaimer || null,
                isAppliedToInventory: true,
            };
        }
    }

    return null;
}
