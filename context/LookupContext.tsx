import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import api from "@/services/api";
import { useAuth } from "./AuthContext";
import {
    PILOT_LOOKUP_CACHE_SPECS,
    PilotCacheSessionInput,
    markPilotCacheLogoutOrSwitch,
    readPilotCacheJson,
    writePilotCacheJson,
} from "@/services/encryptedCacheAdapter";

interface Lookup {
    _id: string;
    id?: string; // Add id for compatibility
    lookup_type: string;
    lookup_value: string;
    parent_id?: string;
    metadata?: any;
}

interface LookupContextType {
    lookups: Lookup[];
    propertyConfig: any;
    masterFields: any;
    leadMasterFields: any;
    dealMasterFields: any;
    loading: boolean;
    getLookupValue: (type: string, idOrValue: any) => string;
    getLookupsByType: (type: string, parentId?: string | null) => Lookup[];
    refreshLookups: () => Promise<void>;
}

const LookupContext = createContext<LookupContextType | undefined>(undefined);

export const LookupProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [lookups, setLookups] = useState<Lookup[]>([]);
    const [propertyConfig, setPropertyConfig] = useState<any>(null);
    const [masterFields, setMasterFields] = useState<any>(null);
    const [leadMasterFields, setLeadMasterFields] = useState<any>(null);
    const [dealMasterFields, setDealMasterFields] = useState<any>(null);
    const [idIndex, setIdIndex] = useState<Map<string, Lookup>>(new Map());
    const [typeIndex, setTypeIndex] = useState<Map<string, Lookup[]>>(new Map());
    const [loading, setLoading] = useState(true);
    const { isAuthenticated, user, sessionGeneration, lastCacheCleanup } = useAuth();
    const hasLookupsRef = useRef(false);
    const inFlightRef = useRef(false);
    const sessionEpochRef = useRef(0);
    const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const wasAuthenticatedRef = useRef(false);
    const pendingResolveIdsRef = useRef<Set<string>>(new Set());
    const attemptedResolveIdsRef = useRef<Set<string>>(new Set());
    const batchResolveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const userId = user?._id || user?.id ? String(user._id || user.id) : null;
    const cleanupUncertain = lastCacheCleanup?.success === false;
    const pilotSession = useMemo<PilotCacheSessionInput>(
        () => ({
            isAuthenticated,
            userId,
            sessionGeneration,
            cleanupUncertain,
        }),
        [isAuthenticated, userId, sessionGeneration, cleanupUncertain]
    );

    const clearInMemoryLookups = useCallback(() => {
        hasLookupsRef.current = false;
        inFlightRef.current = false;
        setLookups([]);
        setPropertyConfig(null);
        setMasterFields(null);
        setLeadMasterFields(null);
        setDealMasterFields(null);
        setIdIndex(new Map());
        setTypeIndex(new Map());
    }, []);

    const activeIdentityKey =
        isAuthenticated && userId && sessionGeneration > 0 && !cleanupUncertain
            ? `${userId}:${sessionGeneration}`
            : null;

    useEffect(() => {
        if (wasAuthenticatedRef.current && !isAuthenticated) {
            markPilotCacheLogoutOrSwitch();
        }
        wasAuthenticatedRef.current = isAuthenticated;
    }, [isAuthenticated]);

    const applyLookupsState = useCallback((items: Lookup[]) => {
        setLookups(items);
        const newIdIndex = new Map<string, Lookup>();
        const newTypeIndex = new Map<string, Lookup[]>();
        items.forEach((item: Lookup) => {
            const actualType = (item as any).type || item.lookup_type;
            if (item && actualType) {
                const normalizedItem: Lookup =
                    item.lookup_type === actualType ? item : { ...item, lookup_type: actualType };
                newIdIndex.set(normalizedItem._id, normalizedItem);
                const type = actualType.toLowerCase().replace(/\s+/g, '');
                if (!newTypeIndex.has(type)) newTypeIndex.set(type, []);
                newTypeIndex.get(type)?.push(normalizedItem);
            }
        });
        setIdIndex(newIdIndex);
        setTypeIndex(newTypeIndex);
    }, []);

    const refreshLookups = useCallback(async (retryCount = 2) => {
        if (!pilotSession.isAuthenticated) {
            clearInMemoryLookups();
            setLoading(false);
            return;
        }

        if (inFlightRef.current) return;
        inFlightRef.current = true;
        const callEpoch = sessionEpochRef.current;

        // 1. Try to load from verified user-scoped encrypted cache first (with controlled legacy migration)
        let loadedFromCache = hasLookupsRef.current;
        if (!hasLookupsRef.current) {
            try {
                const [
                    cachedLookups,
                    cachedConfig,
                    cachedMasterFields,
                    cachedLeadFields,
                    cachedDealFields,
                ] = await Promise.all([
                    readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.lookups, pilotSession),
                    readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.propertyConfig, pilotSession),
                    readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.masterFields, pilotSession),
                    readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.leadMasterFields, pilotSession),
                    readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.dealMasterFields, pilotSession),
                ]);

                if (sessionEpochRef.current !== callEpoch) {
                    inFlightRef.current = false;
                    return;
                }

                if (Array.isArray(cachedLookups.value)) {
                    applyLookupsState(cachedLookups.value);
                    hasLookupsRef.current = true;
                    loadedFromCache = true;
                    setLoading(false); // Stop block spinner early!
                }
                if (cachedConfig.value) setPropertyConfig(cachedConfig.value);
                if (cachedMasterFields.value) setMasterFields(cachedMasterFields.value);
                if (cachedLeadFields.value) setLeadMasterFields(cachedLeadFields.value);
                if (cachedDealFields.value) setDealMasterFields(cachedDealFields.value);
            } catch (e) {
                console.warn("[LookupContext] Cache read failed", e);
            }
        }

        if (!loadedFromCache) setLoading(true);

        try {
            const requiredTypes = [
                'UnitType', 'Category', 'SubCategory', 'PropertyType', 'BuiltupType', 'Facing', 'RoadWidth',
                'Direction', 'Relation', 'CompanyType', 'Industry', 'Size',
                'Status', 'State', 'City', 'Location', 'Area', 'Pincode', 'Tehsil', 'PostOffice', 'Country',
                'CountryCode', 'Country-Code', 'ZoneName',
                'Source', 'Stage', 'Title', 'Requirement', 'SubRequirement', 'SubType', 'Sub Type',
                'Budget', 'Campaign', 'SubSource', 'Sub-Source', 'Intent',
                'TransactionType', 'FundingType', 'FurnishingStatus', 'FurnishType', 'Timeline',
                'PossessionStatus', 'BookingStatus', 'RentalStatus',
                'DocumentCategory', 'Document-Category', 'DocumentType', 'Document-Type', 'LeadStage', 'Lead Status',
                'ProfessionalCategory', 'ProfessionalSubCategory', 'ProfessionalDesignation', 'Designation',
                'ProfessionCategory', 'ProfessionSubCategory', 'Professional',
                'EducationLevel', 'Education-Level', 'Degree', 'IncomeSource', 'Income-Source', 'LoanType', 'Loan Type', 'Bank',
                'Ownership', 'ParkingType', 'WaterSource', 'FrontOnRoad', 'TenantPreference',
                'SoilType', 'WaterLevel', 'Orientation', 'WaterPumpType', 'CurrentCrop', 'FloorLevel', 'NumberOfOwner',
                'PropertyOwnerFeedback', 'RelationshipType', 'ProjectStatus', 'MarketingSequence', 'Tag'
            ].join(',');
            
            const res = await api.get('/lookups', { params: { limit: 2500, lookup_type: requiredTypes } });
            if (sessionEpochRef.current !== callEpoch) return;

            let data: Lookup[] = [];
            const responseData = res.data;

            const normalizeLookup = (l: any) => ({
                ...l,
                lookup_type: l.type || l.lookup_type,
                lookup_value: l.label || l.value || l.lookup_value
            });

            if (Array.isArray(responseData)) {
                data = responseData.map(normalizeLookup);
            } else if (responseData?.data && Array.isArray(responseData.data)) {
                data = responseData.data.map(normalizeLookup);
            } else if (responseData?.records && Array.isArray(responseData.records)) {
                data = responseData.records.map(normalizeLookup);
            } else if (responseData?.success && responseData?.data && typeof responseData.data === 'object' && !Array.isArray(responseData.data)) {
                // Backend returns grouped object: { "TypeA": [...], "TypeB": [...] }
                const flattened: Lookup[] = [];
                Object.values(responseData.data).forEach((arr: any) => {
                    if (Array.isArray(arr)) {
                        flattened.push(...arr.map(normalizeLookup));
                    }
                });
                data = flattened;
            } else if (responseData?.success && responseData?.data && Array.isArray(responseData.data)) {
                data = responseData.data.map(normalizeLookup);
            }

            if (data.length > 0) {
                hasLookupsRef.current = true;
                applyLookupsState(data);
                // Keep encrypted cache payload safely under 512 KB by caching non-geo reference lookups when catalog is large
                const GIANT_GEO_TYPES = new Set(['location', 'area', 'postoffice', 'pincode']);
                const cacheCandidate = data.length > 3500
                    ? data.filter((item) => !GIANT_GEO_TYPES.has(String(item.lookup_type || '').toLowerCase().replace(/\s+/g, '')))
                    : data;
                await writePilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.lookups, cacheCandidate, pilotSession).catch(() => {});
            }

            if (sessionEpochRef.current !== callEpoch) return;

            // Fetch Property Config separately
            try {
                const configRes = await api.get('/system-settings/propertyConfig');
                if (sessionEpochRef.current !== callEpoch) return;
                if (configRes.data?.data?.value) {
                    const val = configRes.data.data.value;
                    setPropertyConfig(val);
                    await writePilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.propertyConfig, val, pilotSession).catch(() => {});
                }
            } catch (err) { }

            if (sessionEpochRef.current !== callEpoch) return;

            // Fetch Master Fields
            try {
                const masterRes = await api.get('/system-settings/masterFields');
                if (sessionEpochRef.current !== callEpoch) return;
                if (masterRes.data?.data?.value) {
                    const val = masterRes.data.data.value;
                    setMasterFields(val);
                    await writePilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.masterFields, val, pilotSession).catch(() => {});
                }
            } catch (err) { }

            if (sessionEpochRef.current !== callEpoch) return;

            // Fetch Lead Master Fields
            try {
                const leadRes = await api.get('/system-settings/leadMasterFields');
                if (sessionEpochRef.current !== callEpoch) return;
                if (leadRes.data?.data?.value) {
                    const val = leadRes.data.data.value;
                    setLeadMasterFields(val);
                    await writePilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.leadMasterFields, val, pilotSession).catch(() => {});
                }
            } catch (err) { }

            if (sessionEpochRef.current !== callEpoch) return;

            // Fetch Deal Master Fields
            try {
                const dealRes = await api.get('/system-settings/dealMasterFields');
                if (sessionEpochRef.current !== callEpoch) return;
                if (dealRes.data?.data?.value) {
                    const val = dealRes.data.data.value;
                    setDealMasterFields(val);
                    await writePilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.dealMasterFields, val, pilotSession).catch(() => {});
                }
            } catch (err) { }

            if (data.length === 0 && retryCount > 0 && pilotSession.isAuthenticated && sessionEpochRef.current === callEpoch) {
                if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
                retryTimerRef.current = setTimeout(() => {
                    if (sessionEpochRef.current === callEpoch) {
                        refreshLookups(retryCount - 1);
                    }
                }, 1000);
            }
        } catch (error: any) {
            if (error?.response?.status === 401) {
                console.warn('[LookupContext] Session expired or unauthorized. Global handler will manage logout.');
            } else if (retryCount > 0 && pilotSession.isAuthenticated && sessionEpochRef.current === callEpoch) {
                if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
                retryTimerRef.current = setTimeout(() => {
                    if (sessionEpochRef.current === callEpoch) {
                        refreshLookups(retryCount - 1);
                    }
                }, 2000);
            }
        } finally {
            if (sessionEpochRef.current === callEpoch) {
                inFlightRef.current = false;
                setLoading(false);
            }
        }
    }, [pilotSession, applyLookupsState, clearInMemoryLookups]);

    useEffect(() => {
        sessionEpochRef.current += 1;
        if (retryTimerRef.current) {
            clearTimeout(retryTimerRef.current);
            retryTimerRef.current = null;
        }
        clearInMemoryLookups();
        refreshLookups();

        return () => {
            if (retryTimerRef.current) {
                clearTimeout(retryTimerRef.current);
                retryTimerRef.current = null;
            }
            if (batchResolveTimerRef.current) {
                clearTimeout(batchResolveTimerRef.current);
                batchResolveTimerRef.current = null;
            }
        };
    }, [activeIdentityKey, refreshLookups, clearInMemoryLookups]);

    const scheduleMissingLookupResolution = useCallback((missingId: string) => {
        if (!pilotSession.isAuthenticated) return;
        if (!/^[a-f0-9]{24}$/i.test(missingId)) return;
        if (idIndex.has(missingId) || attemptedResolveIdsRef.current.has(missingId)) return;
        pendingResolveIdsRef.current.add(missingId);
        if (batchResolveTimerRef.current) return;

        const callEpoch = sessionEpochRef.current;
        batchResolveTimerRef.current = setTimeout(async () => {
            batchResolveTimerRef.current = null;
            const ids = Array.from(pendingResolveIdsRef.current).slice(0, 50);
            ids.forEach((x) => {
                pendingResolveIdsRef.current.delete(x);
                attemptedResolveIdsRef.current.add(x);
            });
            if (ids.length === 0 || !pilotSession.isAuthenticated || sessionEpochRef.current !== callEpoch) return;
            try {
                const res = await api.get('/lookups', { params: { ids: ids.join(',') } });
                if (sessionEpochRef.current !== callEpoch) return;
                const rawList = res.data?.data || res.data?.records || (Array.isArray(res.data) ? res.data : []);
                if (!Array.isArray(rawList) || rawList.length === 0) return;
                const normalized: Lookup[] = rawList.map((l: any) => ({
                    ...l,
                    lookup_type: l.type || l.lookup_type,
                    lookup_value: l.label || l.value || l.lookup_value,
                }));
                setLookups((prev) => {
                    const existing = new Set(prev.map((x) => x._id));
                    const merged = [...prev, ...normalized.filter((x) => x?._id && !existing.has(x._id))];
                    applyLookupsState(merged);
                    return merged;
                });
            } catch {
                // Best-effort lazy hydration
            }
        }, 60);
    }, [pilotSession.isAuthenticated, idIndex, applyLookupsState]);

    const getLookupsByType = useCallback((t: string, parentId?: string | null) => {
        if (!t) return [];
        const normalizedType = t.toLowerCase().replace(/\s+/g, '');
        const typeGroup = typeIndex.get(normalizedType);
        if (typeGroup) {
            let res = typeGroup;
            if (parentId !== undefined) {
                if (!parentId) return []; // If parent is expected but not selected, return empty
                res = res.filter((r: any) => r.parent_lookup_id === parentId);
            }
            return res.sort((a: any, b: any) => (a.order || 0) - (b.order || 0));
        }
        return [];
    }, [typeIndex]);

    const getLookupValue = useCallback((type: string, idOrValue: any): string => {
        if (!idOrValue) return "—";

        // 0. Helper: Recursive Search in propertyConfig
        const findInConfig = (id: string, obj: any): string | null => {
            if (!obj || typeof obj !== 'object') return null;

            // If it's an array, scan items
            if (Array.isArray(obj)) {
                for (const item of obj) {
                    const found = findInConfig(id, item);
                    if (found) return found;
                }
                return null;
            }

            // If this object is a match
            if (obj._id === id || obj.id === id) {
                return obj.lookup_value || obj.name || obj.label || obj.fullName || null;
            }

            // Otherwise, recurse into all object keys (like 'subCategories', 'fields', 'options', etc.)
            for (const key in obj) {
                if (Object.prototype.hasOwnProperty.call(obj, key) && typeof obj[key] === 'object') {
                    const found = findInConfig(id, obj[key]);
                    if (found) return found;
                }
            }

            return null;
        };

        const resolve = (t: string, val: any): string => {
            if (!val) return "—";

            // 1. Handle arrays recursively
            if (Array.isArray(val)) {
                if (val.length === 0) return "—";
                return val
                    .map(item => resolve(t, item))
                    .filter(x => x && x !== "—")
                    .join(", ") || "—";
            }

            // 2. Handle objects (already populated by backend)
            if (typeof val === 'object' && val !== null) {
                const resolvedVal = val.lookup_value || val.name || val.fullName || val.label || val.value || "—";
                return typeof resolvedVal === 'object' ? "—" : String(resolvedVal);
            }

            // 3. Handle IDs/Strings
            const idVal = String(val).trim();

            // A. Check idIndex (O(1) global lookups)
            const foundById = idIndex.get(idVal);
            if (foundById) return foundById.lookup_value;

            // B. Check typeIndex (legacy fallback)
            const normalizedType = t.toLowerCase().replace(/\s+/g, '');
            const typeGroup = typeIndex.get(normalizedType);
            if (typeGroup) {
                const foundInType = typeGroup.find(l => l.lookup_value === idVal);
                if (foundInType) return foundInType.lookup_value;
            }

            // C. DEEP SEARCH in propertyConfig (V2 Fix for project-specific IDs)
            if (propertyConfig && typeof idVal === 'string' && /^[a-f0-9]{24}$/i.test(idVal)) {
                const foundInConfig = findInConfig(idVal, propertyConfig);
                if (foundInConfig) return foundInConfig;
            }

            // D. Fallback to any lookup (type-insensitive search)
            // Sometimes a "Size" ID is asked as "Any" type or vice versa
            if (typeof idVal === 'string' && /^[a-f0-9]{24}$/i.test(idVal)) {
               // We already checked idIndex (Map), but maybe it's untyped in lookups? 
               // Actually idIndex is global. If it's not in idIndex, it's not in lookups.
            }

            // Fallback to Raw String
            // Handle pure MongoDB ID that wasn't indexed anywhere — trigger background batch hydration
            if (typeof idVal === 'string' && /^[a-f0-9]{24}$/i.test(idVal)) {
                scheduleMissingLookupResolution(idVal);
                return "—";
            }

            return idVal;
        };

        return resolve(type, idOrValue);
    }, [idIndex, typeIndex, propertyConfig, scheduleMissingLookupResolution]);

    return (
        <LookupContext.Provider value={{
            lookups,
            propertyConfig,
            masterFields,
            leadMasterFields,
            dealMasterFields,
            loading,
            getLookupValue,
            getLookupsByType,
            refreshLookups
        }}>
            {children}
        </LookupContext.Provider>
    );
};

export const useLookup = () => {
    const context = useContext(LookupContext);
    if (!context) {
        throw new Error('useLookup must be used within a LookupProvider');
    }
    return context;
};
