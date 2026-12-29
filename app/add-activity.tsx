import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    TextInput,
    ScrollView,
    ActivityIndicator,
    Alert,
    Platform,
    Modal,
    FlatList,
    Switch,
    StatusBar
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import { FormCard, FormSectionHeader, FormThemeTokens, useFormTheme } from "@/components/form/FormPrimitives";
import { Ionicons } from "@expo/vector-icons";
import DateTimePicker from "@react-native-community/datetimepicker";
import { addActivity, getActivityById, optimizeSiteVisitRoute, scheduleSiteVisit, updateActivity } from "@/services/activities.service";
import { getInventory } from "@/services/inventory.service";
import { getLeadById, leadName, getLeads, type Lead } from "@/services/leads.service";
import { getDeals, getDealById } from "@/services/deals.service";
import { getContacts, getContactById, contactFullName } from "@/services/contacts.service";
import { getProjects, type Project } from "@/services/projects.service";
import { getCompanyById } from "@/services/companies.service";
import { getSystemSettingsByKey } from "@/services/system-settings.service";
import { safeApiCall, safeApiCallSingle, extractList } from "@/services/api.helpers";
import { createIdempotencyKey, enqueueOfflineMutation } from "@/services/offlineQueue.service";
import api from "@/services/api";
import { useUsers } from "@/context/UserContext";
import { useAuth } from "@/context/AuthContext";
import { useLookup } from "@/context/LookupContext";
import { useProjects } from "@/context/ProjectContext";

import GooglePlacesAutocomplete from "@/components/GooglePlacesAutocompleteFixed";

const GOOGLE_API_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
const TYPES = ["Call", "Meeting", "Site Visit", "Task", "Email", "Property Inspection", "Handover", "Maintenance Visit", "Lease Renewal"];
const PRIORITIES = ["Low", "Normal", "High"];
const STATUSES = ["Pending", "In Progress", "Completed", "Deferred"];
const CALL_OUTCOMES = ["Connected", "No Answer", "Busy", "Wrong Number", "Switch Off"];
const MEETING_TYPES = ["Office", "On-Site", "Virtual", "Developer Office"];
const VISIT_TYPES = ["Initial Visit", "Second Visit", "Follow-up", "Booking Visit"];
const CALL_STATUSES = ["Answered / Connected", "No Answer", "Busy", "Wrong Number", "Left Voicemail"];

const DEFAULT_ACTIVITY_MASTER_FIELDS = {
    activities: [
        {
            name: 'Call',
            purposes: [
                {
                    name: 'Introduction / First Contact',
                    outcomes: [{ label: 'Connected' }, { label: 'Not Reachable' }, { label: 'Wrong Number' }, { label: 'Callback Requested' }, { label: 'Busy' }]
                },
                {
                    name: 'Requirement Gathering',
                    outcomes: [{ label: 'Requirements Shared' }, { label: 'Partial Info' }, { label: 'Refused to Share' }, { label: 'Rescheduled' }]
                },
                {
                    name: 'Follow-up',
                    outcomes: [{ label: 'Still Interested' }, { label: 'Ready for Visit' }, { label: 'Negotiation Mode' }, { label: 'Lost Interest' }, { label: 'No Response' }]
                },
                {
                    name: 'Negotiation',
                    outcomes: [{ label: 'Offer Accepted' }, { label: 'Offer Rejected' }, { label: 'Counter Offer Made' }, { label: 'Decision Pending' }]
                },
                {
                    name: 'Post-Visit Feedback',
                    outcomes: [{ label: 'Liked Property' }, { label: 'Disliked - Price' }, { label: 'Disliked - Location' }, { label: 'Thinking/Hold' }, { label: 'Booking Request' }]
                },
                {
                    name: 'Payment Reminder',
                    outcomes: [{ label: 'Payment Promised' }, { label: 'Already Paid' }, { label: 'Dispute' }, { label: 'Extension Requested' }]
                }
            ]
        },
        {
            name: 'Meeting',
            purposes: [
                { name: 'Initial Consultation', outcomes: [{ label: 'Qualified' }, { label: 'Need More Time' }, { label: 'Not Qualified' }, { label: 'Rescheduled' }] },
                { name: 'Project Presentation', outcomes: [{ label: 'Impressed' }, { label: 'Neutral' }, { label: 'Skeptical' }, { label: 'Requested Site Visit' }] },
                { name: 'Price Negotiation', outcomes: [{ label: 'Deal Closed' }, { label: 'Stalemate' }, { label: 'Discount Approved' }, { label: 'Walk-away' }] },
                { name: 'Document Collection', outcomes: [{ label: 'All Collected' }, { label: 'Partial' }, { label: 'Pending' }, { label: 'Issues Found' }] },
                { name: 'Final Closing', outcomes: [{ label: 'Signed' }, { label: 'Reviewing Draft' }, { label: 'Postponed' }, { label: 'Cancelled' }] }
            ]
        },
        {
            name: 'Site Visit',
            purposes: [
                { name: 'First Visit (Solo)', outcomes: [{ label: 'Very Interested' }, { label: 'Somewhat Interested' }, { label: 'Not Interested' }, { label: 'Price Issue' }] },
                { name: 'Re-Visit (With Family)', outcomes: [{ label: 'Shortlisted' }, { label: 'Family Liked' }, { label: 'Family Disliked' }, { label: 'Need Consensus' }] },
                { name: 'Unit Selection', outcomes: [{ label: 'Unit Blocked' }, { label: 'Unit Not Available' }, { label: 'Changed Preference' }, { label: 'Thinking' }] },
                { name: 'Competitor Comparison', outcomes: [{ label: 'Favors Us' }, { label: 'Favors Competitor' }, { label: 'Undecided' }] }
            ]
        }
    ]
};

interface RelatedItem {
    id: string;
    name: string;
    type: "Lead" | "Deal" | "Contact" | "Company" | "Inventory" | "Tenancy" | "Mandate";
    mobile?: string;
}

export default function AddActivityScreen() {
    const insets = useSafeAreaInsets();
    const router = useRouter();
    const ft = useFormTheme();
    const styles = useMemo(() => createStyles(ft), [ft]);
    const params = useLocalSearchParams<{
        id?: string;
        type?: string;
        entityId?: string;
        entityType?: string;
        subject?: string;
        actType?: string;
        activityType?: string;
        visitedProperties?: string;
        notes?: string;
    }>();

    const resolvedParamId = Array.isArray(params.id)
        ? params.id[0]
        : params.id || (Array.isArray(params.entityId) ? params.entityId[0] : params.entityId);
    const resolvedParamType = Array.isArray(params.type)
        ? params.type[0]
        : params.type || (Array.isArray(params.entityType) ? params.entityType[0] : params.entityType);
    const resolvedActType = Array.isArray(params.actType)
        ? params.actType[0]
        : params.actType || (Array.isArray(params.activityType) ? params.activityType[0] : params.activityType);
    const resolvedNotes = Array.isArray(params.notes) ? params.notes[0] : params.notes;
    const resolvedVisitedProperties = useMemo(() => {
        const raw = Array.isArray(params.visitedProperties) ? params.visitedProperties[0] : params.visitedProperties;
        if (!raw) return [] as any[];
        try {
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return [];
            return parsed
                .filter((p: any) => p && (p.project || p.property || p.unitNo))
                .map((p: any) => ({
                    ...p,
                    project: String(p.project || p.projectName || ""),
                    block: String(p.block || "General"),
                    unitNo: String(p.unitNo || p.property || p.unitNumber || ""),
                    property: String(p.property || p.unitNo || p.unitNumber || ""),
                    interestLevel: p.interestLevel || "Warm",
                    nextAction: p.nextAction || "None",
                }));
        } catch {
            return [];
        }
    }, [params.visitedProperties]);
    const { users, findUser, refreshUsers } = useUsers();
    const { projects, refreshProjects } = useProjects();
    const { leadMasterFields, refreshLookups } = useLookup();
    const { user: currentUser } = useAuth();

    console.log("[AddActivity] Rendered with params:", params);

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const activeIdempotencyKeyRef = useRef<string | null>(null);

    // Core Form State
    const [formData, setFormData] = useState({
        type: (resolvedActType || "Call") as any,
        subject: params.subject || "",
        dueDate: new Date().toISOString().split("T")[0],
        dueTime: new Date().toTimeString().slice(0, 5),
        priority: "Normal" as any,
        status: "Pending" as any,
        assignedTo: (currentUser?.id || currentUser?._id || "") as string,
        description: resolvedNotes || "",
        clientFeedback: "",
        details: {
            purpose: resolvedActType === "Site Visit" ? "First Visit (Solo)" : "",
            duration: "15",
            callOutcome: "",
            meetingType: "Office",
            meetingLocation: "",
            direction: "Outgoing Call",
            completionResult: "",
            outcomeReason: "",
            meetingOutcomeStatus: "",
            completionDate: new Date().toISOString().split("T")[0],
            completionTime: new Date().toTimeString().slice(0, 5),
            visitConfirmation: "Confirmed",
            sendUnitLocation: true,
            visitedProperties: resolvedVisitedProperties as any[],
            tasks: [{ subject: '', reminder: false, reminderTime: '10:00' }] as any[],
        }
    });
    const [editingActivityId, setEditingActivityId] = useState<string | null>(null);
    const [optimizingRoute, setOptimizingRoute] = useState(false);

    const [activeTaskPicker, setActiveTaskPicker] = useState<number | null>(null);
    const [activePickerField, setActivePickerField] = useState<"due" | "completion" | "task">("due");

    // Related Entity State
    const [selectedEntity, setSelectedEntity] = useState<RelatedItem | null>(null);
    const [isSearching, setIsSearching] = useState(false);
    const [searchText, setSearchText] = useState("");
    const [searchResults, setSearchResults] = useState<RelatedItem[]>([]);

    const [selectedProjects, setSelectedProjects] = useState<any[]>(() => resolvedVisitedProperties);
    const [isProjectModalVisible, setIsProjectModalVisible] = useState(false);
    const [isBlockModalVisible, setIsBlockModalVisible] = useState(false);
    const [isUnitModalVisible, setIsUnitModalVisible] = useState(false);
    const [tempProject, setTempProject] = useState<Project | null>(null);
    const [tempBlock, setTempBlock] = useState<string>("");
    const [unitNumbers, setUnitNumbers] = useState<Array<{ unitNo: string; inventoryId?: string; dealId?: string }>>([]);
    const [fetchingUnits, setFetchingUnits] = useState(false);

    const [showDatePicker, setShowDatePicker] = useState(false);
    const [showTimePicker, setShowTimePicker] = useState(false);
    const [pickerDate, setPickerDate] = useState(new Date());

    const [activityMasterFields, setActivityMasterFields] = useState<any>(DEFAULT_ACTIVITY_MASTER_FIELDS);
    const [isPurposeModalVisible, setIsPurposeModalVisible] = useState(false);
    const [isUserModalVisible, setIsUserModalVisible] = useState(false);

    // Dynamic Purposes based on Activity Type
    const currentActivityConfig = activityMasterFields?.activities?.find((a: any) => a.name === formData.type);
    const dynamicPurposes = currentActivityConfig?.purposes || [];
    const selectedPurposeObj = dynamicPurposes.find((p: any) => p.name === formData.details.purpose);
    const dynamicResults = selectedPurposeObj?.outcomes || [];



    useEffect(() => {
        init();
    }, []);

    const autoGenerateSubject = useCallback(() => {
        if (!selectedEntity || params.subject) return;

        let subject = "";
        const formattedDate = new Date(formData.dueDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

        switch (formData.type) {
            case "Call":
                const purp = formData.details.purpose ? `${formData.details.purpose} ` : "";
                subject = `${purp}Call with ${selectedEntity.name} on ${formattedDate} @ ${formData.dueTime}`;
                break;
            case "Meeting":
                subject = `${formData.details.meetingType} Meeting with ${selectedEntity.name} (${formattedDate})`;
                break;
            case "Site Visit":
                const propCount = selectedProjects.length;
                const propText = propCount > 0
                    ? `to ${selectedProjects[0].project}${propCount > 1 ? ` & ${propCount - 1} more` : ""}`
                    : "";
                subject = `${formData.details.purpose || "Site Visit"} ${propText} with ${selectedEntity.name}`;
                break;
            default:
                subject = `${formData.type} with ${selectedEntity.name}`;
        }

        setFormData(prev => ({ ...prev, subject }));
    }, [formData.type, formData.dueDate, formData.dueTime, formData.details.purpose, formData.details.meetingType, selectedEntity, selectedProjects]);

    // Update subject when relevant fields change
    useEffect(() => {
        autoGenerateSubject();
    }, [formData.type, formData.dueDate, formData.dueTime, formData.details.purpose, formData.details.meetingType, selectedEntity, selectedProjects]);

    const init = async () => {
        setLoading(true);
        try {
            // Force Data Refresh
            refreshUsers();
            refreshProjects();
            refreshLookups();

            // 1. Resolve initial entity if passed
            if (resolvedParamId && resolvedParamType) {
                let name = "Loading...";
                let mobile = "";
                if (resolvedParamType === "Lead") {
                    const leadRes = await safeApiCallSingle<Lead>(() => getLeadById(resolvedParamId));
                    if (!leadRes.error && leadRes.data) {
                        name = leadName(leadRes.data);
                        mobile = leadRes.data.mobile || "";
                    }
                } else if (resolvedParamType === "Deal") {
                    const dealRes = await getDealById(resolvedParamId);
                    const d = dealRes?.data ?? dealRes;
                    if (d) {
                        name = d.dealId || [d.projectName, d.unitNo].filter(Boolean).join(" - ") || "Deal";
                        mobile = d.contactEmail || ""; // Deals don't always have mobile at top level, but let's keep it safe
                    }
                } else if (resolvedParamType === "Contact") {
                    const conRes = await getContactById(resolvedParamId);
                    if (!conRes.error && conRes.data) {
                        name = contactFullName(conRes.data);
                        mobile = conRes.data.phones?.[0]?.number || "";
                    }
                } else if (resolvedParamType === "Company") {
                    const compRes = await getCompanyById(resolvedParamId);
                    if (compRes?.success && compRes.data) {
                        name = compRes.data.name;
                        mobile = compRes.data.phone || "";
                    } else if (compRes?.name) {
                        name = compRes.name;
                        mobile = compRes.phone || "";
                    }
                } else if (resolvedParamType === "Inventory") {
                    const invRes = await api.get(`/inventory/${resolvedParamId}`);
                    if (invRes.data?.success && invRes.data.data) {
                        const inv = invRes.data.data;
                        name = `Unit ${inv.unitNumber || inv.unitNo} - ${inv.projectName || "Property"}`;
                        mobile = inv.ownerPhone || "";
                    }
                }
                setSelectedEntity({ id: resolvedParamId, type: resolvedParamType as any, name, mobile });
                if (resolvedVisitedProperties.length > 0) {
                    setSelectedProjects(resolvedVisitedProperties);
                }
                
                setFormData(prev => ({ 
                    ...prev, 
                    type: (resolvedActType || prev.type) as any,
                    subject: params.subject || prev.subject || `${resolvedActType || "Follow up"} with ${name}`,
                    description: resolvedNotes || prev.description,
                    details: {
                        ...prev.details,
                        visitedProperties: resolvedVisitedProperties.length > 0 ? resolvedVisitedProperties : prev.details.visitedProperties,
                    }
                }));
            } else if (resolvedParamId && !resolvedParamType) {
                const actRes = await safeApiCallSingle<any>(() => getActivityById(resolvedParamId));
                const existing = actRes.data?.data ?? actRes.data;
                if (existing?._id) {
                    setEditingActivityId(String(existing._id));
                    const rel = existing.relatedTo?.[0];
                    if (existing.entityId || rel?.id) {
                        setSelectedEntity({
                            id: String(existing.entityId || rel?.id),
                            type: (existing.entityType || rel?.model || "Lead") as any,
                            name: rel?.name || existing.subject || "Record",
                            mobile: rel?.mobile || existing.contactPhone || "",
                        });
                    }
                    const visited = Array.isArray(existing.details?.visitedProperties)
                        ? existing.details.visitedProperties.map((p: any) => ({
                            ...p,
                            unitNo: p.unitNo || p.property || "",
                            property: p.property || p.unitNo || "",
                        }))
                        : [];
                    setSelectedProjects(visited);
                    setFormData((prev) => ({
                        ...prev,
                        type: existing.type || prev.type,
                        subject: existing.subject || prev.subject,
                        dueDate: existing.dueDate ? new Date(existing.dueDate).toISOString().split("T")[0] : prev.dueDate,
                        dueTime: existing.dueTime || prev.dueTime,
                        priority: existing.priority || prev.priority,
                        status: existing.status || prev.status,
                        assignedTo: String(existing.assignedTo?._id || existing.assignedTo || prev.assignedTo || ""),
                        description: existing.description || "",
                        clientFeedback: existing.details?.clientFeedback || "",
                        details: {
                            ...prev.details,
                            ...(existing.details || {}),
                            visitConfirmation: existing.details?.visitConfirmation || "Confirmed",
                            sendUnitLocation: existing.details?.sendUnitLocation !== false,
                            visitedProperties: visited,
                        },
                    }));
                }
            }

            // 3. Fetch Activity Master Fields
            const settingsRes: any = await safeApiCallSingle(() =>
                getSystemSettingsByKey("activityMasterFields").catch(() => getSystemSettingsByKey("activity_master_fields"))
            );
            if (!settingsRes.error && settingsRes.data) {
                // safeApiCallSingle returns { data: settingRecord, error: null }
                const settingValue = settingsRes.data.value;
                if (settingValue) {
                    setActivityMasterFields(settingValue);
                }
            }
            
            // 4. Default assignment if not set
            if (!formData.assignedTo && currentUser) {
                setFormData(p => ({ ...p, assignedTo: currentUser.id || currentUser._id || "" }));
            }
        } catch (error) {
            console.error("[AddActivity] Init failed:", error);
            Alert.alert("Initialization Error", "Failed to load some form data. Please try again.");
        } finally {
            setLoading(false);
        }
    };

    const handleSearch = async (text: string) => {
        setSearchText(text);
        if (text.length < 2) {
            setSearchResults([]);
            return;
        }

        // Parallel search across entities
        const [l, d, c] = await Promise.all([
            getLeads({ search: text, limit: "5" }),
            getDeals({ search: text, limit: "5" }),
            getContacts({ search: text, limit: "5" })
        ]);

        const results: RelatedItem[] = [
            ...extractList(l).map((i: any) => ({
                id: i._id,
                name: i.firstName + " " + (i.lastName || ""),
                type: "Lead" as const,
                mobile: i.mobile
            })),
            ...extractList(d).map((i: any) => ({
                id: i._id,
                name: i.title || i.dealId || "Deal",
                type: "Deal" as const,
                mobile: i.contactPhone
            })),
            ...extractList(c).map((i: any) => ({
                id: i._id,
                name: i.fullName || i.name || "Contact",
                type: "Contact" as const,
                mobile: i.phones?.[0]?.number
            }))
        ];

        setSearchResults(results);
    };

    const handleSave = async () => {
        console.log("[AddActivity] handleSave pressed. selectedEntity:", selectedEntity, "subject:", formData.subject);
        if (!formData.subject) return Alert.alert("Error", "Please enter a subject");
        if (!selectedEntity) return Alert.alert("Error", "Please select a related entity");

        const typeConfig = activityMasterFields?.activities?.find((a: any) => a.name === formData.type);
        const hasPurposesConfigured = typeConfig?.purposes?.length > 0;

        if (["Call", "Meeting", "Site Visit", "Email", "Task"].includes(formData.type) && hasPurposesConfigured && !formData.details.purpose) {
            const label = formData.type === 'Meeting' ? 'Agenda' : formData.type === 'Site Visit' ? 'Visit Type' : 'Purpose';
            return Alert.alert("Required", `Please select a ${formData.type} ${label}`);
        }

        setSaving(true);
        try {
            const payload = {
                ...formData,
                entityId: selectedEntity.id,
                entityType: selectedEntity.type,
                relatedTo: [{
                    id: selectedEntity.id,
                    name: selectedEntity.name,
                    model: selectedEntity.type,
                    mobile: selectedEntity.mobile
                }],
                completionResult: formData.details.completionResult, // Legacy top-level mapping
                tasks: formData.type === "Task" ? formData.details.tasks : [],
                details: {
                    ...formData.details,
                    clientFeedback: formData.clientFeedback, // Aligned with Web CRM
                    completionDate: formData.details.completionDate,
                    completionTime: formData.details.completionTime,
                    meetingOutcomeStatus: formData.details.meetingOutcomeStatus,
                    visitedProperties: selectedProjects,
                    tasks: formData.type === "Task" ? formData.details.tasks : []
                }
            };

            if (__DEV__) {
                console.log('[AddActivity] Dispatching activity type:', payload.type);
            }
            if (!activeIdempotencyKeyRef.current) {
                activeIdempotencyKeyRef.current = createIdempotencyKey('act');
            }
            const idempotencyKey = activeIdempotencyKeyRef.current;

            const normalizedVisitProps = selectedProjects.map((sp: any, idx: number) => ({
                ...sp,
                order: idx,
                property: sp.property || sp.unitNo || "",
                unitNo: sp.unitNo || sp.property || "",
                inventoryId: sp.inventoryId || null,
            }));
            payload.details.visitedProperties = normalizedVisitProps;

            const useCanonicalSiteVisitSchedule =
                !editingActivityId &&
                formData.type === "Site Visit" &&
                formData.status !== "Completed" &&
                selectedEntity.type === "Lead";

            let res: any;
            if (editingActivityId) {
                res = await safeApiCallSingle(() => updateActivity(editingActivityId, payload));
            } else if (useCanonicalSiteVisitSchedule) {
                try {
                    const svRes = await scheduleSiteVisit({
                        leadId: selectedEntity.id,
                        date: formData.dueDate,
                        time: formData.dueTime,
                        properties: normalizedVisitProps,
                        assignedTo: formData.assignedTo || undefined,
                        remarks: formData.description || undefined,
                        source: "Mobile CRM",
                        priority: formData.priority,
                    });
                    if (svRes?.alreadyScheduled && svRes?.data?._id) {
                        activeIdempotencyKeyRef.current = null;
                        setSaving(false);
                        Alert.alert(
                            "Site Visit Already Scheduled",
                            svRes.message || "A pending site visit already exists for this lead on this date.",
                            [
                                { text: "OK", style: "cancel" },
                                {
                                    text: "View Visit",
                                    onPress: () => router.replace({ pathname: "/activity/[id]", params: { id: svRes.data._id } } as any),
                                },
                            ]
                        );
                        return;
                    }
                    const createdAct = svRes?.data;
                    if (createdAct?._id && (formData.details.purpose || formData.details.visitConfirmation || formData.details.sendUnitLocation === false)) {
                        await updateActivity(createdAct._id, {
                            subject: formData.subject,
                            details: {
                                ...(createdAct.details || {}),
                                purpose: formData.details.purpose || createdAct.details?.purpose || "",
                                visitConfirmation: formData.details.visitConfirmation || "Confirmed",
                                sendUnitLocation: formData.details.sendUnitLocation !== false,
                            },
                        }).catch(() => {});
                    }
                    res = { data: svRes, error: null };
                } catch (svErr: any) {
                    if (!svErr?.response?.status) {
                        res = { data: null, error: svErr?.message || "Network Error", httpStatus: 0 };
                    } else {
                        res = {
                            data: null,
                            error: svErr?.response?.data?.message || svErr?.response?.data?.error || svErr?.message,
                            httpStatus: svErr.response.status,
                        };
                    }
                }
            } else {
                res = await safeApiCallSingle(() => addActivity(payload, { idempotencyKey }));
            }

            if (!res.error) {
                activeIdempotencyKeyRef.current = null;
                // Global Sync Dispatch
                const { emitSyncEvent, SyncEvents } = require("@/utils/sync-events");
                const activityId = (res.data as any)?.data?._id || (res.data as any)?._id;
                emitSyncEvent(SyncEvents.ACTIVITY_COMPLETED, { id: activityId, entityId: selectedEntity.id });
                emitSyncEvent(SyncEvents.LEAD_UPDATED, { id: selectedEntity.id });

                const navigateAfterSave = () => {
                    if (router.canGoBack()) {
                        router.back();
                    } else {
                        router.replace("/(tabs)/activities");
                    }
                };

                if (res.partial && res.activityCommitted) {
                    Alert.alert(
                        "Activity Saved",
                        "Your activity was saved on the server, though background notifications were deferred.",
                        [{ text: "OK", onPress: navigateAfterSave }]
                    );
                } else {
                    navigateAfterSave();
                }
            } else if (!res.httpStatus) {
                await enqueueOfflineMutation({
                    method: 'POST',
                    url: '/activities',
                    payload,
                    idempotencyKey,
                    actionType: 'CREATE_ACTIVITY',
                    entityLabel: payload.subject || 'Activity',
                });
                activeIdempotencyKeyRef.current = null;
                Alert.alert(
                    "Saved Offline",
                    "No network connection. Your activity has been safely queued and will sync automatically when online.",
                    [{
                        text: "OK",
                        onPress: () => {
                            if (router.canGoBack()) {
                                router.back();
                            } else {
                                router.replace("/(tabs)/activities");
                            }
                        }
                    }]
                );
            } else {
                Alert.alert("Save Failed", res.error || "The server rejected the activity record. Please check your inputs.");
            }
        } catch (error: any) {
            console.error("[AddActivity] Critical Save Error:", error);
            Alert.alert("System Error", error.message || "A critical error occurred while saving. Please try again.");
        } finally {
            setSaving(false);
        }
    };

    const addTask = () => {
        setFormData((p: any) => ({
            ...p,
            details: {
                ...p.details,
                tasks: [...p.details.tasks, { subject: '', reminder: false, reminderTime: '10:00' }]
            }
        }));
    };

    const removeTask = (index: number) => {
        if (formData.details.tasks.length <= 1) return;
        setFormData((p: any) => ({
            ...p,
            details: {
                ...p.details,
                tasks: p.details.tasks.filter((_: any, i: number) => i !== index)
            }
        }));
    };

    const updateTask = (index: number, field: string, value: any) => {
        const newTasks = [...formData.details.tasks];
        newTasks[index] = { ...newTasks[index], [field]: value };
        setFormData((p: any) => ({
            ...p,
            details: { ...p.details, tasks: newTasks }
        }));
    };

    const loadUnitsForBlock = useCallback(async (projectName: string, blockName: string) => {
        setFetchingUnits(true);
        setIsUnitModalVisible(true);
        try {
            const dealRes = await safeApiCall(() => getDeals({
                projectName,
                ...(blockName && blockName !== "General" ? { block: blockName } : {}),
                limit: 500,
            }));
            const excludedStages = new Set(["closed lost", "closed (lost)", "lost", "cancelled", "sold out"]);
            const map = new Map<string, { unitNo: string; inventoryId?: string; dealId?: string }>();
            extractList(dealRes.data).forEach((d: any) => {
                const rawStage = typeof d?.stage === "object" ? d.stage?.lookup_value : d?.stage;
                const rawStatus = typeof d?.status === "object" ? d.status?.lookup_value : d?.status;
                const norm = String(rawStage || rawStatus || "").trim().toLowerCase();
                if (excludedStages.has(norm)) return;

                const u = String(d.unitNo || d.unitNumber || d.inventoryId?.unitNo || d.inventoryId?.unitNumber || "").trim();
                const invId = d.inventoryId?._id || d.inventoryId;
                const dealId = d._id ? String(d._id) : undefined;
                const key = u.toLowerCase();
                if (u && !map.has(key)) {
                    map.set(key, { unitNo: u, inventoryId: invId ? String(invId) : undefined, dealId });
                } else if (u && invId && !map.get(key)?.inventoryId) {
                    map.set(key, { ...map.get(key)!, inventoryId: String(invId), dealId: map.get(key)?.dealId || dealId });
                }
            });
            setUnitNumbers(Array.from(map.values()));
        } finally {
            setFetchingUnits(false);
        }
    }, []);

    const handleOptimizeSiteVisitRoute = async () => {
        if (selectedProjects.length < 2 || optimizingRoute) return;
        setOptimizingRoute(true);
        try {
            const res = await optimizeSiteVisitRoute(selectedProjects);
            if (Array.isArray(res?.ordered) && res.ordered.length > 0) {
                setSelectedProjects(res.ordered);
            }
            Alert.alert(
                res?.optimized ? "Route Optimized" : "Route Checked",
                res?.optimized
                    ? `Stop order optimized via ${res.optimizationSource || "Google Routes API"}.`
                    : (res?.reason || "Using scheduled stop order.")
            );
        } catch (err: any) {
            Alert.alert("Route Optimization", err?.response?.data?.message || err?.message || "Could not optimize route.");
        } finally {
            setOptimizingRoute(false);
        }
    };

    const updatePropertyResult = (index: number, result: string) => {
        setSelectedProjects(prev => {
            const newList = [...prev];
            newList[index] = { ...newList[index], result };
            return newList;
        });
    };

    if (loading) {
        return (
            <View style={styles.center}>
                <ActivityIndicator size="large" color="#2563EB" />
                <Text style={styles.loadingText}>Initializing Mission Form...</Text>
            </View>
        );
    }

    return (
        <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
            <StatusBar barStyle="light-content" backgroundColor="#0B1E3D" />

            <FormHeroHeader
                title="Ultimate Activity Hub"
                subtitle="Schedule & Log CRM Activity"
                badgeLabel="ACTIVITY"
                onBack={() => {
                    console.log("[AddActivity] Back pressed");
                    if (router.canGoBack()) {
                        router.back();
                    } else {
                        router.replace("/(tabs)/activities");
                    }
                }}
                rightActionLabel="Save"
                onRightAction={handleSave}
                rightActionDisabled={saving}
                rightActionLoading={saving}
            />

            <ScrollView 
                style={styles.content} 
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled={true}
            >
                {/* 1. Entity Connection */}
                <Section title="Related To">
                    <TouchableOpacity style={styles.entitySelector} onPress={() => setIsSearching(true)}>
                        <View style={styles.entityInfo}>
                            <View style={[styles.entityIcon, { backgroundColor: selectedEntity ? "#E0F2FE" : "#F1F5F9" }]}>
                                <Ionicons
                                    name={selectedEntity?.type === "Lead" ? "people" : selectedEntity?.type === "Deal" ? "briefcase" : "person"}
                                    size={20}
                                    color={selectedEntity ? "#0EA5E9" : "#64748B"}
                                />
                            </View>
                            <Text style={[styles.entityText, !selectedEntity && { color: "#94A3B8" }]}>
                                {selectedEntity ? `${selectedEntity.name} (${selectedEntity.type})` : "Select Lead, Deal or Contact"}
                            </Text>
                        </View>
                        <Ionicons name="search" size={20} color="#64748B" />
                    </TouchableOpacity>
                </Section>
                                
                {/* 1.5 Staff Assignment */}
                <Section title="Assignment">
                    <TouchableOpacity style={styles.entitySelector} onPress={() => setIsUserModalVisible(true)}>
                        <View style={styles.entityInfo}>
                            <View style={[styles.entityIcon, { backgroundColor: "#F5F3FF" }]}>
                                <Ionicons name="person-circle" size={20} color="#7C3AED" />
                            </View>
                            <View>
                                <Text style={styles.labelSmall}>Assigned To</Text>
                                <Text style={styles.entityText}>
                                    {findUser(formData.assignedTo)?.fullName || findUser(formData.assignedTo)?.name || "Select Staff Member"}
                                </Text>
                            </View>
                        </View>
                        <Ionicons name="chevron-down" size={20} color="#64748B" />
                    </TouchableOpacity>
                </Section>

                {/* 2. Basic Configuration */}
                <Section title="Task Details">
                    <Text style={styles.label}>Activity Type</Text>
                    <View style={styles.chipGrid}>
                        {TYPES.map(t => (
                            <TouchableOpacity
                                key={t}
                                style={[styles.chip, formData.type === t && styles.activeChip]}
                                onPress={() => setFormData(prev => ({ ...prev, type: t as any }))}
                            >
                                <Text style={[styles.chipText, formData.type === t && styles.activeChipText]}>{t}</Text>
                            </TouchableOpacity>
                        ))}
                    </View>

                    <Text style={[styles.label, { marginTop: 16 }]}>Subject</Text>
                    <TextInput
                        style={styles.input}
                        value={formData.subject}
                        onChangeText={t => setFormData(p => ({ ...p, subject: t }))}
                        placeholder="e.g. Schedule Site Visit"
                    />

                    {/* Unified Purpose Field - Moved here to match Web CRM */}
                    {["Call", "Meeting", "Site Visit", "Email", "Task", "Property Inspection", "Handover", "Maintenance Visit", "Lease Renewal"].includes(formData.type) && (
                        <View style={{ marginBottom: 16 }}>
                            <Text style={styles.label}>
                                {formData.type === 'Call' ? 'Call Purpose' : 
                                 formData.type === 'Meeting' ? 'Agenda' : 
                                 formData.type === 'Site Visit' ? 'Visit Type' :
                                 formData.type === 'Email' ? 'Email Purpose' : `${formData.type} Purpose`}
                            </Text>
                            <TouchableOpacity
                                style={styles.input}
                                onPress={() => setIsPurposeModalVisible(true)}
                            >
                                <Text style={[styles.inputText, !formData.details.purpose && { color: "#94A3B8" }]}>
                                    {formData.details.purpose || `Select ${formData.type === 'Meeting' ? 'Agenda' : formData.type === 'Site Visit' ? 'Type' : 'Purpose'}`}
                                </Text>
                                <Ionicons name="chevron-down" size={20} color="#64748B" />
                            </TouchableOpacity>
                        </View>
                    )}

                    <View style={styles.row}>
                        <View style={{ flex: 1, marginRight: 8 }}>
                            <Text style={styles.label}>Due Date</Text>
                            <TouchableOpacity style={styles.input} onPress={() => {
                                setPickerDate(new Date(formData.dueDate));
                                setActivePickerField("due");
                                setShowDatePicker(true);
                            }}>
                                <Text style={styles.inputText}>{new Date(formData.dueDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</Text>
                                <Ionicons name="calendar-outline" size={18} color="#2563EB" />
                            </TouchableOpacity>
                        </View>
                        <View style={{ flex: 1, marginLeft: 8 }}>
                            <Text style={styles.label}>Due Time</Text>
                            <TouchableOpacity style={styles.input} onPress={() => {
                                const [hours, minutes] = formData.dueTime.split(':');
                                const d = new Date();
                                d.setHours(parseInt(hours), parseInt(minutes));
                                setPickerDate(d);
                                setActivePickerField("due");
                                setShowTimePicker(true);
                            }}>
                                <Text style={styles.inputText}>{formData.dueTime}</Text>
                                <Ionicons name="time-outline" size={18} color="#2563EB" />
                            </TouchableOpacity>
                        </View>
                    </View>
                </Section>

                {/* 3. Dynamic Type-Specific Section */}
                {formData.type === "Call" && (
                    <Section title="Call Specifics">


                        {/* 2. Priority Selector */}
                        <Text style={[styles.label, { marginTop: 12 }]}>Priority</Text>
                        <View style={styles.toggleRow}>
                            {(leadMasterFields?.activityPriorities || ["Low", "Normal", "High"]).map((pr: string) => (
                                <TouchableOpacity
                                    key={pr}
                                    style={[styles.toggleBtn, formData.priority === pr && styles.activeToggle]}
                                    onPress={() => setFormData(p => ({ ...p, priority: pr as any }))}
                                >
                                    <Text style={[styles.toggleText, formData.priority === pr && styles.activeToggleText]}>{pr}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>

                        {/* 3. Duration Selector */}
                        <Text style={[styles.label, { marginTop: 12 }]}>Duration (Minutes)</Text>
                        <View style={styles.toggleRow}>
                            {["15", "30", "45", "60"].map((d: string) => (
                                <TouchableOpacity
                                    key={d}
                                    style={[styles.toggleBtn, formData.details.duration === d && styles.activeToggle]}
                                    onPress={() => setFormData(p => ({ ...p, details: { ...p.details, duration: d } }))}
                                >
                                    <Text style={[styles.toggleText, formData.details.duration === d && styles.activeToggleText]}>{d}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>

                        {/* 3. Complete Call Outcomes Toggle */}
                        <View style={[styles.row, { marginTop: 24, justifyContent: "space-between", alignItems: "center" }]}>
                            <View>
                                <Text style={[styles.label, { marginBottom: 2 }]}>Complete Call Outcomes</Text>
                                <Text style={{ fontSize: 12, color: "#64748B" }}>Log direction, status and result</Text>
                            </View>
                            <Switch
                                value={formData.status === "Completed"}
                                onValueChange={(val) => setFormData(p => ({ ...p, status: val ? "Completed" : "Pending" }))}
                                trackColor={{ false: "#CBD5E1", true: "#93C5FD" }}
                                thumbColor={formData.status === "Completed" ? "#2563EB" : "#F4F4F5"}
                            />
                        </View>

                        {/* 4. Conditional Outcome Fields */}
                        {formData.status === "Completed" && (
                            <View style={{ marginTop: 16, backgroundColor: "#F8FAFC", padding: 12, borderRadius: 12, borderWidth: 1, borderColor: "#E2E8F0" }}>
                                <View style={styles.row}>
                                    <View style={{ flex: 1, marginRight: 8 }}>
                                        <Text style={styles.label}>Direction</Text>
                                        <View style={styles.toggleRow}>
                                            {["Outgoing Call", "Incoming Call", "Missed Call"].map(d => (
                                                <TouchableOpacity
                                                    key={d}
                                                    style={[styles.toggleBtn, formData.details.direction === d && styles.activeToggle]}
                                                    onPress={() => setFormData(p => ({ ...p, details: { ...p.details, direction: d } }))}
                                                >
                                                    <Text style={[styles.toggleText, formData.details.direction === d && styles.activeToggleText]}>{d.split(' ')[0]}</Text>
                                                </TouchableOpacity>
                                            ))}
                                        </View>
                                    </View>
                                    <View style={{ flex: 1, marginLeft: 8 }}>
                                        <Text style={styles.label}>Call Status</Text>
                                        <View style={styles.chipGrid}>
                                            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                                {CALL_STATUSES.map((s: string) => {
                                                    const val = s.includes("Connected") ? "Connected" : s;
                                                    return (
                                                        <TouchableOpacity
                                                            key={s}
                                                            style={[styles.chip, formData.details.callOutcome === val && styles.activeChip, { marginRight: 8 }]}
                                                            onPress={() => setFormData(p => ({ ...p, details: { ...p.details, callOutcome: val } }))}
                                                        >
                                                            <Text style={[styles.chipText, formData.details.callOutcome === val && styles.activeChipText]}>{s}</Text>
                                                        </TouchableOpacity>
                                                    );
                                                })}
                                            </ScrollView>
                                        </View>
                                    </View>
                                </View>

                                {formData.details.purpose ? (
                                    <>
                                        <Text style={[styles.label, { marginTop: 12 }]}>Call Result (Based on {formData.details.purpose})</Text>
                                        <View style={styles.chipGrid}>
                                            {dynamicResults.map((r: any) => (
                                                <TouchableOpacity
                                                    key={r.label}
                                                    style={[styles.chip, formData.details.completionResult === r.label && styles.activeChip]}
                                                    onPress={() => setFormData(prev => ({ ...prev, details: { ...prev.details, completionResult: r.label } }))}
                                                >
                                                    <Text style={[styles.chipText, formData.details.completionResult === r.label && styles.activeChipText]}>{r.label}</Text>
                                                </TouchableOpacity>
                                            ))}
                                        </View>

                                        <Text style={[styles.label, { marginTop: 12 }]}>Feedback / Notes</Text>
                                        <TextInput
                                            style={[styles.input, { height: 80, textAlignVertical: "top" }]}
                                            multiline
                                            value={formData.clientFeedback}
                                            onChangeText={t => setFormData(p => ({ ...p, clientFeedback: t }))}
                                            placeholder="Write a summary... (e.g. client was interested)"
                                        />
                                    </>
                                ) : (
                                    <Text style={{ fontSize: 12, color: "#94A3B8", marginTop: 12, fontStyle: "italic" }}>Select a purpose to see available results</Text>
                                )}
                            </View>
                        )}
                    </Section>
                )}

                {formData.type === "Meeting" && (
                    <Section title="Meeting Workspace">


                        <Text style={[styles.label, { marginTop: 12 }]}>Meeting Location</Text>
                        <View style={styles.chipGrid}>
                            {MEETING_TYPES.map(mt => (
                                <TouchableOpacity
                                    key={mt}
                                    style={[styles.chip, formData.details.meetingType === mt && styles.activeChip]}
                                    onPress={() => {
                                        setFormData(prev => ({ ...prev, details: { ...prev.details, meetingType: mt } }));
                                        // Reset location when switching to virtual to avoid confusion
                                        if (mt === "Virtual") {
                                            setFormData(p => ({ ...p, details: { ...p.details, meetingLocation: "" } }));
                                        }
                                    }}
                                >
                                    <Text style={[styles.chipText, formData.details.meetingType === mt && styles.activeChipText]}>{mt}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>

                        <Text style={[styles.label, { marginTop: 16 }]}>
                            {formData.details.meetingType === "Virtual" ? "Meeting Link (Zoom/Meet)" : "Search Address / Venue"}
                        </Text>

                        {formData.details.meetingType === "Virtual" ? (
                            <TextInput
                                style={styles.input}
                                value={formData.details.meetingLocation}
                                onChangeText={t => setFormData(p => ({ ...p, details: { ...p.details, meetingLocation: t } }))}
                                placeholder="Paste meeting link here..."
                            />
                        ) : (
                            <View style={{ marginBottom: 12, zIndex: 1000 }}>
                                <GooglePlacesAutocomplete
                                    placeholder="Search for address or venue..."
                                    onPress={(data, details = null) => {
                                        setFormData(p => ({ ...p, details: { ...p.details, meetingLocation: data.description } }));
                                    }}
                                    query={{
                                        key: GOOGLE_API_KEY,
                                        language: 'en',
                                        components: 'country:in',
                                    }}
                                    onFail={(error) => console.log('GooglePlaces Error:', error)}
                                    fetchDetails={false}
                                    enablePoweredByContainer={false}
                                    minLength={2}
                                    debounce={400}
                                    styles={{
                                        container: { flex: 0 },
                                        textInput: [styles.input, { marginTop: 0 }],
                                        listView: { 
                                            backgroundColor: 'white', 
                                            borderRadius: 12, 
                                            elevation: 5, 
                                            shadowColor: '#000', 
                                            shadowOpacity: 0.2, 
                                            shadowRadius: 8,
                                            borderWidth: 1,
                                            borderColor: '#E2E8F0',
                                            marginTop: 5,
                                            maxHeight: 200
                                        },
                                        row: { padding: 13, height: 48 },
                                        description: { fontSize: 14, color: '#1E293B' },
                                        separator: { height: 1, backgroundColor: '#F1F5F9' }
                                    }}
                                />
                            </View>
                        )}

                        {/* Complete Meeting Toggle */}
                        <View style={[styles.row, { marginTop: 24, justifyContent: "space-between", alignItems: "center" }]}>
                            <View>
                                <Text style={[styles.label, { marginBottom: 2 }]}>Complete Meeting</Text>
                                <Text style={{ fontSize: 12, color: "#64748B" }}>Log status, result and feedback</Text>
                            </View>
                            <Switch
                                value={formData.status === "Completed"}
                                onValueChange={(val) => setFormData(p => ({ ...p, status: val ? "Completed" : "Pending" }))}
                                trackColor={{ false: "#CBD5E1", true: "#F5D0FE" }}
                                thumbColor={formData.status === "Completed" ? "#C026D3" : "#F4F4F5"}
                            />
                        </View>

                        {/* Conditional Meeting Completion Fields - Standardized with Web CRM */}
                        {formData.status === "Completed" && (
                            <View style={{ marginTop: 16, backgroundColor: "#FDF4FF", padding: 12, borderRadius: 12, borderWidth: 1, borderColor: "#F5D0FE" }}>
                                <View style={styles.row}>
                                    <View style={{ flex: 1, marginRight: 8 }}>
                                        <Text style={styles.label}>Meeting Status</Text>
                                        <View style={styles.chipGrid}>
                                            {["Conducted", "Rescheduled", "Cancelled", "No Show"].map(s => (
                                                <TouchableOpacity
                                                    key={s}
                                                    style={[styles.chip, formData.details.meetingOutcomeStatus === s && styles.activeChip, { borderColor: "#F5D0FE" }]}
                                                    onPress={() => setFormData(p => ({ ...p, details: { ...p.details, meetingOutcomeStatus: s } }))}
                                                >
                                                    <Text style={[styles.chipText, formData.details.meetingOutcomeStatus === s && styles.activeChipText]}>{s}</Text>
                                                </TouchableOpacity>
                                            ))}
                                        </View>
                                    </View>
                                </View>

                                {(formData.details.meetingOutcomeStatus === 'Cancelled' || formData.details.meetingOutcomeStatus === 'No Show' || formData.details.meetingOutcomeStatus === 'Rescheduled') && (
                                    <View style={{ marginTop: 12 }}>
                                        <Text style={styles.label}>Reason / Remarks</Text>
                                        <TextInput
                                            style={[styles.input, { height: 60, textAlignVertical: "top" }]}
                                            multiline
                                            value={formData.details.completionResult}
                                            onChangeText={t => setFormData(p => ({ ...p, details: { ...p.details, completionResult: t } }))}
                                            placeholder="Enter reason for status change..."
                                        />
                                    </View>
                                )}

                                {formData.details.meetingOutcomeStatus === "Conducted" && (
                                    <View style={{ marginTop: 16 }}>
                                        <Text style={styles.label}>Meeting Result (Outcome)</Text>
                                        {dynamicResults.length > 0 ? (
                                            <View style={styles.chipGrid}>
                                                {dynamicResults.map((r: any) => (
                                                    <TouchableOpacity
                                                        key={r.label}
                                                        style={[styles.chip, formData.details.completionResult === r.label && styles.activeChip]}
                                                        onPress={() => setFormData(prev => ({ ...prev, details: { ...prev.details, completionResult: r.label } }))}
                                                    >
                                                        <Text style={[styles.chipText, formData.details.completionResult === r.label && styles.activeChipText]}>{r.label}</Text>
                                                    </TouchableOpacity>
                                                ))}
                                            </View>
                                        ) : (
                                            <Text style={{ fontSize: 12, color: "#94A3B8", fontStyle: "italic" }}>
                                                {formData.details.purpose ? "No outcomes configured for this agenda." : "Please select a Meeting Agenda first to see results."}
                                            </Text>
                                        )}
                                    </View>
                                )}

                                <View style={[styles.row, { marginTop: 12 }]}>
                                    <View style={{ flex: 1, marginRight: 8 }}>
                                        <Text style={styles.label}>Actual Date</Text>
                                        <TouchableOpacity style={styles.input} onPress={() => {
                                            setPickerDate(new Date(formData.details.completionDate));
                                            setActivePickerField("completion");
                                            setShowDatePicker(true);
                                        }}>
                                            <Text style={styles.inputText}>{new Date(formData.details.completionDate).toLocaleDateString('en-GB')}</Text>
                                        </TouchableOpacity>
                                    </View>
                                    <View style={{ flex: 1, marginLeft: 8 }}>
                                        <Text style={styles.label}>Actual Time</Text>
                                        <TouchableOpacity style={styles.input} onPress={() => {
                                            const [h, m] = formData.details.completionTime.split(':');
                                            const d = new Date(); d.setHours(parseInt(h), parseInt(m));
                                            setPickerDate(d);
                                            setActivePickerField("completion");
                                            setShowTimePicker(true);
                                        }}>
                                            <Text style={styles.inputText}>{formData.details.completionTime}</Text>
                                        </TouchableOpacity>
                                    </View>
                                </View>

                                <Text style={[styles.label, { marginTop: 12 }]}>Meeting Feedback / Notes</Text>
                                <TextInput
                                    style={[styles.input, { height: 80, textAlignVertical: "top", backgroundColor: ft.inputBg }]}
                                    multiline
                                    value={formData.clientFeedback}
                                    onChangeText={t => setFormData(p => ({ ...p, clientFeedback: t }))}
                                    placeholder="Write a professional summary..."
                                    placeholderTextColor={ft.mutedText}
                                />
                            </View>
                        )}
                    </Section>
                )}

                {formData.type === "Site Visit" && (
                    <Section title="Properties to Visit">
                        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                            <Text style={[styles.label, { marginBottom: 0 }]}>Project Selections</Text>
                            {selectedProjects.length >= 2 && (
                                <TouchableOpacity
                                    onPress={handleOptimizeSiteVisitRoute}
                                    disabled={optimizingRoute}
                                    style={{
                                        flexDirection: "row",
                                        alignItems: "center",
                                        gap: 4,
                                        backgroundColor: "#2563EB",
                                        paddingHorizontal: 10,
                                        paddingVertical: 5,
                                        borderRadius: 8,
                                        opacity: optimizingRoute ? 0.6 : 1,
                                    }}
                                >
                                    <Ionicons name="navigate-outline" size={13} color="#FFFFFF" />
                                    <Text style={{ color: "#FFFFFF", fontSize: 11, fontWeight: "700" }}>
                                        {optimizingRoute ? "Optimizing..." : "Optimize Route"}
                                    </Text>
                                </TouchableOpacity>
                            )}
                        </View>
                        <View style={styles.projectGrid}>
                            {selectedProjects.map((sp, idx) => (
                                <View key={idx} style={styles.selectedProjectBadge}>
                                    <View>
                                        <Text style={styles.badgeLabel}>Stop {idx + 1}: {sp.project}</Text>
                                        <Text style={styles.badgeSubLabel}>{sp.block || "General"} - {sp.unitNo || sp.property || "No Unit"}</Text>
                                    </View>
                                    <TouchableOpacity onPress={() => setSelectedProjects(p => p.filter((_, i) => i !== idx))}>
                                        <Ionicons name="close-circle" size={18} color="#ef4444" />
                                    </TouchableOpacity>
                                </View>
                            ))}
                            <TouchableOpacity style={styles.addProjectBtn} onPress={() => setIsProjectModalVisible(true)}>
                                <Ionicons name="add" size={20} color="#2563EB" />
                                <Text style={styles.addProjectText}>Add Property</Text>
                            </TouchableOpacity>
                        </View>

                        <Text style={[styles.label, { marginTop: 16 }]}>Confirmation</Text>
                        <View style={styles.toggleRow}>
                            {["Confirmed", "Tentative"].map((c) => (
                                <TouchableOpacity
                                    key={c}
                                    style={[styles.toggleBtn, (formData.details.visitConfirmation || "Confirmed") === c && styles.activeToggle]}
                                    onPress={() => setFormData((p) => ({ ...p, details: { ...p.details, visitConfirmation: c } }))}
                                >
                                    <Text style={[styles.toggleText, (formData.details.visitConfirmation || "Confirmed") === c && styles.activeToggleText]}>
                                        {c}
                                    </Text>
                                </TouchableOpacity>
                            ))}
                        </View>

                        {selectedProjects.filter((p) => p.unitNo || p.property).length === 1 && (
                            <View style={[styles.row, { marginTop: 16, justifyContent: "space-between", alignItems: "center", backgroundColor: "#ECFDF5", padding: 10, borderRadius: 10, borderWidth: 1, borderColor: "#A7F3D0" }]}>
                                <View style={{ flex: 1, paddingRight: 8 }}>
                                    <Text style={{ fontSize: 12, fontWeight: "700", color: "#047857" }}>Send Unit Location in WhatsApp?</Text>
                                    <Text style={{ fontSize: 11, color: "#059669" }}>
                                        {formData.details.sendUnitLocation !== false ? "Includes exact unit address" : "Uses Default Office Address"}
                                    </Text>
                                </View>
                                <Switch
                                    value={formData.details.sendUnitLocation !== false}
                                    onValueChange={(val) => setFormData((p) => ({ ...p, details: { ...p.details, sendUnitLocation: val } }))}
                                    trackColor={{ false: "#CBD5E1", true: "#A7F3D0" }}
                                    thumbColor={formData.details.sendUnitLocation !== false ? "#10B981" : "#F4F4F5"}
                                />
                            </View>
                        )}
                        {selectedProjects.filter((p) => p.unitNo || p.property).length > 1 && (
                            <View style={{ marginTop: 12, padding: 10, borderRadius: 10, backgroundColor: "#EFF6FF", borderWidth: 1, borderColor: "#BFDBFE" }}>
                                <Text style={{ fontSize: 12, fontWeight: "700", color: "#1D4ED8" }}>
                                    Multi-Stop Itinerary: Client journey includes Default Office & sequential stop links.
                                </Text>
                            </View>
                        )}

                        {/* Complete Site Visit Toggle */}
                        <View style={[styles.row, { marginTop: 24, justifyContent: "space-between", alignItems: "center" }]}>
                            <View>
                                <Text style={[styles.label, { marginBottom: 2 }]}>Complete Site Visit</Text>
                                <Text style={{ fontSize: 12, color: "#64748B" }}>Log status, results and feedback</Text>
                            </View>
                            <Switch
                                value={formData.status === "Completed"}
                                onValueChange={(val) => setFormData(p => ({ ...p, status: val ? "Completed" : "Pending" }))}
                                trackColor={{ false: "#CBD5E1", true: "#DCFCE7" }}
                                thumbColor={formData.status === "Completed" ? "#22C55E" : "#F4F4F5"}
                            />
                        </View>

                        {/* Conditional Site Visit Completion Fields - Standardized with Web CRM */}
                        {formData.status === "Completed" && (
                            <View style={{ marginTop: 16, backgroundColor: "#F0FDF4", padding: 12, borderRadius: 12, borderWidth: 1, borderColor: "#DCFCE7" }}>
                                <View style={styles.row}>
                                    <View style={{ flex: 1, marginRight: 8 }}>
                                        <Text style={styles.label}>General Status</Text>
                                        <View style={styles.chipGrid}>
                                            {["Conducted", "Rescheduled", "Cancelled", "Did Not Visit"].map(s => (
                                                <TouchableOpacity
                                                    key={s}
                                                    style={[styles.chip, formData.details.meetingOutcomeStatus === s && styles.activeChip, { borderColor: "#DCFCE7" }]}
                                                    onPress={() => setFormData(p => ({ ...p, details: { ...p.details, meetingOutcomeStatus: s } }))}
                                                >
                                                    <Text style={[styles.chipText, formData.details.meetingOutcomeStatus === s && styles.activeChipText]}>{s}</Text>
                                                </TouchableOpacity>
                                            ))}
                                        </View>
                                    </View>
                                </View>

                                {(formData.details.meetingOutcomeStatus === 'Cancelled' || formData.details.meetingOutcomeStatus === 'Did Not Visit') && (
                                    <View style={{ marginTop: 12 }}>
                                        <Text style={styles.label}>Reason</Text>
                                        <TextInput
                                            style={[styles.input, { height: 60, textAlignVertical: "top" }]}
                                            multiline
                                            value={formData.details.outcomeReason || formData.details.completionResult}
                                            onChangeText={t => setFormData(p => ({ ...p, details: { ...p.details, outcomeReason: t, completionResult: t } }))}
                                            placeholder="Why was this visit cancelled?"
                                        />
                                    </View>
                                )}

                                {formData.details.meetingOutcomeStatus === "Conducted" && (
                                    <View style={{ marginTop: 16 }}>
                                        <Text style={[styles.label, { textTransform: 'uppercase', fontSize: 11, color: '#047857' }]}>Property Outcomes</Text>
                                        {selectedProjects.map((row, index) => (
                                            <View key={index} style={{ marginBottom: 12, padding: 10, backgroundColor: '#FFF', borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0' }}>
                                                <Text style={{ fontWeight: '700', fontSize: 13, color: '#1E293B', marginBottom: 8 }}>
                                                    {row.project} - {row.unitNo}
                                                </Text>
                                                <View style={styles.chipGrid}>
                                                    {dynamicResults.map((r: any) => (
                                                        <TouchableOpacity
                                                            key={r.label}
                                                            style={[styles.chip, row.result === r.label && styles.activeChip, { paddingVertical: 6, paddingHorizontal: 12 }]}
                                                            onPress={() => updatePropertyResult(index, r.label)}
                                                        >
                                                            <Text style={[styles.chipText, row.result === r.label && styles.activeChipText, { fontSize: 11 }]}>{r.label}</Text>
                                                        </TouchableOpacity>
                                                    ))}
                                                </View>
                                            </View>
                                        ))}
                                    </View>
                                )}

                                <View style={[styles.row, { marginTop: 12 }]}>
                                    <View style={{ flex: 1, marginRight: 8 }}>
                                        <Text style={styles.label}>Date</Text>
                                        <TouchableOpacity style={styles.input} onPress={() => {
                                            setPickerDate(new Date(formData.details.completionDate));
                                            setActivePickerField("completion");
                                            setShowDatePicker(true);
                                        }}>
                                            <Text style={styles.inputText}>{new Date(formData.details.completionDate).toLocaleDateString('en-GB')}</Text>
                                        </TouchableOpacity>
                                    </View>
                                    <View style={{ flex: 1, marginLeft: 8 }}>
                                        <Text style={styles.label}>Time</Text>
                                        <TouchableOpacity style={styles.input} onPress={() => {
                                            const [h, m] = formData.details.completionTime.split(':');
                                            const d = new Date(); d.setHours(parseInt(h), parseInt(m));
                                            setPickerDate(d);
                                            setActivePickerField("completion");
                                            setShowTimePicker(true);
                                        }}>
                                            <Text style={styles.inputText}>{formData.details.completionTime}</Text>
                                        </TouchableOpacity>
                                    </View>
                                </View>

                                <Text style={[styles.label, { marginTop: 12 }]}>General Feedback</Text>
                                <TextInput
                                    style={[styles.input, { height: 80, textAlignVertical: "top", backgroundColor: ft.inputBg }]}
                                    multiline
                                    value={formData.clientFeedback}
                                    onChangeText={t => setFormData(p => ({ ...p, clientFeedback: t }))}
                                    placeholder="Summary of the site visit..."
                                    placeholderTextColor={ft.mutedText}
                                />
                            </View>
                        )}
                    </Section>
                )}
                {formData.type === "Email" && (
                    <Section title="Email Context">
                        <Text style={styles.label}>Direction</Text>
                        <View style={styles.toggleRow}>
                            {["Outgoing", "Incoming"].map(d => (
                                <TouchableOpacity
                                    key={d}
                                    style={[styles.toggleBtn, formData.details.direction === d && styles.activeToggle]}
                                    onPress={() => setFormData(p => ({ ...p, details: { ...p.details, direction: d } }))}
                                >
                                    <Text style={[styles.toggleText, formData.details.direction === d && styles.activeToggleText]}>{d}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>

                        <View style={[styles.row, { marginTop: 20, justifyContent: "space-between", alignItems: "center" }]}>
                            <View>
                                <Text style={[styles.label, { marginBottom: 2 }]}>Logged as Completed</Text>
                                <Text style={{ fontSize: 12, color: "#64748B" }}>Log mail status and results</Text>
                            </View>
                            <Switch
                                value={formData.status === "Completed"}
                                onValueChange={(val) => setFormData(p => ({ ...p, status: val ? "Completed" : "Pending" }))}
                                trackColor={{ false: "#CBD5E1", true: "#FED7AA" }}
                                thumbColor={formData.status === "Completed" ? "#C2410C" : "#F4F4F5"}
                            />
                        </View>

                        {formData.status === "Completed" && (
                            <View style={{ marginTop: 16, backgroundColor: "#FFF7ED", padding: 12, borderRadius: 12, borderWidth: 1, borderColor: "#FED7AA" }}>
                                <Text style={styles.label}>Mail Status</Text>
                                <View style={styles.chipGrid}>
                                    {['Sent', 'Delivered', 'Read', 'Replied', 'Bounced'].map(s => (
                                        <TouchableOpacity
                                            key={s}
                                            style={[styles.chip, formData.details.meetingOutcomeStatus === s && styles.activeChip]}
                                            onPress={() => setFormData(p => ({ ...p, details: { ...p.details, meetingOutcomeStatus: s } }))}
                                        >
                                            <Text style={[styles.chipText, formData.details.meetingOutcomeStatus === s && styles.activeChipText]}>{s}</Text>
                                        </TouchableOpacity>
                                    ))}
                                </View>

                                {formData.details.purpose && (
                                    <>
                                        <Text style={[styles.label, { marginTop: 16 }]}>Email Result</Text>
                                        <View style={styles.chipGrid}>
                                            {dynamicResults.map((r: any) => (
                                                <TouchableOpacity
                                                    key={r.label}
                                                    style={[styles.chip, formData.details.completionResult === r.label && styles.activeChip]}
                                                    onPress={() => setFormData(prev => ({ ...prev, details: { ...prev.details, completionResult: r.label } }))}
                                                >
                                                    <Text style={[styles.chipText, formData.details.completionResult === r.label && styles.activeChipText]}>{r.label}</Text>
                                                </TouchableOpacity>
                                            ))}
                                        </View>
                                    </>
                                )}
                            </View>
                        )}
                    </Section>
                )}
                {formData.type === "Task" && (
                    <Section title="Task Details & Reminders">
                        {formData.details.tasks.map((task: any, index: number) => (
                            <View key={index} style={[styles.taskItem, index > 0 && styles.taskItemDivider]}>
                                <View style={styles.row}>
                                    <Text style={styles.label}>Specific Work / Task Item {index + 1}</Text>
                                    <View style={{ flexDirection: 'row', gap: 8 }}>
                                        <TouchableOpacity onPress={addTask} style={styles.taskActionBtn}>
                                            <Ionicons name="add" size={18} color="#2563EB" />
                                        </TouchableOpacity>
                                        {formData.details.tasks.length > 1 && (
                                            <TouchableOpacity onPress={() => removeTask(index)} style={[styles.taskActionBtn, { backgroundColor: '#FEE2E2' }]}>
                                                <Ionicons name="trash-outline" size={16} color="#EF4444" />
                                            </TouchableOpacity>
                                        )}
                                    </View>
                                </View>
                                <TextInput
                                    style={styles.input}
                                    value={task.subject}
                                    onChangeText={t => updateTask(index, 'subject', t)}
                                    placeholder="Describe the specific work to be done..."
                                />

                                <View style={[styles.row, { marginTop: 12, justifyContent: 'flex-start', gap: 16 }]}>
                                    <TouchableOpacity
                                        style={styles.reminderToggle}
                                        onPress={() => updateTask(index, 'reminder', !task.reminder)}
                                    >
                                        <View style={[styles.checkbox, task.reminder && styles.checkboxActive]}>
                                            {task.reminder && <Ionicons name="checkmark" size={12} color="#FFF" />}
                                        </View>
                                        <Text style={styles.reminderText}>Enable Reminder</Text>
                                    </TouchableOpacity>

                                    {task.reminder && (
                                        <TouchableOpacity
                                            style={styles.timePickerBtn}
                                            onPress={() => {
                                                const [h, m] = task.reminderTime.split(':');
                                                const d = new Date();
                                                d.setHours(parseInt(h), parseInt(m));
                                                setPickerDate(d);
                                                setActiveTaskPicker(index);
                                                setActivePickerField("task");
                                                setShowTimePicker(true);
                                            }}
                                        >
                                            <Text style={styles.timePickerText}>at {task.reminderTime}</Text>
                                            <Ionicons name="time-outline" size={14} color="#7C3AED" />
                                        </TouchableOpacity>
                                    )}
                                </View>
                            </View>
                        ))}
                    </Section>
                )}

                <View style={{ height: 100 }} />
            </ScrollView>

            {/* Entity Search Modal */}
            <Modal visible={isSearching} animationType="slide">
                <View style={styles.modalContainer}>
                    <View style={styles.modalHeader}>
                        <View style={styles.searchBar}>
                            <Ionicons name="search" size={20} color="#64748B" />
                            <TextInput
                                style={styles.modalSearchInput}
                                placeholder="Search Leads, Deals, Contacts..."
                                value={searchText}
                                onChangeText={handleSearch}
                                autoFocus
                            />
                            {searchText.length > 0 && (
                                <TouchableOpacity onPress={() => handleSearch("")}>
                                    <Ionicons name="close-circle" size={18} color="#94A3B8" />
                                </TouchableOpacity>
                            )}
                        </View>
                        <TouchableOpacity onPress={() => setIsSearching(false)}>
                            <Text style={styles.cancelBtn}>Cancel</Text>
                        </TouchableOpacity>
                    </View>

                    <FlatList
                        data={searchResults}
                        keyExtractor={item => `${item.type}-${item.id}`}
                        renderItem={({ item }) => (
                            <TouchableOpacity
                                style={styles.resultRow}
                                onPress={() => {
                                    setSelectedEntity(item);
                                    setIsSearching(false);
                                    setFormData(p => ({ ...p, subject: `${p.type || "Activity"} with ${item.name}` }));
                                }}
                            >
                                <View style={[styles.resultIcon, { backgroundColor: item.type === "Lead" ? "#DBEAFE" : item.type === "Deal" ? "#FCE7F3" : "#ECFDF5" }]}>
                                    <Ionicons
                                        name={item.type === "Lead" ? "people" : item.type === "Deal" ? "briefcase" : "person"}
                                        size={18}
                                        color={item.type === "Lead" ? "#2563EB" : item.type === "Deal" ? "#DB2777" : "#059669"}
                                    />
                                </View>
                                <View>
                                    <Text style={styles.resultName}>{item.name}</Text>
                                    <Text style={styles.resultType}>{item.type}</Text>
                                </View>
                            </TouchableOpacity>
                        )}
                        ListEmptyComponent={() => (
                            <View style={styles.emptyResults}>
                                <Text style={styles.emptyResultsText}>
                                    {searchText.length < 2 ? "Type at least 2 characters..." : "No matches found."}
                                </Text>
                            </View>
                        )}
                    />
                </View>
            </Modal>

            {/* Project Selection Modal */}
            <Modal visible={isProjectModalVisible} animationType="fade" transparent>
                <View style={styles.centeredModal}>
                    <View style={styles.pickerCard}>
                        <Text style={styles.pickerTitle}>Select Project</Text>
                        <FlatList
                            data={projects}
                            keyExtractor={i => i._id}
                            renderItem={({ item }) => (
                                <TouchableOpacity
                                    style={styles.pickerRow}
                                    onPress={() => {
                                        setTempProject(item);
                                        setIsProjectModalVisible(false);
                                        setIsBlockModalVisible(true);
                                    }}
                                >
                                    <Text style={styles.pickerText}>{item.name}</Text>
                                    <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
                                </TouchableOpacity>
                            )}
                        />
                        <TouchableOpacity style={styles.pickerClose} onPress={() => setIsProjectModalVisible(false)}>
                            <Text style={styles.pickerCloseText}>Close</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>

            {/* Block Selection Modal */}
            <Modal visible={isBlockModalVisible} animationType="fade" transparent>
                <View style={styles.centeredModal}>
                    <View style={styles.pickerCard}>
                        <Text style={styles.pickerTitle}>Select Block in {tempProject?.name}</Text>
                        <FlatList
                            data={tempProject?.blocks || []}
                            keyExtractor={(i, index) => index.toString()}
                            renderItem={({ item }) => (
                                <TouchableOpacity
                                    style={styles.pickerRow}
                                    onPress={async () => {
                                        setTempBlock(item.name);
                                        setIsBlockModalVisible(false);
                                        await loadUnitsForBlock(tempProject?.name || "", item.name);
                                    }}
                                >
                                    <Text style={styles.pickerText}>{item.name}</Text>
                                    <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
                                </TouchableOpacity>
                            )}
                            ListEmptyComponent={() => (
                                <TouchableOpacity
                                    style={styles.pickerRow}
                                    onPress={async () => {
                                        setTempBlock("General");
                                        setIsBlockModalVisible(false);
                                        await loadUnitsForBlock(tempProject?.name || "", "General");
                                    }}
                                >
                                    <Text style={styles.pickerText}>General / No Block</Text>
                                    <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
                                </TouchableOpacity>
                            )}
                        />
                        <TouchableOpacity style={styles.pickerClose} onPress={() => setIsBlockModalVisible(false)}>
                            <Text style={styles.pickerCloseText}>Cancel</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>

            {/* Unit Selection Modal */}
            <Modal visible={isUnitModalVisible} animationType="fade" transparent>
                <View style={styles.centeredModal}>
                    <View style={styles.pickerCard}>
                        <Text style={styles.pickerTitle}>Select Unit in {tempBlock}</Text>
                        {fetchingUnits ? (
                            <View style={{ padding: 40, alignItems: 'center' }}>
                                <ActivityIndicator size="small" color="#2563EB" />
                                <Text style={{ marginTop: 10, color: '#64748B', fontWeight: '600' }}>Checking Available Deals...</Text>
                            </View>
                        ) : (
                            <FlatList
                                data={unitNumbers}
                                keyExtractor={(i, index) => `${i.unitNo}-${index}`}
                                renderItem={({ item }) => (
                                    <TouchableOpacity
                                        style={styles.pickerRow}
                                        onPress={() => {
                                            setSelectedProjects(p => [
                                                ...p,
                                                {
                                                    project: tempProject?.name,
                                                    block: tempBlock,
                                                    unitNo: item.unitNo,
                                                    property: item.unitNo,
                                                    inventoryId: item.inventoryId || null,
                                                    dealId: item.dealId || null,
                                                },
                                            ]);
                                            setIsUnitModalVisible(false);
                                        }}
                                    >
                                        <Text style={styles.pickerText}>Unit {item.unitNo}</Text>
                                        <Ionicons name="checkmark-circle" size={18} color="#10B981" />
                                    </TouchableOpacity>
                                )}
                                ListEmptyComponent={() => (
                                    <View style={{ padding: 20, alignItems: 'center' }}>
                                        <Text style={{ color: '#94A3B8', fontWeight: '700', textAlign: 'center', marginBottom: 20 }}>
                                            No active deals found for Units in this block.
                                        </Text>
                                        <TouchableOpacity
                                            style={[styles.statusBtn, { width: '100%', backgroundColor: '#F1F5F9' }]}
                                            onPress={() => {
                                                setSelectedProjects(p => [...p, { project: tempProject?.name, block: tempBlock, unitNo: "Custom" }]);
                                                setIsUnitModalVisible(false);
                                            }}
                                        >
                                            <Text style={styles.statusBtnText}>+ Add Custom Unit</Text>
                                        </TouchableOpacity>
                                    </View>
                                )}
                            />
                        )}
                        <TouchableOpacity style={styles.pickerClose} onPress={() => setIsUnitModalVisible(false)}>
                            <Text style={styles.pickerCloseText}>Cancel</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>

            {showDatePicker && (
                <DateTimePicker
                    value={pickerDate}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    onChange={(event, date) => {
                        setShowDatePicker(false);
                        if (event.type === 'set' && date) {
                            const localDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
                            if (activePickerField === "completion") {
                                setFormData(p => ({ ...p, details: { ...p.details, completionDate: localDate } }));
                            } else {
                                setFormData(p => ({ ...p, dueDate: localDate }));
                            }
                        }
                    }}
                />
            )}

            {showTimePicker && (
                <DateTimePicker
                    value={pickerDate}
                    mode="time"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    onChange={(event, date) => {
                        setShowTimePicker(false);
                        if (event.type === 'set' && date) {
                            const localTime = date.toTimeString().slice(0, 5);
                            if (activePickerField === "task" && activeTaskPicker !== null) {
                                updateTask(activeTaskPicker, 'reminderTime', localTime);
                                setActiveTaskPicker(null);
                            } else if (activePickerField === "completion") {
                                setFormData(p => ({ ...p, details: { ...p.details, completionTime: localTime } }));
                            } else {
                                setFormData(p => ({ ...p, dueTime: localTime }));
                            }
                        } else {
                            setActiveTaskPicker(null);
                        }
                    }}
                />
            )}

            {/* Purpose Selection Modal */}
            <Modal visible={isPurposeModalVisible} animationType="fade" transparent>
                <View style={styles.centeredModal}>
                    <View style={styles.pickerCard}>
                        <View style={styles.pickerHeader}>
                            <Text style={styles.pickerTitle}>Select {formData.type} Purpose</Text>
                            <TouchableOpacity onPress={() => setIsPurposeModalVisible(false)}>
                                <Ionicons name="close" size={24} color="#64748B" />
                            </TouchableOpacity>
                        </View>
                        {dynamicPurposes.length > 0 ? (
                            <FlatList
                                data={dynamicPurposes}
                                keyExtractor={i => i.name}
                                renderItem={({ item }) => (
                                    <TouchableOpacity
                                        style={[styles.pickerRow, formData.details.purpose === item.name && { backgroundColor: "#F0F9FF" }]}
                                        onPress={() => {
                                            setFormData(p => ({
                                                ...p,
                                                details: { ...p.details, purpose: item.name, completionResult: "" }
                                            }));
                                            setIsPurposeModalVisible(false);
                                        }}
                                    >
                                        <Text style={[styles.pickerText, formData.details.purpose === item.name && { color: "#2563EB", fontWeight: "700" }]}>
                                            {item.name}
                                        </Text>
                                        {formData.details.purpose === item.name && (
                                            <Ionicons name="checkmark-circle" size={18} color="#2563EB" />
                                        )}
                                    </TouchableOpacity>
                                )}
                            />
                        ) : (
                            <View style={{ padding: 30, alignItems: 'center' }}>
                                <Ionicons name="alert-circle-outline" size={40} color="#CBD5E1" />
                                <Text style={{ color: '#94A3B8', marginTop: 12, textAlign: 'center' }}>
                                    No purposes found in settings.
                                </Text>
                            </View>
                        )}
                    </View>
                </View>
            </Modal>

            {/* User Selection Modal */}
            <Modal visible={isUserModalVisible} animationType="slide" transparent>
                <View style={styles.centeredModal}>
                    <View style={[styles.pickerCard, { maxHeight: '80%' }]}>
                        <View style={styles.pickerHeader}>
                            <Text style={styles.pickerTitle}>Assign Staff Member</Text>
                            <TouchableOpacity onPress={() => setIsUserModalVisible(false)}>
                                <Ionicons name="close" size={24} color="#64748B" />
                            </TouchableOpacity>
                        </View>
                        <FlatList
                            data={users}
                            keyExtractor={i => i._id || i.id}
                            renderItem={({ item }) => (
                                <TouchableOpacity 
                                    style={[styles.pickerRow, formData.assignedTo === (item._id || item.id) && { backgroundColor: '#F5F3FF' }]}
                                    onPress={() => {
                                        setFormData(p => ({ ...p, assignedTo: item._id || item.id }));
                                        setIsUserModalVisible(false);
                                    }}
                                >
                                    <View>
                                        <Text style={[styles.pickerText, formData.assignedTo === (item._id || item.id) && { color: '#7C3AED', fontWeight: '800' }]}>
                                            {item.fullName || item.name}
                                        </Text>
                                        <Text style={{ fontSize: 10, color: '#94A3B8', fontWeight: '600' }}>{item.team || "General Staff"}</Text>
                                    </View>
                                    {formData.assignedTo === (item._id || item.id) && (
                                        <Ionicons name="checkmark-circle" size={18} color="#7C3AED" />
                                    )}
                                </TouchableOpacity>
                            )}
                        />
                    </View>
                </View>
            </Modal>
        </SafeAreaView>
    );
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <FormCard>
        <FormSectionHeader title={title} icon="layers-outline" />
        {children}
    </FormCard>
);

const createStyles = (ft: FormThemeTokens) => StyleSheet.create({
    container: { flex: 1, backgroundColor: ft.pageBg },
    center: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: ft.pageBg },
    loadingText: { marginTop: 12, color: ft.secondaryText, fontWeight: "600" },
    header: {
        flexDirection: "row", justifyContent: "space-between", alignItems: "center",
        paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16,
        backgroundColor: ft.cardBg, borderBottomWidth: 1, borderBottomColor: ft.cardBorder
    },
    iconBtn: { padding: 4 },
    headerTitle: { fontSize: 18, fontWeight: "900", color: ft.primaryText, letterSpacing: -0.5 },
    saveBtn: { color: ft.accentBlue, fontWeight: "800", fontSize: 16 },
    taskItem: {
        marginBottom: 16,
    },
    taskItemDivider: {
        borderTopWidth: 1,
        borderTopColor: ft.cardBorder,
        paddingTop: 16,
    },
    taskActionBtn: {
        width: 28,
        height: 28,
        borderRadius: 14,
        backgroundColor: ft.accentSoft,
        alignItems: 'center',
        justifyContent: 'center',
    },
    reminderToggle: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    checkbox: {
        width: 18,
        height: 18,
        borderRadius: 4,
        borderWidth: 2,
        borderColor: ft.accentBlueSolid,
        alignItems: 'center',
        justifyContent: 'center',
    },
    checkboxActive: {
        backgroundColor: ft.accentBlueSolid,
    },
    reminderText: {
        fontSize: 14,
        fontWeight: '600',
        color: ft.accentBlue,
    },
    timePickerBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: ft.accentSoft,
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: ft.accentBorder,
    },
    timePickerText: {
        fontSize: 13,
        fontWeight: '500',
        color: ft.accentBlue,
    },
    content: { flex: 1, padding: 16 },
    section: { marginBottom: 18 },
    sectionLabel: { fontSize: 11, fontWeight: "800", color: ft.secondaryText, textTransform: "uppercase", letterSpacing: 1.1, marginBottom: 8, paddingLeft: 4 },
    sectionCard: { backgroundColor: ft.cardBg, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: ft.cardBorder },
    emptyContainer: { alignItems: 'center', justifyContent: 'center', padding: 20, backgroundColor: ft.subBoxBg, borderRadius: 12, borderStyle: 'dashed', borderWidth: 1, borderColor: ft.cardBorder },
    emptyText: { fontSize: 13, color: ft.mutedText, fontStyle: "italic", textAlign: "center", marginTop: 8 },
    label: { fontSize: 12, fontWeight: "700", color: ft.secondaryText, marginBottom: 6 },
    labelSmall: { fontSize: 10, fontWeight: "800", color: ft.mutedText, textTransform: 'uppercase', marginBottom: 2 },
    input: {
        backgroundColor: ft.inputBg, borderWidth: 1, borderColor: ft.cardBorder,
        borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, color: ft.primaryText,
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        marginBottom: 12
    },
    inputText: { fontSize: 14, color: ft.primaryText, fontWeight: "600" },
    row: { flexDirection: "row", gap: 10 },
    chipGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
        paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12,
        backgroundColor: ft.subBoxBg, borderWidth: 1, borderColor: ft.cardBorder
    },
    activeChip: { backgroundColor: ft.accentBlueSolid, borderColor: ft.accentBlueSolid },
    chipText: { fontSize: 13, fontWeight: "700", color: ft.secondaryText },
    activeChipText: { color: "#FFFFFF" },
    entitySelector: {
        flexDirection: "row", alignItems: "center", justifyContent: "space-between",
        backgroundColor: ft.subBoxBg, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: ft.cardBorder
    },
    entityInfo: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1 },
    entityIcon: { width: 36, height: 36, borderRadius: 10, justifyContent: "center", alignItems: "center" },
    entityText: { fontSize: 15, fontWeight: "700", color: ft.primaryText },
    toggleRow: { flexDirection: "row", backgroundColor: ft.subBoxBg, borderRadius: 12, padding: 4, gap: 4 },
    toggleBtn: { flex: 1, paddingVertical: 8, alignItems: "center", borderRadius: 10 },
    activeToggle: { backgroundColor: ft.cardBg, shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 2 },
    toggleText: { fontSize: 12, fontWeight: "700", color: ft.secondaryText },
    activeToggleText: { color: ft.primaryText },
    statusBtn: { flex: 1, paddingVertical: 10, alignItems: "center", borderRadius: 12, borderWidth: 1, borderColor: ft.cardBorder },
    statusBtnText: { fontSize: 12, fontWeight: "700", color: ft.secondaryText },
    smallChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, backgroundColor: ft.subBoxBg, borderWidth: 1, borderColor: ft.cardBorder },
    smallChipText: { fontSize: 11, fontWeight: "600", color: ft.secondaryText },
    modalContainer: { flex: 1, backgroundColor: ft.pageBg },
    modalHeader: {
        flexDirection: "row", alignItems: "center", gap: 12,
        paddingHorizontal: 16, paddingTop: 60, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: ft.cardBorder
    },
    searchBar: {
        flex: 1, flexDirection: "row", alignItems: "center",
        backgroundColor: ft.inputBg, borderRadius: 12, paddingHorizontal: 12, gap: 8
    },
    modalSearchInput: { flex: 1, height: 44, fontSize: 15, color: ft.primaryText },
    cancelBtn: { color: ft.secondaryText, fontWeight: "700" },
    resultRow: {
        flexDirection: "row", alignItems: "center", gap: 14,
        padding: 16, borderBottomWidth: 1, borderBottomColor: ft.cardBorder
    },
    resultIcon: { width: 44, height: 44, borderRadius: 14, justifyContent: "center", alignItems: "center" },
    resultName: { fontSize: 16, fontWeight: "700", color: ft.primaryText },
    resultType: { fontSize: 12, color: ft.secondaryText, fontWeight: "600" },
    emptyResults: { padding: 40, alignItems: "center" },
    emptyResultsText: { color: ft.mutedText, fontWeight: "600" },
    projectGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 10 },
    selectedProjectBadge: {
        flexDirection: "row", alignItems: "center", gap: 6,
        backgroundColor: "#FEE2E2", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, borderWidth: 1, borderColor: "#FECACA"
    },
    badgeLabel: { fontSize: 12, fontWeight: "700", color: "#B91C1C" },
    addProjectBtn: {
        flexDirection: "row", alignItems: "center", gap: 6,
        paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, borderStyle: "dashed", borderWidth: 1, borderColor: ft.accentBlueSolid
    },
    addProjectText: { fontSize: 12, fontWeight: "700", color: ft.accentBlue },
    centeredModal: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "center", alignItems: "center", padding: 20 },
    pickerCard: { backgroundColor: ft.cardBg, borderRadius: 24, width: "100%", maxHeight: "60%", padding: 24, borderWidth: 1, borderColor: ft.cardBorder },
    pickerTitle: { fontSize: 18, fontWeight: "900", color: ft.primaryText, marginBottom: 16 },
    pickerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: ft.cardBorder },
    pickerText: { fontSize: 15, fontWeight: "600", color: ft.primaryText },
    pickerClose: { marginTop: 16, alignItems: "center", padding: 12 },
    pickerCloseText: { color: ft.accentBlue, fontWeight: "700" },
    pickerHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
    badgeSubLabel: { fontSize: 10, color: "#EF4444", fontWeight: "600" }
});
