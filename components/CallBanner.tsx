import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    Animated,
    TouchableOpacity,
    Platform,
    LayoutAnimation,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { CallerInfo } from '@/services/contacts.service';
import { resolveThemeAccents } from '@/utils/themeAccents';
import { useAppWidth } from '@/utils/responsive';
import { formatPrice } from '@/utils/format.utils';

const OID_HEX_RE = /^[0-9a-f]{24}$/i;

export type CallBannerInfo = CallerInfo & {
    direction?: 'Incoming Call' | 'Outgoing Call' | string;
    isIncoming?: boolean;
    autoDial?: boolean;
};

interface Props {
    info: CallBannerInfo | null;
    onClose: () => void;
    onDial?: (mobile: string) => void;
}

type TabType = 'Lead' | 'Deal' | 'Contact' | 'Inventory' | 'Activity';
const ALL_TABS: TabType[] = ['Lead', 'Deal', 'Contact', 'Inventory', 'Activity'];

const safeString = (val: any): string => {
    if (val === null || val === undefined || val === '—') return '';
    if (Array.isArray(val)) {
        return val.map(safeString).filter(Boolean).join(', ');
    }
    if (typeof val === 'object') {
        const candidate =
            val.lookup_value ||
            val.name ||
            val.fullName ||
            val.title ||
            val.projectName ||
            val.label ||
            '';
        const str = String(candidate).trim();
        return OID_HEX_RE.test(str) ? '' : str;
    }
    const str = String(val).trim();
    if (!str || str === 'undefined' || str === 'null' || OID_HEX_RE.test(str)) return '';
    return str;
};

function formatBannerBudget(val: any): string {
    if (val === null || val === undefined || val === '') return '';
    if (typeof val === 'number' || (typeof val === 'object' && ('value' in val || 'amount' in val))) {
        const formatted = formatPrice(val);
        return formatted === '—' ? '' : formatted;
    }
    const str = safeString(val);
    if (!str) return '';
    if (/^\d+$/.test(str)) {
        const formatted = formatPrice(Number(str));
        return formatted === '—' ? '' : formatted;
    }
    return str;
}

export default function CallBanner({ info, onClose, onDial }: Props) {
    const themeCtx = useTheme() as any;
    const { theme } = themeCtx;
    const accents = resolveThemeAccents(themeCtx);
    const insets = useSafeAreaInsets();
    const appWidth = useAppWidth();
    const router = useRouter();

    const slideAnim = useRef(new Animated.Value(-500)).current;
    const [activeTab, setActiveTab] = useState<TabType>('Lead');
    const [countdown, setCountdown] = useState<number | null>(null);
    const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const cardBg = accents.isDark ? (theme.card || '#181818') : '#FFFFFF';
    const subBoxBg = accents.isDark ? 'rgba(255,255,255,0.05)' : '#F8FAFC';
    const borderCol = accents.isDark ? 'rgba(255,255,255,0.12)' : '#E2E8F0';
    const primaryText = accents.isDark ? '#FFFFFF' : '#0F172A';
    const secondaryText = accents.isDark ? '#CBD5E1' : '#475569';
    const mutedText = accents.isDark ? '#94A3B8' : '#64748B';

    const clearAutoDialTimer = () => {
        if (timerRef.current) {
            clearInterval(timerRef.current);
            timerRef.current = null;
        }
        setCountdown(null);
    };

    useEffect(() => {
        if (info) {
            if (info.type && ALL_TABS.includes(info.type as TabType)) {
                setActiveTab(info.type as TabType);
            } else if (info.contexts) {
                const firstAvailable = ALL_TABS.find((t) => Boolean(info.contexts?.[t]));
                if (firstAvailable) setActiveTab(firstAvailable);
            }

            Animated.spring(slideAnim, {
                toValue: 0,
                useNativeDriver: true,
                tension: 50,
                friction: 9,
            }).start();

            // Opt-in auto-dial ONLY when explicitly requested (never on already-dialed outgoing or incoming calls)
            clearAutoDialTimer();
            if (onDial && info.autoDial === true && !info.isIncoming) {
                setCountdown(3);
                timerRef.current = setInterval(() => {
                    setCountdown((prev) => {
                        if (prev === 1) {
                            clearAutoDialTimer();
                            onDial(info.mobile);
                            onClose();
                            return null;
                        }
                        return prev ? prev - 1 : null;
                    });
                }, 1000);
            }
        } else {
            clearAutoDialTimer();
            Animated.timing(slideAnim, {
                toValue: -500,
                duration: 240,
                useNativeDriver: true,
            }).start();
        }

        return () => {
            if (timerRef.current) {
                clearInterval(timerRef.current);
                timerRef.current = null;
            }
        };
    }, [info]);

    const availableTabs = useMemo(() => {
        if (!info) return [];
        return ALL_TABS.filter((tab) => Boolean(info.contexts?.[tab] || info.type === tab));
    }, [info]);

    if (!info) return null;

    const currentData = info.contexts?.[activeTab] || (info.type === activeTab ? info : null);
    const hasEntityId = Boolean(currentData?.entityId && !/^anonymous$/i.test(String(currentData.entityId)));
    const isMatchedCaller = info.isMatched !== false && info.type !== 'Anonymous' && (hasEntityId || availableTabs.length > 0);

    const getTabConfig = (tab: TabType) => {
        const hasData = Boolean(info.contexts?.[tab] || info.type === tab);
        switch (tab) {
            case 'Lead':
                return { color: '#3B82F6', icon: 'person-add-outline', active: hasData };
            case 'Deal':
                return { color: '#10B981', icon: 'briefcase-outline', active: hasData };
            case 'Contact':
                return { color: '#06B6D4', icon: 'person-circle-outline', active: hasData };
            case 'Inventory':
                return { color: '#8B5CF6', icon: 'business-outline', active: hasData };
            case 'Activity':
                return { color: '#F59E0B', icon: 'time-outline', active: hasData };
        }
    };

    const activeCfg = getTabConfig(activeTab);
    const displayName = safeString(currentData?.name || info.name) || (isMatchedCaller ? 'CRM Caller' : 'Unknown Caller');
    const projectLabel = safeString(currentData?.projectName) || safeString(currentData?.unitNumber) || '';
    const intentLabel = safeString(currentData?.intent);
    const subCategoryLabel = safeString(currentData?.subCategory);
    const budgetLabel = activeTab !== 'Activity' ? formatBannerBudget(currentData?.budget) : '';
    const statusLabel = safeString(currentData?.status);

    const changeTab = (tab: TabType) => {
        if (Platform.OS !== 'web') {
            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        }
        setActiveTab(tab);
    };

    const handleSaveAsLead = () => {
        onClose();
        router.push({
            pathname: '/add-lead',
            params: {
                mobile: info.mobile,
                name: displayName === 'Unknown Caller' ? '' : displayName,
            },
        } as any);
    };

    const handlePressProfile = () => {
        if (!hasEntityId) {
            handleSaveAsLead();
            return;
        }
        const targetId = String(currentData.entityId);
        onClose();
        switch (activeTab) {
            case 'Lead':
                router.push({ pathname: '/lead-detail', params: { id: targetId } } as any);
                break;
            case 'Deal':
                router.push({ pathname: '/deal-detail', params: { id: targetId } } as any);
                break;
            case 'Inventory':
                router.push({ pathname: '/inventory-detail', params: { id: targetId } } as any);
                break;
            case 'Contact':
                router.push({ pathname: '/contact-detail', params: { id: targetId } } as any);
                break;
            case 'Activity':
                router.push(`/activity/${encodeURIComponent(targetId)}` as any);
                break;
        }
    };

    const handleLogResult = () => {
        const entityTypeForOutcome =
            activeTab === 'Activity'
                ? (info.type === 'Deal' || info.type === 'Inventory' || info.type === 'Lead' ? info.type : 'Lead')
                : activeTab === 'Contact'
                    ? 'Contact'
                    : activeTab;

        const targetEntityId =
            activeTab === 'Activity'
                ? (info.entityId && info.entityId !== 'anonymous' ? info.entityId : '')
                : (hasEntityId ? String(currentData.entityId) : '');

        onClose();
        router.push({
            pathname: '/outcome',
            params: {
                id: info.pendingActivityId || 'new',
                entityId: targetEntityId,
                entityType: isMatchedCaller ? entityTypeForOutcome : 'Lead',
                entityName: displayName,
                actType: 'Call',
                mobile: info.mobile,
                direction: info.direction || (info.isIncoming ? 'Incoming Call' : 'Outgoing Call'),
            },
        } as any);
    };

    const handleRedial = () => {
        if (!onDial) return;
        clearAutoDialTimer();
        onDial(info.mobile);
        onClose();
    };

    const bannerWidth = Math.min(Math.max(appWidth - 20, 300), 520);
    const directionBadgeText = !isMatchedCaller
        ? 'UNSAVED NUMBER'
        : info.direction === 'Outgoing Call' || info.isIncoming === false
            ? 'OUTGOING CALL'
            : 'INCOMING CALL';

    return (
        <Animated.View
            style={[
                styles.container,
                {
                    top: Math.max(insets.top + 8, Platform.OS === 'ios' ? 48 : 20),
                    transform: [{ translateY: slideAnim }],
                },
            ]}
        >
            <View
                style={[
                    styles.banner,
                    {
                        width: bannerWidth,
                        backgroundColor: cardBg,
                        borderColor: borderCol,
                    },
                ]}
            >
                {/* Hero Identity Band (Lead-Detail Architectural Style) */}
                <View style={[styles.heroHeader, { backgroundColor: accents.heroBg }]}>
                    <View style={styles.heroTopRow}>
                        <View
                            style={[
                                styles.directionPill,
                                {
                                    backgroundColor: !isMatchedCaller
                                        ? 'rgba(245, 158, 11, 0.24)'
                                        : accents.heroBadgeBg,
                                    borderColor: !isMatchedCaller
                                        ? 'rgba(251, 191, 36, 0.45)'
                                        : accents.heroBadgeBorder,
                                },
                            ]}
                        >
                            <Ionicons
                                name={!isMatchedCaller ? 'help-circle' : info.isIncoming === false ? 'call-outline' : 'call'}
                                size={11}
                                color={!isMatchedCaller ? '#FDE68A' : accents.heroBadgeText}
                            />
                            <Text
                                style={[
                                    styles.directionText,
                                    { color: !isMatchedCaller ? '#FEF3C7' : accents.heroBadgeText },
                                ]}
                            >
                                {directionBadgeText}
                            </Text>
                        </View>

                        <TouchableOpacity
                            onPress={onClose}
                            style={styles.closeBtn}
                            accessibilityRole="button"
                            accessibilityLabel="Close call banner"
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                            <Ionicons name="close" size={18} color="#E2E8F0" />
                        </TouchableOpacity>
                    </View>

                    <View style={styles.callerIdentity}>
                        <View style={[styles.avatar, { backgroundColor: activeCfg.color }]}>
                            <Text style={styles.avatarText}>{displayName.charAt(0).toUpperCase() || '?'}</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.name} numberOfLines={1}>
                                {displayName}
                            </Text>
                            <Text style={styles.mobile}>{info.mobile}</Text>
                        </View>
                    </View>

                    {availableTabs.length > 0 && (
                        <View style={styles.tabStrip}>
                            {ALL_TABS.map((tab) => {
                                const tabCfg = getTabConfig(tab);
                                if (!tabCfg.active) return null;
                                const isActive = activeTab === tab;
                                return (
                                    <TouchableOpacity
                                        key={tab}
                                        onPress={() => changeTab(tab)}
                                        accessibilityRole="tab"
                                        accessibilityLabel={`${tab} context`}
                                        accessibilityState={{ selected: isActive }}
                                        style={[
                                            styles.tabPill,
                                            isActive
                                                ? { backgroundColor: '#FFFFFF' }
                                                : { backgroundColor: 'rgba(255,255,255,0.12)' },
                                        ]}
                                    >
                                        <Ionicons
                                            name={tabCfg.icon as any}
                                            size={13}
                                            color={isActive ? tabCfg.color : '#E2E8F0'}
                                        />
                                        <Text
                                            style={[
                                                styles.tabPillText,
                                                { color: isActive ? '#0F172A' : '#E2E8F0' },
                                            ]}
                                        >
                                            {tab}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    )}
                </View>

                {/* Context Intelligence Body */}
                <View style={styles.body}>
                    {isMatchedCaller && currentData ? (
                        <View style={[styles.intelligenceCard, { backgroundColor: subBoxBg, borderColor: borderCol }]}>
                            <View style={styles.contextHeader}>
                                <View style={[styles.typeBadge, { backgroundColor: activeCfg.color + '20' }]}>
                                    <Text style={[styles.typeText, { color: activeCfg.color }]}>{activeTab.toUpperCase()}</Text>
                                </View>
                                {Boolean(statusLabel) && (
                                    <View style={[styles.statusBadge, { backgroundColor: cardBg, borderColor: borderCol }]}>
                                        <Text style={[styles.statusText, { color: secondaryText }]} numberOfLines={1}>
                                            {statusLabel}
                                        </Text>
                                    </View>
                                )}
                            </View>

                            <View style={styles.dataGrid}>
                                <View style={styles.dataBlock}>
                                    <Text style={[styles.dataLabel, { color: mutedText }]}>
                                        {activeTab === 'Activity' ? 'DUE DATE' : activeTab === 'Contact' ? 'PROFESSION' : 'INTENT / TYPE'}
                                    </Text>
                                    <Text style={[styles.dataValue, { color: primaryText }]} numberOfLines={2}>
                                        {intentLabel || 'General Inquiry'}
                                        {subCategoryLabel ? ` · ${subCategoryLabel}` : ''}
                                    </Text>
                                </View>

                                <View style={[styles.dataBlock, styles.dataBlockRight, { borderLeftColor: borderCol }]}>
                                    <Text style={[styles.dataLabel, { color: mutedText }]}>
                                        {activeTab === 'Activity' ? 'SUBJECT / NOTES' : activeTab === 'Contact' ? 'ENTITY LINK' : 'PROJECT / UNIT'}
                                    </Text>
                                    <Text style={[styles.dataValue, { color: primaryText }]} numberOfLines={2}>
                                        {projectLabel || (activeTab === 'Contact' ? 'CRM Contact' : '—')}
                                    </Text>
                                </View>
                            </View>

                            {Boolean(budgetLabel) && (
                                <View style={[styles.highValueRow, { backgroundColor: accents.primarySoft, borderColor: accents.borderFocus }]}>
                                    <Ionicons name="wallet-outline" size={14} color={accents.primaryTint} />
                                    <Text style={[styles.highValueLabel, { color: secondaryText }]}>VALUATION / BUDGET</Text>
                                    <Text style={[styles.highValueText, { color: accents.primaryTint }]}>{budgetLabel}</Text>
                                </View>
                            )}
                        </View>
                    ) : (
                        <View style={[styles.emptyState, { backgroundColor: subBoxBg, borderColor: borderCol }]}>
                            <Ionicons name="person-add-outline" size={22} color={accents.primaryTint} />
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.emptyTitle, { color: primaryText }]}>Unmatched Phone Number</Text>
                                <Text style={[styles.emptyText, { color: mutedText }]}>
                                    Not found in visible Leads, Contacts, Deals, or Inventory. Save as a Lead in one tap.
                                </Text>
                            </View>
                        </View>
                    )}

                    {/* Action Hub */}
                    <View style={styles.actionHub}>
                        {countdown !== null ? (
                            <TouchableOpacity
                                style={[styles.primaryBtn, { backgroundColor: '#EF4444' }]}
                                onPress={clearAutoDialTimer}
                                accessibilityRole="button"
                                accessibilityLabel="Cancel auto-dial"
                            >
                                <Ionicons name="stop-circle" size={18} color="#FFFFFF" />
                                <Text style={styles.primaryBtnText}>Cancel Auto-Dial ({countdown}s)</Text>
                            </TouchableOpacity>
                        ) : !isMatchedCaller ? (
                            <>
                                <TouchableOpacity
                                    style={[styles.primaryBtn, { backgroundColor: accents.primary }]}
                                    onPress={handleSaveAsLead}
                                    accessibilityRole="button"
                                    accessibilityLabel="Save as Lead"
                                >
                                    <Ionicons name="person-add" size={17} color="#FFFFFF" />
                                    <Text style={styles.primaryBtnText}>+ Save as Lead</Text>
                                </TouchableOpacity>

                                <TouchableOpacity
                                    style={[styles.secondaryBtn, { borderColor: borderCol, backgroundColor: subBoxBg }]}
                                    onPress={handleLogResult}
                                    accessibilityRole="button"
                                    accessibilityLabel="Log Result"
                                >
                                    <Ionicons name="checkmark-done" size={17} color={primaryText} />
                                    <Text style={[styles.secondaryBtnText, { color: primaryText }]}>Log Call</Text>
                                </TouchableOpacity>
                            </>
                        ) : (
                            <>
                                <TouchableOpacity
                                    style={[styles.secondaryBtn, { borderColor: borderCol, backgroundColor: subBoxBg }]}
                                    onPress={handlePressProfile}
                                    accessibilityRole="button"
                                    accessibilityLabel="View Full"
                                >
                                    <Ionicons name="open-outline" size={16} color={primaryText} />
                                    <Text style={[styles.secondaryBtnText, { color: primaryText }]}>View Full</Text>
                                </TouchableOpacity>

                                <TouchableOpacity
                                    style={[styles.primaryBtn, { backgroundColor: accents.primary }]}
                                    onPress={handleLogResult}
                                    accessibilityRole="button"
                                    accessibilityLabel="Log Result"
                                >
                                    <Ionicons name="checkmark-done" size={17} color="#FFFFFF" />
                                    <Text style={styles.primaryBtnText}>Log Result</Text>
                                </TouchableOpacity>

                                {Boolean(onDial) && (
                                    <TouchableOpacity
                                        style={[styles.dialIconBtn, { backgroundColor: '#10B981' }]}
                                        onPress={handleRedial}
                                        accessibilityRole="button"
                                        accessibilityLabel="Dial number"
                                    >
                                        <Ionicons name="call" size={18} color="#FFFFFF" />
                                    </TouchableOpacity>
                                )}
                            </>
                        )}
                    </View>
                </View>
            </View>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    container: {
        position: 'absolute',
        left: 0,
        right: 0,
        alignItems: 'center',
        zIndex: 9999,
        paddingHorizontal: 10,
    },
    banner: {
        borderRadius: 22,
        borderWidth: 1,
        overflow: 'hidden',
        ...Platform.select({
            ios: {
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 14 },
                shadowOpacity: 0.28,
                shadowRadius: 26,
            },
            android: {
                elevation: 18,
            },
            default: {
                boxShadow: '0px 14px 32px rgba(2, 6, 23, 0.28)',
            },
        }),
    },
    heroHeader: {
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: 14,
        gap: 10,
    },
    heroTopRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    directionPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 9,
        paddingVertical: 3,
        borderRadius: 999,
        borderWidth: 1,
    },
    directionText: {
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.6,
    },
    closeBtn: {
        width: 28,
        height: 28,
        borderRadius: 14,
        backgroundColor: 'rgba(255,255,255,0.14)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    callerIdentity: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    avatar: {
        width: 42,
        height: 42,
        borderRadius: 13,
        justifyContent: 'center',
        alignItems: 'center',
    },
    avatarText: {
        fontSize: 18,
        fontWeight: '900',
        color: '#FFFFFF',
    },
    name: {
        fontSize: 17,
        fontWeight: '800',
        color: '#FFFFFF',
        letterSpacing: -0.3,
    },
    mobile: {
        fontSize: 12,
        fontWeight: '600',
        color: '#CBD5E1',
        marginTop: 1,
    },
    tabStrip: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
        marginTop: 2,
    },
    tabPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 9,
        paddingVertical: 5,
        borderRadius: 9,
    },
    tabPillText: {
        fontSize: 11,
        fontWeight: '700',
    },
    body: {
        padding: 14,
        gap: 12,
    },
    intelligenceCard: {
        borderRadius: 14,
        borderWidth: 1,
        padding: 12,
        gap: 10,
    },
    contextHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 8,
    },
    typeBadge: {
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 6,
    },
    typeText: {
        fontSize: 10,
        fontWeight: '900',
        letterSpacing: 0.4,
    },
    statusBadge: {
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 6,
        borderWidth: 1,
        maxWidth: '65%',
    },
    statusText: {
        fontSize: 10,
        fontWeight: '700',
    },
    dataGrid: {
        flexDirection: 'row',
    },
    dataBlock: {
        flex: 1,
    },
    dataBlockRight: {
        borderLeftWidth: 1,
        paddingLeft: 12,
    },
    dataLabel: {
        fontSize: 9,
        fontWeight: '800',
        marginBottom: 3,
        letterSpacing: 0.5,
    },
    dataValue: {
        fontSize: 13,
        fontWeight: '700',
    },
    highValueRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderRadius: 10,
        borderWidth: 1,
        gap: 7,
    },
    highValueLabel: {
        fontSize: 10,
        fontWeight: '800',
    },
    highValueText: {
        fontSize: 13,
        fontWeight: '900',
        flex: 1,
        textAlign: 'right',
    },
    emptyState: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
    },
    emptyTitle: {
        fontSize: 13,
        fontWeight: '800',
        marginBottom: 2,
    },
    emptyText: {
        fontSize: 11,
        fontWeight: '500',
        lineHeight: 16,
    },
    actionHub: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    secondaryBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 11,
        borderRadius: 12,
        borderWidth: 1,
        gap: 6,
    },
    secondaryBtnText: {
        fontSize: 13,
        fontWeight: '700',
    },
    primaryBtn: {
        flex: 1.3,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 11,
        borderRadius: 12,
        gap: 6,
    },
    primaryBtnText: {
        fontSize: 13,
        fontWeight: '800',
        color: '#FFFFFF',
    },
    dialIconBtn: {
        width: 44,
        height: 44,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
});
