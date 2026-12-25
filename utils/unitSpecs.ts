/**
 * Universal Property Specification, Dimensions & Scale, Built-up, and Location Intelligence resolvers.
 * Mirrors Web CRM `sizeDimensionUtils.js`, `InventorySpecsPanel.jsx`, `BuiltupDetailsCard.jsx`,
 * and `LocationDetailsCard.jsx` across both Inventory and Deal detail screens.
 */

export type LookupResolver = (type: string, val: any) => string;

const isPresent = (val: any): boolean =>
    val !== null &&
    val !== undefined &&
    val !== '' &&
    val !== 0 &&
    val !== '0' &&
    val !== '-' &&
    val !== '—' &&
    val !== 'null' &&
    val !== 'undefined';

const isObjectIdHex = (val: unknown): boolean =>
    typeof val === 'string' && /^[a-f0-9]{24}$/i.test(val.trim());

export function resolveFieldText(
    val: any,
    lookupType: string,
    getLookupValue?: LookupResolver
): string {
    if (val === null || val === undefined || val === '' || val === 'null' || val === 'undefined') {
        return '—';
    }
    if (Array.isArray(val)) {
        const parts = val
            .map((item) => resolveFieldText(item, lookupType, getLookupValue))
            .filter((s) => s && s !== '—');
        return parts.length > 0 ? parts.join(', ') : '—';
    }
    if (typeof val === 'object') {
        const candidate = val.lookup_value ?? val.fullName ?? val.name ?? val.label ?? val.value;
        if (candidate !== undefined && candidate !== null && typeof candidate !== 'object') {
            const s = String(candidate).trim();
            return s && !isObjectIdHex(s) ? s : '—';
        }
        if (val._id && getLookupValue) {
            const resolved = getLookupValue(lookupType, String(val._id)) || getLookupValue('Any', String(val._id));
            if (resolved && !isObjectIdHex(resolved) && resolved !== '—') return resolved;
        }
        return '—';
    }
    const str = String(val).trim();
    if (!str || str === '[object Object]') return '—';
    if (isObjectIdHex(str) && getLookupValue) {
        const byType = getLookupValue(lookupType, str);
        if (byType && byType !== str && !isObjectIdHex(byType) && byType !== '—') return byType;
        const byAny = getLookupValue('Any', str);
        if (byAny && byAny !== str && !isObjectIdHex(byAny) && byAny !== '—') return byAny;
        return '—';
    }
    return str;
}

export function getMetricAbbreviation(metric?: string | null): string {
    if (!metric) return '';
    const m = String(metric).trim().toLowerCase();
    if (m === 'meter' || m === 'meters' || m === 'mtr' || m === 'mtr.') return 'Mtr.';
    if (m === 'feet' || m === 'ft' || m === 'ft.' || m === 'foot') return 'Ft.';
    if (m === 'yard' || m === 'yards' || m === 'yd' || m === 'yd.') return 'Yd.';
    return String(metric).trim();
}

export function formatDimension(val: any, metric: string = 'Feet'): string {
    if (!isPresent(val)) return '—';
    const str = String(val).trim();
    if (/[a-zA-Z]/.test(str)) return str;
    const num = parseFloat(str);
    if (Number.isNaN(num)) return str;
    const abbr = getMetricAbbreviation(metric) || 'Ft.';
    return `${num} ${abbr}`;
}

export function extractAreaFromLabel(label?: string | null): { area: number; unit: string; rawUnit: string } | null {
    if (!label || typeof label !== 'string') return null;
    const match = label.match(/\(\s*([0-9,]+(?:\.[0-9]+)?)\s*([^)]*)\)/);
    if (!match) return null;
    const num = parseFloat(match[1].replace(/,/g, ''));
    if (Number.isNaN(num) || num <= 0) return null;
    const unitStr = (match[2] || '').trim().toLowerCase();
    let unit = 'Sq Yd';
    if (unitStr.includes('meter') || unitStr.includes('sqm') || unitStr.includes('sq.m') || unitStr.includes('mtr')) {
        unit = 'Sq Meter';
    } else if (unitStr.includes('feet') || unitStr.includes('sqft') || unitStr.includes('sq.ft') || unitStr.includes('ft')) {
        unit = 'Sq Feet';
    } else if (unitStr.includes('marla')) {
        unit = 'Marla';
    } else if (unitStr.includes('kanal')) {
        unit = 'Kanal';
    } else if (unitStr.includes('acre')) {
        unit = 'Acre';
    }
    return { area: num, unit, rawUnit: (match[2] || '').trim() || 'Sq Yd' };
}

function collectSizeCandidates(item: any, linkedInventory: any): string[] {
    const candidates: string[] = [];
    const pushVal = (v: any) => {
        if (!v) return;
        if (typeof v === 'string' || typeof v === 'number') {
            const s = String(v).trim();
            if (s) candidates.push(s);
        } else if (typeof v === 'object') {
            ['_id', 'id', 'lookup_value', 'name', 'label'].forEach((k) => {
                if (v[k]) candidates.push(String(v[k]).trim());
            });
        }
    };

    [item, linkedInventory].forEach((entity) => {
        if (!entity) return;
        if (entity.sizeId) candidates.push(String(entity.sizeId));
        pushVal(entity.sizeConfig);
        pushVal(entity.sizeLabel);
        pushVal(entity.unitSpecification?.sizeLabel);
        pushVal(entity.unitSpecification?.sizeConfig);
        pushVal(entity.size);
    });

    return Array.from(new Set(candidates.filter(Boolean)));
}

export function findMatchedSize(item: any, linkedInventory: any = null, sizesList: any[] = []): any | null {
    if (!Array.isArray(sizesList) || sizesList.length === 0) return null;
    const uniqueCandidates = collectSizeCandidates(item, linkedInventory);
    if (uniqueCandidates.length === 0) return null;

    for (const cand of uniqueCandidates) {
        const found = sizesList.find((s) => String(s?.id || s?._id || '') === cand);
        if (found) return found;
    }

    for (const cand of uniqueCandidates) {
        const lower = cand.toLowerCase();
        const found = sizesList.find((s) => String(s?.name || s?.lookup_value || '').trim().toLowerCase() === lower);
        if (found) return found;
    }

    for (const cand of uniqueCandidates) {
        const norm = cand.toLowerCase().replace(/\s+/g, ' ');
        const found = sizesList.find(
            (s) => String(s?.name || s?.lookup_value || '').toLowerCase().replace(/\s+/g, ' ') === norm
        );
        if (found) return found;
    }

    for (const cand of uniqueCandidates) {
        if (cand.length < 4) continue;
        const lower = cand.toLowerCase();
        const found = sizesList.find((s) => {
            const sName = String(s?.name || s?.lookup_value || '').toLowerCase();
            return sName && (sName.startsWith(lower) || lower.startsWith(sName));
        });
        if (found) return found;
    }

    return null;
}

export interface ResolvedDimensionsAndSize {
    sizeLabel: string;
    fullSizeText: string;
    width: string | number | null;
    length: string | number | null;
    widthMetric: string;
    lengthMetric: string;
    formattedWidth: string;
    formattedLength: string;
    totalArea: number | null;
    resultMetric: string;
}

export function resolveUnitDimensionsAndSize(
    item: any,
    options: {
        linkedInventory?: any;
        sizes?: any[];
        getLookupValue?: LookupResolver;
    } = {}
): ResolvedDimensionsAndSize {
    const { linkedInventory = null, sizes = [], getLookupValue } = options;
    const primary = item || linkedInventory;
    const inv = linkedInventory || (item?.inventoryId && typeof item.inventoryId === 'object' ? item.inventoryId : null);

    if (!primary && !inv) {
        return {
            sizeLabel: '—',
            fullSizeText: '—',
            width: null,
            length: null,
            widthMetric: 'Feet',
            lengthMetric: 'Feet',
            formattedWidth: '—',
            formattedLength: '—',
            totalArea: null,
            resultMetric: 'Sq Yd',
        };
    }

    const matchedSize = findMatchedSize(primary, inv, sizes);

    const pickFirst = (...vals: any[]) => {
        for (const v of vals) {
            if (isPresent(v)) return v;
        }
        return null;
    };

    const rawWidth = pickFirst(
        primary?.width,
        primary?.frontage,
        primary?.unitSpecification?.width,
        inv?.width,
        inv?.frontage,
        inv?.unitSpecification?.width,
        matchedSize?.width,
        matchedSize?.metadata?.width
    );

    const rawLength = pickFirst(
        primary?.length,
        primary?.depth,
        primary?.unitSpecification?.length,
        inv?.length,
        inv?.depth,
        inv?.unitSpecification?.length,
        matchedSize?.length,
        matchedSize?.metadata?.length
    );

    const widthMetric =
        pickFirst(
            primary?.widthMetric,
            primary?.dimensionMetric,
            primary?.unitSpecification?.widthMetric,
            inv?.widthMetric,
            inv?.dimensionMetric,
            inv?.unitSpecification?.widthMetric,
            matchedSize?.widthMetric,
            matchedSize?.dimensionMetric,
            matchedSize?.metadata?.widthMetric
        ) || 'Feet';

    const lengthMetric =
        pickFirst(
            primary?.lengthMetric,
            primary?.dimensionMetric,
            primary?.unitSpecification?.lengthMetric,
            inv?.lengthMetric,
            inv?.dimensionMetric,
            inv?.unitSpecification?.lengthMetric,
            matchedSize?.lengthMetric,
            matchedSize?.dimensionMetric,
            matchedSize?.metadata?.lengthMetric
        ) || 'Feet';

    const formattedWidth = formatDimension(rawWidth, widthMetric);
    const formattedLength = formatDimension(rawLength, lengthMetric);

    let resolvedSizeLabel = '—';
    if (matchedSize?.name || matchedSize?.lookup_value) {
        resolvedSizeLabel = String(matchedSize.name || matchedSize.lookup_value);
    } else if (matchedSize?.metadata?.totalArea && matchedSize?.metadata?.unitType) {
        resolvedSizeLabel = `${matchedSize.metadata.unitType} (${matchedSize.metadata.totalArea} ${matchedSize.metadata.resultMetric || 'Sq Yd'})`;
    } else if (isPresent(primary?.totalLandAreaText)) {
        resolvedSizeLabel = String(primary.totalLandAreaText);
    } else {
        const candidates = [
            resolveFieldText(primary?.sizeConfig, 'Size', getLookupValue),
            resolveFieldText(primary?.sizeType, 'PropertyType', getLookupValue),
            resolveFieldText(primary?.sizeLabel, 'Size', getLookupValue),
            resolveFieldText(primary?.unitSpecification?.sizeLabel, 'Size', getLookupValue),
            typeof primary?.size === 'string' && primary.size !== '0' && primary.size !== '0 Sq.Ft.' ? primary.size : '—',
            resolveFieldText(inv?.sizeConfig, 'Size', getLookupValue),
            resolveFieldText(inv?.sizeType, 'PropertyType', getLookupValue),
            resolveFieldText(inv?.sizeLabel, 'Size', getLookupValue),
            typeof inv?.size === 'string' && inv.size !== '0' && inv.size !== '0 Sq.Ft.' ? inv.size : '—',
        ];
        resolvedSizeLabel = candidates.find((c) => c && c !== '—') || '—';
    }

    const unitTypeVal = resolveFieldText(primary?.unitType || inv?.unitType, 'UnitType', getLookupValue);
    const subCatVal = resolveFieldText(primary?.subCategory || inv?.subCategory, 'SubCategory', getLookupValue);
    const fullParts = [
        unitTypeVal !== '—' ? unitTypeVal : null,
        subCatVal !== '—' ? subCatVal : null,
        resolvedSizeLabel !== '—' ? resolvedSizeLabel : null,
    ].filter(Boolean);

    const fullSizeText = fullParts.length > 0 ? fullParts.join(' • ') : resolvedSizeLabel;
    const bracketInfo = extractAreaFromLabel(resolvedSizeLabel) || extractAreaFromLabel(matchedSize?.name || matchedSize?.lookup_value);
    const totalArea = bracketInfo?.area || matchedSize?.totalArea || matchedSize?.metadata?.totalArea || null;
    const resultMetric = bracketInfo?.unit || matchedSize?.resultMetric || matchedSize?.metadata?.resultMetric || 'Sq Yd';

    return {
        sizeLabel: resolvedSizeLabel,
        fullSizeText,
        width: rawWidth,
        length: rawLength,
        widthMetric: String(widthMetric),
        lengthMetric: String(lengthMetric),
        formattedWidth,
        formattedLength,
        totalArea,
        resultMetric: String(resultMetric),
    };
}

export interface ResolvedUnitSpecs {
    category: string;
    subCategory: string;
    unitType: string;
    direction: string;
    facing: string;
    roadWidth: string;
    ownership: string;
    dimensions: ResolvedDimensionsAndSize;
}

export function resolveUnitSpecs(
    item: any,
    options: {
        linkedInventory?: any;
        sizes?: any[];
        getLookupValue?: LookupResolver;
    } = {}
): ResolvedUnitSpecs {
    const { linkedInventory = null, sizes = [], getLookupValue } = options;
    const primary = item || linkedInventory;
    const inv = linkedInventory || (item?.inventoryId && typeof item.inventoryId === 'object' ? item.inventoryId : null);

    const pick = (field: string, lookupType: string, altField?: string) => {
        const direct = resolveFieldText(primary?.[field] ?? (altField ? primary?.[altField] : undefined), lookupType, getLookupValue);
        if (direct !== '—') return direct;
        return resolveFieldText(inv?.[field] ?? (altField ? inv?.[altField] : undefined), lookupType, getLookupValue);
    };

    const directionDirect = pick('direction', 'Direction', 'orientation');
    const direction = directionDirect !== '—' ? directionDirect : pick('direction', 'Orientation', 'orientation');

    return {
        category: pick('category', 'Category'),
        subCategory: pick('subCategory', 'SubCategory'),
        unitType: pick('unitType', 'UnitType'),
        direction,
        facing: pick('facing', 'Facing'),
        roadWidth: pick('roadWidth', 'RoadWidth'),
        ownership: pick('ownership', 'Any'),
        dimensions: resolveUnitDimensionsAndSize(primary, { linkedInventory: inv, sizes, getLookupValue }),
    };
}

export interface ResolvedBuiltupFloor {
    floor: string;
    cluster: string;
    width: string;
    length: string;
    totalArea: string;
    imageUrl?: string;
    documentId?: string;
    videoUrl?: string;
}

export interface ResolvedBuiltupSpecs {
    floors: ResolvedBuiltupFloor[];
    builtupType: string;
    possessionStatus: string;
    occupationDate: string;
    ageOfConstruction: string;
    furnishType: string;
    furnishedItems: string[];
    builtupVideoUrl?: string;
    hasAnyBuiltup: boolean;
}

export function resolveBuiltupSpecs(
    item: any,
    options: {
        linkedInventory?: any;
        getLookupValue?: LookupResolver;
    } = {}
): ResolvedBuiltupSpecs {
    const { linkedInventory = null, getLookupValue } = options;
    const primary = item || linkedInventory;
    const inv = linkedInventory || (item?.inventoryId && typeof item.inventoryId === 'object' ? item.inventoryId : null);

    const rawFloors =
        Array.isArray(primary?.builtupDetails) && primary.builtupDetails.length > 0
            ? primary.builtupDetails
            : Array.isArray(inv?.builtupDetails)
                ? inv.builtupDetails
                : [];

    const floors: ResolvedBuiltupFloor[] = rawFloors.map((row: any, idx: number) => ({
        floor: resolveFieldText(row?.floor, 'Any', getLookupValue) !== '—' ? resolveFieldText(row?.floor, 'Any', getLookupValue) : `Level ${idx + 1}`,
        cluster: resolveFieldText(row?.cluster, 'Any', getLookupValue),
        width: isPresent(row?.width) ? `${row.width} ft.` : '—',
        length: isPresent(row?.length) ? `${row.length} ft.` : '—',
        totalArea: isPresent(row?.totalArea) ? `${row.totalArea} Sq.Ft.` : '—',
        imageUrl: row?.imageUrl || undefined,
        documentId: row?.documentId || undefined,
        videoUrl: row?.videoUrl || undefined,
    }));

    const pickVal = (val1: any, val2: any, type: string, altType?: string) => {
        const first = resolveFieldText(val1, type, getLookupValue);
        if (first !== '—') return first;
        if (altType) {
            const alt1 = resolveFieldText(val1, altType, getLookupValue);
            if (alt1 !== '—') return alt1;
        }
        const second = resolveFieldText(val2, type, getLookupValue);
        if (second !== '—') return second;
        if (altType) {
            const alt2 = resolveFieldText(val2, altType, getLookupValue);
            if (alt2 !== '—') return alt2;
        }
        return '—';
    };

    const builtupType = pickVal(primary?.builtupType, inv?.builtupType, 'BuiltupType');
    const possessionStatus = pickVal(primary?.possessionStatus, inv?.possessionStatus, 'PossessionStatus', 'Status');
    const rawOccDate = primary?.occupationDate || inv?.occupationDate;
    let occupationDate = '—';
    if (rawOccDate) {
        const d = new Date(rawOccDate);
        if (!Number.isNaN(d.getTime())) {
            occupationDate = d.toLocaleDateString('en-GB');
        }
    }
    const ageOfConstruction = pickVal(
        primary?.ageOfConstruction || primary?.constructionAge,
        inv?.ageOfConstruction || inv?.constructionAge,
        'Any'
    );
    const furnishType = pickVal(
        primary?.furnishType || primary?.furnishStatus,
        inv?.furnishType || inv?.furnishStatus,
        'FurnishType',
        'FurnishingStatus'
    );

    const rawFurnished = primary?.furnishedItems ?? inv?.furnishedItems;
    const furnishedItems: string[] = Array.isArray(rawFurnished)
        ? rawFurnished.map((x) => String(x || '').trim()).filter(Boolean)
        : typeof rawFurnished === 'string'
            ? rawFurnished.split(',').map((s) => s.trim()).filter(Boolean)
            : [];

    const builtupVideoUrl = primary?.builtupVideoUrl || inv?.builtupVideoUrl || undefined;
    const hasAnyBuiltup = Boolean(
        floors.length > 0 ||
        builtupType !== '—' ||
        possessionStatus !== '—' ||
        furnishType !== '—' ||
        occupationDate !== '—' ||
        ageOfConstruction !== '—' ||
        furnishedItems.length > 0
    );

    return {
        floors,
        builtupType,
        possessionStatus,
        occupationDate,
        ageOfConstruction,
        furnishType,
        furnishedItems,
        builtupVideoUrl,
        hasAnyBuiltup,
    };
}

export interface ResolvedLocationIntelligence {
    country: string;
    state: string;
    city: string;
    location: string;
    tehsil: string;
    postOffice: string;
    pincode: string;
    houseNumber: string;
    streetRoad: string;
    area: string;
    fullAddress: string;
    lat: number | null;
    lng: number | null;
    hasValidCoords: boolean;
}

export function resolveLocationIntelligence(
    item: any,
    options: {
        linkedInventory?: any;
        getLookupValue?: LookupResolver;
    } = {}
): ResolvedLocationIntelligence {
    const { linkedInventory = null, getLookupValue } = options;
    const primary = item || {};
    const inv = linkedInventory || (item?.inventoryId && typeof item.inventoryId === 'object' ? item.inventoryId : {});
    const pAddr = primary?.address || {};
    const iAddr = inv?.address || {};

    const pickAddr = (type: string, ...vals: any[]) => {
        for (const v of vals) {
            const resolved = resolveFieldText(v, type, getLookupValue);
            if (resolved !== '—') return resolved;
        }
        return '—';
    };

    const countryRaw = pickAddr('Country', pAddr.country, iAddr.country, primary?.country, inv?.country);
    const country = countryRaw !== '—' ? countryRaw : 'India';
    const state = pickAddr('State', pAddr.state, iAddr.state, primary?.state, inv?.state);
    const city = pickAddr('City', pAddr.city, iAddr.city, primary?.city, inv?.city);

    let location = pickAddr('Location', pAddr.location, iAddr.location, primary?.location, inv?.location);
    if (location === '—') {
        location = pickAddr('Area', pAddr.location, pAddr.locality, iAddr.location, iAddr.locality, primary?.sector, inv?.sector);
    }

    const tehsil = pickAddr('Tehsil', pAddr.tehsil, iAddr.tehsil);
    const postOffice = pickAddr('PostOffice', pAddr.postOffice, iAddr.postOffice);
    const pincode = pickAddr('Pincode', pAddr.pincode, iAddr.pincode, primary?.pincode, inv?.pincode);
    const houseNumber = pickAddr('Any', pAddr.hNo, pAddr.houseNo, iAddr.hNo, iAddr.houseNo);
    const streetRoad = pickAddr('Any', pAddr.street, pAddr.landmark, iAddr.street, iAddr.landmark);

    let area = pickAddr('Area', pAddr.area, pAddr.locality, iAddr.area, iAddr.locality);
    if (area === '—') {
        area = pickAddr('Location', pAddr.area, pAddr.locality, iAddr.area, iAddr.locality, primary?.sector, inv?.sector);
    }

    const addressParts = [location, tehsil, postOffice, city, state, pincode].filter((p) => p && p !== '—');
    const fullAddress = addressParts.length > 0
        ? `${addressParts.join(', ')} (${country})`
        : 'Full address details not specified';

    const parseCoord = (...candidates: any[]): number | null => {
        for (const c of candidates) {
            if (c === null || c === undefined || c === '') continue;
            const n = parseFloat(String(c));
            if (Number.isFinite(n) && n !== 0) return n;
        }
        return null;
    };

    const geoArr = Array.isArray(primary?.geoPoints?.coordinates)
        ? primary.geoPoints.coordinates
        : Array.isArray(inv?.geoPoints?.coordinates)
            ? inv.geoPoints.coordinates
            : null;

    const lat = parseCoord(
        pAddr.lat,
        pAddr.latitude,
        primary?.latitude,
        primary?.lat,
        iAddr.lat,
        iAddr.latitude,
        inv?.latitude,
        inv?.lat,
        geoArr && geoArr.length === 2 ? geoArr[1] : null
    );
    const lng = parseCoord(
        pAddr.lng,
        pAddr.longitude,
        primary?.longitude,
        primary?.lng,
        iAddr.lng,
        iAddr.longitude,
        inv?.longitude,
        inv?.lng,
        geoArr && geoArr.length === 2 ? geoArr[0] : null
    );

    return {
        country,
        state,
        city,
        location,
        tehsil,
        postOffice,
        pincode,
        houseNumber,
        streetRoad,
        area,
        fullAddress,
        lat,
        lng,
        hasValidCoords: lat !== null && lng !== null,
    };
}
