import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { InteractionManager } from 'react-native';
import api from "@/services/api";
import { useAuth } from "./AuthContext";
import {
    PILOT_LOOKUP_CACHE_SPECS,
    PilotCacheSessionInput,
    markPilotCacheLogoutOrSwitch,
    readPilotCacheJson,
    writePilotCacheJson,
} from "@/services/encryptedCacheAdapter";

const CORE_LOOKUP_TYPES = [
    'UnitType', 'Category', 'SubCategory', 'PropertyType', 'BuiltupType', 'Facing', 'RoadWidth',
    'Direction', 'Relation', 'CompanyType', 'Industry', 'Size',
    'Status', 'State', 'City', 'Tehsil', 'Country',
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

const DEFERRED_GEO_LOOKUP_TYPES = ['Location', 'Area', 'PostOffice', 'Pincode'].join(',');
const GEO_LOOKUP_TYPE_SET = new Set(['location', 'area', 'postoffice', 'pincode']);

function normalizeLookupPayload(responseData: any): any[] {
    const normalizeLookup = (l: any) => ({
        ...l,
        lookup_type: l.type || l.lookup_type,
        lookup_value: l.label || l.value || l.lookup_value
    });

    if (Array.isArray(responseData)) {
        return responseData.map(normalizeLookup);
    }
    if (responseData?.data && Array.isArray(responseData.data)) {
        return responseData.data.map(normalizeLookup);
    }
    if (responseData?.records && Array.isArray(responseData.records)) {
        return responseData.records.map(normalizeLookup);
    }
    if (responseData?.success && responseData?.data && typeof responseData.data === 'object' && !Array.isArray(responseData.data)) {
        const flattened: any[] = [];
        Object.values(responseData.data).forEach((arr: any) => {
            if (Array.isArray(arr)) {
                flattened.push(...arr.map(normalizeLookup));
            }
        });
        return flattened;
    }
    return [];
}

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

const DEFAULT_DEAL_MASTER_FIELDS = {
    dealTypes: ['Registry case', 'Transfer case', 'GPA', 'Society case', 'Lease/Rent', 'Other'],
    buyerTypes: ['Male', 'Female', 'Joint'],
    sources: ['Walk-in', 'Newspaper', '99acres', 'Social Media', 'Cold Calling', 'Own Website', 'Referral'],
    closureReasons: ['Budget Mismatch', 'Location Issue', 'Documentation Issue', 'Competitor Deal', 'Client Postponed'],
};

const mergeDealMasterFields = (incoming: any) => {
    if (!incoming || typeof incoming !== 'object') return DEFAULT_DEAL_MASTER_FIELDS;
    return {
        ...DEFAULT_DEAL_MASTER_FIELDS,
        ...incoming,
        dealTypes: Array.isArray(incoming.dealTypes) && incoming.dealTypes.length > 0 ? incoming.dealTypes : DEFAULT_DEAL_MASTER_FIELDS.dealTypes,
        buyerTypes: Array.isArray(incoming.buyerTypes) && incoming.buyerTypes.length > 0 ? incoming.buyerTypes : DEFAULT_DEAL_MASTER_FIELDS.buyerTypes,
        sources: Array.isArray(incoming.sources) && incoming.sources.length > 0 ? incoming.sources : DEFAULT_DEAL_MASTER_FIELDS.sources,
        closureReasons: Array.isArray(incoming.closureReasons) && incoming.closureReasons.length > 0 ? incoming.closureReasons : DEFAULT_DEAL_MASTER_FIELDS.closureReasons,
    };
};

const LookupContext = createContext<LookupContextType | undefined>(undefined);

export const LookupProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [lookups, setLookups] = useState<Lookup[]>([]);
    const [propertyConfig, setPropertyConfig] = useState<any>(null);
    const [masterFields, setMasterFields] = useState<any>(null);
    const [leadMasterFields, setLeadMasterFields] = useState<any>(null);
    const [dealMasterFields, setDealMasterFields] = useState<any>(DEFAULT_DEAL_MASTER_FIELDS);
    const [idIndex, setIdIndex] = useState<Map<string, Lookup>>(new Map());
    const [typeIndex, setTypeIndex] = useState<Map<string, Lookup[]>>(new Map());
    const [loading, setLoading] = useState(true);
    const { isAuthenticated, user, sessionGeneration, lastCacheCleanup } = useAuth();
    const hasLookupsRef = useRef(false);
    const inFlightRef = useRef(false);
    const sessionEpochRef = useRef(0);
    const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const geoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const geoStatusRef = useRef<'idle' | 'loading' | 'loaded'>('idle');
    const geoPromiseRef = useRef<Promise<void> | null>(null);
    const wasAuthenticatedRef = useRef(false);
    const pendingResolveIdsRef = useRef<Set<string>>(new Set());
    const attemptedResolveIdsRef = useRef<Set<string>>(new Set());
    const batchResolveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const idIndexRef = useRef<Map<string, Lookup>>(idIndex);
    const typeIndexRef = useRef<Map<string, Lookup[]>>(typeIndex);
    const propertyConfigRef = useRef<any>(propertyConfig);
    idIndexRef.current = idIndex;
    typeIndexRef.current = typeIndex;
    propertyConfigRef.current = propertyConfig;
    const pilotSessionRef = useRef<PilotCacheSessionInput>({
        isAuthenticated: false,
        userId: null,
        sessionGeneration: 0,
        cleanupUncertain: true,
    });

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
    pilotSessionRef.current = pilotSession;

    const clearInMemoryLookups = useCallback(() => {
        hasLookupsRef.current = false;
        inFlightRef.current = false;
        geoStatusRef.current = 'idle';
        geoPromiseRef.current = null;
        pendingResolveIdsRef.current.clear();
        attemptedResolveIdsRef.current.clear();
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

    const mergeLookupsIntoState = useCallback((incoming: Lookup[]) => {
        if (!Array.isArray(incoming) || incoming.length === 0) return;
        setLookups((prev) => {
            const byId = new Map<string, Lookup>();
            prev.forEach((item) => {
                if (item?._id) byId.set(item._id, item);
            });
            incoming.forEach((item) => {
                if (item?._id) byId.set(item._id, item);
            });
            const merged = Array.from(byId.values());
            const newIdIndex = new Map<string, Lookup>();
            const newTypeIndex = new Map<string, Lookup[]>();
            merged.forEach((item: Lookup) => {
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
            return merged;
        });
    }, []);

    const ensureGeoLookups = useCallback(async () => {
        const session = pilotSessionRef.current;
        if (!session.isAuthenticated) return;
        if (geoStatusRef.current === 'loaded') return;
        if (geoPromiseRef.current) return geoPromiseRef.current;

        const callEpoch = sessionEpochRef.current;
        geoStatusRef.current = 'loading';
        const promise = (async () => {
            try {
                const res = await api.get('/lookups', {
                    params: { limit: 15000, lookup_type: DEFERRED_GEO_LOOKUP_TYPES },
                });
                if (sessionEpochRef.current !== callEpoch || !pilotSessionRef.current.isAuthenticated) return;
                const geoData = normalizeLookupPayload(res.data) as Lookup[];
                if (geoData.length > 0) {
                    mergeLookupsIntoState(geoData);
                }
                geoStatusRef.current = 'loaded';
            } catch {
                if (sessionEpochRef.current === callEpoch) {
                    geoStatusRef.current = 'idle';
                }
            } finally {
                geoPromiseRef.current = null;
            }
        })();
        geoPromiseRef.current = promise;
        return promise;
    }, [mergeLookupsIntoState]);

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
                if (cachedDealFields.value) setDealMasterFields(mergeDealMasterFields(cachedDealFields.value));
            } catch (e) {
                console.warn("[LookupContext] Cache read failed", e);
            }
        }

        if (!loadedFromCache) setLoading(true);

        try {
            // Tier 1: Fetch core UI lookups + all 4 system-settings configs in parallel (eliminates 5-step sequential waterfall)
            const [lookupsSettled, configSettled, masterSettled, leadSettled, dealSettled] = await Promise.allSettled([
                api.get('/lookups', { params: { limit: 2500, lookup_type: CORE_LOOKUP_TYPES } }),
                api.get('/system-settings/propertyConfig'),
                api.get('/system-settings/masterFields'),
                api.get('/system-settings/leadMasterFields'),
                api.get('/system-settings/dealMasterFields'),
            ]);

            if (sessionEpochRef.current !== callEpoch) return;

            if (configSettled.status === 'fulfilled' && configSettled.value.data?.data?.value) {
                const val = configSettled.value.data.data.value;
                setPropertyConfig(val);
                await writePilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.propertyConfig, val, pilotSession).catch(() => {});
            }
            if (sessionEpochRef.current !== callEpoch) return;

            if (masterSettled.status === 'fulfilled' && masterSettled.value.data?.data?.value) {
                const val = masterSettled.value.data.data.value;
                setMasterFields(val);
                await writePilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.masterFields, val, pilotSession).catch(() => {});
            }
            if (sessionEpochRef.current !== callEpoch) return;

            if (leadSettled.status === 'fulfilled' && leadSettled.value.data?.data?.value) {
                const val = leadSettled.value.data.data.value;
                setLeadMasterFields(val);
                await writePilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.leadMasterFields, val, pilotSession).catch(() => {});
            }
            if (sessionEpochRef.current !== callEpoch) return;

            if (dealSettled.status === 'fulfilled' && dealSettled.value.data?.data?.value) {
                const val = mergeDealMasterFields(dealSettled.value.data.data.value);
                setDealMasterFields(val);
                await writePilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.dealMasterFields, val, pilotSession).catch(() => {});
            }
            if (sessionEpochRef.current !== callEpoch) return;

            if (lookupsSettled.status === 'rejected') {
                throw lookupsSettled.reason;
            }

            const data = normalizeLookupPayload(lookupsSettled.value.data) as Lookup[];

            if (data.length > 0) {
                hasLookupsRef.current = true;
                if (geoStatusRef.current === 'loaded') {
                    mergeLookupsIntoState(data);
                } else {
                    applyLookupsState(data);
                }
                // Keep encrypted cache payload safely under 512 KB by caching non-geo reference lookups
                const cacheCandidate = data.length > 3500
                    ? data.filter((item) => !GEO_LOOKUP_TYPE_SET.has(String(item.lookup_type || '').toLowerCase().replace(/\s+/g, '')))
                    : data;
                await writePilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.lookups, cacheCandidate, pilotSession).catch(() => {});

                // Tier 2: Warm giant geo catalogs (Location/Area/PostOffice/Pincode) silently after UI settles
                if (data.length > 10 && geoStatusRef.current === 'idle') {
                    if (geoTimerRef.current) clearTimeout(geoTimerRef.current);
                    const scheduleGeoWarm = () => {
                        geoTimerRef.current = setTimeout(() => {
                            geoTimerRef.current = null;
                            if (sessionEpochRef.current === callEpoch && pilotSessionRef.current.isAuthenticated) {
                                ensureGeoLookups();
                            }
                        }, 1000);
                    };
                    if (typeof InteractionManager?.runAfterInteractions === 'function') {
                        InteractionManager.runAfterInteractions(scheduleGeoWarm);
                    } else {
                        scheduleGeoWarm();
                    }
                }
            }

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
    }, [pilotSession, applyLookupsState, mergeLookupsIntoState, clearInMemoryLookups, ensureGeoLookups]);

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
            if (geoTimerRef.current) {
                clearTimeout(geoTimerRef.current);
                geoTimerRef.current = null;
            }
            if (batchResolveTimerRef.current) {
                clearTimeout(batchResolveTimerRef.current);
                batchResolveTimerRef.current = null;
            }
        };
    }, [activeIdentityKey, refreshLookups, clearInMemoryLookups]);

    const scheduleMissingLookupResolution = useCallback((missingId: string) => {
        if (!pilotSessionRef.current.isAuthenticated) return;
        if (!/^[a-f0-9]{24}$/i.test(missingId)) return;
        if (idIndexRef.current.has(missingId) || attemptedResolveIdsRef.current.has(missingId)) return;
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
            if (ids.length === 0 || !pilotSessionRef.current.isAuthenticated || sessionEpochRef.current !== callEpoch) return;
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
    }, [applyLookupsState]);

    const getLookupsByType = useCallback((t: string, parentId?: string | null) => {
        if (!t) return [];
        const normalizedType = t.toLowerCase().replace(/\s+/g, '');
        if (GEO_LOOKUP_TYPE_SET.has(normalizedType) && geoStatusRef.current === 'idle') {
            Promise.resolve().then(() => ensureGeoLookups());
        }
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
    }, [typeIndex, ensureGeoLookups]);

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

            // A. Check idIndexRef (O(1) global lookups, stable across hydrations)
            const foundById = idIndexRef.current.get(idVal);
            if (foundById) return foundById.lookup_value;

            // B. Check typeIndexRef (legacy fallback)
            const normalizedType = t.toLowerCase().replace(/\s+/g, '');
            const typeGroup = typeIndexRef.current.get(normalizedType);
            if (typeGroup) {
                const foundInType = typeGroup.find(l => l.lookup_value === idVal);
                if (foundInType) return foundInType.lookup_value;
            }

            // C. DEEP SEARCH in propertyConfigRef (V2 Fix for project-specific IDs)
            const currentPropConfig = propertyConfigRef.current;
            if (currentPropConfig && typeof idVal === 'string' && /^[a-f0-9]{24}$/i.test(idVal)) {
                const foundInConfig = findInConfig(idVal, currentPropConfig);
                if (foundInConfig) return foundInConfig;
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
    }, [scheduleMissingLookupResolution]);

    const contextValue = useMemo(() => ({
        lookups,
        propertyConfig,
        masterFields,
        leadMasterFields,
        dealMasterFields,
        loading,
        getLookupValue,
        getLookupsByType,
        refreshLookups,
    }), [lookups, propertyConfig, masterFields, leadMasterFields, dealMasterFields, loading, getLookupValue, getLookupsByType, refreshLookups]);

    return (
        <LookupContext.Provider value={contextValue}>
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
