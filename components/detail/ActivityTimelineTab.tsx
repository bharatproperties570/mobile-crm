import React, { useMemo, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useTheme } from "@/context/ThemeContext";
import { resolveThemeAccents } from "@/utils/themeAccents";
import { useLookup } from "@/context/LookupContext";
import { useUsers } from "@/context/UserContext";
import { resolveDisplayValue, sanitizeDisplayText } from "@/utils/resolveDisplay";
import { summarizeSiteVisitStops } from "@/utils/siteVisitSummary";
import { extractActivityRecordingUrl } from "@/utils/callAudio";
import { CallRecordingPlayer } from "@/components/common/CallRecordingPlayer";

export interface ProfileNoteItem {
    label: string;
    text: string;
    createdAt?: string;
    actor?: string;
}

export interface ActivityTimelineTabProps {
    activities: any[];
    profileNotes?: ProfileNoteItem[];
    onCompleteActivity: (activity: any) => void;
    onAddActivity?: () => void;
}

type FilterKey = "all" | "feedback" | "call" | "task" | "note" | "visit" | "whatsapp" | "audit";

const FILTERS: { key: FilterKey; label: string }[] = [
    { key: "all", label: "All" },
    { key: "feedback", label: "Feedback" },
    { key: "call", label: "Calls" },
    { key: "task", label: "Tasks" },
    { key: "note", label: "Notes" },
    { key: "visit", label: "Visits & Meetings" },
    { key: "whatsapp", label: "WhatsApp" },
    { key: "audit", label: "Updates" },
];

function parseModernDate(raw?: string): Date | null {
    if (!raw) return null;
    const d = new Date(raw);
    if (Number.isNaN(d.getTime()) || d.getFullYear() < 2000) return null;
    return d;
}

function formatDateDisplay(raw?: string): string {
    const d = parseModernDate(raw);
    if (!d) return "—";
    return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function formatTimeDisplay(raw?: string): string {
    const d = parseModernDate(raw);
    if (!d) return "";
    return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true });
}

function formatDueBanner(dueDate?: string, dueTime?: string): string {
    if (!dueDate) return "";
    const d = parseModernDate(dueDate);
    if (!d) return "";
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const yyyy = d.getFullYear();
    const timePart = dueTime || d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true });
    return `Due on ${dd}/${mm}/${yyyy}${timePart ? ` ${timePart}` : ""}`;
}

export default function ActivityTimelineTab({
    activities,
    profileNotes,
    onCompleteActivity,
    onAddActivity,
}: ActivityTimelineTabProps) {
    const router = typeof useRouter === "function" ? useRouter() : null;
    const themeCtx = useTheme();
    const { theme, isDarkMode } = themeCtx;
    const accents = resolveThemeAccents(themeCtx);
    const { getLookupValue } = useLookup();
    const { findUser, findTeam } = useUsers();
    const [showFilters, setShowFilters] = useState(false);
    const [activeFilter, setActiveFilter] = useState<FilterKey>("all");

    const safeActivities = Array.isArray(activities) ? activities : [];

    const combinedActivities = useMemo(() => {
        const noteEntries = (Array.isArray(profileNotes) ? profileNotes : [])
            .filter((n) => {
                const txt = n?.text ? String(n.text).trim() : "";
                return txt.length > 0 && txt !== "—";
            })
            .map((n, idx) => ({
                _id: `profile-note-${idx}`,
                source: "note",
                type: "Note",
                title: n.label || "Note",
                description: String(n.text).trim(),
                status: "Completed",
                actor: n.actor || "Profile Note",
                timestamp: n.createdAt,
            }));

        return [...safeActivities, ...noteEntries];
    }, [safeActivities, profileNotes]);

    const filteredActivities = useMemo(() => {
        if (activeFilter === "all") return combinedActivities;
        return combinedActivities.filter((act) => {
            const typeLower = String(act?.type || "").toLowerCase();
            const details = act?.metadata?.details || act?.details || {};
            const isAudit = act?.source === "audit" || typeLower === "system_log";
            if (activeFilter === "audit") return isAudit;
            if (activeFilter === "feedback") {
                return typeLower.includes("feedback") || details?.formSource === "InventoryFeedbackForm";
            }
            if (activeFilter === "call") return typeLower.includes("call");
            if (activeFilter === "task") {
                return typeLower.includes("task") || (Array.isArray(details?.tasks) && details.tasks.length > 0);
            }
            if (activeFilter === "note") {
                return (
                    act?.source === "note" ||
                    typeLower.includes("note") ||
                    Boolean(details?.note || act?.metadata?.completionResult)
                );
            }
            if (activeFilter === "visit") return typeLower.includes("visit") || typeLower.includes("meeting");
            if (activeFilter === "whatsapp") return typeLower.includes("whatsapp") || act?.source === "conversation";
            return true;
        });
    }, [combinedActivities, activeFilter]);

    const primarySolid = accents.primary;
    const primaryTint = accents.primaryTint;

    return (
        <ScrollView
            contentContainerStyle={styles.container}
            showsVerticalScrollIndicator={false}
        >
            {/* Header Bar matching screenshot: Icon + "Activities" + count + Filter Icon */}
            <View style={styles.headerBar}>
                <View style={styles.headerLeft}>
                    <Ionicons name="clipboard-outline" size={18} color={primaryTint} />
                    <Text style={[styles.headerTitle, { color: theme.text }]}>Activities</Text>
                    <Text style={[styles.headerCount, { color: theme.textSecondary }]}>
                        {filteredActivities.length}
                    </Text>
                </View>

                <View style={styles.headerRight}>
                    {onAddActivity && (
                        <TouchableOpacity
                            onPress={onAddActivity}
                            style={[styles.addLinkBtn, { backgroundColor: primaryTint + "15" }]}
                            activeOpacity={0.7}
                        >
                            <Text style={[styles.addLinkText, { color: primaryTint }]}>+ Add</Text>
                        </TouchableOpacity>
                    )}
                    <TouchableOpacity
                        onPress={() => setShowFilters((v) => !v)}
                        style={[
                            styles.filterIconBtn,
                            {
                                borderColor: showFilters || activeFilter !== "all" ? primaryTint : (theme.borderStrong || "#CBD5E1"),
                                backgroundColor: showFilters || activeFilter !== "all" ? primaryTint + "12" : "transparent",
                            },
                        ]}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel="Filter activities"
                    >
                        <Ionicons name="funnel-outline" size={16} color={primaryTint} />
                    </TouchableOpacity>
                </View>
            </View>

            {/* Expandable Filter Chips */}
            {showFilters && (
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.filterChipsRow}
                >
                    {FILTERS.map((f) => {
                        const selected = activeFilter === f.key;
                        return (
                            <TouchableOpacity
                                key={f.key}
                                onPress={() => setActiveFilter(f.key)}
                                style={[
                                    styles.filterChip,
                                    {
                                        backgroundColor: selected
                                            ? primarySolid
                                            : (isDarkMode ? "rgba(255,255,255,0.06)" : "#F1F5F9"),
                                    },
                                ]}
                            >
                                <Text
                                    style={[
                                        styles.filterChipText,
                                        { color: selected ? "#FFFFFF" : theme.textSecondary },
                                    ]}
                                >
                                    {f.label}
                                </Text>
                            </TouchableOpacity>
                        );
                    })}
                </ScrollView>
            )}

            {/* Timeline List */}
            {filteredActivities.length === 0 ? (
                <View style={[styles.emptyBox, { borderColor: theme.border, backgroundColor: theme.card }]}>
                    <Ionicons name="time-outline" size={32} color={theme.textLight} />
                    <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                        No activities recorded yet.
                    </Text>
                </View>
            ) : (
                <View style={styles.timelineList}>
                    {filteredActivities.map((act, i) => {
                        const isLast = i === filteredActivities.length - 1;
                        const isAudit = act?.source === "audit" || String(act?.type || "").toLowerCase() === "system_log";
                        const srcLower = String(act?.source || "").toLowerCase();
                        const typeLower = String(act?.type || "").toLowerCase();
                        const details = act?.metadata?.details || act?.details || {};
                        const isNote = srcLower === "note" || typeLower.includes("note");
                        const isRealActivity = (!srcLower || srcLower === "activity") && !isAudit && !isNote;
                        const actId = String(act?._id || act?.id || "");
                        const canOpenActivity = Boolean(
                            isRealActivity &&
                            actId &&
                            !actId.startsWith("audit-") &&
                            !actId.startsWith("note-") &&
                            !actId.includes("_")
                        );
                        const isTask = typeLower.includes("task") || (Array.isArray(details?.tasks) && details.tasks.length > 0);

                        let dotColor = primaryTint;
                        let prefixColor = primaryTint;
                        if (isAudit) {
                            dotColor = "#8B5CF6";
                            prefixColor = "#8B5CF6";
                        } else if (isNote) {
                            dotColor = "#EC4899";
                            prefixColor = "#DB2777";
                        } else if (isTask) {
                            dotColor = "#F59E0B";
                            prefixColor = "#D97706";
                        } else if (typeLower.includes("feedback")) {
                            dotColor = "#EC4899";
                            prefixColor = "#DB2777";
                        } else if (typeLower.includes("call")) {
                            dotColor = "#06B6D4";
                            prefixColor = "#0891B2";
                        } else if (typeLower.includes("whatsapp")) {
                            dotColor = "#10B981";
                            prefixColor = "#059669";
                        } else if (typeLower.includes("email")) {
                            dotColor = "#6366F1";
                            prefixColor = "#4F46E5";
                        } else if (act?.status === "Completed") {
                            dotColor = "#64748B";
                        }

                        const rawTime = parseModernDate(act?.timestamp)
                            ? act.timestamp
                            : parseModernDate(act?.performedAt)
                            ? act.performedAt
                            : parseModernDate(act?.createdAt)
                            ? act.createdAt
                            : act?.date;
                        const dateStr = rawTime ? formatDateDisplay(rawTime) : "";
                        const timeStr = rawTime ? formatTimeDisplay(rawTime) : "";
                        const displayOpts = { getLookupValue, findUser, findTeam };
                        const rawTitle = act?.title || act?.subject || (isAudit ? "System Update" : act?.type || "Activity");
                        const titleText = sanitizeDisplayText(rawTitle, displayOpts) || (isAudit ? "System Update" : "Activity");
                        const typeBadge = isAudit
                            ? ""
                            : `${String(act?.type || "Activity").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}`;

                        const noteParts = [
                            act?.description,
                            details?.agenda,
                            details?.feedback,
                            details?.note,
                            details?.remarks,
                            act?.metadata?.completionResult,
                        ]
                            .map((part) => (part ? sanitizeDisplayText(part, displayOpts) : ""))
                            .filter((part, idx, arr) => Boolean(part) && arr.indexOf(part) === idx);
                        const durationVal = details?.duration !== undefined && details?.duration !== null
                            ? `Duration: ${details.duration}${typeof details.duration === "number" ? " sec" : ""}`
                            : "";
                        const resolvedReason = details?.reason || details?.specificReason
                            ? resolveDisplayValue(details?.reason || details?.specificReason, { ...displayOpts, fallback: "" })
                            : "";
                        const resolvedOutcome = details?.outcome || details?.result || details?.outcomeId
                            ? resolveDisplayValue(details?.outcome || details?.result || details?.outcomeId, { ...displayOpts, fallback: "" })
                            : "";
                        const resolvedPurpose = details?.purpose
                            ? resolveDisplayValue(details.purpose, { ...displayOpts, fallback: "" })
                            : "";
                        const unitBadgeText = details?.unitNo
                            ? `Unit ${details.unitNo}${details?.project ? ` (${details.project})` : ""}`
                            : "";
                        const reasonText = resolvedReason ? `Reason: ${resolvedReason}` : "";
                        const outcomeText = resolvedOutcome ? `Outcome: ${resolvedOutcome}` : "";
                        const purposeText = resolvedPurpose ? `Purpose: ${resolvedPurpose}` : "";
                        const secondaryText = [unitBadgeText, purposeText, outcomeText, reasonText, durationVal, ...noteParts].filter(Boolean).join(" • ");

                        const subtasks = Array.isArray(details?.tasks) ? details.tasks : [];
                        const taskPriority = resolveDisplayValue(details?.priority || act?.priority, { ...displayOpts, fallback: "" });
                        const taskStatus = resolveDisplayValue(act?.status, { ...displayOpts, fallback: "" });
                        const actorDisplay =
                            resolveDisplayValue(act?.actor, { ...displayOpts, fallback: "" }) ||
                            resolveDisplayValue(act?.createdBy, { ...displayOpts, fallback: "" }) ||
                            resolveDisplayValue(act?.assignedTo, { ...displayOpts, fallback: "" }) ||
                            "System";
                        const dueDateVal = act?.dueDate || details?.dueDate;
                        const showDue = Boolean(dueDateVal && !isAudit && taskStatus !== "Completed");

                        return (
                            <View key={act?._id || `act-${i}`} style={styles.timelineRow}>
                                {/* Left Rail & Colored Node */}
                                <View style={styles.railCol}>
                                    <View style={[styles.nodeDot, { backgroundColor: dotColor }]} />
                                    {!isLast && (
                                        <View
                                            style={[
                                                styles.railLine,
                                                { backgroundColor: isDarkMode ? "rgba(255,255,255,0.12)" : "#E2E8F0" },
                                            ]}
                                        />
                                    )}
                                </View>

                                {/* Right Content */}
                                <View style={styles.contentCol}>
                                    <TouchableOpacity
                                        disabled={!canOpenActivity}
                                        onPress={() => {
                                            if (canOpenActivity && router?.push) {
                                                router.push(`/activity/${encodeURIComponent(actId)}` as any);
                                            }
                                        }}
                                        activeOpacity={0.7}
                                    >
                                        <Text style={[styles.itemHeadline, { color: theme.text }]}>
                                            {!!typeBadge && (
                                                <Text style={{ color: prefixColor, fontWeight: "700" }}>
                                                    {typeBadge} :{" "}
                                                </Text>
                                            )}
                                            <Text style={{ fontWeight: "700" }}>{titleText}</Text>
                                        </Text>
                                    </TouchableOpacity>

                                    {!!secondaryText && (
                                        <Text style={[styles.itemSubtext, { color: theme.textSecondary }]}>
                                            {secondaryText}
                                        </Text>
                                    )}

                                    {(() => {
                                        const recUrl = extractActivityRecordingUrl(act);
                                        if (!recUrl) return null;
                                        return (
                                            <CallRecordingPlayer
                                                recordingUrl={recUrl}
                                                label={typeLower.includes("call") ? "Call Recording" : "Voice Memo"}
                                                compact
                                                accentColor={dotColor}
                                                isDark={isDarkMode}
                                            />
                                        );
                                    })()}

                                    {(details?.aiSummary || details?.aiSentiment) ? (
                                        <View
                                            style={{
                                                marginTop: 6,
                                                padding: 8,
                                                borderRadius: 8,
                                                backgroundColor: isDarkMode ? "rgba(99, 102, 241, 0.12)" : "#EEF2FF",
                                                borderWidth: 1,
                                                borderColor: isDarkMode ? "rgba(129, 140, 248, 0.3)" : "#C7D2FE",
                                                gap: 3,
                                            }}
                                        >
                                            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                                                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                                                    <Ionicons name="sparkles" size={11} color="#6366F1" />
                                                    <Text style={{ fontSize: 10, fontWeight: "800", color: isDarkMode ? "#A5B4FC" : "#4338CA", letterSpacing: 0.3 }}>
                                                        AI CALL INSIGHT
                                                    </Text>
                                                </View>
                                                <Text style={{ fontSize: 10, fontWeight: "700", color: isDarkMode ? "#CBD5E1" : "#475569" }}>
                                                    {[
                                                        details?.aiSentiment || null,
                                                        typeof details?.aiIntentScore === "number" ? `Intent ${details.aiIntentScore}%` : null,
                                                    ].filter(Boolean).join(" · ")}
                                                </Text>
                                            </View>
                                            {details?.aiSummary ? (
                                                <Text style={{ fontSize: 11, color: theme.text, lineHeight: 15 }}>
                                                    {sanitizeDisplayText(details.aiSummary, displayOpts)}
                                                </Text>
                                            ) : null}
                                        </View>
                                    ) : null}

                                    {typeLower.includes("site visit") && (() => {
                                        const svSummary = summarizeSiteVisitStops(details?.visitedProperties);
                                        if (!svSummary || svSummary.highlights.length === 0) return null;
                                        return (
                                            <View style={{ marginTop: 6, gap: 4 }}>
                                                {svSummary.highlights.map((h) => (
                                                    <View
                                                        key={`sv-stop-${h.stopNumber}`}
                                                        style={{
                                                            padding: 7,
                                                            borderRadius: 8,
                                                            backgroundColor: isDarkMode ? "rgba(255,255,255,0.04)" : "#F8FAFC",
                                                            borderWidth: 1,
                                                            borderColor: theme.border,
                                                            gap: 2,
                                                        }}
                                                    >
                                                        <Text style={{ fontSize: 11, fontWeight: "700", color: theme.text }}>
                                                            Stop {h.stopNumber}: {h.project}{h.unit ? ` (Unit ${h.unit})` : ""}
                                                            {h.rating !== null ? ` · ⭐ ${h.rating}/5` : ""}
                                                            {h.interest ? ` · ${h.interest}` : ""}
                                                            {h.isSkipped ? ` · ⏭️ Skipped${h.skippedReason ? ` (${h.skippedReason})` : ""}` : ""}
                                                            {h.arrived ? " · 📍 Arrived" : ""}
                                                        </Text>
                                                        {h.comment ? (
                                                            <Text style={{ fontSize: 11, color: accents.primary, fontWeight: "600" }}>
                                                                💬 "{h.comment}"
                                                            </Text>
                                                        ) : null}
                                                    </View>
                                                ))}
                                            </View>
                                        );
                                    })()}

                                    {isTask && (subtasks.length > 0 || taskPriority || act?.status) && (
                                        <View style={styles.taskExtraWrap}>
                                            <View style={styles.taskMetaRow}>
                                                {!!taskStatus && (
                                                    <View
                                                        style={[
                                                            styles.taskBadge,
                                                            {
                                                                backgroundColor:
                                                                    taskStatus === "Completed" ? "#10B98118" : "#F59E0B18",
                                                            },
                                                        ]}
                                                    >
                                                        <Text
                                                            style={[
                                                                styles.taskBadgeText,
                                                                {
                                                                    color:
                                                                        taskStatus === "Completed"
                                                                            ? "#059669"
                                                                            : "#D97706",
                                                                },
                                                            ]}
                                                        >
                                                            {taskStatus}
                                                        </Text>
                                                    </View>
                                                )}
                                                {!!taskPriority && (
                                                    <View style={[styles.taskBadge, { backgroundColor: "#6366F118" }]}>
                                                        <Text style={[styles.taskBadgeText, { color: "#4F46E5" }]}>
                                                            {taskPriority} Priority
                                                        </Text>
                                                    </View>
                                                )}
                                            </View>

                                            {subtasks.length > 0 && (
                                                <View
                                                    style={[
                                                        styles.subtasksBox,
                                                        {
                                                            borderLeftColor: "#F59E0B",
                                                            backgroundColor: isDarkMode
                                                                ? "rgba(255,255,255,0.03)"
                                                                : "#FFFBEB",
                                                        },
                                                    ]}
                                                >
                                                    {subtasks.map((st: any, sIdx: number) => (
                                                        <View key={`subtask-${sIdx}`} style={styles.subtaskRow}>
                                                            <Ionicons
                                                                name={
                                                                    act?.status === "Completed"
                                                                        ? "checkbox"
                                                                        : "square-outline"
                                                                }
                                                                size={13}
                                                                color="#D97706"
                                                            />
                                                            <Text
                                                                style={[
                                                                    styles.subtaskSubject,
                                                                    { color: theme.text },
                                                                ]}
                                                            >
                                                                {sanitizeDisplayText(typeof st === "string" ? st : st?.subject || "Subtask", displayOpts) || "Subtask"}
                                                            </Text>
                                                            {!!st?.reminderTime && (
                                                                <Text
                                                                    style={[
                                                                        styles.subtaskTime,
                                                                        { color: theme.textSecondary },
                                                                    ]}
                                                                >
                                                                    {st.reminderTime}
                                                                </Text>
                                                            )}
                                                        </View>
                                                    ))}
                                                </View>
                                            )}
                                        </View>
                                    )}

                                    {/* Metadata Row: Actor, Date, Time */}
                                    <View style={styles.metaLine}>
                                        <View style={styles.metaItem}>
                                            <Ionicons name="person-circle-outline" size={14} color="#8B5CF6" />
                                            <Text style={[styles.metaItemText, { color: theme.textSecondary }]} numberOfLines={1}>
                                                {actorDisplay}
                                            </Text>
                                        </View>

                                        {!!dateStr && (
                                            <View style={styles.metaItem}>
                                                <Ionicons name="calendar-outline" size={13} color="#3B82F6" />
                                                <Text style={[styles.metaItemText, { color: theme.textSecondary }]}>
                                                    {dateStr}
                                                </Text>
                                            </View>
                                        )}

                                        {!!timeStr && (
                                            <View style={styles.metaItem}>
                                                <Ionicons name="time-outline" size={13} color="#F59E0B" />
                                                <Text style={[styles.metaItemText, { color: theme.textSecondary }]}>
                                                    {timeStr}
                                                </Text>
                                            </View>
                                        )}
                                    </View>

                                    {/* Due Date Notice */}
                                    {showDue && (
                                        <View style={styles.dueRow}>
                                            <Ionicons name="alert-circle-outline" size={14} color="#DC2626" />
                                            <Text style={styles.dueText}>
                                                {formatDueBanner(dueDateVal, act?.dueTime || details?.dueTime)}
                                            </Text>
                                        </View>
                                    )}

                                    {/* Pending Activity Action & Open Details */}
                                    {(() => {
                                        const showComplete = Boolean(!isAudit && srcLower !== "conversation" && act?.status !== "Completed");
                                        if (!showComplete && !canOpenActivity) return null;
                                        return (
                                            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                                {showComplete && (
                                                    <TouchableOpacity
                                                        onPress={() => onCompleteActivity(act)}
                                                        style={[
                                                            styles.completeBtn,
                                                            { backgroundColor: dotColor + "15", borderColor: dotColor + "35" },
                                                        ]}
                                                        activeOpacity={0.75}
                                                    >
                                                        <Ionicons name="checkmark-circle" size={14} color={dotColor} />
                                                        <Text style={[styles.completeBtnText, { color: dotColor }]}>
                                                            Complete
                                                        </Text>
                                                    </TouchableOpacity>
                                                )}
                                                {canOpenActivity && (
                                                    <TouchableOpacity
                                                        onPress={() => router?.push(`/activity/${encodeURIComponent(actId)}` as any)}
                                                        style={[
                                                            styles.completeBtn,
                                                            {
                                                                backgroundColor: isDarkMode ? "rgba(255,255,255,0.06)" : "#F1F5F9",
                                                                borderColor: isDarkMode ? "rgba(255,255,255,0.14)" : "#CBD5E1",
                                                            },
                                                        ]}
                                                        activeOpacity={0.75}
                                                    >
                                                        <Ionicons name="open-outline" size={13} color={theme.textSecondary} />
                                                        <Text style={[styles.completeBtnText, { color: theme.textSecondary }]}>
                                                            Open Activity
                                                        </Text>
                                                    </TouchableOpacity>
                                                )}
                                            </View>
                                        );
                                    })()}
                                </View>
                            </View>
                        );
                    })}
                </View>
            )}
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: {
        paddingHorizontal: 18,
        paddingTop: 16,
        paddingBottom: 100,
    },
    headerBar: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: 16,
    },
    headerLeft: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
    },
    headerTitle: {
        fontSize: 16,
        fontWeight: "700",
    },
    headerCount: {
        fontSize: 15,
        fontWeight: "700",
    },
    headerRight: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
    },
    addLinkBtn: {
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
    },
    addLinkText: {
        color: "#2563EB",
        fontSize: 12,
        fontWeight: "700",
    },
    filterIconBtn: {
        width: 34,
        height: 32,
        borderRadius: 8,
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "center",
    },
    filterChipsRow: {
        gap: 8,
        paddingBottom: 14,
    },
    filterChip: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 16,
    },
    filterChipText: {
        fontSize: 12,
        fontWeight: "600",
    },
    emptyBox: {
        padding: 28,
        borderRadius: 16,
        borderWidth: 1,
        alignItems: "center",
        gap: 8,
    },
    emptyText: {
        fontSize: 13,
        fontWeight: "600",
    },
    timelineList: {
        paddingTop: 4,
    },
    timelineRow: {
        flexDirection: "row",
        alignItems: "stretch",
    },
    railCol: {
        width: 24,
        alignItems: "center",
        marginRight: 10,
    },
    nodeDot: {
        width: 11,
        height: 11,
        borderRadius: 5.5,
        marginTop: 4,
    },
    railLine: {
        flex: 1,
        width: 1.5,
        marginTop: 4,
        marginBottom: -4,
    },
    contentCol: {
        flex: 1,
        paddingBottom: 22,
    },
    itemHeadline: {
        fontSize: 14,
        lineHeight: 20,
    },
    itemSubtext: {
        fontSize: 12.5,
        lineHeight: 18,
        marginTop: 3,
    },
    metaLine: {
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 12,
        marginTop: 8,
    },
    metaItem: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
    },
    metaItemText: {
        fontSize: 11.5,
        fontWeight: "500",
    },
    dueRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        marginTop: 7,
    },
    dueText: {
        fontSize: 12,
        fontWeight: "700",
        color: "#DC2626",
    },
    completeBtn: {
        marginTop: 10,
        paddingVertical: 6,
        paddingHorizontal: 12,
        borderRadius: 8,
        alignSelf: "flex-start",
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        borderWidth: 1,
    },
    completeBtnText: {
        fontSize: 11.5,
        fontWeight: "700",
    },
    taskExtraWrap: {
        marginTop: 7,
        gap: 6,
    },
    taskMetaRow: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 6,
    },
    taskBadge: {
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 6,
    },
    taskBadgeText: {
        fontSize: 10.5,
        fontWeight: "700",
    },
    subtasksBox: {
        borderLeftWidth: 2,
        paddingLeft: 8,
        paddingVertical: 5,
        paddingRight: 8,
        borderRadius: 6,
        gap: 4,
    },
    subtaskRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
    },
    subtaskSubject: {
        fontSize: 12,
        fontWeight: "600",
        flex: 1,
    },
    subtaskTime: {
        fontSize: 11,
        fontWeight: "500",
    },
});
