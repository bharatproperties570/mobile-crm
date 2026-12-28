import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Animated, ActivityIndicator, Alert, Dimensions, RefreshControl, Modal, TextInput, KeyboardAvoidingView, Platform, Pressable, StatusBar } from "react-native";
import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";
import { resolveThemeAccents } from "@/utils/themeAccents";
import { marketingService } from "@/services/marketing.service";
import { useLookup } from "@/context/LookupContext";
import { useProjects } from "@/context/ProjectContext";
import { SafeAreaView } from "react-native-safe-area-context";
import DateTimePicker from '@react-native-community/datetimepicker';
import * as DocumentPicker from 'expo-document-picker';
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAppWidth } from "@/utils/responsive";
import ListSkeleton from "@/components/common/ListSkeleton";

const MARKETING_OVERVIEW_CACHE_KEY = "@cache_marketing_overview_v1";
const REQUEST_TIMEOUT_MS = 8000;

function withTimeout<T>(promise: Promise<T>, ms = REQUEST_TIMEOUT_MS): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Request timeout")), ms);
        promise.then(
            (val) => {
                clearTimeout(timer);
                resolve(val);
            },
            (err) => {
                clearTimeout(timer);
                reject(err);
            }
        );
    });
}

const { width: SCREEN_WIDTH } = Dimensions.get('window');

export default function MarketingScreen() {
    const themeCtx = useTheme() as any;
    const { theme } = themeCtx;
    const accents = resolveThemeAccents(themeCtx);
    const appWidth = useAppWidth();
    
    // 🧠 SENIOR PROFESSIONAL: Universal Alert for Web & Native
    const universalAlert = (title: string, message: string) => {
        if (Platform.OS === 'web') {
            alert(`${title}\n\n${message}`);
        } else {
            Alert.alert(title, message);
        }
    };
    const isDark = accents.isDark;
    const fadeAnim = useRef(new Animated.Value(1)).current;
    const [activeTab, setActiveTab] = useState<'overview' | 'reports' | 'scheduled'>('overview');

    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [stats, setStats] = useState<any>(null);
    const [reports, setReports] = useState<any>(null);
    const [scheduled, setScheduled] = useState<any>({ delayed: [], repeatable: [] });
    const [smsStatus, setSmsStatus] = useState<any>({ connected: false, balance: "0", provider: "SMS" });
    const [telemetry, setTelemetry] = useState<any>(null);
    const [liveBroadcasts, setLiveBroadcasts] = useState<any[]>([]);
    const [selectedCampaignDetail, setSelectedCampaignDetail] = useState<any>(null);

    const { getLookupsByType, getLookupValue } = useLookup();
    const { projects: contextProjects } = useProjects();

    // Filter Data (Lookups from shared cached LookupContext + ProjectContext)
    const lookups = useMemo(() => ({
        leadStatus: getLookupsByType('Status'),
        leadSource: getLookupsByType('Source'),
        dealStage: getLookupsByType('Stage'),
        professions: getLookupsByType('Profession'),
        inventoryStatus: getLookupsByType('InventoryStatus'),
        categories: getLookupsByType('Category'),
        subCategories: getLookupsByType('SubCategory'),
    }), [getLookupsByType]);
    const projects = contextProjects || [];
    const [templates, setTemplates] = useState<any[]>([]);
    const [isLoadingTemplates, setIsLoadingTemplates] = useState(false);

    // Form State
    const [showForm, setShowForm] = useState(false);
    const [isSending, setIsSending] = useState(false);
    const [audienceCount, setAudienceCount] = useState(0);
    const [isCounting, setIsCounting] = useState(false);
    const [activeFilterModal, setActiveFilterModal] = useState<string | null>(null);
    const [importHeaders, setImportHeaders] = useState<string[]>([]);

    const [form, setForm] = useState<any>({
        name: '',
        channel: 'WhatsApp',
        source: 'Lead',
        filters: {
            status: 'all',
            project: 'all',
            source: 'all',
            recency: 'all',
            city: 'all',
            profession: 'all',
            stage: 'all',
            partyType: 'all',
            minPrice: '',
            maxPrice: '',
            category: 'all',
            subCategory: 'all'
        },
        subject: '',
        content: '',
        templateId: '',
        isScheduled: false,
        scheduledAt: new Date(),
        repeatMode: 'none',
        // Import specific metadata
        fileName: '',
        tempCount: 0,
        mapping: { name: '', mobile: '', email: '' }
    });

    // 🧠 SENIOR PROFESSIONAL: Decouple heavy arrays from form state to prevent re-render jank
    const [tempRecipients, setTempRecipients] = useState<any[]>([]);
    const [campaignSearch, setCampaignSearch] = useState('');
    const [debouncedCampaignSearch, setDebouncedCampaignSearch] = useState('');
    const [searchingCampaigns, setSearchingCampaigns] = useState(false);
    const [campaignPage, setCampaignPage] = useState(1);
    const [campaignHasMore, setCampaignHasMore] = useState(false);
    const [loadingMoreCampaigns, setLoadingMoreCampaigns] = useState(false);
    const [campaignsRegistry, setCampaignsRegistry] = useState<any[]>([]);
    const campaignAbortRef = useRef<AbortController | null>(null);
    const campaignReqIdRef = useRef<number>(0);
    const didInitCampaignSearchRef = useRef(false);

    const [showDatePicker, setShowDatePicker] = useState(false);

    useEffect(() => {
        if (!didInitCampaignSearchRef.current) {
            didInitCampaignSearchRef.current = true;
            return;
        }
        setSearchingCampaigns(campaignSearch.trim().length > 0);
        const timer = setTimeout(() => {
            setDebouncedCampaignSearch(campaignSearch.trim());
        }, 350);
        return () => clearTimeout(timer);
    }, [campaignSearch]);

    const fetchCampaignList = useCallback(async (targetPage = 1, shouldAppend = false) => {
        if (typeof marketingService.getCampaigns !== 'function') return;
        if (campaignAbortRef.current) campaignAbortRef.current.abort();
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        campaignAbortRef.current = controller;
        const reqId = ++campaignReqIdRef.current;

        if (shouldAppend) setLoadingMoreCampaigns(true);
        try {
            const limit = 25;
            const res = await marketingService.getCampaigns(
                {
                    page: String(targetPage),
                    limit: String(limit),
                    ...(debouncedCampaignSearch ? { search: debouncedCampaignSearch } : {}),
                },
                controller ? { signal: controller.signal } : undefined
            );
            if (reqId !== campaignReqIdRef.current) return;
            const list = Array.isArray(res?.campaigns) ? res.campaigns : (Array.isArray(res?.data) ? res.data : []);
            setCampaignsRegistry((prev) => (shouldAppend ? [...prev, ...list] : list));
            const totalPages = Number(res?.totalPages || 1);
            setCampaignPage(targetPage);
            setCampaignHasMore(targetPage < totalPages && list.length >= limit);
        } catch (err: any) {
            if (err?.name !== 'AbortError' && err?.name !== 'CanceledError' && err?.code !== 'ERR_CANCELED') {
                // Non-fatal; campaign-runs reports remain available
            }
        } finally {
            if (reqId === campaignReqIdRef.current) {
                setSearchingCampaigns(false);
                setLoadingMoreCampaigns(false);
            }
        }
    }, [debouncedCampaignSearch]);

    useEffect(() => {
        fetchCampaignList(1, false);
        return () => {
            if (campaignAbortRef.current) campaignAbortRef.current.abort();
        };
    }, [fetchCampaignList]);

    useEffect(() => {
        let cancelled = false;
        AsyncStorage.getItem(MARKETING_OVERVIEW_CACHE_KEY)
            .then((raw) => {
                if (cancelled || !raw) return;
                const parsed = JSON.parse(raw);
                if (parsed?.stats) setStats(parsed.stats);
                if (parsed?.reports) setReports(parsed.reports);
                if (parsed?.scheduled) setScheduled(parsed.scheduled);
                if (parsed?.telemetry) setTelemetry(parsed.telemetry);
                if (parsed?.stats || parsed?.reports) {
                    setLoading(false);
                }
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, []);

    const fetchData = useCallback(async () => {
        const cacheSnapshot: Record<string, any> = {};
        try {
            // 1. Core fast summary unlocks UI immediately without waiting on secondary telemetry/lookups
            const corePromise = Promise.allSettled([
                withTimeout(marketingService.getStats()),
                withTimeout(marketingService.getCampaignReports()),
                withTimeout(marketingService.getScheduledCampaigns()),
            ]).then(([statsRes, reportsRes, scheduledRes]) => {
                if (statsRes.status === 'fulfilled') {
                    const nextStats = statsRes.value.data || statsRes.value;
                    setStats(nextStats);
                    cacheSnapshot.stats = nextStats;
                }
                if (reportsRes.status === 'fulfilled') {
                    const nextReports = reportsRes.value.data || reportsRes.value;
                    setReports(nextReports);
                    cacheSnapshot.reports = nextReports;
                }
                if (scheduledRes.status === 'fulfilled') {
                    const nextScheduled = scheduledRes.value.data || scheduledRes.value;
                    setScheduled(nextScheduled);
                    cacheSnapshot.scheduled = nextScheduled;
                }
                setLoading(false);
            });

            // 2. Secondary feeds run in parallel (lookups & projects already served from cached contexts)
            const secondaryPromise = Promise.allSettled([
                withTimeout(marketingService.getSmsStatus()),
                withTimeout(marketingService.getOmnichannelTelemetry()),
                typeof marketingService.getLiveBroadcasts === 'function'
                    ? withTimeout(marketingService.getLiveBroadcasts())
                    : Promise.resolve({ data: [] }),
            ]).then(([smsRes, telemetryRes, liveRes]) => {
                if (smsRes.status === 'fulfilled' && smsRes.value?.success) {
                    setSmsStatus(smsRes.value.data || smsRes.value);
                } else if (smsRes.status === 'fulfilled' && smsRes.value) {
                    setSmsStatus(smsRes.value);
                }
                if (telemetryRes.status === 'fulfilled' && telemetryRes.value?.telemetry) {
                    setTelemetry(telemetryRes.value.telemetry);
                    cacheSnapshot.telemetry = telemetryRes.value.telemetry;
                }
                if (liveRes.status === 'fulfilled') {
                    const liveList = Array.isArray(liveRes.value?.data)
                        ? liveRes.value.data
                        : Array.isArray(liveRes.value?.broadcasts)
                            ? liveRes.value.broadcasts
                            : [];
                    setLiveBroadcasts(liveList);
                }
            });

            await Promise.allSettled([corePromise, secondaryPromise]);
            if (Object.keys(cacheSnapshot).length > 0) {
                AsyncStorage.setItem(MARKETING_OVERVIEW_CACHE_KEY, JSON.stringify(cacheSnapshot)).catch(() => {});
            }
        } catch (error) {
            console.error("Marketing Fetch Error:", error);
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => {
        fetchData();
    }, [fetchData]);

    const fetchTemplates = useCallback(async () => {
        if (!showForm) return;
        setIsLoadingTemplates(true);
        try {
            const res = await marketingService.getTemplates(form.channel);
            // 🧠 SENIOR PROFESSIONAL: Handle diverse backend response shapes
            const list = res.data?.templates || res.templates || res.data || [];
            setTemplates(Array.isArray(list) ? list : []);
        } catch (error) {
            console.error("Failed to fetch templates:", error);
            setTemplates([]);
        } finally {
            setIsLoadingTemplates(false);
        }
    }, [form.channel, showForm]);

    useEffect(() => {
        fetchTemplates();
    }, [fetchTemplates]);

    // Audience Count Sync (Backend Driven)
    useEffect(() => {
        const fetchCount = async () => {
            if (!showForm) return;
            if (form.source === 'Excel') {
                setAudienceCount(form.tempCount || 0);
                return;
            }
            setIsCounting(true);
            try {
                // 🧠 SENIOR PROFESSIONAL: Use the real filter-aware count API
                const res = await marketingService.getAudienceCount(form);
                setAudienceCount(res?.count || 0); 
            } catch (e) {
                console.error("[Marketing] Audience Count Failed:", e);
                setAudienceCount(0);
            } finally {
                setIsCounting(false);
            }
        };
        const timer = setTimeout(fetchCount, 600);
        return () => clearTimeout(timer);
    }, [form.source, form.filters, showForm, form.tempCount]);

    const onRefresh = () => {
        setRefreshing(true);
        fetchData();
    };

    const [isImporting, setIsImporting] = useState(false);

    const handleFileUpload = async () => {
        // Immediate UI feedback
        setForm((prev: any) => ({ ...prev, source: 'Excel' }));

        try {
            const res = await DocumentPicker.getDocumentAsync({
                type: [
                    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 
                    'text/csv', 
                    'application/vnd.ms-excel',
                    'application/octet-stream',
                    'text/comma-separated-values'
                ],
                copyToCacheDirectory: true
            });

            if (res.canceled) return;
            setIsImporting(true);

            const file = res.assets[0];
            console.log("[MARKETING] DocumentPicker file selected", {
                mimeType: file?.mimeType || 'unknown',
                size: file?.size ?? null,
            });
            const formData = new FormData();
            
            if (Platform.OS === 'web') {
                // On Web, expo-document-picker provides the native File object in the 'file' property
                const webFile = (file as any).file;
                console.log("[MARKETING] Web File Object attached:", Boolean(webFile));
                if (webFile) {
                    formData.append('file', webFile);
                } else {
                    // Fallback: try to fetch blob from URI if 'file' property is missing
                    try {
                        const blobRes = await fetch(file.uri);
                        const blob = await blobRes.blob();
                        formData.append('file', blob, file.name);
                    } catch (err) {
                        console.error("[MARKETING] Failed to create blob from URI:", err);
                        formData.append('file', file as any); // Last resort
                    }
                }
            } else {
                // Standardize file attachment for React Native (iOS/Android)
                const fileToUpload = {
                    uri: Platform.OS === 'ios' ? file.uri.replace('file://', '') : file.uri,
                    name: file.name || (file.uri.split('/').pop()) || 'import.xlsx',
                    type: file.mimeType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                };
                
                // Re-add file:// prefix for Android if missing
                if (Platform.OS === 'android' && !fileToUpload.uri.startsWith('file://') && !fileToUpload.uri.startsWith('content://')) {
                    fileToUpload.uri = `file://${fileToUpload.uri}`;
                }
                formData.append('file', fileToUpload as any);
            }

            const result = await marketingService.importAudience(formData);
            
            if (result.success) {
                if (result.recipients && result.recipients.length > 0) {
                    const firstRow = result.recipients[0].context || {};
                    setImportHeaders(Object.keys(firstRow).filter(k => k !== 'originalType'));
                }
                setTempRecipients(result.recipients || []);
                setForm((prev: any) => ({
                    ...prev,
                    source: 'Excel',
                    fileName: file.name,
                    tempCount: result.count
                }));
                universalAlert("Import Success", `Found ${result.count} valid contacts.`);
            } else {
                universalAlert("Import Failed", result.error || "Could not parse the selected file.");
            }
        } catch (error) {
            console.error("FileUpload Error:", error);
            universalAlert("System Error", "Failed to process the selected file.");
        } finally {
            setIsImporting(false);
        }
    };

    const handleLaunchCampaign = async () => {
        console.log("[Marketing] Initiating Launch:", { name: form.name, channel: form.channel, audience: audienceCount });

        if (!form.name || (!form.content && !form.templateId)) {
            universalAlert("Incomplete Data", "Campaign name and content/template are required.");
            return;
        }

        if (audienceCount === 0) {
            universalAlert("Zero Audience", "Your current filters result in 0 recipients. Please adjust filters or check your audience source before launching.");
            return;
        }

        setIsSending(true);
        try {
            // Resolve template metadata for the backend
            const selectedTemplate = templates.find(t => (t.id || t.name) === form.templateId);
            console.log("[Marketing] Selected Template:", selectedTemplate?.name);

            const payload = {
                name: form.name,
                channel: form.channel,
                audienceConfig: { 
                    source: form.source, 
                    filters: form.filters,
                    tempRecipients: tempRecipients,
                    tempCount: form.tempCount,
                    mapping: form.mapping
                },
                subject: form.subject,
                content: form.content,
                templateId: form.templateId,
                templateName: selectedTemplate?.name,
                isScheduled: form.isScheduled,
                scheduledAt: form.isScheduled ? form.scheduledAt.toISOString() : undefined,
                repeatMode: form.repeatMode
            };

            const res = await marketingService.sendCampaign(payload);
            console.log("[Marketing] Dispatch Response:", res);

            if (res.success) {
                universalAlert("Campaign Dispatched", `Successfully orchestrated ${res.leadCount || audienceCount} communications via ${form.channel}.`);
                setShowForm(false);
                setTempRecipients([]);
                setForm({ 
                    name: '', channel: 'WhatsApp', source: 'Lead', 
                    filters: { status: 'all', project: 'all', recency: '' }, 
                    subject: '', content: '', templateId: '', 
                    isScheduled: false, scheduledAt: new Date(), repeatMode: 'none',
                    fileName: '', tempCount: 0, mapping: { name: '', mobile: '', email: '' }
                });
                fetchData();
            } else {
                universalAlert("Launch Failed", res.error || "System error during orchestration.");
            }
        } catch (error: any) {
            console.error("[Marketing] Launch Exception:", error);
            universalAlert("System Error", `Failed to reach the Marketing Engine: ${error.message}`);
        } finally {
            setIsSending(false);
        }
    };

    const kpis = useMemo(() => {
        if (stats?.kpiCards) {
            const icons: any = { 'TOTAL PIPELINE': 'cash', 'ENGAGEMENT': 'flash', 'CONVERSIONS': 'git-network', 'ACTIVITY': 'trending-up' };
            const colors: any = { 'TOTAL PIPELINE': '#3B82F6', 'ENGAGEMENT': '#1DB954', 'CONVERSIONS': '#F59E0B', 'ACTIVITY': '#8B5CF6' };
            
            return stats.kpiCards.map((k: any) => ({
                label: k.label,
                val: k.val,
                sub: k.sub,
                icon: icons[k.label] || 'analytics',
                color: colors[k.label] || theme.primary
            }));
        }
        return [
            { label: 'EFFICIENCY', val: '—', sub: 'Syncing...', icon: 'flash', color: '#1DB954' },
            { label: 'MATCH RATE', val: '—', sub: 'Syncing...', icon: 'git-network', color: theme.primary },
            { label: 'COST / LEAD', val: '—', sub: 'Syncing...', icon: 'cash', color: '#F59E0B' },
            { label: 'ROI INDEX', val: '—', sub: 'Syncing...', icon: 'trending-up', color: '#8B5CF6' }
        ];
    }, [stats, theme.primary]);

    const rawReportList = Array.isArray(reports)
        ? reports
        : Array.isArray(reports?.data)
        ? reports.data
        : [];
    const reportList = debouncedCampaignSearch
        ? campaignsRegistry.map((c: any) => ({
              id: c._id || c.id,
              name: c.name,
              status: c.status || 'Active',
              sent: c.metrics?.sent ?? 0,
              delivered: c.metrics?.delivered ?? 0,
              read: c.metrics?.read ?? 0,
          }))
        : rawReportList.length > 0
        ? rawReportList
        : campaignsRegistry.map((c: any) => ({
              id: c._id || c.id,
              name: c.name,
              status: c.status || 'Active',
              sent: c.metrics?.sent ?? 0,
              delivered: c.metrics?.delivered ?? 0,
              read: c.metrics?.read ?? 0,
          }));
    const scheduledList = [
        ...(Array.isArray(scheduled?.delayed) ? scheduled.delayed : []),
        ...(Array.isArray(scheduled?.repeatable) ? scheduled.repeatable : []),
    ];
    const smsDisplayStatus = (() => {
        const rawBal = smsStatus?.balance;
        if (rawBal !== null && rawBal !== undefined && rawBal !== '') {
            if (typeof rawBal === 'object') {
                return String(rawBal.Balance ?? rawBal.balance ?? smsStatus?.status ?? 'Connected');
            }
            return String(rawBal);
        }
        return String(smsStatus?.status || 'Connected');
    })();

    const isInitialSkeleton = loading && !stats && reportList.length === 0;

    return (
        <View style={{ flex: 1, backgroundColor: isDark ? theme.background : '#F8FAFC' }}>
            <StatusBar barStyle="light-content" backgroundColor={accents.heroBg} />

            {/* Deep Navy Hero Header matching Lead/Contact Details UI */}
            <View style={[styles.heroWrapper, { backgroundColor: accents.heroBg }]}>
                <SafeAreaView style={[styles.navyHero, { backgroundColor: accents.heroBg }]} edges={['top', 'left', 'right']}>
                    <View style={[styles.heroGlow, { backgroundColor: accents.heroGlow }]} pointerEvents="none" />

                    <View style={styles.headerTop}>
                        <View style={{ flex: 1 }}>
                            <View style={styles.headerTitleLine}>
                                <Text style={styles.title}>Marketing OS</Text>
                                <View style={styles.whiteCountBadge}>
                                    <Text style={[styles.whiteCountBadgeText, { color: accents.heroBg }]}>{reportList.length}</Text>
                                </View>
                            </View>
                            <Text style={styles.subtitle}>Real-time AI Command Center</Text>
                        </View>

                        <View style={styles.headerRightBtns}>
                            <TouchableOpacity
                                onPress={onRefresh}
                                style={styles.heroIconBtn}
                                accessibilityRole="button"
                                accessibilityLabel="Refresh marketing stats"
                            >
                                <Ionicons name="refresh-outline" size={18} color="#E2E8F0" />
                            </TouchableOpacity>
                            <TouchableOpacity
                                onPress={() => setShowForm(true)}
                                style={[styles.heroIconBtn, { backgroundColor: accents.primary }]}
                                accessibilityRole="button"
                                accessibilityLabel="Launch campaign"
                            >
                                <Ionicons name="rocket" size={18} color="#FFFFFF" />
                            </TouchableOpacity>
                        </View>
                    </View>

                    {/* Hero AI Auto-Pilot Signal */}
                    <View style={styles.heroSignalPill}>
                        <View style={styles.pulseDot} />
                        <Text style={styles.heroSignalText}>AI AUTO-PILOT IS ORCHESTRATING CAMPAIGNS</Text>
                    </View>

                    <View style={styles.heroSearchBar}>
                        <Ionicons name="search" size={16} color="#94A3B8" />
                        <TextInput
                            style={styles.heroSearchInput}
                            placeholder="Search campaigns, templates, subjects..."
                            placeholderTextColor="#94A3B8"
                            value={campaignSearch}
                            onChangeText={setCampaignSearch}
                        />
                        {searchingCampaigns && <ActivityIndicator size="small" color={accents.primary} style={{ marginRight: 6 }} />}
                        {campaignSearch.length > 0 && (
                            <TouchableOpacity onPress={() => setCampaignSearch('')} accessibilityLabel="Clear campaign search">
                                <Ionicons name="close-circle" size={16} color="#94A3B8" />
                            </TouchableOpacity>
                        )}
                    </View>
                </SafeAreaView>

                {/* Clean Underline Segment Tabs matching DetailHeroHeader */}
                <View
                    style={[
                        styles.tabsSurface,
                        {
                            backgroundColor: isDark ? theme.card : '#FFFFFF',
                            borderBottomColor: theme.border,
                        },
                    ]}
                >
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsScroll}>
                        {[
                            { key: 'overview', label: 'Overview' },
                            { key: 'reports', label: `Campaigns (${reportList.length})` },
                            { key: 'scheduled', label: `Scheduled (${scheduledList.length})` },
                        ].map((tab) => {
                            const isActive = activeTab === tab.key;
                            const activeColor = accents.primary;
                            const inactiveColor = isDark ? theme.textSecondary : '#475569';
                            return (
                                <TouchableOpacity
                                    key={tab.key}
                                    style={[
                                        styles.tabItem,
                                        isActive && { borderBottomColor: activeColor },
                                    ]}
                                    onPress={() => setActiveTab(tab.key as any)}
                                    activeOpacity={0.75}
                                >
                                    <Text
                                        style={[
                                            styles.tabLabel,
                                            { color: isActive ? activeColor : inactiveColor },
                                            isActive && styles.tabLabelActive,
                                        ]}
                                    >
                                        {tab.label}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>
                </View>
            </View>

            <ScrollView
                style={styles.container}
                contentContainerStyle={styles.content}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={accents.primary} />}
            >
                {isInitialSkeleton ? (
                    <ListSkeleton count={4} variant="card" />
                ) : (
                <Animated.View style={{ opacity: fadeAnim }}>
                    {activeTab === 'overview' && (
                        <>
                            {/* Top Stats Ribbon */}
                            <View style={styles.kpiGrid}>
                                {kpis.map((kpi: any, i: number) => (
                                    <View
                                        key={i}
                                        style={[
                                            styles.kpiCard,
                                            {
                                                width: (appWidth - 30) / 2,
                                                backgroundColor: isDark ? theme.card : '#FFFFFF',
                                                borderColor: theme.border,
                                            },
                                        ]}
                                    >
                                        <View style={[styles.kpiIconBox, { backgroundColor: kpi.color + '15' }]}>
                                            <Ionicons name={kpi.icon as any} size={15} color={kpi.color} />
                                        </View>
                                        <Text style={[styles.kpiLabel, { color: theme.textSecondary }]}>{kpi.label}</Text>
                                        <Text style={[styles.kpiVal, { color: theme.text }]}>{kpi.val}</Text>
                                        <Text style={[styles.kpiSub, { color: kpi.color }]}>{kpi.sub}</Text>
                                    </View>
                                ))}
                            </View>

                            {/* Quick Launch CTA */}
                            <TouchableOpacity
                                style={[styles.launchBanner, { backgroundColor: accents.heroBg, borderColor: accents.borderFocus }]}
                                onPress={() => setShowForm(true)}
                                activeOpacity={0.85}
                            >
                                <View style={styles.launchInfo}>
                                    <View style={styles.launchBadge}>
                                        <Ionicons name="flash" size={11} color={accents.primary} />
                                        <Text style={styles.launchBadgeText}>OMNICHANNEL ENGINE</Text>
                                    </View>
                                    <Text style={styles.launchTitle}>LAUNCH NEW CAMPAIGN</Text>
                                    <Text style={styles.launchSub}>Target leads via SMS, WhatsApp & Email</Text>
                                </View>
                                <View style={styles.launchArrowBtn}>
                                    <Ionicons name="chevron-forward" size={20} color="#FFFFFF" />
                                </View>
                            </TouchableOpacity>

                            {/* Omnichannel Command Center */}
                            <View
                                style={[
                                    styles.card,
                                    {
                                        backgroundColor: isDark ? theme.card : '#FFFFFF',
                                        borderColor: theme.border,
                                    },
                                ]}
                            >
                                <View style={styles.sectionHeaderRow}>
                                    <View style={styles.sectionTitleGroup}>
                                        <View style={[styles.sectionIconBadge, { backgroundColor: accents.primary + '15' }]}>
                                            <Ionicons name="radio-outline" size={15} color={accents.primary} />
                                        </View>
                                        <Text style={[styles.sectionTitle, { color: theme.text }]}>Omnichannel Command</Text>
                                    </View>
                                </View>
                                <View style={styles.channelRow}>
                                    {[
                                        {
                                            n: 'WhatsApp',
                                            i: 'logo-whatsapp',
                                            c: '#1DB954',
                                            s: stats?.waMetrics
                                                ? `${((stats.waMetrics.read / (stats.waMetrics.sent || 1)) * 100).toFixed(0)}% Read`
                                                : (telemetry?.channels?.find((ch: any) => String(ch.name || ch.id || '').toLowerCase().includes('whatsapp'))?.status || 'Disconnected')
                                        },
                                        {
                                            n: 'SMS (DLT)',
                                            i: 'chatbubble-ellipses',
                                            c: '#3B82F6',
                                            s: smsStatus?.success
                                                ? smsDisplayStatus
                                                : (telemetry?.smsHub?.credits != null ? `${telemetry.smsHub.credits} Credits` : smsDisplayStatus)
                                        },
                                        {
                                            n: 'Email',
                                            i: 'mail',
                                            c: '#F59E0B',
                                            s: telemetry?.emailHub?.verifiedSubscribers != null
                                                ? `${telemetry.emailHub.verifiedSubscribers} Subscribers`
                                                : (telemetry?.emailHub?.status || 'Checking...')
                                        },
                                        {
                                            n: 'RCS',
                                            i: 'flash',
                                            c: '#8B5CF6',
                                            s: telemetry?.rcsHub?.status || 'Unavailable'
                                        }
                                    ].map((ch, i) => (
                                        <View
                                            key={i}
                                            style={[
                                                styles.channelItem,
                                                {
                                                    backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC',
                                                    borderColor: theme.border,
                                                },
                                            ]}
                                        >
                                            <View style={[styles.channelIcon, { backgroundColor: ch.c + '15' }]}>
                                                <Ionicons name={ch.i as any} size={18} color={ch.c} />
                                            </View>
                                            <Text style={[styles.channelName, { color: theme.text }]} numberOfLines={1}>{ch.n}</Text>
                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: ch.c }} />
                                                <Text style={[styles.channelStatus, { color: theme.textSecondary }]} numberOfLines={1}>{ch.s}</Text>
                                            </View>
                                        </View>
                                    ))}
                                </View>
                            </View>

                            {liveBroadcasts.length > 0 && (
                                <View style={[styles.card, { backgroundColor: isDark ? theme.card : '#FFFFFF', borderColor: theme.border }]}>
                                    <View style={styles.sectionHeaderRow}>
                                        <View style={styles.sectionTitleGroup}>
                                            <View style={[styles.sectionIconBadge, { backgroundColor: '#22C55E15' }]}>
                                                <Ionicons name="pulse" size={15} color="#22C55E" />
                                            </View>
                                            <Text style={[styles.sectionTitle, { color: theme.text }]}>Live Broadcast Queue</Text>
                                            <Text style={[styles.sectionCount, { color: theme.textSecondary }]}>{liveBroadcasts.length}</Text>
                                        </View>
                                    </View>
                                    {liveBroadcasts.slice(0, 4).map((b: any, i: number) => {
                                        const cId = b.campaignId || b._id || b.id;
                                        return (
                                            <View key={cId || i} style={[styles.campCard, { backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC', borderColor: theme.border }]}>
                                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                                                    <Text style={[styles.campName, { color: theme.text, flex: 1 }]} numberOfLines={1}>
                                                        {(() => {
                                                            const raw = String(b.name || b.title || '').trim();
                                                            if (!raw || /:\s*undefined$/i.test(raw) || /^undefined$/i.test(raw)) {
                                                                return b.dealTitle || 'Omnichannel Broadcast';
                                                            }
                                                            return raw;
                                                        })()}
                                                    </Text>
                                                    <Text style={{ fontSize: 10, fontWeight: '800', color: accents.primary }}>{String(b.status || 'ACTIVE').toUpperCase()}</Text>
                                                </View>
                                                <Text style={[styles.campMeta, { color: theme.textSecondary, marginBottom: 8 }]}>
                                                    Sent: {b.sentCount ?? b.sent ?? 0}/{b.totalRecipients ?? b.total ?? 0} • Failed: {b.failedCount ?? 0}
                                                </Text>
                                                {cId && typeof marketingService.controlBroadcast === 'function' && (
                                                    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                                                        {(['pause', 'resume', 'retry-failed', 'cancel'] as const).map(act => (
                                                            <TouchableOpacity
                                                                key={act}
                                                                onPress={async () => {
                                                                    try {
                                                                        await marketingService.controlBroadcast(String(cId), act);
                                                                        fetchData();
                                                                    } catch {
                                                                        universalAlert('Action Failed', `Could not ${act} broadcast.`);
                                                                    }
                                                                }}
                                                                style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: act === 'cancel' ? '#FEE2E2' : accents.primaryTint }}
                                                            >
                                                                <Text style={{ fontSize: 10, fontWeight: '800', color: act === 'cancel' ? '#DC2626' : accents.primary }}>{act.toUpperCase()}</Text>
                                                            </TouchableOpacity>
                                                        ))}
                                                    </View>
                                                )}
                                            </View>
                                        );
                                    })}
                                </View>
                            )}
                        </>
                    )}

                    {/* Campaign Performance Reports */}
                    {(activeTab === 'overview' || activeTab === 'reports') && (
                        <View
                            style={[
                                styles.card,
                                {
                                    backgroundColor: isDark ? theme.card : '#FFFFFF',
                                    borderColor: theme.border,
                                },
                            ]}
                        >
                            <View style={styles.sectionHeaderRow}>
                                <View style={styles.sectionTitleGroup}>
                                    <View style={[styles.sectionIconBadge, { backgroundColor: '#10B98115' }]}>
                                        <Ionicons name="bar-chart-outline" size={15} color="#10B981" />
                                    </View>
                                    <Text style={[styles.sectionTitle, { color: theme.text }]}>Recent Campaign Performance</Text>
                                    <Text style={[styles.sectionCount, { color: theme.textSecondary }]}>{reportList.length}</Text>
                                </View>
                            </View>

                            {reportList.map((camp: any) => {
                                const unread = Math.max(0, (camp.delivered || 0) - (camp.read || 0));
                                const readRate = camp.sent > 0 ? Math.round((camp.read / camp.sent) * 100) : 0;

                                return (
                                    <TouchableOpacity
                                        key={camp.id}
                                        onPress={async () => {
                                            setSelectedCampaignDetail(camp);
                                            const runId = String(camp?.id || "");
                                            if (
                                                !debouncedCampaignSearch &&
                                                typeof marketingService.getCampaignRunMetrics === 'function' &&
                                                /^[a-f\d]{24}$/i.test(runId)
                                            ) {
                                                try {
                                                    const mRes = await marketingService.getCampaignRunMetrics(runId);
                                                    if (mRes?.data || mRes?.metrics) {
                                                        setSelectedCampaignDetail({ ...camp, metrics: mRes.data || mRes.metrics });
                                                    }
                                                } catch {
                                                    // Keep summary card data
                                                }
                                            }
                                        }}
                                        style={[
                                            styles.campCard,
                                            {
                                                backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC',
                                                borderColor: theme.border,
                                            },
                                        ]}
                                    >
                                        <View style={styles.campHeader}>
                                            <View style={{ flex: 1 }}>
                                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                                                    <Text style={[styles.campName, { color: theme.text }]} numberOfLines={1}>{camp.name}</Text>
                                                    <View style={[styles.statusBadge, { backgroundColor: camp.status === 'Completed' ? '#10B98118' : accents.primaryTint }]}>
                                                        <Text style={[styles.statusText, { color: camp.status === 'Completed' ? '#059669' : accents.primary }]}>
                                                            {camp.status?.toUpperCase()}
                                                        </Text>
                                                    </View>
                                                </View>
                                                <Text style={[styles.campMeta, { color: theme.textSecondary }]}>
                                                    Sent: {camp.sent} • Del: {camp.delivered} • <Text style={{ color: accents.primary, fontWeight: '700' }}>Read: {camp.read}</Text> • <Text style={{ color: '#EF4444', fontWeight: '700' }}>Unread: {unread}</Text>
                                                </Text>
                                            </View>
                                            <View style={styles.convBox}>
                                                <Text style={[styles.convVal, { color: isDark ? theme.text : accents.heroBg }]}>{readRate}%</Text>
                                                <Text style={[styles.convLabel, { color: theme.textSecondary }]}>READ RATE</Text>
                                            </View>
                                        </View>
                                        <View style={[styles.progressBarBg, { backgroundColor: theme.border }]}>
                                            <View style={[styles.progressBar, { width: `${readRate}%`, backgroundColor: accents.primary }]} />
                                        </View>
                                    </TouchableOpacity>
                                );
                            })}
                            {reportList.length === 0 && (
                                <View style={styles.emptyBox}>
                                    <Ionicons name="document-text-outline" size={34} color={theme.textSecondary + '60'} />
                                    <Text style={{ color: theme.textSecondary, marginTop: 8, fontSize: 13, fontWeight: '600' }}>No campaign history found.</Text>
                                </View>
                            )}
                            {campaignHasMore && (
                                <TouchableOpacity
                                    onPress={() => fetchCampaignList(campaignPage + 1, true)}
                                    disabled={loadingMoreCampaigns}
                                    style={{
                                        alignItems: 'center',
                                        paddingVertical: 11,
                                        borderRadius: 10,
                                        borderWidth: 1,
                                        borderColor: theme.border,
                                        marginTop: 8,
                                    }}
                                >
                                    {loadingMoreCampaigns ? (
                                        <ActivityIndicator size="small" color={accents.primary} />
                                    ) : (
                                        <Text style={{ fontSize: 12.5, fontWeight: '700', color: accents.primary }}>Load More Campaigns</Text>
                                    )}
                                </TouchableOpacity>
                            )}
                        </View>
                    )}

                    {/* Scheduled Orchestrations */}
                    {((activeTab === 'overview' && scheduledList.length > 0) || activeTab === 'scheduled') && (
                        <View
                            style={[
                                styles.card,
                                {
                                    backgroundColor: isDark ? theme.card : '#FFFFFF',
                                    borderColor: theme.border,
                                },
                            ]}
                        >
                            <View style={styles.sectionHeaderRow}>
                                <View style={styles.sectionTitleGroup}>
                                    <View style={[styles.sectionIconBadge, { backgroundColor: '#8B5CF615' }]}>
                                        <Ionicons name="calendar-outline" size={15} color="#8B5CF6" />
                                    </View>
                                    <Text style={[styles.sectionTitle, { color: theme.text }]}>Scheduled Orchestrations</Text>
                                    <Text style={[styles.sectionCount, { color: theme.textSecondary }]}>{scheduledList.length}</Text>
                                </View>
                            </View>
                            {scheduledList.length === 0 ? (
                                <View style={styles.emptyBox}>
                                    <Ionicons name="calendar-clear-outline" size={34} color={theme.textSecondary + '60'} />
                                    <Text style={{ color: theme.textSecondary, marginTop: 8, fontSize: 13, fontWeight: '600' }}>No scheduled orchestrations.</Text>
                                </View>
                            ) : (
                                scheduledList.map((s: any) => (
                                    <View
                                        key={s.id}
                                        style={[
                                            styles.scheduleCard,
                                            {
                                                backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC',
                                                borderColor: theme.border,
                                            },
                                        ]}
                                    >
                                        <View style={styles.scheduleInfo}>
                                            <Text style={[styles.scheduleName, { color: theme.text }]}>
                                                {s.name && s.name !== 'Untitled' ? s.name : (s.subject || s.channel ? `${s.channel || 'Omnichannel'} Campaign` : 'Scheduled Campaign')}
                                            </Text>
                                            <Text style={[styles.scheduleMeta, { color: theme.textSecondary }]}>
                                                {s.type === 'repeatable' ? `Cron: ${s.cron}` : `Time: ${new Date(s.scheduledAt).toLocaleString()}`}
                                            </Text>
                                        </View>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                            <View style={[styles.statusBadge, { backgroundColor: '#8B5CF618' }]}>
                                                <Text style={[styles.statusText, { color: '#7C3AED' }]}>{s.type === 'repeatable' ? 'RECURRING' : 'PENDING'}</Text>
                                            </View>
                                            {typeof marketingService.cancelScheduledCampaign === 'function' && (
                                                <TouchableOpacity
                                                    onPress={async () => {
                                                        try {
                                                            await marketingService.cancelScheduledCampaign(String(s.id));
                                                            fetchData();
                                                        } catch {
                                                            universalAlert('Error', 'Could not cancel scheduled item.');
                                                        }
                                                    }}
                                                    style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: '#FEE2E2' }}
                                                >
                                                    <Text style={{ fontSize: 10, fontWeight: '800', color: '#DC2626' }}>CANCEL</Text>
                                                </TouchableOpacity>
                                            )}
                                        </View>
                                    </View>
                                ))
                            )}
                        </View>
                    )}

                    <View style={{ height: 100 }} />
                </Animated.View>
                )}
            </ScrollView>

            {/* Campaign Run Metrics Drilldown Modal */}
            <Modal visible={!!selectedCampaignDetail} transparent animationType="fade" onRequestClose={() => setSelectedCampaignDetail(null)}>
                <Pressable style={styles.modalOverlay} onPress={() => setSelectedCampaignDetail(null)}>
                    <View style={[styles.formSheet, { backgroundColor: theme.card, padding: 20 }]}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                            <Text style={{ fontSize: 17, fontWeight: '800', color: theme.text, flex: 1 }}>{selectedCampaignDetail?.name || 'Campaign Run'}</Text>
                            <TouchableOpacity onPress={() => setSelectedCampaignDetail(null)}>
                                <Ionicons name="close" size={22} color={theme.textSecondary} />
                            </TouchableOpacity>
                        </View>
                        <Text style={{ fontSize: 13, color: theme.textSecondary, marginBottom: 8 }}>
                            Status: {selectedCampaignDetail?.status || 'Completed'}
                        </Text>
                        <Text style={{ fontSize: 13, color: theme.text, fontWeight: '700' }}>
                            Sent: {selectedCampaignDetail?.sent ?? 0} • Delivered: {selectedCampaignDetail?.delivered ?? 0} • Read: {selectedCampaignDetail?.read ?? 0}
                        </Text>
                    </View>
                </Pressable>
            </Modal>

            {/* SENIOR PROFESSIONAL CAMPAIGN ORCHESTRATION FORM */}
            <Modal
                visible={showForm}
                animationType="slide"
                transparent={true}
                onRequestClose={() => setShowForm(false)}
            >
                <KeyboardAvoidingView 
                    behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                    style={{ flex: 1 }}
                >
                    <Pressable style={styles.modalOverlay} onPress={() => setShowForm(false)}>
                        <Pressable style={[styles.formSheet, { backgroundColor: theme.card }]}>
                            <View style={[styles.sheetHeader, { backgroundColor: accents.primaryTint, borderBottomWidth: 1, borderBottomColor: accents.primary + '30' }]}>
                                <View style={styles.sheetIndicatorRow}>
                                    <View style={[styles.sheetIndicator, { backgroundColor: accents.primary + '40' }]} />
                                    <TouchableOpacity
                                        onPress={() => setShowForm(false)}
                                        style={[styles.closeBtn, { backgroundColor: accents.primary + '20' }]}
                                    >
                                        <Ionicons name="close" size={20} color={accents.primary} />
                                    </TouchableOpacity>
                                </View>
                                <Text style={[styles.sheetTitle, { color: isDark ? '#FFFFFF' : '#0F172A' }]}>Campaign Engine v4.0</Text>
                                <Text style={[styles.sheetSub, { color: isDark ? '#CBD5E1' : '#475569' }]}>360° CRM Orchestration • Meta Verified Ready</Text>
                            </View>

                            <ScrollView style={{ padding: 20 }} showsVerticalScrollIndicator={false}>
                                {/* Step 1: Identity */}
                                <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>CAMPAIGN IDENTITY</Text>
                                <TextInput 
                                    style={[styles.textInput, { backgroundColor: theme.background, color: theme.text, borderColor: theme.border }]}
                                    placeholder="e.g. Sector 7 Plot Blast"
                                    placeholderTextColor={theme.textSecondary + '80'}
                                    value={form.name}
                                    onChangeText={(t) => setForm({...form, name: t})}
                                />

                                {/* Step 2: Audience Source */}
                                <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>SMART AUDIENCE SOURCE</Text>
                                <View style={styles.formGrid}>
                                    {[
                                        { id: 'Lead', n: 'Leads', i: '🎯' },
                                        { id: 'Contact', n: 'Contacts', i: '👤' },
                                        { id: 'Deal', n: 'Deals', i: '🤝' },
                                        { id: 'Inventory', n: 'Inventory', i: '🏢' },
                                        { id: 'Excel', n: 'Import', i: '📤' }
                                    ].map(s => (
                                        <TouchableOpacity 
                                            key={s.id}
                                            style={[
                                                styles.sourceChip, 
                                                { width: (appWidth - 60) / 5, backgroundColor: theme.background, borderColor: theme.border },
                                                form.source === s.id && { backgroundColor: theme.primary + '20', borderColor: theme.primary }
                                            ]}
                                            onPress={() => s.id === 'Excel' ? handleFileUpload() : setForm({...form, source: s.id})}
                                        >
                                            <Text style={{ fontSize: 20 }}>{s.i}</Text>
                                            <Text style={[styles.typeChipText, { color: form.source === s.id ? theme.primary : theme.text }]}>{s.n}</Text>
                                        </TouchableOpacity>
                                    ))}
                                </View>

                                {/* Step 3: Contextual Filters */}
                                <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>AUDIENCE FILTERS & CONTROL</Text>
                                <View style={[styles.filterContainer, { backgroundColor: theme.background, borderColor: theme.border }]}>
                                    {form.source === 'Lead' && (
                                        <View style={styles.filterGrid}>
                                            <TouchableOpacity style={styles.filterPill} onPress={() => setActiveFilterModal('leadStatus')}>
                                                <Text style={[styles.filterPillText, { color: theme.textSecondary }]}>Stage: </Text>
                                                <Text style={[styles.filterPillVal, { color: theme.text }]}>{form.filters.status === 'all' ? 'All' : 'Selected'}</Text>
                                            </TouchableOpacity>
                                            <TouchableOpacity style={styles.filterPill} onPress={() => setActiveFilterModal('projects')}>
                                                <Text style={[styles.filterPillText, { color: theme.textSecondary }]}>Project: </Text>
                                                <Text style={[styles.filterPillVal, { color: theme.text }]}>{form.filters.project === 'all' ? 'All' : 'Selected'}</Text>
                                            </TouchableOpacity>
                                            <TouchableOpacity style={styles.filterPill} onPress={() => setActiveFilterModal('leadSource')}>
                                                <Text style={[styles.filterPillText, { color: theme.textSecondary }]}>Source: </Text>
                                                <Text style={[styles.filterPillVal, { color: theme.text }]}>{form.filters.source === 'all' ? 'All' : 'Selected'}</Text>
                                            </TouchableOpacity>
                                            <TouchableOpacity style={styles.filterPill}>
                                                <Text style={[styles.filterPillText, { color: theme.textSecondary }]}>Recency: </Text>
                                                <Text style={[styles.filterPillVal, { color: theme.text }]}>Any</Text>
                                            </TouchableOpacity>
                                        </View>
                                    )}

                                    {form.source === 'Deal' && (
                                        <View style={styles.filterGrid}>
                                            <TouchableOpacity style={styles.filterPill} onPress={() => setActiveFilterModal('dealStage')}>
                                                <Text style={[styles.filterPillText, { color: theme.textSecondary }]}>Stage: </Text>
                                                <Text style={[styles.filterPillVal, { color: theme.text }]}>{form.filters.stage === 'all' ? 'All' : 'Selected'}</Text>
                                            </TouchableOpacity>
                                            <TouchableOpacity style={styles.filterPill}>
                                                <Text style={[styles.filterPillText, { color: theme.textSecondary }]}>Party: </Text>
                                                <Text style={[styles.filterPillVal, { color: theme.text }]}>All</Text>
                                            </TouchableOpacity>
                                        </View>
                                    )}
                                    {form.source === 'Inventory' && (
                                        <View style={styles.filterGrid}>
                                            <TouchableOpacity style={styles.filterPill} onPress={() => setActiveFilterModal('categories')}>
                                                <Text style={[styles.filterPillText, { color: theme.textSecondary }]}>Category: </Text>
                                                <Text style={[styles.filterPillVal, { color: theme.text }]}>
                                                    {form.filters.category === 'all' ? 'All' : (getLookupValue('Category', form.filters.category) || 'Selected')}
                                                </Text>
                                            </TouchableOpacity>
                                            <TouchableOpacity style={styles.filterPill} onPress={() => setActiveFilterModal('subCategories')}>
                                                <Text style={[styles.filterPillText, { color: theme.textSecondary }]}>Sub: </Text>
                                                <Text style={[styles.filterPillVal, { color: theme.text }]}>
                                                    {form.filters.subCategory === 'all' ? 'All' : (getLookupValue('SubCategory', form.filters.subCategory) || 'Selected')}
                                                </Text>
                                            </TouchableOpacity>
                                            <View style={{ width: '100%', flexDirection: 'row', gap: 10, marginTop: 5 }}>
                                                <TextInput 
                                                    style={[styles.miniInput, { backgroundColor: theme.card, color: theme.text, borderColor: theme.border }]}
                                                    placeholder="Min Price"
                                                    placeholderTextColor={theme.textSecondary + '80'}
                                                    keyboardType="numeric"
                                                    value={form.filters.minPrice}
                                                    onChangeText={(t) => setForm({...form, filters: {...form.filters, minPrice: t}})}
                                                />
                                                <TextInput 
                                                    style={[styles.miniInput, { backgroundColor: theme.card, color: theme.text, borderColor: theme.border }]}
                                                    placeholder="Max Price"
                                                    placeholderTextColor={theme.textSecondary + '80'}
                                                    keyboardType="numeric"
                                                    value={form.filters.maxPrice}
                                                    onChangeText={(t) => setForm({...form, filters: {...form.filters, maxPrice: t}})}
                                                />
                                            </View>
                                        </View>
                                    )}

                                    {form.source === 'Excel' && (
                                        <View style={{ gap: 10 }}>
                                            <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: theme.primary + '08', padding: 15, borderRadius: 16, borderStyle: 'dashed', borderWidth: 1, borderColor: theme.primary + '40' }}>
                                                <Ionicons name="document-attach" size={24} color={theme.primary} style={{ marginRight: 12 }} />
                                                <View style={{ flex: 1 }}>
                                                    <Text style={{ color: theme.text, fontWeight: '800', fontSize: 13 }}>{form.fileName || 'Select External Dataset'}</Text>
                                                    <Text style={{ color: theme.textSecondary, fontSize: 11, marginTop: 2 }}>
                                                        {form.tempCount ? `${form.tempCount} contacts identified` : 'Supports .csv, .xlsx, .xls'}
                                                    </Text>
                                                </View>
                                                <TouchableOpacity 
                                                    onPress={handleFileUpload} 
                                                    style={{ backgroundColor: theme.primary, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10 }}
                                                    disabled={isImporting}
                                                >
                                                    {isImporting ? (
                                                        <ActivityIndicator size="small" color="#fff" />
                                                    ) : (
                                                        <Text style={{ color: '#fff', fontSize: 11, fontWeight: '900' }}>{form.fileName ? 'CHANGE' : 'BROWSE'}</Text>
                                                    )}
                                                </TouchableOpacity>
                                            </View>

                                            {importHeaders.length > 0 && form.tempCount > 0 && (
                                                <View style={{ backgroundColor: theme.card, padding: 15, borderRadius: 16, borderWidth: 1, borderColor: theme.border }}>
                                                    <Text style={{ color: theme.text, fontSize: 10, fontWeight: '900', marginBottom: 12, opacity: 0.7 }}>⚙️ COLUMN MAPPING (MANUAL OVERRIDE)</Text>
                                                    <View style={{ flexDirection: 'row', gap: 8 }}>
                                                        {['name', 'mobile', 'email'].map((key) => (
                                                            <View key={key} style={{ flex: 1 }}>
                                                                <Text style={{ color: theme.textSecondary, fontSize: 9, fontWeight: '800', marginBottom: 5 }}>{key.toUpperCase()}</Text>
                                                                <View style={{ backgroundColor: theme.background, borderRadius: 8, borderWidth: 1, borderColor: theme.border, height: 36, justifyContent: 'center' }}>
                                                                    <TextInput 
                                                                        style={{ color: theme.text, fontSize: 10, paddingHorizontal: 8, fontWeight: '700' }}
                                                                        placeholder="Auto"
                                                                        placeholderTextColor={theme.textSecondary + '60'}
                                                                        value={form.mapping[key]}
                                                                        onChangeText={(v) => setForm({...form, mapping: {...form.mapping, [key]: v}})}
                                                                    />
                                                                </View>
                                                            </View>
                                                        ))}
                                                    </View>
                                                    <Text style={{ color: theme.textSecondary, fontSize: 9, marginTop: 10, fontStyle: 'italic' }}>Tip: Enter the exact column name from your file to override auto-matching.</Text>
                                                </View>
                                            )}
                                        </View>
                                    )}

                                    <View style={[styles.audiencePill, { backgroundColor: '#35b97a20', borderColor: '#35b97a40', marginTop: 10 }]}>
                                        <Ionicons name="people" size={14} color="#35b97a" style={{ marginRight: 6 }} />
                                        <Text style={{ color: '#35b97a', fontSize: 11, fontWeight: '900' }}>
                                            {isCounting ? 'SYNCING...' : `${audienceCount.toLocaleString()} TARGET RECIPIENTS`}
                                        </Text>
                                    </View>
                                </View>

                                {/* Step 4: Channel Selector */}
                                <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>ORCHESTRATION CHANNEL</Text>
                                <View style={styles.formGrid}>
                                    {['WhatsApp', 'SMS', 'Email'].map(ch => (
                                        <TouchableOpacity 
                                            key={ch}
                                            style={[
                                                styles.typeChip, 
                                                { backgroundColor: theme.background, borderColor: theme.border },
                                                form.channel === ch && { backgroundColor: theme.primary + '20', borderColor: theme.primary }
                                            ]}
                                            onPress={() => setForm({...form, channel: ch})}
                                        >
                                            <Ionicons 
                                                name={ch === 'WhatsApp' ? 'logo-whatsapp' : (ch === 'SMS' ? 'chatbubble-ellipses' : 'mail')} 
                                                size={16} 
                                                color={form.channel === ch ? theme.primary : theme.textSecondary} 
                                            />
                                            <Text style={[styles.typeChipText, { color: form.channel === ch ? theme.primary : theme.textSecondary }]}>{ch}</Text>
                                        </TouchableOpacity>
                                    ))}
                                </View>

                                {/* Step 5: Templates / Content */}
                                {(form.channel === 'WhatsApp' || form.channel === 'SMS' || form.channel === 'Email') && (
                                    <>
                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>{form.channel.toUpperCase() === 'WHATSAPP' ? 'META VERIFIED' : 'DLT'} TEMPLATE</Text>
                                            <TouchableOpacity onPress={fetchTemplates} style={{ marginTop: 10 }}>
                                                <Ionicons name="refresh" size={14} color={theme.primary} />
                                            </TouchableOpacity>
                                        </View>
                                        {isLoadingTemplates ? (
                                            <ActivityIndicator color={theme.primary} style={{ marginVertical: 10 }} />
                                        ) : (
                                            <ScrollView 
                                                horizontal 
                                                showsHorizontalScrollIndicator={false} 
                                                style={{ marginBottom: 10 }}
                                                contentContainerStyle={{ paddingRight: 20 }}
                                            >
                                                {templates.map((t, i) => (
                                                    <TouchableOpacity 
                                                        key={i}
                                                        style={[
                                                            styles.templateChip,
                                                            { backgroundColor: theme.background, borderColor: theme.border },
                                                            form.templateId === (t.id || t.name) && { borderColor: theme.primary, backgroundColor: theme.primary + '10' }
                                                        ]}
                                                        onPress={() => {
                                                            const bodyContent = t.body || t.content || t.message || '';
                                                            setForm({
                                                                ...form, 
                                                                templateId: t.id || t.name,
                                                                content: bodyContent
                                                            });
                                                        }}
                                                    >
                                                        <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }} numberOfLines={1}>{t.name}</Text>
                                                        <Text numberOfLines={2} style={{ color: theme.textSecondary, fontSize: 10, marginTop: 4 }}>{t.body || t.content || t.message || 'Template message content...'}</Text>
                                                    </TouchableOpacity>
                                                ))}
                                                {templates.length === 0 && <Text style={{ color: theme.textSecondary, fontSize: 12, marginVertical: 10 }}>No templates found. Click refresh.</Text>}
                                            </ScrollView>
                                        )}
                                    </>
                                )}

                                {form.channel === 'Email' && (
                                    <>
                                        <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>EMAIL SUBJECT</Text>
                                        <TextInput 
                                            style={[styles.textInput, { backgroundColor: theme.background, color: theme.text, borderColor: theme.border }]}
                                            placeholder="Catchy subject line..."
                                            placeholderTextColor={theme.textSecondary + '80'}
                                            value={form.subject}
                                            onChangeText={(t) => setForm({...form, subject: t})}
                                        />
                                    </>
                                )}

                                <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>MESSAGE CONTENT</Text>
                                <TextInput 
                                    style={[styles.textInput, { backgroundColor: theme.background, color: theme.text, borderColor: theme.border, height: 100, textAlignVertical: 'top' }]}
                                    placeholder="Write your campaign message here..."
                                    placeholderTextColor={theme.textSecondary + '80'}
                                    multiline
                                    value={form.content}
                                    onChangeText={(t) => setForm({...form, content: t})}
                                />

                                {/* Step 6: Scheduling */}
                                <View style={[styles.scheduleContainer, { backgroundColor: theme.background, borderColor: theme.border }]}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                            <Ionicons name="calendar-outline" size={18} color={form.isScheduled ? theme.primary : theme.textSecondary} />
                                            <Text style={{ color: theme.text, fontWeight: '700', fontSize: 13 }}>Schedule Campaign</Text>
                                        </View>
                                        <TouchableOpacity 
                                            onPress={() => setForm({...form, isScheduled: !form.isScheduled})}
                                            style={[styles.toggle, { backgroundColor: form.isScheduled ? theme.primary : theme.border }]}
                                        >
                                            <View style={[styles.toggleDot, { transform: [{ translateX: form.isScheduled ? 18 : 0 }] }]} />
                                        </TouchableOpacity>
                                    </View>
                                    
                                    {form.isScheduled && (
                                        <View style={{ marginTop: 15, flexDirection: 'row', gap: 10 }}>
                                            <TouchableOpacity 
                                                onPress={() => setShowDatePicker(true)}
                                                style={[styles.datePickerBtn, { borderColor: theme.border }]}
                                            >
                                                <Text style={{ color: theme.text, fontSize: 12 }}>{form.scheduledAt.toLocaleString()}</Text>
                                            </TouchableOpacity>
                                            <View style={[styles.datePickerBtn, { borderColor: theme.border, flex: 0.5 }]}>
                                                <Text style={{ color: theme.text, fontSize: 12 }}>{form.repeatMode.toUpperCase()}</Text>
                                            </View>
                                        </View>
                                    )}
                                </View>

                                {showDatePicker && (
                                    <DateTimePicker
                                        value={form.scheduledAt}
                                        mode="datetime"
                                        display="default"
                                        onChange={(e, date) => {
                                            setShowDatePicker(false);
                                            if (date) setForm({...form, scheduledAt: date});
                                        }}
                                    />
                                )}

                                <TouchableOpacity
                                    style={[styles.submitBtn, { backgroundColor: accents.primary }]}
                                    onPress={handleLaunchCampaign}
                                    disabled={isSending}
                                >
                                    {isSending ? (
                                        <ActivityIndicator color="#fff" size="small" />
                                    ) : (
                                        <>
                                            <Ionicons name="paper-plane" size={20} color="#fff" />
                                            <Text style={styles.submitBtnText}>LAUNCH ORCHESTRATION</Text>
                                        </>
                                    )}
                                </TouchableOpacity>
                                <View style={{ height: 50 }} />
                            </ScrollView>
                        </Pressable>
                    </Pressable>
                </KeyboardAvoidingView>
            </Modal>

            {/* FILTER SELECTION MODAL */}
            <Modal
                visible={!!activeFilterModal}
                transparent={true}
                animationType="fade"
            >
                <Pressable style={styles.filterModalOverlay} onPress={() => setActiveFilterModal(null)}>
                    <View style={[styles.filterListSheet, { backgroundColor: theme.card }]}>
                        <Text style={[styles.filterSheetTitle, { color: theme.text }]}>Select {activeFilterModal?.replace('lead', 'Lead ')}</Text>
                        <ScrollView>
                            <TouchableOpacity 
                                style={styles.filterItem} 
                                onPress={() => {
                                    const mapping: any = { 
                                        leadStatus: 'status', projects: 'project', leadSource: 'source', 
                                        dealStage: 'stage', categories: 'category', subCategories: 'subCategory' 
                                    };
                                    const key = mapping[activeFilterModal || ''];
                                    if (key) setForm({...form, filters: {...form.filters, [key]: 'all'}});
                                    setActiveFilterModal(null);
                                }}
                            >
                                <Text style={{ color: theme.text }}>🎯 All Options</Text>
                            </TouchableOpacity>
                            {(activeFilterModal === 'leadStatus' ? lookups.leadStatus : 
                              activeFilterModal === 'projects' ? projects : 
                              activeFilterModal === 'leadSource' ? lookups.leadSource :
                              activeFilterModal === 'dealStage' ? lookups.dealStage :
                              activeFilterModal === 'categories' ? (lookups.categories || []) :
                              (lookups.subCategories || [])).map((item: any) => (
                                <TouchableOpacity 
                                    key={item._id || item.id} 
                                    style={styles.filterItem}
                                    onPress={() => {
                                        const mapping: any = { 
                                            leadStatus: 'status', projects: 'project', leadSource: 'source', 
                                            dealStage: 'stage', categories: 'category', subCategories: 'subCategory' 
                                        };
                                        const key = mapping[activeFilterModal || ''];
                                        if (key) setForm({...form, filters: {...form.filters, [key]: item._id || item.id}});
                                        setActiveFilterModal(null);
                                    }}
                                >
                                    <Text style={{ color: theme.text }}>{item.lookup_value || item.name || item.projectName}</Text>
                                </TouchableOpacity>
                            ))}
                        </ScrollView>
                    </View>
                </Pressable>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    content: { paddingHorizontal: 10, paddingTop: 12, paddingBottom: 110 },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center' },

    /* Lead-Style Navy Hero Header */
    heroWrapper: { zIndex: 10 },
    navyHero: {
        backgroundColor: '#0B1E3D',
        paddingHorizontal: 12,
        paddingTop: 8,
        paddingBottom: 14,
        position: 'relative',
        overflow: 'hidden',
    },
    heroSearchBar: {
        marginTop: 10,
        height: 40,
        borderRadius: 12,
        borderWidth: 1,
        backgroundColor: 'rgba(255, 255, 255, 0.09)',
        borderColor: 'rgba(255, 255, 255, 0.15)',
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
    },
    heroSearchInput: {
        flex: 1,
        marginLeft: 8,
        fontSize: 13.5,
        color: '#FFFFFF',
        fontWeight: '500',
    },
    heroGlow: {
        position: 'absolute',
        top: -40,
        right: -30,
        width: 180,
        height: 180,
        borderRadius: 90,
        backgroundColor: 'rgba(59, 130, 246, 0.10)',
    },
    headerTop: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 12,
    },
    headerTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    title: { fontSize: 22, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.3 },
    whiteCountBadge: {
        backgroundColor: '#FFFFFF',
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 7,
    },
    whiteCountBadgeText: { fontSize: 12, fontWeight: '800', color: '#0B1E3D' },
    subtitle: { fontSize: 12, fontWeight: '600', color: '#94A3B8', marginTop: 2 },
    headerRightBtns: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    heroIconBtn: {
        width: 36,
        height: 36,
        borderRadius: 10,
        backgroundColor: 'rgba(255, 255, 255, 0.10)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    heroSignalPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: 'rgba(16, 185, 129, 0.12)',
        borderWidth: 1,
        borderColor: 'rgba(52, 211, 153, 0.25)',
        borderRadius: 10,
        paddingHorizontal: 10,
        paddingVertical: 7,
    },
    pulseDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: '#34D399' },
    heroSignalText: { fontSize: 10, fontWeight: '800', color: '#6EE7B7', letterSpacing: 0.5 },

    tabsSurface: { borderBottomWidth: 1 },
    tabsScroll: { paddingHorizontal: 16, gap: 24 },
    tabItem: { paddingVertical: 12, borderBottomWidth: 2.5, borderBottomColor: 'transparent' },
    tabLabel: { fontSize: 13.5, fontWeight: '600' },
    tabLabelActive: { fontWeight: '700' },

    kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 14 },
    kpiCard: { width: (SCREEN_WIDTH - 42) / 2, padding: 14, borderRadius: 16, borderWidth: 1 },
    kpiIconBox: { width: 32, height: 32, borderRadius: 10, justifyContent: 'center', alignItems: 'center', marginBottom: 8 },
    kpiLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5, marginBottom: 3 },
    kpiVal: { fontSize: 21, fontWeight: '900', marginBottom: 2 },
    kpiSub: { fontSize: 10.5, fontWeight: '700' },

    launchBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: 16,
        borderRadius: 16,
        borderWidth: 1,
        marginBottom: 14,
    },
    launchInfo: { flex: 1 },
    launchBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 4 },
    launchBadgeText: { fontSize: 9.5, fontWeight: '800', color: '#93C5FD', letterSpacing: 0.6 },
    launchTitle: { color: '#FFFFFF', fontSize: 15.5, fontWeight: '800', letterSpacing: 0.2 },
    launchSub: { color: '#CBD5E1', fontSize: 12, fontWeight: '500', marginTop: 2 },
    launchArrowBtn: {
        width: 34,
        height: 34,
        borderRadius: 10,
        backgroundColor: '#2563EB',
        alignItems: 'center',
        justifyContent: 'center',
    },

    card: { padding: 16, borderRadius: 16, borderWidth: 1, marginBottom: 14 },
    sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
    sectionTitleGroup: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    sectionIconBadge: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
    sectionTitle: { fontSize: 14.5, fontWeight: '800', letterSpacing: -0.2 },
    sectionCount: { fontSize: 12.5, fontWeight: '700' },

    channelRow: { flexDirection: 'row', gap: 8 },
    channelItem: { alignItems: 'center', flex: 1, paddingVertical: 10, paddingHorizontal: 4, borderRadius: 12, borderWidth: 1 },
    channelIcon: { width: 38, height: 38, borderRadius: 12, justifyContent: 'center', alignItems: 'center', marginBottom: 6 },
    channelName: { fontSize: 11, fontWeight: '800', marginBottom: 3 },
    channelStatus: { fontSize: 9.5, fontWeight: '700' },

    campCard: { padding: 14, borderRadius: 14, borderWidth: 1, marginBottom: 6 },
    campHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
    campName: { fontSize: 15, fontWeight: '800', flexShrink: 1 },
    campMeta: { fontSize: 11.5, fontWeight: '600', marginTop: 2 },
    convBox: { alignItems: 'flex-end', marginLeft: 8 },
    convVal: { fontSize: 17, fontWeight: '900' },
    convLabel: { fontSize: 9, fontWeight: '800', letterSpacing: 0.4 },
    progressBarBg: { height: 6, borderRadius: 3, overflow: 'hidden' },
    progressBar: { height: '100%', borderRadius: 3 },
    statusBadge: { paddingHorizontal: 8, paddingVertical: 2.5, borderRadius: 6 },
    statusText: { fontSize: 9.5, fontWeight: '800' },

    emptyBox: { padding: 28, alignItems: 'center' },

    scheduleCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 13, borderRadius: 14, borderWidth: 1, marginBottom: 6 },
    scheduleInfo: { flex: 1, paddingRight: 10 },
    scheduleName: { fontSize: 14, fontWeight: '800', marginBottom: 2 },
    scheduleMeta: { fontSize: 11.5, fontWeight: '600' },

    // Modal Styles matching Lead Details Navy Hero
    modalOverlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.55)', justifyContent: 'flex-end' },
    formSheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '94%', overflow: 'hidden' },
    sheetHeader: { alignItems: 'center', padding: 18, backgroundColor: '#0B1E3D' },
    sheetIndicatorRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', width: '100%', marginBottom: 8 },
    sheetIndicator: { width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)' },
    closeBtn: { position: 'absolute', right: 0 },
    sheetTitle: { fontSize: 19, fontWeight: '800', color: '#FFFFFF' },
    sheetSub: { fontSize: 11.5, fontWeight: '600', marginTop: 3, color: '#94A3B8' },

    inputLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8, marginTop: 16, marginBottom: 8 },
    textInput: { borderRadius: 12, borderWidth: 1, padding: 14, fontSize: 14.5, fontWeight: '600' },
    formGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4 },
    typeChip: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, borderWidth: 1 },
    sourceChip: { padding: 10, borderRadius: 12, borderWidth: 1, width: (SCREEN_WIDTH - 72) / 5, alignItems: 'center', gap: 4 },
    typeChipText: { fontSize: 11, fontWeight: '800' },
    miniInput: { flex: 1, borderRadius: 10, borderWidth: 1, padding: 10, fontSize: 12.5, fontWeight: '600' },

    filterContainer: { padding: 14, borderRadius: 16, borderWidth: 1 },
    filterGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    filterPill: { flexDirection: 'row', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: 'rgba(37,99,235,0.06)', borderWidth: 1, borderColor: 'rgba(148,163,184,0.25)' },
    filterPillText: { fontSize: 11, fontWeight: '700' },
    filterPillVal: { fontSize: 11, fontWeight: '800' },
    audiencePill: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, alignSelf: 'flex-start' },

    templateChip: { padding: 12, borderRadius: 12, borderWidth: 1, width: 165, marginRight: 10 },

    scheduleContainer: { padding: 14, borderRadius: 14, borderWidth: 1, marginTop: 16 },
    toggle: { width: 38, height: 20, borderRadius: 10, padding: 2 },
    toggleDot: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#fff' },
    datePickerBtn: { flex: 1, padding: 10, borderRadius: 10, borderWidth: 1, alignItems: 'center' },

    submitBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 16, borderRadius: 14, marginTop: 24 },
    submitBtnText: { color: '#fff', fontSize: 15, fontWeight: '800' },

    filterModalOverlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'center', alignItems: 'center', padding: 24 },
    filterListSheet: { width: '100%', maxHeight: '70%', borderRadius: 18, padding: 18 },
    filterSheetTitle: { fontSize: 17, fontWeight: '800', marginBottom: 14 },
    filterItem: { paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: 'rgba(148,163,184,0.18)' }
});
