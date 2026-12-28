import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from "@/context/ThemeContext";
import { ParsedDeal } from "@/utils/dealParser";

export interface IntakeCardMeta {
    _id?: string;
    status?: string;
    source_type?: string;
    verification_status?: string;
    duplicateCount?: number;
    groupName?: string;
}

interface Props {
    item: ParsedDeal;
    meta?: IntakeCardMeta;
    onProcess: () => void;
    onInspect?: () => void;
    onDelete?: () => void;
}

export default function IntakeItemCard({ item, meta, onProcess, onInspect, onDelete }: Props) {
    const { theme, isDarkMode } = useTheme();
    const isDark = Boolean(isDarkMode) || theme.background === '#121212' || theme.background === '#0F172A';
    const cardBg = isDark ? (theme.card || '#181818') : '#FFFFFF';
    const cardBorder = isDark ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0';
    const subBoxBg = isDark ? 'rgba(255, 255, 255, 0.04)' : '#F8FAFC';
    const subBoxBorder = isDark ? 'rgba(255, 255, 255, 0.08)' : '#E2E8F0';
    const primaryText = isDark ? (theme.text || '#FFFFFF') : '#0F172A';
    const secondaryText = isDark ? (theme.textSecondary || '#CBD5E1') : (theme.textSecondary || '#475569');
    const mutedText = isDark ? (theme.textMuted || theme.textLight || '#94A3B8') : (theme.textLight || theme.textMuted || '#64748B');
    const accentBlue = isDark ? '#60A5FA' : '#2563EB';

    const getIntentInfo = () => {
        switch (item.intent) {
            case 'BUYER': return { color: isDark ? '#60A5FA' : '#2563EB', label: 'BUYER', icon: 'person' };
            case 'SELLER': return { color: isDark ? '#34D399' : '#059669', label: 'SELLER', icon: 'home' };
            case 'LANDLORD': return { color: isDark ? '#A78BFA' : '#7C3AED', label: 'LANDLORD', icon: 'key' };
            case 'TENANT': return { color: isDark ? '#FBBF24' : '#D97706', label: 'TENANT', icon: 'business' };
            default: return { color: isDark ? '#94A3B8' : '#64748B', label: 'UNKNOWN', icon: 'help' };
        }
    };

    const intent = getIntentInfo();

    const getConfidenceColor = (score: number) => {
        if (score >= 70) return isDark ? '#34D399' : '#10B981';
        if (score >= 40) return isDark ? '#FBBF24' : '#F59E0B';
        return isDark ? '#F87171' : '#EF4444';
    };

    const confidenceColor = getConfidenceColor(item.confidenceScore);

    return (
        <TouchableOpacity
            activeOpacity={onInspect ? 0.9 : 1}
            onPress={onInspect}
            disabled={!onInspect}
            style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}
        >
            <View style={styles.cardBody}>
                <View style={styles.header}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', flex: 1 }}>
                        <View
                            style={[
                                styles.intentBadge,
                                {
                                    backgroundColor: intent.color + (isDark ? '22' : '15'),
                                    borderColor: intent.color + '40',
                                },
                            ]}
                        >
                            <Ionicons name={intent.icon as any} size={12} color={intent.color} />
                            <Text style={[styles.intentText, { color: intent.color }]}>{intent.label}</Text>
                        </View>
                        {meta?.verification_status ? (
                            <View style={[styles.confidenceRow, { backgroundColor: meta.verification_status === 'verified' ? '#DCFCE7' : '#FEF3C7', borderColor: meta.verification_status === 'verified' ? '#86EFAC' : '#FDE68A' }]}>
                                <Text style={{ fontSize: 9, fontWeight: '800', color: meta.verification_status === 'verified' ? '#166534' : '#92400E' }}>
                                    {String(meta.verification_status).replace(/_/g, ' ').toUpperCase()}
                                </Text>
                            </View>
                        ) : null}
                        {meta?.duplicateCount && meta.duplicateCount > 0 ? (
                            <View style={[styles.confidenceRow, { backgroundColor: '#FEE2E2', borderColor: '#FCA5A5' }]}>
                                <Text style={{ fontSize: 9, fontWeight: '800', color: '#991B1B' }}>{meta.duplicateCount}x DUP</Text>
                            </View>
                        ) : null}
                    </View>

                    <View style={[styles.confidenceRow, { backgroundColor: subBoxBg, borderColor: subBoxBorder }]}>
                        <View style={[styles.dot, { backgroundColor: confidenceColor }]} />
                        <Text style={[styles.confidenceText, { color: secondaryText }]}>
                            {item.confidenceScore}% Confidence
                        </Text>
                    </View>
                </View>

                <View style={styles.content}>
                    <View style={styles.locationRow}>
                        <View
                            style={[
                                styles.locationIconWrap,
                                {
                                    backgroundColor: isDark ? 'rgba(59, 130, 246, 0.16)' : '#EFF6FF',
                                    borderColor: isDark ? 'rgba(96, 165, 250, 0.30)' : '#DBEAFE',
                                },
                            ]}
                        >
                            <Ionicons name="location-outline" size={14} color={accentBlue} />
                        </View>
                        <Text style={[styles.location, { color: primaryText }]} numberOfLines={1}>
                            {item.location}
                        </Text>
                    </View>

                    <View style={[styles.specsBox, { backgroundColor: subBoxBg, borderColor: subBoxBorder }]}>
                        <View style={styles.specsRow}>
                            <View style={styles.specItem}>
                                <Ionicons name="pricetag-outline" size={13} color={accentBlue} />
                                <Text style={[styles.specText, { color: secondaryText }]}>
                                    {item.category} • {item.type}
                                </Text>
                            </View>
                            {item.specs.size ? (
                                <View style={styles.specItem}>
                                    <Ionicons name="expand-outline" size={13} color={mutedText} />
                                    <Text style={[styles.specText, { color: secondaryText }]}>{item.specs.size}</Text>
                                </View>
                            ) : null}
                            {item.specs.price ? (
                                <View style={styles.specItem}>
                                    <Ionicons name="cash-outline" size={13} color={isDark ? '#34D399' : '#059669'} />
                                    <Text style={[styles.specText, styles.priceText, { color: primaryText }]}>
                                        {item.specs.price}
                                    </Text>
                                </View>
                            ) : null}
                        </View>
                    </View>

                    {item.remarks ? (
                        <View
                            style={[
                                styles.remarksWrap,
                                {
                                    borderLeftColor: accentBlue,
                                    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.02)' : '#F8FAFC',
                                },
                            ]}
                        >
                            <Text style={[styles.remarks, { color: mutedText }]} numberOfLines={2}>
                                "{item.remarks}"
                            </Text>
                        </View>
                    ) : null}

                    {item.contacts.length > 0 ? (
                        <View
                            style={[
                                styles.contactRow,
                                {
                                    backgroundColor: isDark ? 'rgba(37, 99, 235, 0.14)' : '#EFF6FF',
                                    borderColor: isDark ? 'rgba(96, 165, 250, 0.28)' : '#DBEAFE',
                                },
                            ]}
                        >
                            <Ionicons name="call-outline" size={13} color={accentBlue} />
                            <Text style={[styles.contactText, { color: accentBlue }]}>
                                {item.contacts[0].mobile}
                            </Text>
                        </View>
                    ) : null}
                </View>
            </View>

            <View style={[styles.footer, { backgroundColor: subBoxBg, borderTopColor: subBoxBorder }]}>
                <View style={styles.tags}>
                    {item.tags.map((tag, idx) => (
                        <View
                            key={idx}
                            style={[
                                styles.tag,
                                {
                                    backgroundColor: isDark ? 'rgba(37, 99, 235, 0.18)' : '#EFF6FF',
                                    borderColor: isDark ? 'rgba(96, 165, 250, 0.28)' : '#DBEAFE',
                                },
                            ]}
                        >
                            <Text style={[styles.tagText, { color: accentBlue }]}>{tag}</Text>
                        </View>
                    ))}
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    {onDelete ? (
                        <TouchableOpacity
                            onPress={onDelete}
                            style={{ padding: 7, borderRadius: 10, backgroundColor: isDark ? 'rgba(239,68,68,0.16)' : '#FEF2F2', borderWidth: 1, borderColor: isDark ? 'rgba(248,113,113,0.3)' : '#FECACA' }}
                            accessibilityLabel="Dismiss intake"
                        >
                            <Ionicons name="trash-outline" size={14} color="#EF4444" />
                        </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity
                        style={[styles.processBtn, { backgroundColor: '#2563EB' }]}
                        onPress={onProcess}
                        activeOpacity={0.85}
                    >
                        <Text style={styles.processBtnText}>Process</Text>
                        <Ionicons name="arrow-forward" size={14} color="#fff" />
                    </TouchableOpacity>
                </View>
            </View>
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    card: {
        borderRadius: 16,
        borderWidth: 1,
        marginBottom: 12,
        overflow: 'hidden',
        shadowColor: '#0B1E3D',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.06,
        shadowRadius: 10,
        elevation: 2,
    },
    cardBody: {
        padding: 16,
        paddingBottom: 12,
    },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 12,
    },
    intentBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 9,
        paddingVertical: 4,
        borderRadius: 8,
        borderWidth: 1,
        gap: 5,
    },
    intentText: {
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.4,
    },
    confidenceRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
        borderWidth: 1,
    },
    dot: {
        width: 7,
        height: 7,
        borderRadius: 4,
    },
    confidenceText: {
        fontSize: 11,
        fontWeight: '700',
    },
    content: {
        gap: 10,
    },
    locationRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    locationIconWrap: {
        width: 26,
        height: 26,
        borderRadius: 8,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    location: {
        flex: 1,
        fontSize: 17,
        fontWeight: '800',
        letterSpacing: -0.2,
    },
    specsBox: {
        borderRadius: 12,
        borderWidth: 1,
        paddingHorizontal: 10,
        paddingVertical: 9,
    },
    specsRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 12,
    },
    specItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
    },
    specText: {
        fontSize: 12,
        fontWeight: '600',
    },
    priceText: {
        fontWeight: '800',
    },
    remarksWrap: {
        borderLeftWidth: 3,
        borderRadius: 6,
        paddingLeft: 10,
        paddingVertical: 4,
    },
    remarks: {
        fontSize: 12,
        lineHeight: 18,
        fontStyle: 'italic',
    },
    contactRow: {
        alignSelf: 'flex-start',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 8,
        borderWidth: 1,
    },
    contactText: {
        fontSize: 12,
        fontWeight: '700',
    },
    footer: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 11,
        borderTopWidth: 1,
        gap: 10,
    },
    tags: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
        flex: 1,
    },
    tag: {
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 6,
        borderWidth: 1,
    },
    tagText: {
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.3,
    },
    processBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 14,
        paddingVertical: 9,
        borderRadius: 10,
        gap: 6,
    },
    processBtnText: {
        color: '#fff',
        fontSize: 13,
        fontWeight: '800',
    },
});

