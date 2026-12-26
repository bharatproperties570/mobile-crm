import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    KeyboardAvoidingView,
    Modal,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { resolveThemeAccents } from '@/utils/themeAccents';
import { useAppWidth } from '@/utils/responsive';
import { ActionSheetHeader, actionSheetStyles } from '@/components/ActionSheetPrimitives';
import { addActivity, completeActivity } from '@/services/activities.service';
import { createIdempotencyKey } from '@/services/offlineQueue.service';

export interface PostCallSession {
    sessionId: string;
    mobile: string;
    entityId?: string;
    entityType?: string;
    entityName: string;
    direction?: 'Incoming Call' | 'Outgoing Call' | 'Missed Call' | string;
    startTime: number;
    durationSec?: number;
    pendingActivityId?: string | null;
}

interface Props {
    session: PostCallSession | null;
    onClose: () => void;
}

interface QuickDispositionOption {
    id: string;
    label: string;
    status: string;
    outcome: string;
    icon: string;
    color: string;
}

const QUICK_OUTCOMES: QuickDispositionOption[] = [
    { id: 'interested', label: 'Interested', status: 'Answered / Connected', outcome: 'Interested', icon: 'thumbs-up-outline', color: '#10B981' },
    { id: 'followup', label: 'Follow-up', status: 'Answered / Connected', outcome: 'Follow-up Required', icon: 'calendar-outline', color: '#2563EB' },
    { id: 'callback', label: 'Call Back', status: 'Busy', outcome: 'Call Back Later', icon: 'time-outline', color: '#F59E0B' },
    { id: 'no_answer', label: 'No Answer', status: 'No Answer', outcome: 'No response', icon: 'call-outline', color: '#64748B' },
    { id: 'not_interested', label: 'Not Interested', status: 'Answered / Connected', outcome: 'Not Interested', icon: 'close-circle-outline', color: '#EF4444' },
    { id: 'wrong_num', label: 'Wrong No.', status: 'Wrong Number', outcome: 'Invalid Lead', icon: 'alert-circle-outline', color: '#DC2626' },
];

type FollowUpPreset = 'none' | 'tomorrow_11' | 'plus_2d' | 'next_week';

const FOLLOW_UP_PRESETS: { id: FollowUpPreset; label: string }[] = [
    { id: 'none', label: 'No Follow-up' },
    { id: 'tomorrow_11', label: 'Tomorrow 11 AM' },
    { id: 'plus_2d', label: '+2 Days' },
    { id: 'next_week', label: 'Next Week' },
];

function computeFollowUpDate(preset: FollowUpPreset): { dueDate: string; dueTime: string } | null {
    if (preset === 'none') return null;
    const target = new Date();
    if (preset === 'tomorrow_11') target.setDate(target.getDate() + 1);
    else if (preset === 'plus_2d') target.setDate(target.getDate() + 2);
    else if (preset === 'next_week') target.setDate(target.getDate() + 7);
    const yyyy = target.getFullYear();
    const mm = String(target.getMonth() + 1).padStart(2, '0');
    const dd = String(target.getDate()).padStart(2, '0');
    return { dueDate: `${yyyy}-${mm}-${dd}`, dueTime: '11:00' };
}

export function formatCallDuration(durationSec?: number): string {
    if (!durationSec || durationSec <= 0) return 'Ended';
    const mins = Math.floor(durationSec / 60);
    const secs = Math.floor(durationSec % 60);
    if (mins === 0) return `${secs}s`;
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export default function PostCallOutcomeSheet({ session, onClose }: Props) {
    const themeCtx = useTheme() as any;
    const { theme } = themeCtx;
    const accents = resolveThemeAccents(themeCtx);
    const insets = useSafeAreaInsets();
    const appWidth = useAppWidth();
    const router = useRouter();

    const [selectedOutcomeId, setSelectedOutcomeId] = useState<string>('interested');
    const [note, setNote] = useState<string>('');
    const [followUp, setFollowUp] = useState<FollowUpPreset>('none');
    const [saving, setSaving] = useState<boolean>(false);
    const idempotencyKeyRef = useRef<string | null>(null);
    const followUpKeyRef = useRef<string | null>(null);

    useEffect(() => {
        if (session) {
            setSelectedOutcomeId('interested');
            setNote('');
            setFollowUp('none');
            setSaving(false);
            idempotencyKeyRef.current = createIdempotencyKey('post_call');
            followUpKeyRef.current = createIdempotencyKey('post_call_fu');
        }
    }, [session?.sessionId]);

    const selectedOption = useMemo(
        () => QUICK_OUTCOMES.find((o) => o.id === selectedOutcomeId) || QUICK_OUTCOMES[0],
        [selectedOutcomeId]
    );

    if (!session) return null;

    const isMatched = Boolean(session.entityId && !/^anonymous$/i.test(session.entityId) && session.entityType !== 'Anonymous');
    const cleanEntityType =
        session.entityType && ['Lead', 'Contact', 'Deal', 'Inventory', 'Project', 'Company'].includes(session.entityType)
            ? session.entityType
            : 'Lead';

    const cardBg = accents.isDark ? (theme.card || '#181818') : '#FFFFFF';
    const subBoxBg = accents.isDark ? 'rgba(255,255,255,0.05)' : '#F8FAFC';
    const borderCol = accents.isDark ? 'rgba(255,255,255,0.12)' : '#E2E8F0';
    const primaryText = accents.isDark ? '#FFFFFF' : '#0F172A';
    const secondaryText = accents.isDark ? '#CBD5E1' : '#475569';
    const mutedText = accents.isDark ? '#94A3B8' : '#64748B';

    const handleOpenFullForm = (jarvisAuto = false) => {
        const snapshot = { ...session };
        onClose();
        router.push({
            pathname: '/outcome',
            params: {
                id: snapshot.pendingActivityId || 'new',
                entityId: snapshot.entityId || '',
                entityType: isMatched ? cleanEntityType : 'Lead',
                entityName: snapshot.entityName,
                actType: 'Call',
                status: snapshot.pendingActivityId ? 'Pending' : 'Completed',
                mobile: snapshot.mobile,
                direction: snapshot.direction || 'Outgoing Call',
                ...(jarvisAuto ? { jarvisAutoAnalyze: 'true' } : {}),
            },
        } as any);
    };

    const handleSaveAsLead = () => {
        const snapshot = { ...session };
        onClose();
        router.push({
            pathname: '/add-lead',
            params: {
                mobile: snapshot.mobile,
                name: snapshot.entityName === 'Unknown Caller' ? '' : snapshot.entityName,
            },
        } as any);
    };

    const handleQuickSave = async () => {
        if (saving) return;
        setSaving(true);
        try {
            const notesText = note.trim();
            const durationText = session.durationSec && session.durationSec > 0
                ? `Duration: ${formatCallDuration(session.durationSec)}`
                : '';
            const combinedNotes = [notesText, durationText].filter(Boolean).join(' · ');

            if (session.pendingActivityId) {
                const res = await completeActivity(session.pendingActivityId, {
                    outcome: selectedOption.outcome,
                    completionNotes: combinedNotes || undefined,
                });
                if (res?.requiresForm) {
                    setSaving(false);
                    Alert.alert(
                        'Additional Stage Fields Required',
                        'Opening full outcome form to complete stage transition details.'
                    );
                    handleOpenFullForm(false);
                    return;
                }
            } else {
                const now = new Date();
                await addActivity(
                    {
                        type: 'Call',
                        subject: `${session.direction || 'Call'}: ${session.entityName} (${selectedOption.outcome})`,
                        entityType: isMatched ? cleanEntityType : 'Unknown',
                        entityId: isMatched ? session.entityId : undefined,
                        relatedTo: isMatched && session.entityId
                            ? [{
                                id: session.entityId,
                                name: session.entityName,
                                model: cleanEntityType,
                                mobile: session.mobile,
                            }]
                            : [],
                        participants: [{ name: session.entityName, mobile: session.mobile }],
                        dueDate: now.toISOString().split('T')[0],
                        dueTime: now.toTimeString().slice(0, 5),
                        status: 'Completed',
                        completionResult: selectedOption.outcome,
                        completedAt: now.toISOString(),
                        description: combinedNotes || `${selectedOption.status} — Logged via Quick Call Disposition`,
                        details: {
                            direction: session.direction || 'Outgoing Call',
                            outcome: selectedOption.outcome,
                            outcomeStatus: selectedOption.status,
                            duration: session.durationSec || 0,
                            mobile: session.mobile,
                            platform: 'MobileQuickSheet',
                        },
                    },
                    { idempotencyKey: idempotencyKeyRef.current || undefined }
                );
            }

            // Optional 1-tap next follow-up creation
            const nextFollowUp = computeFollowUpDate(followUp);
            if (nextFollowUp && isMatched && session.entityId) {
                await addActivity(
                    {
                        type: 'Call',
                        subject: `Follow-up Call: ${session.entityName}`,
                        entityType: cleanEntityType,
                        entityId: session.entityId,
                        relatedTo: [{
                            id: session.entityId,
                            name: session.entityName,
                            model: cleanEntityType,
                            mobile: session.mobile,
                        }],
                        dueDate: nextFollowUp.dueDate,
                        dueTime: nextFollowUp.dueTime,
                        priority: selectedOption.id === 'interested' ? 'High' : 'Normal',
                        status: 'Pending',
                        description: `Scheduled after ${selectedOption.outcome} call.${notesText ? ` Note: ${notesText}` : ''}`,
                    },
                    { idempotencyKey: followUpKeyRef.current || undefined }
                );
            }

            onClose();
        } catch (err: any) {
            const msg = err?.response?.data?.message || err?.response?.data?.error || err?.message || 'Unable to save call disposition.';
            Alert.alert('Save Failed', msg);
        } finally {
            setSaving(false);
        }
    };

    const sheetWidth = Math.min(appWidth, 540);
    const subtitle = `${session.mobile || 'Unknown Number'} · ${session.direction || 'Call'} · ${formatCallDuration(session.durationSec)}`;

    return (
        <Modal
            visible={Boolean(session)}
            transparent
            animationType="slide"
            onRequestClose={onClose}
        >
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                style={styles.backdrop}
            >
                <TouchableOpacity
                    style={styles.backdropDismiss}
                    activeOpacity={1}
                    onPress={onClose}
                    accessibilityLabel="Dismiss post-call sheet"
                />
                <View
                    style={[
                        actionSheetStyles.sheetContainer,
                        styles.sheetOverride,
                        {
                            width: sheetWidth,
                            backgroundColor: cardBg,
                            borderColor: borderCol,
                            paddingBottom: Math.max(insets.bottom + 14, 22),
                        },
                    ]}
                >
                    <ActionSheetHeader
                        icon="call-outline"
                        accentColor={accents.primary}
                        title={session.entityName || 'Call Disposition'}
                        subtitle={subtitle}
                        onClose={onClose}
                    />

                    <ScrollView
                        style={styles.scrollArea}
                        contentContainerStyle={styles.scrollContent}
                        keyboardShouldPersistTaps="handled"
                        showsVerticalScrollIndicator={false}
                    >
                        {!isMatched && (
                            <TouchableOpacity
                                style={[styles.unsavedBanner, { backgroundColor: accents.primarySoft, borderColor: accents.borderFocus }]}
                                onPress={handleSaveAsLead}
                                accessibilityRole="button"
                                accessibilityLabel="Save unknown caller as Lead"
                            >
                                <Ionicons name="person-add-outline" size={18} color={accents.primaryTint} />
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.unsavedTitle, { color: primaryText }]}>Unsaved Number</Text>
                                    <Text style={[styles.unsavedSub, { color: secondaryText }]}>
                                        Tap here to save {session.mobile} as a CRM Lead
                                    </Text>
                                </View>
                                <Ionicons name="chevron-forward" size={16} color={accents.primaryTint} />
                            </TouchableOpacity>
                        )}

                        <Text style={[styles.sectionLabel, { color: mutedText }]}>CALL OUTCOME</Text>
                        <View style={styles.chipGrid}>
                            {QUICK_OUTCOMES.map((opt) => {
                                const active = opt.id === selectedOutcomeId;
                                return (
                                    <TouchableOpacity
                                        key={opt.id}
                                        activeOpacity={0.8}
                                        onPress={() => setSelectedOutcomeId(opt.id)}
                                        accessibilityRole="button"
                                        accessibilityLabel={`Select outcome ${opt.label}`}
                                        accessibilityState={{ selected: active }}
                                        style={[
                                            styles.outcomeChip,
                                            {
                                                borderColor: active ? opt.color : borderCol,
                                                backgroundColor: active ? `${opt.color}18` : subBoxBg,
                                            },
                                        ]}
                                    >
                                        <Ionicons name={opt.icon as any} size={15} color={active ? opt.color : secondaryText} />
                                        <Text style={[styles.outcomeText, { color: active ? opt.color : primaryText }]}>
                                            {opt.label}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        <Text style={[styles.sectionLabel, { color: mutedText }]}>QUICK NOTE</Text>
                        <TextInput
                            value={note}
                            onChangeText={setNote}
                            placeholder="Write a 1-line summary (budget, unit interest, callback time)..."
                            placeholderTextColor={mutedText}
                            multiline
                            style={[
                                styles.noteInput,
                                {
                                    backgroundColor: subBoxBg,
                                    borderColor: borderCol,
                                    color: primaryText,
                                },
                            ]}
                            accessibilityLabel="Call summary note"
                        />

                        {isMatched && (
                            <>
                                <Text style={[styles.sectionLabel, { color: mutedText }]}>SCHEDULE NEXT FOLLOW-UP</Text>
                                <View style={styles.followUpRow}>
                                    {FOLLOW_UP_PRESETS.map((preset) => {
                                        const active = followUp === preset.id;
                                        return (
                                            <TouchableOpacity
                                                key={preset.id}
                                                onPress={() => setFollowUp(preset.id)}
                                                accessibilityRole="button"
                                                accessibilityLabel={`Follow up ${preset.label}`}
                                                accessibilityState={{ selected: active }}
                                                style={[
                                                    styles.followUpChip,
                                                    {
                                                        borderColor: active ? accents.primary : borderCol,
                                                        backgroundColor: active ? accents.primarySoft : subBoxBg,
                                                    },
                                                ]}
                                            >
                                                <Text
                                                    style={[
                                                        styles.followUpText,
                                                        { color: active ? accents.primaryTint : secondaryText },
                                                    ]}
                                                >
                                                    {preset.label}
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                            </>
                        )}
                    </ScrollView>

                    {/* Action Footer */}
                    <View style={[styles.footer, { borderTopColor: borderCol }]}>
                        <View style={styles.secondaryActionsRow}>
                            <TouchableOpacity
                                style={[styles.toolBtn, { borderColor: borderCol, backgroundColor: subBoxBg }]}
                                onPress={() => handleOpenFullForm(false)}
                                accessibilityRole="button"
                                accessibilityLabel="Open Full Form"
                            >
                                <Ionicons name="document-text-outline" size={16} color={primaryText} />
                                <Text style={[styles.toolBtnText, { color: primaryText }]}>Full Form</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                style={[styles.toolBtn, { borderColor: '#38BDF8', backgroundColor: 'rgba(56, 189, 248, 0.12)' }]}
                                onPress={() => handleOpenFullForm(true)}
                                accessibilityRole="button"
                                accessibilityLabel="Analyze with JARVIS AI"
                            >
                                <Ionicons name="sparkles" size={16} color="#0284C7" />
                                <Text style={[styles.toolBtnText, { color: accents.isDark ? '#38BDF8' : '#0284C7' }]}>
                                    JARVIS AI
                                </Text>
                            </TouchableOpacity>
                        </View>

                        <TouchableOpacity
                            style={[styles.saveBtn, { backgroundColor: accents.primary, opacity: saving ? 0.75 : 1 }]}
                            onPress={handleQuickSave}
                            disabled={saving}
                            accessibilityRole="button"
                            accessibilityLabel="Save Call Log"
                        >
                            {saving ? (
                                <ActivityIndicator size="small" color="#FFFFFF" />
                            ) : (
                                <>
                                    <Ionicons name="checkmark-circle" size={18} color="#FFFFFF" />
                                    <Text style={styles.saveBtnText}>Save Call Disposition</Text>
                                </>
                            )}
                        </TouchableOpacity>
                    </View>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

const styles = StyleSheet.create({
    backdrop: {
        flex: 1,
        justifyContent: 'flex-end',
        backgroundColor: 'rgba(2, 6, 23, 0.55)',
    },
    backdropDismiss: {
        flex: 1,
    },
    sheetOverride: {
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        borderWidth: 1,
        maxHeight: '85%',
        overflow: 'hidden',
    },
    scrollArea: {
        maxHeight: 420,
    },
    scrollContent: {
        padding: 16,
        gap: 10,
    },
    unsavedBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 4,
    },
    unsavedTitle: {
        fontSize: 13,
        fontWeight: '800',
    },
    unsavedSub: {
        fontSize: 11,
        fontWeight: '500',
        marginTop: 1,
    },
    sectionLabel: {
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.7,
        marginTop: 4,
    },
    chipGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    outcomeChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 11,
        paddingVertical: 8,
        borderRadius: 11,
        borderWidth: 1.5,
    },
    outcomeText: {
        fontSize: 12,
        fontWeight: '700',
    },
    noteInput: {
        borderWidth: 1,
        borderRadius: 12,
        paddingHorizontal: 12,
        paddingVertical: 10,
        minHeight: 68,
        fontSize: 13,
        fontWeight: '500',
        textAlignVertical: 'top',
    },
    followUpRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    followUpChip: {
        paddingHorizontal: 11,
        paddingVertical: 7,
        borderRadius: 10,
        borderWidth: 1,
    },
    followUpText: {
        fontSize: 12,
        fontWeight: '700',
    },
    footer: {
        paddingHorizontal: 16,
        paddingTop: 12,
        borderTopWidth: 1,
        gap: 10,
    },
    secondaryActionsRow: {
        flexDirection: 'row',
        gap: 10,
    },
    toolBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 10,
        borderRadius: 11,
        borderWidth: 1,
    },
    toolBtnText: {
        fontSize: 12,
        fontWeight: '700',
    },
    saveBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingVertical: 13,
        borderRadius: 13,
    },
    saveBtnText: {
        fontSize: 14,
        fontWeight: '800',
        color: '#FFFFFF',
    },
});
