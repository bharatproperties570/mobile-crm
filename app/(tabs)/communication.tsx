import { useState, useCallback, useEffect, useRef, useMemo, memo } from 'react';
import {
    AppState, View, Text, StyleSheet, ScrollView, TouchableOpacity,
    Animated, ActivityIndicator, RefreshControl, TextInput,
    Modal, Pressable, Alert, StatusBar
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { resolveThemeAccents } from '@/utils/themeAccents';
import { getMessagingStream } from '@/services/activities.service';
import {
    getEmails,
    getAiConversations,
    getOAuthUrl,
    getUnreadConversations,
    updateAiConversationStatus,
    convertEmailToLead,
    getWhatsAppAccounts,
    getBaileysGroups,
    requestActivityStreamTicket,
} from '@/services/communication.service';
import api from '@/services/api';
import { safeApiCall, safeApiCallSingle } from '@/services/api.helpers';
import * as Linking from 'expo-linking';
import CallSyncService from '@/services/CallSyncService';
import { ActionSheetHeader, ActionGridTile, actionSheetStyles } from '@/components/ActionSheetPrimitives';
import HeroSearchBar from '@/components/common/HeroSearchBar';
import CommunicationFilterModal from '@/components/filter/CommunicationFilterModal';
import { ActiveFilterChipsBar } from '@/components/filter/EnterpriseFilterPrimitives';
import {
    CommunicationFilters,
    EMPTY_COMMUNICATION_FILTERS,
    buildCommunicationApiParams,
    countActiveCommunicationFilters,
} from '@/utils/communicationFilterUtils';
import { buildGenericFilterChips } from '@/utils/filterOptionHelpers';

import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ListSkeleton from '@/components/common/ListSkeleton';

const INBOX_CACHE_KEY = '@cache_comm_inbox_v1';

const CHANNELS = [
    { id: 'all', label: 'All', icon: 'globe-outline', color: '#2563EB' },
    { id: 'AI', label: 'AI Bot', icon: 'chatbox-ellipses-outline', color: '#8b5cf6' },
    { id: 'Voice', label: 'Voice', icon: 'call-outline', color: '#ec4899' },
    { id: 'WhatsApp_API', label: 'WA API', icon: 'logo-whatsapp', color: '#22c55e' },
    { id: 'WhatsApp_App', label: 'WA App', icon: 'phone-portrait-outline', color: '#0284c7' },
    { id: 'WhatsApp_Web', label: 'WA Web', icon: 'phone-landscape-outline', color: '#10b981' },
    { id: 'Web_Chat', label: 'Web Chat', icon: 'chatbubbles-outline', color: '#06b6d4' },
    { id: 'SMS', label: 'SMS', icon: 'chatbox-outline', color: '#f59e0b' },
    { id: 'Email', label: 'Email', icon: 'mail-outline', color: '#0ea5e9' },
];

const OUTCOME_COLOR: any = { Read: '#059669', Sent: '#0284c7', Delivered: '#0284c7', Failed: '#ef4444', Received: '#059669' };

function formatTimeAgo(d: string) {
    if (!d) return '—';
    const ms = Date.now() - new Date(d).getTime();
    if (isNaN(ms)) return '—';
    if (ms < 60000) return 'Just now';
    if (ms < 3600000) return `${Math.floor(ms / 60000)}m`;
    if (ms < 86400000) return `${Math.floor(ms / 3600000)}h`;
    return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function getInitials(n = '') {
    return n.split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
}

export default function CommunicationHub() {
    const themeCtx = useTheme() as any;
    const { theme } = themeCtx;
    const accents = resolveThemeAccents(themeCtx);
    const router = useRouter();
    const isDark = accents.isDark;
    const pageBg = isDark ? theme.background : '#F8FAFC';
    const cardBg = isDark ? (theme.card || '#181818') : '#FFFFFF';
    const cardBorder = isDark ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0';
    const primaryText = isDark ? (theme.text || '#FFFFFF') : '#0F172A';
    const secondaryText = isDark ? (theme.textSecondary || '#CBD5E1') : (theme.textSecondary || '#475569');
    const mutedText = isDark ? (theme.textMuted || theme.textLight || '#94A3B8') : (theme.textMuted || theme.textLight || '#64748B');
    const accentBlue = accents.primary;

    const [channel, setChannel] = useState('all');
    const [subTab, setSubTab] = useState('all'); // all | unread | matched | unmatched | groups
    const [activities, setActivities] = useState<any[]>([]);
    const [emails, setEmails] = useState<any[]>([]);
    const [aiConvos, setAiConvos] = useState<any[]>([]);
    const [unreadConvos, setUnreadConvos] = useState<any[]>([]);
    const [waGroups, setWaGroups] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [searching, setSearching] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(true);
    const [searchQ, setSearchQ] = useState('');
    const [debouncedSearchQ, setDebouncedSearchQ] = useState('');
    const [emailError, setEmailError] = useState<string | null>(null);
    const [selectedItem, setSelectedItem] = useState<any>(null);
    const [commFilters, setCommFilters] = useState<CommunicationFilters>(EMPTY_COMMUNICATION_FILTERS);
    const [filterVisible, setFilterVisible] = useState(false);
    const [sortVisible, setSortVisible] = useState(false);
    const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');

    const fadeAnim = useRef(new Animated.Value(0)).current;
    const requestIdRef = useRef<number>(0);
    const abortRef = useRef<AbortController | null>(null);
    const didInitSearchRef = useRef(false);
    const prevEmailSearchRef = useRef(false);
    const hasHydratedCacheRef = useRef(false);

    useEffect(() => {
        let active = true;
        AsyncStorage.getItem(INBOX_CACHE_KEY)
            .then((raw) => {
                if (!active || !raw) return;
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed?.activities) || Array.isArray(parsed?.aiConvos)) {
                    hasHydratedCacheRef.current = true;
                    if (Array.isArray(parsed.activities)) setActivities(parsed.activities);
                    if (Array.isArray(parsed.aiConvos)) setAiConvos(parsed.aiConvos);
                    if (Array.isArray(parsed.emails)) setEmails(parsed.emails);
                    setLoading(false);
                    fadeAnim.setValue(1);
                }
            })
            .catch(() => {});
        return () => { active = false; };
    }, []);

    useEffect(() => {
        if (!didInitSearchRef.current) {
            didInitSearchRef.current = true;
            return;
        }
        setSearching(searchQ.trim().length > 0);
        const timer = setTimeout(() => {
            setDebouncedSearchQ(searchQ.trim());
        }, 200);
        return () => clearTimeout(timer);
    }, [searchQ]);

    const fetchAll = useCallback(async (isRefresh = false, targetPage = 1, shouldAppend = false) => {
        if (abortRef.current) abortRef.current.abort();
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        abortRef.current = controller;
        const reqId = ++requestIdRef.current;

        if (shouldAppend) setLoadingMore(true);
        else if (isRefresh) setRefreshing(true);
        else if (!hasHydratedCacheRef.current && activities.length === 0 && aiConvos.length === 0 && emails.length === 0) setLoading(true);
        else setSearching(true);

        try {
            if (isRefresh && targetPage === 1) {
                // Non-blocking call-log sync so live inbox stream opens immediately
                Promise.resolve(CallSyncService.syncLogs()).catch(() => {});
            }

            const limit = 25;
            const q = debouncedSearchQ;
            const apiFilters = buildCommunicationApiParams(commFilters);
            const streamParams: Record<string, any> = {
                ...apiFilters,
                page: String(targetPage),
                limit: String(limit),
                sortOrder,
                includeFacets: 'false',
            };
            const aiParams: Record<string, any> = { ...apiFilters, page: String(targetPage), limit: String(limit), sortOrder };
            if (q) {
                streamParams.search = q;
                aiParams.search = q;
            }
            if (channel !== 'all' && channel !== 'Email' && channel !== 'AI') {
                streamParams.channel = channel;
                aiParams.channel = channel;
            }
            if (subTab === 'matched' || subTab === 'unmatched') {
                streamParams.subTab = subTab;
                aiParams.subTab = subTab;
            } else if (subTab === 'unread') {
                streamParams.unreadOnly = 'true';
                aiParams.unreadOnly = 'true';
            }

            const signalOpt = controller ? { signal: controller.signal } : undefined;
            const [msgRes, aiRes, unreadRes] = await Promise.all([
                safeApiCall(() => getMessagingStream(streamParams, signalOpt)),
                safeApiCall(() => getAiConversations(aiParams, signalOpt)),
                targetPage === 1 && typeof getUnreadConversations === 'function'
                    ? safeApiCall(() => getUnreadConversations())
                    : Promise.resolve({ data: [] }),
            ]);

            if (reqId !== requestIdRef.current) return;

            let msgCount = 0;
            let aiCount = 0;

            let mappedActivitiesSnapshot: any[] | null = null;
            let mappedAiSnapshot: any[] | null = null;

            if (msgRes.data) {
                const mapped = msgRes.data.map((act: any) => {
                    const rawVia = String(act.via || act.platform || act.type || '').toLowerCase();
                    const isCoexStream =
                        act.platform === 'WhatsApp App' ||
                        rawVia.includes('whatsapp_app') ||
                        rawVia.includes('whatsapp app') ||
                        rawVia.includes('coexistence') ||
                        act.details?.connectionType === 'COEXISTENCE' ||
                        act.details?.source === 'smb_message_echo' ||
                        act.details?.source === 'history_import';
                    const viaNormalized =
                        isCoexStream
                            ? 'WhatsApp_App'
                            : rawVia.includes('whatsapp_web') || rawVia.includes('baileys') || String(act.details?.groupJid || '').includes('@g.us')
                            ? 'WhatsApp_Web'
                            : rawVia.includes('whatsapp')
                            ? 'WhatsApp_API'
                            : rawVia.includes('web') || rawVia.includes('website_chat')
                            ? 'Web_Chat'
                            : rawVia.includes('voice') || rawVia === 'call'
                            ? 'Voice'
                            : rawVia.includes('email')
                            ? 'Email'
                            : rawVia.includes('sms')
                            ? 'SMS'
                            : (act.via || 'WhatsApp_API');
                    return {
                        id: act._id,
                        participant: act.participant || act.details?.senderName || act.details?.from || 'Unknown',
                        via: viaNormalized,
                        rawVia: act.via || act.platform || act.type,
                        platform: act.platform || act.details?.platform,
                        businessPhoneNumberId: act.businessPhoneNumberId || act.details?.businessPhoneNumberId,
                        whatsappIntegrationId: act.whatsappIntegrationId || act.details?.whatsappIntegrationId || act.details?.integrationId,
                        isHandedOff: Boolean(act.isHandedOff || act.status === 'handed_off' || act.details?.handedOff),
                        coexSource: act.details?.source || act.source,
                        type: act.type || 'Messaging',
                        subject: act.subject || act.details?.message || act.description || '',
                        outcome: act.outcome || act.status || 'Delivered',
                        date: act.date || act.timestamp || act.createdAt,
                        isMatched: !!(act.entityId || act.relatedTo?.length),
                        isUnread: Boolean(act.unreadCount > 0 || act.isUnread || act.unread),
                        unreadCount: Number(act.unreadCount || 0),
                        entityId: act.entityId || act.relatedTo?.[0]?.id || act.relatedTo?.[0]?._id,
                        entityType: act.entityType || act.relatedTo?.[0]?.type || (act.entityId ? 'Lead' : undefined),
                        phone: act.phone || act.phoneNumber || act.details?.from,
                        email: act.email || act.details?.email || undefined,
                        thread: act.thread || []
                    };
                });
                msgCount = mapped.length;
                mappedActivitiesSnapshot = mapped;
                setActivities(prev => (shouldAppend ? [...prev, ...mapped] : mapped));
            }

            if (aiRes.data) {
                const mappedAI = aiRes.data.map((conv: any) => {
                    const unreadCnt = Number(conv.metadata?.unreadCount ?? conv.unreadCount ?? 0);
                    const cName = conv.contact
                        ? `${conv.contact.name || conv.contact.firstName || ''} ${conv.contact.surname || conv.contact.lastName || ''}`.trim()
                        : '';
                    const lName = conv.lead
                        ? `${conv.lead.firstName || conv.lead.name || ''} ${conv.lead.lastName || ''}`.trim()
                        : '';
                    return {
                        id: conv._id,
                        participant: lName || cName || conv.phoneNumber || 'Unmatched',
                        via: 'AI',
                        subject: conv.messages?.[conv.messages.length - 1]?.content || 'AI Session Active',
                        date: conv.updatedAt,
                        isMatched: !!(conv.lead || conv.contact),
                        isUnread: unreadCnt > 0,
                        unreadCount: unreadCnt,
                        entityId: conv.lead?._id || conv.contact?._id,
                        entityType: conv.lead ? 'Lead' : (conv.contact ? 'Contact' : undefined),
                        phone: conv.lead?.mobile || conv.contact?.phones?.[0]?.number || conv.phone || conv.phoneNumber,
                        email: conv.lead?.email || conv.contact?.emails?.[0]?.address || undefined,
                        status: conv.status,
                        isHandedOff: conv.status === 'handed_off',
                        messages: conv.messages
                    };
                });
                aiCount = mappedAI.length;
                mappedAiSnapshot = mappedAI;
                setAiConvos(prev => (shouldAppend ? [...prev, ...mappedAI] : mappedAI));
            }

            if (targetPage === 1 && !q && channel === 'all' && (mappedActivitiesSnapshot || mappedAiSnapshot)) {
                AsyncStorage.setItem(
                    INBOX_CACHE_KEY,
                    JSON.stringify({
                        activities: mappedActivitiesSnapshot || [],
                        aiConvos: mappedAiSnapshot || [],
                    })
                ).catch(() => {});
            }

            setPage(targetPage);
            setHasMore(msgCount >= limit || aiCount >= limit);

            if (targetPage === 1 && Array.isArray(unreadRes.data)) {
                setUnreadConvos(unreadRes.data.map((conv: any) => {
                    const unreadCnt = Number(conv.metadata?.unreadCount ?? conv.unreadCount ?? 1);
                    const cName = conv.contact
                        ? `${conv.contact.name || conv.contact.firstName || ''} ${conv.contact.surname || conv.contact.lastName || ''}`.trim()
                        : '';
                    const lName = conv.lead
                        ? `${conv.lead.firstName || conv.lead.name || ''} ${conv.lead.lastName || ''}`.trim()
                        : '';
                    return {
                        id: conv._id,
                        participant: lName || cName || conv.phoneNumber || 'Unread Thread',
                        via: conv.channel === 'website_chat' ? 'Web_Chat' : (conv.channel === 'sms' ? 'SMS' : 'AI'),
                        subject: conv.messages?.[conv.messages.length - 1]?.content || conv.lastMessage || 'Unread message',
                        date: conv.updatedAt || conv.lastMessageAt,
                        isMatched: !!(conv.lead || conv.contact),
                        isUnread: true,
                        unreadCount: unreadCnt,
                        entityId: conv.lead?._id || conv.contact?._id,
                        entityType: conv.lead ? 'Lead' : (conv.contact ? 'Contact' : undefined),
                        phone: conv.lead?.mobile || conv.contact?.phones?.[0]?.number || conv.phoneNumber,
                        status: conv.status,
                    };
                }));
            }

            // Decouple Gmail IMAP sync so slow Gmail responses never block the WhatsApp/AI/SMS inbox skeleton
            if (targetPage === 1 && (isRefresh || channel === 'Email' || emails.length === 0 || Boolean(q) || prevEmailSearchRef.current)) {
                prevEmailSearchRef.current = Boolean(q);
                safeApiCallSingle<any>(() => getEmails({ limit: 25, ...(q ? { search: q } : {}) }, signalOpt))
                    .then((emailRes) => {
                        if (reqId !== requestIdRef.current) return;
                        if (emailRes.error) {
                            const errStr = `${emailRes.error || ''} ${emailRes.backendMessage || ''}`;
                            const isAuthExpired =
                                /\b(401|403)\b/.test(errStr) ||
                                /oauth|token|expired|invalid_grant|not connected|google.*connect/i.test(errStr);
                            setEmailError(isAuthExpired ? 'oauth' : 'network');
                        } else {
                            setEmailError(null);
                            const rawEmails = Array.isArray(emailRes.data) ? emailRes.data : (emailRes.data?.emails || []);
                            if (Array.isArray(rawEmails)) {
                                const mappedEmails = rawEmails.map((e: any) => ({
                                    id: e.id || e.uid,
                                    participant: e.fromName || e.from || 'Unknown',
                                    via: 'Email',
                                    subject: e.subject || '(no subject)',
                                    date: e.date,
                                    isMatched: !!e.associated,
                                    entityId: e.entityId || e.associated?.id || e.associated?._id,
                                    entityType: e.entityType || e.associated?.type,
                                    email: e.fromEmail || (typeof e.from === 'string' && e.from.includes('@') ? e.from : undefined),
                                    outcome: 'Received',
                                    snippet: e.snippet
                                }));
                                setEmails(mappedEmails);
                                setEmailError(null);
                            }
                        }
                    })
                    .catch(() => {});
            }
        } catch (e: any) {
            if (e?.name !== 'AbortError' && e?.name !== 'CanceledError' && e?.code !== 'ERR_CANCELED') {
                console.error("[CommHub] Fetch error:", e);
            }
        } finally {
            if (reqId === requestIdRef.current) {
                setLoading(false);
                setSearching(false);
                setRefreshing(false);
                setLoadingMore(false);
                Animated.timing(fadeAnim, { toValue: 1, duration: 500, useNativeDriver: true }).start();
            }
        }
    }, [channel, subTab, debouncedSearchQ, commFilters, sortOrder]);

    useEffect(() => {
        fetchAll(false, 1, false);
    }, [fetchAll]);

    useEffect(() => {
        if (typeof AppState?.addEventListener !== 'function') return;
        let currentState = AppState.currentState;
        const sub = AppState.addEventListener('change', (nextState) => {
            if (currentState?.match?.(/inactive|background/) && nextState === 'active') {
                fetchAll(true, 1, false);
            }
            currentState = nextState;
        });
        return () => sub?.remove?.();
    }, [fetchAll]);

    useEffect(() => {
        return () => {
            if (abortRef.current) abortRef.current.abort();
        };
    }, []);

    const loadMore = useCallback(() => {
        if (!hasMore || loadingMore || loading || refreshing || searching || subTab === 'groups') return;
        fetchAll(false, page + 1, true);
    }, [hasMore, loadingMore, loading, refreshing, searching, subTab, page, fetchAll]);

    // Real-time SSE updates on Web (EventSource + single-use stream ticket)
    useEffect(() => {
        if (typeof window === 'undefined' || typeof EventSource === 'undefined' || typeof requestActivityStreamTicket !== 'function') {
            return;
        }
        let es: EventSource | null = null;
        let cancelled = false;
        (async () => {
            try {
                const ticketRes = await requestActivityStreamTicket();
                const ticket = ticketRes?.ticket || ticketRes?.data?.ticket;
                if (!ticket || cancelled) return;
                const baseUrl = String(api?.defaults?.baseURL || '').replace(/\/+$/, '');
                if (!baseUrl) return;
                es = new EventSource(`${baseUrl}/activities/stream-live?ticket=${encodeURIComponent(ticket)}`);
                const onLiveUpdate = () => {
                    if (!cancelled) fetchAll(true);
                };
                es.onmessage = onLiveUpdate;
                es.addEventListener('NEW_MESSAGE', onLiveUpdate);
                es.addEventListener('STATUS_UPDATE', onLiveUpdate);
            } catch {
                // Non-fatal: manual & focus refresh remain available
            }
        })();
        return () => {
            cancelled = true;
            if (es) es.close();
        };
    }, [fetchAll]);

    // Lazy load WhatsApp Web (Baileys) groups when Groups tab is active
    useEffect(() => {
        if (subTab !== 'groups' || typeof getWhatsAppAccounts !== 'function' || typeof getBaileysGroups !== 'function') return;
        let active = true;
        (async () => {
            try {
                const accRes = await getWhatsAppAccounts();
                const accounts = Array.isArray(accRes?.accounts) ? accRes.accounts : (Array.isArray(accRes?.data) ? accRes.data : []);
                const baileysAcc = accounts.find((a: any) => String(a.provider || '').toUpperCase() === 'BAILEYS' && a.status === 'ACTIVE');
                if (!baileysAcc?._id || !active) return;
                const grpRes = await getBaileysGroups(baileysAcc._id);
                const list = Array.isArray(grpRes?.groups) ? grpRes.groups : (Array.isArray(grpRes?.data) ? grpRes.data : []);
                if (active) {
                    setWaGroups(list.map((g: any) => ({
                        id: g.id || g.jid,
                        participant: g.subject || g.name || g.id,
                        via: 'WhatsApp_Web',
                        subject: `${g.size || g.participantsCount || 0} participants • WhatsApp Group`,
                        date: g.creation ? new Date(g.creation * 1000).toISOString() : new Date().toISOString(),
                        isMatched: true,
                        phone: g.id || g.jid,
                        outcome: 'Group',
                    })));
                }
            } catch {
                // Group sync non-fatal
            }
        })();
        return () => { active = false; };
    }, [subTab]);

    const filteredItems = useMemo(() => {
        if (subTab === 'groups') {
            return searchQ.trim()
                ? waGroups.filter(g => (g.participant || '').toLowerCase().includes(searchQ.toLowerCase()))
                : waGroups;
        }
        let base: any[] = [];
        if (subTab === 'unread') {
            base = [
                ...unreadConvos,
                ...activities.filter(a => a.isUnread),
                ...aiConvos.filter(a => a.isUnread),
            ];
        } else if (channel === 'all') {
            base = [...activities, ...emails, ...aiConvos];
        } else if (channel === 'AI') {
            base = aiConvos;
        } else if (channel === 'Email') {
            base = emails;
        } else {
            base = activities.filter(a => a.via === channel);
        }

        // Sorting by date
        base.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

        // Sub-tabs
        if (subTab === 'matched') base = base.filter(i => i.isMatched);
        else if (subTab === 'unmatched') base = base.filter(i => !i.isMatched);

        // Deduplicate using a Set to prevent FlatList key errors
        const seen = new Set();
        return base.filter(i => {
            const uniqueId = `${i.id}_${i.via}`;
            if (seen.has(uniqueId)) return false;
            seen.add(uniqueId);
            return true;
        });
    }, [channel, subTab, activities, emails, aiConvos, unreadConvos, waGroups, searchQ]);

    const displayItems = useMemo(() => {
        let base = filteredItems;

        // Grouping logic (similar to Web CRM)
        const groups: Record<string, any> = {};
        base.forEach(item => {
            const key = item.phone || item.participant || 'Unknown';
            if (!groups[key]) {
                groups[key] = { ...item };
            } else {
                if (new Date(item.date) > new Date(groups[key].date)) {
                    groups[key] = { ...item };
                }
            }
        });

        return Object.values(groups).sort((a, b) => {
            const ta = new Date(a.date).getTime() || 0;
            const tb = new Date(b.date).getTime() || 0;
            return sortOrder === 'asc' ? ta - tb : tb - ta;
        });
    }, [filteredItems, sortOrder]);

    const activeCommFilterCount = useMemo(() => countActiveCommunicationFilters(commFilters), [commFilters]);

    const commFilterChips = useMemo(
        () =>
            buildGenericFilterChips<CommunicationFilters>(
                commFilters,
                EMPTY_COMMUNICATION_FILTERS,
                {
                    unreadOnly: 'Unread',
                    hasAttachment: 'Media',
                    direction: 'Direction',
                    platform: 'Platform',
                    outcome: 'Outcome',
                    entityType: 'Entity',
                    assignedTo: 'Agent',
                    teams: 'Teams',
                    timeFrame: 'Window',
                    dateFrom: 'From',
                    dateTo: 'To',
                    aiStatus: 'AI Status',
                },
                (key) => setCommFilters((prev) => ({ ...prev, [key]: EMPTY_COMMUNICATION_FILTERS[key] }))
            ),
        [commFilters]
    );

    const kpis = useMemo(() => ({
        total: activities.length + emails.length + aiConvos.length,
        matched: [
            ...activities.filter(a => a.isMatched),
            ...emails.filter(e => e.isMatched),
            ...aiConvos.filter(c => c.isMatched)
        ].length,
        ai: aiConvos.length,
        failed: activities.filter(a => a.outcome === 'Failed').length
    }), [activities, emails, aiConvos]);

    const handleInboxPress = useCallback((item: any) => {
        router.push({
            pathname: "/conversation",
            params: {
                id: item.id,
                participant: item.participant,
                phone: item.phone || '',
                via: item.via,
                ...(item.platform ? { platform: String(item.platform) } : {}),
                ...(item.businessPhoneNumberId ? { businessPhoneNumberId: String(item.businessPhoneNumberId) } : {}),
                ...(item.whatsappIntegrationId ? { integrationId: String(item.whatsappIntegrationId) } : {}),
                ...(item.isHandedOff ? { isHandedOff: 'true' } : {}),
                ...(item.email ? { email: String(item.email) } : {}),
                ...(item.status ? { status: String(item.status) } : {}),
                ...(item.entityId ? { entityId: String(item.entityId) } : {}),
                ...(item.entityType ? { entityType: String(item.entityType) } : {}),
            }
        });
    }, [router]);

    const handleInboxLongPress = useCallback((item: any) => {
        setSelectedItem(item);
    }, []);

    return (
        <View style={[styles.container, { backgroundColor: pageBg }]}>
            <StatusBar barStyle="light-content" backgroundColor={accents.heroBg} />

            {/* Deep Navy Hero Header matching Lead Details UI */}
            <View style={[styles.heroWrapper, { backgroundColor: accents.heroBg }]}>
                <SafeAreaView style={[styles.navyHero, { backgroundColor: accents.heroBg }]} edges={['top', 'left', 'right']}>
                    <View style={[styles.heroGlow, { backgroundColor: accents.heroGlow }]} pointerEvents="none" />

                    <View style={styles.topRow}>
                        <View style={{ flex: 1 }}>
                            <View style={styles.headerTitleLine}>
                                <Text style={styles.title}>Communication Hub</Text>
                                <View style={styles.whiteCountBadge}>
                                    <Text style={[styles.whiteCountBadgeText, { color: accents.heroBg }]}>{displayItems.length}</Text>
                                </View>
                            </View>
                            <Text style={styles.subtitle}>Unified Enterprise Stream</Text>
                        </View>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                            <TouchableOpacity
                                onPress={() => fetchAll(true)}
                                style={styles.heroIconBtn}
                                accessibilityRole="button"
                                accessibilityLabel="Refresh inbox"
                            >
                                <Ionicons name="refresh" size={18} color="#FFFFFF" />
                            </TouchableOpacity>
                        </View>
                    </View>

                    {/* KPI Bar */}
                    <View style={styles.kpiRow}>
                        <KPIItem label="Total" value={kpis.total} color={accents.primary} icon="globe" />
                        <KPIItem label="Matched" value={kpis.matched} color="#34D399" icon="link" />
                        <KPIItem label="AI" value={kpis.ai} color="#A78BFA" icon="chatbox" />
                        <KPIItem label="Failed" value={kpis.failed} color="#F87171" icon="alert-circle" />
                    </View>

                    {/* Frosted Search Bar */}
                    <HeroSearchBar
                        containerStyle={styles.heroSearchBar}
                        inputStyle={styles.searchInput}
                        iconSize={15}
                        placeholder="Search conversations, name, message..."
                        value={searchQ}
                        onChangeText={setSearchQ}
                        onClear={() => setSearchQ('')}
                        searching={Boolean(searching)}
                        onPressSort={() => setSortVisible(true)}
                        onPressFilter={() => setFilterVisible(true)}
                        sortActive={sortOrder !== 'desc'}
                        filterCount={activeCommFilterCount}
                        accentColor={accents.primary}
                        badgeTextColor={accents.heroBg}
                        sortAccessibilityLabel="Sort inbox"
                        filterAccessibilityLabel="Filter inbox"
                    />
                </SafeAreaView>
            </View>

            {/* Channel & Sub-Tab Strip matching Lead Details tab bar */}
            <View style={[styles.filterBar, { backgroundColor: cardBg, borderBottomColor: cardBorder }]}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.channelScroll}>
                    {CHANNELS.map(ch => {
                        const isActive = channel === ch.id;
                        const chipColor = ch.id === 'all' ? accents.primary : ch.color;
                        return (
                            <TouchableOpacity
                                key={ch.id}
                                onPress={() => setChannel(ch.id)}
                                style={[
                                    styles.channelTab,
                                    isActive
                                        ? { backgroundColor: chipColor, borderColor: chipColor }
                                        : {
                                              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.05)' : '#F8FAFC',
                                              borderColor: isDark ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0',
                                          },
                                ]}
                            >
                                <Ionicons name={ch.icon as any} size={14} color={isActive ? '#FFFFFF' : mutedText} />
                                <Text style={[styles.channelText, { color: isActive ? '#FFFFFF' : secondaryText }]}>{ch.label}</Text>
                            </TouchableOpacity>
                        );
                    })}
                </ScrollView>

                <View style={styles.subTabs}>
                    <SubTab label="All" active={subTab === 'all'} onPress={() => setSubTab('all')} accentBlue={accentBlue} mutedText={mutedText} />
                    <SubTab label={`Unread${unreadConvos.length ? ` (${unreadConvos.length})` : ''}`} active={subTab === 'unread'} onPress={() => setSubTab('unread')} accentBlue={accentBlue} mutedText={mutedText} />
                    <SubTab label="Matched" active={subTab === 'matched'} onPress={() => setSubTab('matched')} accentBlue={accentBlue} mutedText={mutedText} />
                    <SubTab label="Unmatched" active={subTab === 'unmatched'} onPress={() => setSubTab('unmatched')} accentBlue={accentBlue} mutedText={mutedText} />
                    <SubTab label="Groups" active={subTab === 'groups'} onPress={() => setSubTab('groups')} accentBlue={accentBlue} mutedText={mutedText} />
                </View>
            </View>

            <ActiveFilterChipsBar chips={commFilterChips} onClearAll={() => setCommFilters(EMPTY_COMMUNICATION_FILTERS)} />

            {loading ? (
                <ListSkeleton count={6} variant="compact" />
            ) : (
                <>
                    {channel === 'Email' && emailError && (
                        <View
                            style={[
                                styles.oauthCard,
                                {
                                    backgroundColor: emailError === 'oauth'
                                        ? (isDark ? 'rgba(14, 165, 233, 0.12)' : '#F0F9FF')
                                        : (isDark ? 'rgba(239, 68, 68, 0.12)' : '#FEF2F2'),
                                    borderColor: emailError === 'oauth'
                                        ? (isDark ? 'rgba(56, 189, 248, 0.35)' : '#BAE6FD')
                                        : (isDark ? 'rgba(248, 113, 113, 0.35)' : '#FECACA'),
                                },
                            ]}
                        >
                            <Ionicons
                                name={emailError === 'oauth' ? "mail-open-outline" : "cloud-offline-outline"}
                                size={30}
                                color={emailError === 'oauth' ? "#0ea5e9" : "#EF4444"}
                                style={{ marginBottom: 8 }}
                            />
                            <Text style={[styles.cardTitle, { color: primaryText, fontSize: 16 }]}>
                                {emailError === 'oauth' ? "Email Session Expired" : "Unable to Sync Emails"}
                            </Text>
                            <Text style={{ color: secondaryText, fontSize: 13, marginBottom: 14, marginTop: 4 }}>
                                {emailError === 'oauth'
                                    ? "Please reconnect your Google account to sync your latest enterprise emails."
                                    : "Temporary server/network error while reaching Gmail inbox."}
                            </Text>
                            <View style={{ flexDirection: 'row', gap: 10 }}>
                                {emailError !== 'oauth' && (
                                    <TouchableOpacity
                                        onPress={() => fetchAll(true, 1, false)}
                                        style={{ flex: 1, backgroundColor: '#EF4444', padding: 12, borderRadius: 12, alignItems: 'center' }}
                                    >
                                        <Text style={{ color: '#fff', fontWeight: '800' }}>Retry Inbox</Text>
                                    </TouchableOpacity>
                                )}
                                <TouchableOpacity
                                    onPress={async () => {
                                        const res = await safeApiCallSingle<string>(() => getOAuthUrl());
                                        if (typeof res.data === 'string' && res.data) {
                                            Linking.openURL(res.data);
                                        } else if (res.error) {
                                            Alert.alert('Email Connection Error', res.error);
                                        }
                                    }}
                                    style={{ flex: 1, backgroundColor: '#0ea5e9', padding: 12, borderRadius: 12, alignItems: 'center' }}
                                >
                                    <Text style={{ color: '#fff', fontWeight: '800' }}>
                                        {emailError === 'oauth' ? "Reconnect Google" : "Check Google Auth"}
                                    </Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    )}

                    <FlashList
                        data={displayItems}
                        keyExtractor={(item: any) => `${item.id}_${item.via}`}
                        contentContainerStyle={styles.listContent}
                        onEndReached={loadMore}
                        onEndReachedThreshold={0.5}
                        ListFooterComponent={loadingMore ? <ActivityIndicator color={accentBlue} style={{ marginVertical: 18 }} /> : null}
                        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => fetchAll(true, 1, false)} tintColor={accentBlue} />}
                        renderItem={({ item }: { item: any }) => (
                            <InboxRow
                                item={item}
                                cardBg={cardBg}
                                cardBorder={cardBorder}
                                primaryText={primaryText}
                                secondaryText={secondaryText}
                                mutedText={mutedText}
                                isDark={isDark}
                                onPress={handleInboxPress}
                                onLongPress={handleInboxLongPress}
                            />
                        )}
                        ListEmptyComponent={
                            <View style={[styles.emptyContainer, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                                <View
                                    style={[
                                        styles.emptyIconWrap,
                                        {
                                            backgroundColor: accents.primaryTint,
                                            borderColor: accents.borderFocus,
                                        },
                                    ]}
                                >
                                    <Ionicons name="chatbubbles-outline" size={42} color={accentBlue} />
                                </View>
                                <Text style={[styles.emptyTitle, { color: primaryText }]}>No Conversations</Text>
                                <Text style={[styles.emptySub, { color: mutedText }]}>This channel is currently silent.</Text>
                                <TouchableOpacity onPress={() => fetchAll(true)} style={[styles.refreshEmptyBtn, { backgroundColor: accents.primary }]}>
                                    <Text style={{ color: '#fff', fontWeight: '800' }}>Refresh Stream</Text>
                                </TouchableOpacity>
                            </View>
                        }
                    />
                </>
            )}

            {/* Quick Action Modal */}
            <Modal
                visible={!!selectedItem}
                transparent
                animationType="fade"
                onRequestClose={() => setSelectedItem(null)}
            >
                <Pressable style={actionSheetStyles.modalOverlay} onPress={() => setSelectedItem(null)}>
                    {(() => {
                        const ch = CHANNELS.find(c => c.id === selectedItem?.via) || CHANNELS[0];
                        return (
                        <View
                            style={[
                                actionSheetStyles.sheetContainer,
                                {
                                    backgroundColor: cardBg,
                                    borderColor: cardBorder,
                                    borderTopWidth: isDark ? 1 : 0,
                                },
                            ]}
                        >
                            <ActionSheetHeader
                                title={selectedItem?.participant || 'Conversation'}
                                subtitle={`${selectedItem?.via || 'Channel'} • ${selectedItem?.phone || 'No Phone'}`}
                                accentColor={ch.color}
                                icon={ch.icon}
                                onClose={() => setSelectedItem(null)}
                                accessibilityLabel="Close quick actions"
                            />

                        <View style={actionSheetStyles.sheetBody}>
                            <View style={actionSheetStyles.actionGrid}>
                                <ActionGridTile
                                    icon="chatbubbles-outline"
                                    label="Open Thread"
                                    color="#2563EB"
                                    onPress={() => {
                                        const item = selectedItem;
                                        setSelectedItem(null);
                                        router.push({
                                            pathname: "/conversation",
                                            params: {
                                                id: item.id,
                                                participant: item.participant,
                                                phone: item.phone || '',
                                                via: item.via,
                                                ...(item.platform ? { platform: String(item.platform) } : {}),
                                                ...(item.businessPhoneNumberId ? { businessPhoneNumberId: String(item.businessPhoneNumberId) } : {}),
                                                ...(item.whatsappIntegrationId ? { integrationId: String(item.whatsappIntegrationId) } : {}),
                                                ...(item.isHandedOff ? { isHandedOff: 'true' } : {}),
                                                ...(item.email ? { email: String(item.email) } : {}),
                                                ...(item.status ? { status: String(item.status) } : {}),
                                                ...(item.entityId ? { entityId: String(item.entityId) } : {}),
                                                ...(item.entityType ? { entityType: String(item.entityType) } : {}),
                                            }
                                        });
                                    }}
                                />

                                {selectedItem?.isMatched ? (
                                    <>
                                        <ActionGridTile
                                            icon="eye-outline"
                                            label="View Details in CRM"
                                            color="#0EA5E9"
                                            onPress={() => {
                                                const item = selectedItem;
                                                setSelectedItem(null);
                                                if (item?.entityId) {
                                                    const t = String(item.entityType || 'lead').toLowerCase();
                                                    const route = t === 'contact'
                                                        ? '/contact-detail'
                                                        : t === 'deal'
                                                        ? '/deal-detail'
                                                        : t === 'company' || t === 'developer'
                                                        ? '/company-detail'
                                                        : '/lead-detail';
                                                    router.push({ pathname: route as any, params: { id: String(item.entityId) } });
                                                } else {
                                                    router.push({
                                                        pathname: "/add-lead",
                                                        params: {
                                                            name: item?.participant || '',
                                                            mobile: item?.phone || '',
                                                        },
                                                    });
                                                }
                                            }}
                                        />
                                        <ActionGridTile
                                            icon="calendar-outline"
                                            label="Log Activity"
                                            color="#7C3AED"
                                            onPress={() => {
                                                const item = selectedItem;
                                                setSelectedItem(null);
                                                router.push({
                                                    pathname: "/add-activity",
                                                    params: {
                                                        ...(item.entityId ? { entityId: String(item.entityId) } : {}),
                                                        ...(item.entityType ? { entityType: String(item.entityType) } : {}),
                                                        entityName: item.participant || '',
                                                    }
                                                });
                                            }}
                                        />
                                        <ActionGridTile
                                            icon="rocket-outline"
                                            label="Open New Deal"
                                            color="#F59E0B"
                                            onPress={() => {
                                                const item = selectedItem;
                                                setSelectedItem(null);
                                                router.push({
                                                    pathname: "/add-deal",
                                                    params: {
                                                        partyName: item.participant,
                                                        partyPhone: item.phone || ''
                                                    }
                                                });
                                            }}
                                        />
                                    </>
                                ) : (
                                    <>
                                        <ActionGridTile
                                            icon="person-add-outline"
                                            label="Create New Lead"
                                            color="#2563EB"
                                            onPress={() => {
                                                const item = selectedItem;
                                                setSelectedItem(null);
                                                router.push({
                                                    pathname: "/add-lead",
                                                    params: {
                                                        mobile: item.phone || '',
                                                        firstName: item.participant !== 'Unknown' ? item.participant.split(' ')[0] : '',
                                                        lastName: item.participant.split(' ').slice(1).join(' ') || ''
                                                    }
                                                });
                                            }}
                                        />
                                        <ActionGridTile
                                            icon="business-outline"
                                            label="Add as Inventory Owner"
                                            color="#ec4899"
                                            onPress={() => {
                                                const item = selectedItem;
                                                setSelectedItem(null);
                                                router.push({
                                                    pathname: "/add-contact",
                                                    params: {
                                                        mobile: item.phone || '',
                                                        name: item.participant
                                                    }
                                                });
                                            }}
                                        />
                                        <ActionGridTile
                                            icon="rocket-outline"
                                            label="Open New Deal"
                                            color="#f59e0b"
                                            onPress={() => {
                                                const item = selectedItem;
                                                setSelectedItem(null);
                                                router.push({
                                                    pathname: "/add-deal",
                                                    params: {
                                                        partyName: item.participant,
                                                        partyPhone: item.phone || ''
                                                    }
                                                });
                                            }}
                                        />
                                    </>
                                )}

                                {selectedItem?.phone ? (
                                    <>
                                        <ActionGridTile
                                            icon="call-outline"
                                            label="Call"
                                            color="#10B981"
                                            onPress={() => {
                                                const phone = String(selectedItem.phone || '');
                                                setSelectedItem(null);
                                                if (phone) Linking.openURL(`tel:${phone}`);
                                            }}
                                        />
                                        <ActionGridTile
                                            icon="logo-whatsapp"
                                            label="WhatsApp"
                                            color="#22C55E"
                                            onPress={() => {
                                                const digits = String(selectedItem.phone || '').replace(/\D/g, '');
                                                setSelectedItem(null);
                                                if (digits) {
                                                    const intl = digits.length === 10 ? `91${digits}` : digits;
                                                    Linking.openURL(`https://wa.me/${intl}`);
                                                }
                                            }}
                                        />
                                        <ActionGridTile
                                            icon="chatbox-outline"
                                            label="SMS"
                                            color="#D97706"
                                            onPress={() => {
                                                const phone = String(selectedItem.phone || '');
                                                setSelectedItem(null);
                                                if (phone) Linking.openURL(`sms:${phone}`);
                                            }}
                                        />
                                    </>
                                ) : null}

                                {selectedItem?.email ? (
                                    <ActionGridTile
                                        icon="mail-outline"
                                        label="Email"
                                        color="#0EA5E9"
                                        onPress={() => {
                                            const email = String(selectedItem.email || '');
                                            setSelectedItem(null);
                                            if (email) Linking.openURL(`mailto:${email}`);
                                        }}
                                    />
                                ) : null}

                                {selectedItem?.via === 'AI' && (
                                    <ActionGridTile
                                        icon={selectedItem?.status === 'handed_off' ? "sparkles-outline" : "hand-right-outline"}
                                        label={selectedItem?.status === 'handed_off' ? "Resume AI" : "AI Takeover"}
                                        color="#8b5cf6"
                                        onPress={async () => {
                                            const item = selectedItem;
                                            const nextStatus = item?.status === 'handed_off' ? 'active' : 'handed_off';
                                            setSelectedItem(null);
                                            try {
                                                await updateAiConversationStatus(item.id, nextStatus);
                                                Alert.alert(
                                                    nextStatus === 'handed_off' ? "AI Takeover Active" : "AI Resumed",
                                                    nextStatus === 'handed_off'
                                                        ? "Conversation switched to manual human mode."
                                                        : "AI Bot resumed for this thread."
                                                );
                                                fetchAll(true);
                                            } catch (err: any) {
                                                Alert.alert("Failed", err?.response?.data?.message || "Could not update AI conversation status.");
                                            }
                                        }}
                                    />
                                )}
                                {selectedItem?.via === 'Email' && !selectedItem?.isMatched && (
                                    <ActionGridTile
                                        icon="person-add-outline"
                                        label="Convert Email"
                                        color="#0EA5E9"
                                        onPress={async () => {
                                            const item = selectedItem;
                                            setSelectedItem(null);
                                            try {
                                                await convertEmailToLead(String(item.id));
                                                Alert.alert("Converted", "Email sender converted to Lead!");
                                                fetchAll(true);
                                            } catch (err: any) {
                                                Alert.alert("Conversion Failed", err?.response?.data?.message || "Could not convert email.");
                                            }
                                        }}
                                    />
                                )}
                            </View>
                        </View>
                    </View>
                        );
                    })()}
                </Pressable>
            </Modal>

            <CommunicationFilterModal
                visible={filterVisible}
                filters={commFilters}
                onApply={(next) => {
                    setCommFilters(next);
                    setFilterVisible(false);
                }}
                onReset={() => {
                    setCommFilters(EMPTY_COMMUNICATION_FILTERS);
                    setFilterVisible(false);
                }}
                onClose={() => setFilterVisible(false)}
            />

            <Modal visible={sortVisible} transparent animationType="fade" onRequestClose={() => setSortVisible(false)}>
                <Pressable style={styles.modalOverlay} onPress={() => setSortVisible(false)}>
                    <View
                        style={[
                            actionSheetStyles.sheetContainer,
                            { backgroundColor: cardBg, borderColor: cardBorder, borderTopWidth: isDark ? 1 : 0 },
                        ]}
                    >
                        <ActionSheetHeader
                            title="Sort Inbox"
                            subtitle="Order conversations chronologically"
                            accentColor={accents.primary}
                            icon="swap-vertical"
                            onClose={() => setSortVisible(false)}
                            accessibilityLabel="Close sort modal"
                        />
                        <View style={{ padding: 18, gap: 10 }}>
                            {[
                                { id: 'desc' as const, label: 'Latest Messages First', icon: 'time-outline' },
                                { id: 'asc' as const, label: 'Oldest Messages First', icon: 'hourglass-outline' },
                            ].map((opt) => {
                                const selected = sortOrder === opt.id;
                                return (
                                    <TouchableOpacity
                                        key={opt.id}
                                        onPress={() => {
                                            setSortOrder(opt.id);
                                            setSortVisible(false);
                                        }}
                                        style={[
                                            styles.actionBtn,
                                            {
                                                borderColor: selected ? accentBlue : cardBorder,
                                                backgroundColor: selected ? accents.primaryTint : 'transparent',
                                            },
                                        ]}
                                    >
                                        <Ionicons name={opt.icon as any} size={18} color={selected ? accentBlue : mutedText} />
                                        <Text style={[styles.actionLabel, { flex: 1, color: selected ? accentBlue : primaryText }]}>{opt.label}</Text>
                                        {selected && <Ionicons name="checkmark-circle" size={18} color={accentBlue} />}
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </View>
                </Pressable>
            </Modal>
        </View>
    );
}

function KPIItem({ label, value, color, icon }: any) {
    return (
        <View style={styles.kpiItem}>
            <View style={[styles.kpiIcon, { backgroundColor: color + '22' }]}>
                <Ionicons name={icon} size={13} color={color} />
            </View>
            <View>
                <Text style={styles.kpiValue}>{value}</Text>
                <Text style={styles.kpiLabel}>{label}</Text>
            </View>
        </View>
    );
}

function SubTab({ label, active, onPress, accentBlue, mutedText }: any) {
    return (
        <TouchableOpacity
            onPress={onPress}
            style={[styles.subTab, active && { borderBottomColor: accentBlue }]}
        >
            <Text style={[styles.subTabText, { color: active ? accentBlue : mutedText }]}>{label}</Text>
        </TouchableOpacity>
    );
}

function ActionBtn({ icon, label, onPress, color, isCancel, isDark, cardBorder, primaryText }: any) {
    return (
        <TouchableOpacity
            onPress={onPress}
            style={[
                styles.actionBtn,
                {
                    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : '#F8FAFC',
                    borderColor: cardBorder,
                },
                isCancel && {
                    marginTop: 6,
                    backgroundColor: isDark ? 'rgba(239, 68, 68, 0.14)' : '#FEF2F2',
                    borderColor: isDark ? 'rgba(248, 113, 113, 0.35)' : '#FECACA',
                },
            ]}
        >
            <Ionicons name={icon} size={20} color={color || (isCancel ? '#EF4444' : primaryText)} />
            <Text style={[styles.actionLabel, { color: isCancel ? '#EF4444' : primaryText }]}>{label}</Text>
        </TouchableOpacity>
    );
}

const InboxRow = memo(function InboxRow({ item, cardBg, cardBorder, primaryText, secondaryText, mutedText, isDark, onPress, onLongPress }: any) {
    const ch = CHANNELS.find(c => c.id === item.via) || CHANNELS[0];
    const outcomeColor = OUTCOME_COLOR[item.outcome] || '#64748B';

    return (
        <Pressable
            onPress={() => onPress(item)}
            onLongPress={() => onLongPress(item)}
            style={({ pressed }) => [
                styles.inboxRow,
                { backgroundColor: cardBg, borderColor: cardBorder },
                pressed && { opacity: 0.9, transform: [{ scale: 0.988 }] },
            ]}
        >
                <View style={[styles.avatar, { backgroundColor: ch.color + (isDark ? '22' : '15'), borderColor: ch.color + '40' }]}>
                    <Text style={[styles.avatarText, { color: ch.color }]}>{getInitials(item.participant)}</Text>
                    <View style={[styles.channelIconSmall, { backgroundColor: ch.color, borderColor: cardBg }]}>
                        <Ionicons name={ch.icon as any} size={8} color="#fff" />
                    </View>
                </View>

                <View style={styles.rowContent}>
                    <View style={styles.rowTop}>
                        <Text style={[styles.rowName, { color: primaryText }]} numberOfLines={1}>{item.participant}</Text>
                        <Text style={[styles.rowTime, { color: mutedText }]}>{formatTimeAgo(item.date)}</Text>
                    </View>
                    <Text style={[styles.rowSubject, { color: secondaryText }]} numberOfLines={1}>
                        {item.subject || '(No message content)'}
                    </Text>
                    <View style={styles.rowMeta}>
                        {item.via === 'WhatsApp_App' ? (
                            <View
                                style={[
                                    styles.matchedBadge,
                                    {
                                        backgroundColor: isDark ? 'rgba(2, 132, 199, 0.22)' : '#E0F2FE',
                                        borderColor: isDark ? 'rgba(56, 189, 248, 0.35)' : '#BAE6FD',
                                    },
                                ]}
                            >
                                <Ionicons name="phone-portrait-outline" size={10} color={isDark ? '#38BDF8' : '#0284C7'} />
                                <Text style={[styles.matchedText, { color: isDark ? '#38BDF8' : '#0369A1' }]}>WA App</Text>
                            </View>
                        ) : null}
                        {item.isHandedOff || item.status === 'handed_off' ? (
                            <View
                                style={[
                                    styles.matchedBadge,
                                    {
                                        backgroundColor: isDark ? 'rgba(245, 158, 11, 0.20)' : '#FEF3C7',
                                        borderColor: isDark ? 'rgba(251, 191, 36, 0.35)' : '#FDE68A',
                                    },
                                ]}
                            >
                                <Ionicons name="hand-left-outline" size={10} color={isDark ? '#FBBF24' : '#B45309'} />
                                <Text style={[styles.matchedText, { color: isDark ? '#FBBF24' : '#B45309' }]}>AI Paused</Text>
                            </View>
                        ) : null}
                        {item.isMatched ? (
                            <View
                                style={[
                                    styles.matchedBadge,
                                    {
                                        backgroundColor: isDark ? 'rgba(34, 197, 94, 0.16)' : '#DCFCE7',
                                        borderColor: isDark ? 'rgba(74, 222, 128, 0.28)' : '#BBF7D0',
                                    },
                                ]}
                            >
                                <Ionicons name="link" size={10} color={isDark ? '#4ADE80' : '#16A34A'} />
                                <Text style={[styles.matchedText, { color: isDark ? '#4ADE80' : '#15803D' }]}>CRM</Text>
                            </View>
                        ) : null}
                        {item.outcome ? (
                            <View
                                style={[
                                    styles.outcomeBadge,
                                    {
                                        backgroundColor: outcomeColor + (isDark ? '22' : '14'),
                                        borderColor: outcomeColor + '35',
                                    },
                                ]}
                            >
                                <Text style={[styles.outcomeText, { color: outcomeColor }]}>{item.outcome}</Text>
                            </View>
                        ) : null}
                    </View>
                </View>
                <TouchableOpacity
                    onPress={() => onLongPress(item)}
                    style={[styles.moreBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#F8FAFC', borderColor: cardBorder }]}
                    accessibilityRole="button"
                    accessibilityLabel="Open conversation actions"
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                    <Ionicons name="ellipsis-vertical" size={16} color={mutedText} />
                </TouchableOpacity>
        </Pressable>
    );
});

const styles = StyleSheet.create({
    container: { flex: 1 },
    heroWrapper: { zIndex: 10 },
    navyHero: {
        backgroundColor: '#0B1E3D',
        paddingHorizontal: 12,
        paddingTop: 8,
        paddingBottom: 14,
        position: 'relative',
        overflow: 'hidden',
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
    cardTitle: { fontSize: 16, fontWeight: '700' },
    topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
    headerTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    title: { fontSize: 22, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.3 },
    whiteCountBadge: { backgroundColor: '#FFFFFF', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 7 },
    whiteCountBadgeText: { fontSize: 12, fontWeight: '800', color: '#0B1E3D' },
    subtitle: { fontSize: 12, color: '#94A3B8', fontWeight: '600', marginTop: 2 },
    heroIconBtn: {
        width: 36,
        height: 36,
        borderRadius: 10,
        backgroundColor: 'rgba(255, 255, 255, 0.10)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    filterBadge: { position: 'absolute', top: -4, right: -4, width: 15, height: 15, borderRadius: 7.5, backgroundColor: '#FFFFFF', justifyContent: 'center', alignItems: 'center' },
    filterBadgeText: { color: '#0B1E3D', fontSize: 9, fontWeight: '900' },

    kpiRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
    kpiItem: {
        flex: 1,
        paddingHorizontal: 8,
        paddingVertical: 7,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.12)',
        backgroundColor: 'rgba(255, 255, 255, 0.08)',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    kpiIcon: { width: 24, height: 24, borderRadius: 7, justifyContent: 'center', alignItems: 'center' },
    kpiValue: { fontSize: 13, fontWeight: '800', color: '#FFFFFF' },
    kpiLabel: { fontSize: 9, fontWeight: '700', color: '#94A3B8', textTransform: 'uppercase' },

    heroSearchBar: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(255, 255, 255, 0.09)',
        borderRadius: 12,
        paddingLeft: 12,
        paddingRight: 7,
        height: 42,
        gap: 6,
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.14)',
    },
    searchInput: { flex: 1, minWidth: 0, fontSize: 13, fontWeight: '600', color: '#FFFFFF', padding: 0 },

    filterBar: {
        borderBottomWidth: 1,
        paddingTop: 10,
    },
    channelScroll: { paddingHorizontal: 14, gap: 8, paddingBottom: 10 },
    channelTab: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 11, paddingVertical: 6, borderRadius: 10, borderWidth: 1, gap: 6 },
    channelText: { fontSize: 12, fontWeight: '700' },

    subTabs: { flexDirection: 'row', paddingHorizontal: 16, gap: 20 },
    subTab: { paddingVertical: 9, borderBottomWidth: 2.5, borderBottomColor: 'transparent' },
    subTabText: { fontSize: 13, fontWeight: '800' },

    oauthCard: { margin: 16, padding: 18, borderRadius: 16, borderWidth: 1 },
    listContent: { paddingHorizontal: 10, paddingTop: 10, paddingBottom: 110, gap: 6 },
    inboxRow: {
        flexDirection: 'row',
        padding: 14,
        borderRadius: 16,
        borderWidth: 1,
        alignItems: 'center',
        shadowColor: '#0B1E3D',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 8,
        elevation: 2,
    },
    avatar: { width: 46, height: 46, borderRadius: 14, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
    avatarText: { fontSize: 16, fontWeight: '800' },
    channelIconSmall: { position: 'absolute', bottom: -3, right: -3, width: 17, height: 17, borderRadius: 9, justifyContent: 'center', alignItems: 'center', borderWidth: 2 },
    rowContent: { flex: 1, marginLeft: 13 },
    rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3, gap: 8 },
    rowName: { flex: 1, fontSize: 15, fontWeight: '800' },
    rowTime: { fontSize: 11, fontWeight: '600' },
    rowSubject: { fontSize: 13, fontWeight: '500', marginBottom: 8 },
    rowMeta: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
    matchedBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, borderWidth: 1 },
    matchedText: { fontSize: 10, fontWeight: '800' },
    outcomeBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, borderWidth: 1 },
    outcomeText: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
    moreBtn: { width: 32, height: 32, borderRadius: 10, borderWidth: 1, justifyContent: 'center', alignItems: 'center', marginLeft: 8 },

    center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    loadingText: { marginTop: 14, fontSize: 14, fontWeight: '700' },

    emptyContainer: { alignItems: 'center', marginTop: 24, borderRadius: 16, borderWidth: 1, paddingVertical: 36, paddingHorizontal: 20 },
    emptyIconWrap: { width: 84, height: 84, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
    emptyTitle: { fontSize: 19, fontWeight: '800', marginTop: 16 },
    emptySub: { fontSize: 13, fontWeight: '500', marginTop: 6, textAlign: 'center' },
    refreshEmptyBtn: { marginTop: 20, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 12 },

    modalOverlay: { flex: 1, backgroundColor: 'rgba(11, 30, 61, 0.55)', justifyContent: 'flex-end' },
    actionSheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 32, overflow: 'hidden' },
    sheetHeader: { alignItems: 'center', padding: 18, backgroundColor: '#0B1E3D' },
    sheetIndicator: { width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)', marginBottom: 12 },
    sheetTitle: { fontSize: 18, fontWeight: '800', color: '#FFFFFF' },
    sheetSub: { fontSize: 12, fontWeight: '600', color: '#94A3B8', marginTop: 3 },
    sheetBody: { padding: 18, gap: 10 },
    actionBtn: { flexDirection: 'row', alignItems: 'center', padding: 15, borderRadius: 14, borderWidth: 1, gap: 12 },
    actionLabel: { fontSize: 15, fontWeight: '700' },
});
