import React, { useMemo } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";

interface TasksTabContentProps {
    activities: any[];
    onAddTask: () => void;
    onCompleteTask: (task: any) => void;
}

export function TasksTabContent({ activities, onAddTask, onCompleteTask }: TasksTabContentProps) {
    const { theme, isDarkMode } = useTheme();
    const safeActivities = Array.isArray(activities) ? activities : [];

    const tasks = useMemo(() => {
        return safeActivities.filter((act) => {
            const typeLower = String(act?.type || "").toLowerCase();
            const hasSubtasks = Array.isArray(act?.metadata?.details?.tasks) && act.metadata.details.tasks.length > 0;
            const hasChecklist = Array.isArray(act?.details?.tasks) && act.details.tasks.length > 0;
            return typeLower.includes("task") || hasSubtasks || hasChecklist;
        });
    }, [safeActivities]);

    return (
        <ScrollView contentContainerStyle={styles.scrollContainer} showsVerticalScrollIndicator={false}>
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <View style={styles.header}>
                    <View style={styles.headerTitleRow}>
                        <Ionicons name="checkbox-outline" size={18} color="#2563EB" />
                        <Text style={[styles.cardTitle, { color: theme.text }]}>Tasks & Follow-ups</Text>
                        <Text style={[styles.countText, { color: theme.textSecondary }]}>{tasks.length}</Text>
                    </View>
                    <TouchableOpacity onPress={onAddTask} style={styles.addBtn}>
                        <Text style={styles.addBtnText}>+ Add Task</Text>
                    </TouchableOpacity>
                </View>

                {tasks.length === 0 ? (
                    <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                        No pending tasks or follow-ups scheduled.
                    </Text>
                ) : (
                    tasks.map((task, idx) => {
                        const isDone = task?.status === "Completed";
                        const details = task?.metadata?.details || task?.details || {};
                        const subTasks = Array.isArray(details?.tasks) ? details.tasks : [];
                        const statusColor = isDone ? "#10B981" : task?.status === "Overdue" ? "#DC2626" : "#F59E0B";

                        return (
                            <View
                                key={task?._id || `task-${idx}`}
                                style={[
                                    styles.taskItem,
                                    {
                                        borderBottomColor: theme.border,
                                        backgroundColor: isDarkMode ? "rgba(255,255,255,0.02)" : "#F8FAFC",
                                    },
                                ]}
                            >
                                <View style={styles.taskTop}>
                                    <Text style={[styles.taskTitle, { color: theme.text }]} numberOfLines={2}>
                                        {task?.title || task?.subject || task?.type || "Task"}
                                    </Text>
                                    <View style={[styles.statusPill, { backgroundColor: statusColor + "18" }]}>
                                        <Text style={[styles.statusText, { color: statusColor }]}>
                                            {task?.status || "Pending"}
                                        </Text>
                                    </View>
                                </View>

                                {!!(task?.description || details?.note) && (
                                    <Text style={[styles.taskDesc, { color: theme.textSecondary }]}>
                                        {task?.description || details?.note}
                                    </Text>
                                )}

                                {subTasks.length > 0 && (
                                    <View style={styles.subtaskList}>
                                        {subTasks.map((st: any, sIdx: number) => (
                                            <View key={sIdx} style={styles.subtaskRow}>
                                                <Ionicons name="ellipse" size={6} color="#2563EB" />
                                                <Text style={[styles.subtaskText, { color: theme.text }]}>
                                                    {st?.subject || st}
                                                    {st?.reminderTime ? ` (${st.reminderTime})` : ""}
                                                </Text>
                                            </View>
                                        ))}
                                    </View>
                                )}

                                <View style={styles.taskFooter}>
                                    <View style={styles.metaGroup}>
                                        <Ionicons name="calendar-outline" size={13} color="#3B82F6" />
                                        <Text style={[styles.metaText, { color: theme.textSecondary }]}>
                                            {task?.dueDate || task?.timestamp
                                                ? new Date(task.dueDate || task.timestamp).toLocaleDateString("en-GB", {
                                                      day: "2-digit",
                                                      month: "short",
                                                      year: "numeric",
                                                  })
                                                : "—"}
                                        </Text>
                                        {!!task?.actor && (
                                            <>
                                                <Ionicons name="person-outline" size={13} color="#8B5CF6" style={{ marginLeft: 8 }} />
                                                <Text style={[styles.metaText, { color: theme.textSecondary }]}>
                                                    {task.actor}
                                                </Text>
                                            </>
                                        )}
                                    </View>

                                    {!isDone && (
                                        <TouchableOpacity
                                            onPress={() => onCompleteTask(task)}
                                            style={[styles.completeChip, { borderColor: "#2563EB40", backgroundColor: "#2563EB12" }]}
                                        >
                                            <Ionicons name="checkmark-circle" size={13} color="#2563EB" />
                                            <Text style={styles.completeChipText}>Complete</Text>
                                        </TouchableOpacity>
                                    )}
                                </View>
                            </View>
                        );
                    })
                )}
            </View>
        </ScrollView>
    );
}

interface NotesTabContentProps {
    profileNotes: { label: string; text: string }[];
    activities: any[];
    onAddNote: () => void;
}

export function NotesTabContent({ profileNotes, activities, onAddNote }: NotesTabContentProps) {
    const { theme, isDarkMode } = useTheme();
    const safeActivities = Array.isArray(activities) ? activities : [];

    const validProfileNotes = useMemo(
        () => profileNotes.filter((n) => n.text && n.text.trim() !== "" && n.text.trim() !== "—"),
        [profileNotes]
    );

    const timelineNotes = useMemo(() => {
        return safeActivities
            .map((act) => {
                const details = act?.metadata?.details || act?.details || {};
                const body =
                    details?.note ||
                    act?.metadata?.completionResult ||
                    (act?.source === "activity" ? act?.description : "");
                if (!body || String(body).trim() === "") return null;
                return {
                    id: act?._id,
                    title: act?.title || act?.subject || act?.type || "Note",
                    body: String(body),
                    actor: act?.actor || "System",
                    date: act?.timestamp || act?.createdAt,
                };
            })
            .filter(Boolean) as Array<{ id?: string; title: string; body: string; actor: string; date?: string }>;
    }, [safeActivities]);

    return (
        <ScrollView contentContainerStyle={styles.scrollContainer} showsVerticalScrollIndicator={false}>
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <View style={styles.header}>
                    <View style={styles.headerTitleRow}>
                        <Ionicons name="document-text-outline" size={18} color="#2563EB" />
                        <Text style={[styles.cardTitle, { color: theme.text }]}>Notes</Text>
                        <Text style={[styles.countText, { color: theme.textSecondary }]}>
                            {validProfileNotes.length + timelineNotes.length}
                        </Text>
                    </View>
                    <TouchableOpacity onPress={onAddNote} style={styles.addBtn}>
                        <Text style={styles.addBtnText}>+ Add Note</Text>
                    </TouchableOpacity>
                </View>

                {validProfileNotes.length === 0 && timelineNotes.length === 0 ? (
                    <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                        No notes recorded yet.
                    </Text>
                ) : (
                    <View style={{ gap: 12 }}>
                        {validProfileNotes.map((pn, i) => (
                            <View
                                key={`pn-${i}`}
                                style={[
                                    styles.noteBox,
                                    {
                                        backgroundColor: isDarkMode ? "rgba(59,130,246,0.10)" : "#EFF6FF",
                                        borderLeftColor: "#2563EB",
                                    },
                                ]}
                            >
                                <Text style={styles.noteLabel}>{pn.label.toUpperCase()}</Text>
                                <Text style={[styles.noteBody, { color: theme.text }]}>{pn.text}</Text>
                            </View>
                        ))}

                        {timelineNotes.map((tn, i) => (
                            <View
                                key={tn.id || `tn-${i}`}
                                style={[
                                    styles.noteBox,
                                    {
                                        backgroundColor: isDarkMode ? "rgba(255,255,255,0.03)" : "#F8FAFC",
                                        borderLeftColor: "#8B5CF6",
                                    },
                                ]}
                            >
                                <Text style={[styles.noteTitle, { color: theme.text }]}>{tn.title}</Text>
                                <Text style={[styles.noteBody, { color: theme.textSecondary }]}>{tn.body}</Text>
                                <View style={styles.noteMetaRow}>
                                    <Text style={[styles.noteMetaText, { color: theme.textLight }]}>
                                        {tn.actor}
                                    </Text>
                                    {!!tn.date && (
                                        <Text style={[styles.noteMetaText, { color: theme.textLight }]}>
                                            {new Date(tn.date).toLocaleDateString("en-GB", {
                                                day: "2-digit",
                                                month: "short",
                                                year: "numeric",
                                            })}
                                        </Text>
                                    )}
                                </View>
                            </View>
                        ))}
                    </View>
                )}
            </View>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    scrollContainer: {
        padding: 18,
        paddingBottom: 100,
    },
    card: {
        borderRadius: 18,
        padding: 16,
        borderWidth: 1,
    },
    header: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 14,
    },
    headerTitleRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
    },
    cardTitle: {
        fontSize: 15.5,
        fontWeight: "700",
    },
    countText: {
        fontSize: 14,
        fontWeight: "700",
    },
    addBtn: {
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
        backgroundColor: "#2563EB15",
    },
    addBtnText: {
        color: "#2563EB",
        fontSize: 12,
        fontWeight: "700",
    },
    emptyText: {
        textAlign: "center",
        paddingVertical: 24,
        fontSize: 13,
    },
    taskItem: {
        padding: 12,
        borderRadius: 12,
        marginBottom: 10,
        borderBottomWidth: 1,
    },
    taskTop: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "flex-start",
        gap: 10,
    },
    taskTitle: {
        flex: 1,
        fontSize: 14,
        fontWeight: "700",
    },
    statusPill: {
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 6,
    },
    statusText: {
        fontSize: 10.5,
        fontWeight: "700",
    },
    taskDesc: {
        fontSize: 12.5,
        marginTop: 5,
        lineHeight: 18,
    },
    subtaskList: {
        marginTop: 8,
        gap: 4,
    },
    subtaskRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
    },
    subtaskText: {
        fontSize: 12,
        fontWeight: "500",
    },
    taskFooter: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginTop: 10,
    },
    metaGroup: {
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
    },
    metaText: {
        fontSize: 11.5,
        fontWeight: "500",
    },
    completeChip: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 8,
        borderWidth: 1,
    },
    completeChipText: {
        color: "#2563EB",
        fontSize: 11.5,
        fontWeight: "700",
    },
    noteBox: {
        padding: 12,
        borderRadius: 12,
        borderLeftWidth: 3,
    },
    noteLabel: {
        fontSize: 10,
        fontWeight: "800",
        color: "#2563EB",
        marginBottom: 4,
        letterSpacing: 0.5,
    },
    noteTitle: {
        fontSize: 13.5,
        fontWeight: "700",
        marginBottom: 4,
    },
    noteBody: {
        fontSize: 13,
        lineHeight: 19,
    },
    noteMetaRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        marginTop: 8,
    },
    noteMetaText: {
        fontSize: 11,
        fontWeight: "500",
    },
});
