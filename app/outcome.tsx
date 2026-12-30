import React, { useState, useEffect, useRef } from "react";
import {
    View, Text, StyleSheet, TouchableOpacity, TextInput,
    ActivityIndicator, Alert, ScrollView, Vibration,
    Platform
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import DateTimePicker from "@react-native-community/datetimepicker";
import { Audio } from 'expo-av';
import api from "@/services/api";
import {
    cancelSiteVisit,
    completeActivityWithForm,
    completeSiteVisit,
    extractCommittedActivity,
    getActivityById,
    isActivityCommittedPartialError,
    rescheduleSiteVisit,
} from "@/services/activities.service";
import { getSystemSettingsByKey } from "@/services/system-settings.service";
import { safeApiCallSingle } from "@/services/api.helpers";
import { syncDealStage } from "@/services/stageEngine.service";
import { getAuthorizedFolder, requestFolderPermission, findLatestRecording } from "@/services/storage.service";
import jarvisService from "@/services/jarvis.service";
import { createIdempotencyKey, enqueueOfflineMutation, isNetworkOfflineError } from "@/services/offlineQueue.service";
import { reportError } from "@/services/observability.service";
import { inferAudioUploadMeta } from "@/utils/callAudio";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import { FormCard, FormSectionHeader, FormStickyFooter, useFormTheme } from "@/components/form/FormPrimitives";

// Standard Outcome Data (Fallback)
const DEFAULT_OUTCOMES: any = {
    "Call": {
        "Answered / Connected": [{ label: "Interested" }, { label: "Not Interested" }, { label: "Follow-up Required" }, { label: "Call Back Requested" }],
        "No Answer": [{ label: "Left Voicemail" }, { label: "No response" }],
        "Busy": [{ label: "Call Back Later" }],
        "Wrong Number": [{ label: "Invalid Lead" }]
    },
    "Meeting": {
        "Conducted": [{ label: "Interested" }, { label: "Next Step Decided" }, { label: "Price Discussion" }, { label: "Closing Soon" }, { label: "Lost Interest" }],
        "Rescheduled": [{ label: "Client Requested" }, { label: "Mutual" }],
        "Cancelled": [{ label: "Client Cancelled" }, { label: "No Show" }]
    },
    "Site Visit": {
        "Conducted": [{ label: "Liked Property" }, { label: "Location Issue" }, { label: "Price Issue" }, { label: "Wants More Options" }],
        "Rescheduled": [{ label: "Weather" }, { label: "Client Busy" }]
    }
};

export default function OutcomeScreen() {
    const insets = useSafeAreaInsets();
    const ft = useFormTheme();
    const params = useLocalSearchParams();
    const id = params.id as string;
    const pEntityId = params.entityId as string;
    const pEntityType = params.entityType as string;
    const pEntityName = params.entityName as string;
    const pActType = params.actType as string;
    const pMobile = params.mobile as string;
    const pJarvisAutoAnalyze = params.jarvisAutoAnalyze === 'true';
    const jarvisAutoTriggeredRef = useRef(false);
    const activeIdempotencyKeyRef = useRef<string | null>(null);
    const router = useRouter();
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [activity, setActivity] = useState<any>(null);
    const [masterSettings, setMasterSettings] = useState<any>(null);

    const [outcomeStatus, setOutcomeStatus] = useState("");
    const [callDirection, setCallDirection] = useState("Outgoing Call");
    const [result, setResult] = useState("");
    const [feedback, setFeedback] = useState("");
    const [visitedProperties, setVisitedProperties] = useState<any[]>([]);
    const [visitRating, setVisitRating] = useState<number>(5);

    // Date/Time Selection State
    const [completionDate, setCompletionDate] = useState(new Date());
    const [completionTime, setCompletionTime] = useState(new Date());
    const [showDatePicker, setShowDatePicker] = useState(false);
    const [showTimePicker, setShowTimePicker] = useState(false);

    // Audio Recording State
    const [recording, setRecording] = useState<Audio.Recording | null>(null);
    const [recordingUri, setRecordingUri] = useState<string | null>(null);
    const [isRecording, setIsRecording] = useState(false);
    const [sound, setSound] = useState<Audio.Sound | null>(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [recordingDuration, setRecordingDuration] = useState(0);
    const recordingInterval = useRef<any>(null);
    const uploadedAudioUrlRef = useRef<{ uri: string; url: string } | null>(null);

    // Auto-Sync State
    const [folderUri, setFolderUri] = useState<string | null>(null);
    const [isScanning, setIsScanning] = useState(false);
    const [autoFetched, setAutoFetched] = useState(false);

    // JARVIS Call Intelligence State
    const [isAnalyzingJarvis, setIsAnalyzingJarvis] = useState(false);
    const [jarvisAnalysisResult, setJarvisAnalysisResult] = useState<any>(null);

    useEffect(() => {
        activeIdempotencyKeyRef.current = null;
        if (id) {
            loadInitialData();
        }
    }, [id]);

    useEffect(() => {
        if (
            !loading &&
            activity &&
            pJarvisAutoAnalyze &&
            !jarvisAutoTriggeredRef.current &&
            activity.type === 'Call'
        ) {
            jarvisAutoTriggeredRef.current = true;
            handleJarvisCallAnalysis();
        }
    }, [loading, activity, pJarvisAutoAnalyze]);

    const loadInitialData = async () => {
        try {
            setLoading(true);
            const setRes = await safeApiCallSingle(() =>
                getSystemSettingsByKey("activityMasterFields").catch(() => getSystemSettingsByKey("activity_master_fields"))
            );
            if ((setRes as any)?.data) setMasterSettings((setRes as any).data.value);

            let targetType = pActType || "Call";
            let targetEntityId = pEntityId;

            if (id === 'new') {
                const now = new Date();
                const pDirection = params.direction as string;
                const newAct = {
                    type: pActType || "Call",
                    subject: `${pActType || "Call"} with ${pEntityName || "Client"}`,
                    entityId: pEntityId,
                    entityType: pEntityType || "Lead",
                    relatedTo: pEntityId ? [{
                        id: pEntityId,
                        name: pEntityName || "Client",
                        model: pEntityType || "Lead",
                        mobile: Array.isArray(pMobile) ? pMobile[0] : pMobile
                    }] : [],
                    dueDate: now.toISOString().split('T')[0],
                    dueTime: now.toTimeString().slice(0, 5),
                    status: "Pending"
                };
                setActivity(newAct);
                if (pDirection) setCallDirection(pDirection);
                if (newAct.type === "Call") {
                    setOutcomeStatus("Answered / Connected");
                    if (Platform.OS === 'android') checkAndScanRecording();
                } else if (["Meeting", "Site Visit"].includes(newAct.type)) {
                    setOutcomeStatus("Conducted");
                }
            } else {
                const actRes = await safeApiCallSingle(() => getActivityById(id as string));
                if ((actRes as any)?.data) {
                    const act = (actRes as any).data;
                    const pDirection = params.direction as string;
                    setActivity(act);
                    targetType = act.type;
                    targetEntityId = act.entityId;
                    if (pDirection) setCallDirection(pDirection);
                    if (act.type === "Call") {
                        setOutcomeStatus("Answered / Connected");
                        if (Platform.OS === 'android') checkAndScanRecording();
                    } else if (["Meeting", "Site Visit"].includes(act.type)) {
                        setOutcomeStatus("Conducted");
                    }
                    if (Array.isArray(act.details?.visitedProperties)) {
                        setVisitedProperties(
                            act.details.visitedProperties.map((p: any) => ({
                                ...p,
                                interestLevel: p.interestLevel || "Warm",
                                nextAction: p.nextAction || "None",
                            }))
                        );
                    }
                    if (act.details?.clientRating) {
                        setVisitRating(Number(act.details.clientRating) || 5);
                    }
                }
            }

            // 🌟 Senior Logic: If this is a Call, try to auto-detect latest log from server

            if (targetType === "Call" && targetEntityId) {
                try {
                    const latestCallRes = await api.get("/activities", { 
                        params: { 
                            entityId: targetEntityId, 
                            type: "Call", 
                            limit: "1", 
                            includeCommunications: "true" 
                        } 
                    });
                    const logs = latestCallRes.data?.data || latestCallRes.data || [];
                    const latestLog = Array.isArray(logs) ? logs.find((l: any) => l.details?.sid || l.details?.callSid) : null;

                    if (latestLog && latestLog.details?.duration) {
                        setResult(latestLog.details.outcome || "");
                        setFeedback(`Auto-matched with call at ${new Date(latestLog.createdAt).toLocaleTimeString()}`);
                        if (latestLog.details.duration) {
                            setFeedback(prev => `${prev}\nDuration: ${latestLog.details.duration}s`);
                        }
                        // Set completion time to the log's time
                        const logDate = new Date(latestLog.createdAt);
                        setCompletionDate(logDate);
                        setCompletionTime(logDate);
                        setAutoFetched(true);
                        Vibration.vibrate(100);
                    }
                } catch (err) {
                    console.error("[Outcome] Call log detection failed:", err);
                }
            }
        } catch (e) {
            console.error("Load outcome data error:", e);
        } finally {
            setLoading(false);
        }

    };

    const getDynamicOutcomes = () => {
        if (!activity) return [];
        const typeSettings = (masterSettings as any)?.activities?.find((a: any) => a.name === (activity as any).type);
        const purposeName = (activity as any).details?.purpose || (activity as any).subject;
        const purposeObj = typeSettings?.purposes?.find((p: any) => p.name === purposeName);
        if (purposeObj?.outcomes) return purposeObj.outcomes;
        return DEFAULT_OUTCOMES[(activity as any).type]?.[outcomeStatus] || [];
    };

    const checkAndScanRecording = async () => {
        const uri = await getAuthorizedFolder();
        setFolderUri(uri);
        if (uri) {
            setIsScanning(true);
            const searchStr = Array.isArray(pMobile) ? pMobile[0] : pMobile;
            const latest = await findLatestRecording(15, searchStr); // Look back 15 mins for safety
            if (latest) {
                setRecordingUri(latest.uri);
                setAutoFetched(true);
                if ((latest as any).exact) {
                    Vibration.vibrate([0, 100, 50, 100, 50, 100]); // Special vibration for exact match
                } else {
                    Vibration.vibrate([0, 100, 50, 100]);
                }
            }
            setIsScanning(false);
        }
    };

    const handleEnableAutoSync = async () => {
        const uri = await requestFolderPermission();
        if (uri) {
            setFolderUri(uri);
            checkAndScanRecording();
        }
    };

    // --- Audio Recording Logic ---
    const startRecording = async () => {
        try {
            const permission = await Audio.requestPermissionsAsync();
            if (permission.status !== 'granted') {
                return Alert.alert('Permission Required', 'Microphone access is needed for voice memos.');
            }

            await Audio.setAudioModeAsync({
                allowsRecordingIOS: true,
                playsInSilentModeIOS: true,
            });

            const { recording } = await Audio.Recording.createAsync(
                Audio.RecordingOptionsPresets.HIGH_QUALITY
            );

            setRecording(recording);
            setIsRecording(true);
            setRecordingDuration(0);
            recordingInterval.current = setInterval(() => {
                setRecordingDuration(prev => prev + 1);
            }, 1000);

            Vibration.vibrate(100);
        } catch (err) {
            console.error('Failed to start recording', err);
            Alert.alert('Error', 'Could not start recording');
        }
    };

    const stopRecording = async () => {
        if (!recording) return;
        setIsRecording(false);
        clearInterval(recordingInterval.current);
        try {
            await recording.stopAndUnloadAsync();
            const uri = recording.getURI();
            setRecordingUri(uri || null);
            setRecording(null);
            Vibration.vibrate(50);
        } catch (err) {
            console.error('Failed to stop recording', err);
        }
    };

    const playRecording = async () => {
        if (!recordingUri) return;
        try {
            if (sound) {
                await sound.unloadAsync();
            }
            const { sound: newSound } = await Audio.Sound.createAsync(
                { uri: recordingUri },
                { shouldPlay: true }
            );
            setSound(newSound);
            setIsPlaying(true);
            newSound.setOnPlaybackStatusUpdate((status: any) => {
                if (status.didJustFinish) setIsPlaying(false);
            });
        } catch (err) {
            console.error('Failed to play sound', err);
        }
    };

    const deleteRecording = () => {
        setRecordingUri(null);
        setRecordingDuration(0);
        uploadedAudioUrlRef.current = null;
        if (sound) {
            sound.unloadAsync();
            setSound(null);
        }
    };

    const uploadAudio = async (uri: string) => {
        if (uploadedAudioUrlRef.current && uploadedAudioUrlRef.current.uri === uri && uploadedAudioUrlRef.current.url) {
            return uploadedAudioUrlRef.current.url;
        }
        const formData = new FormData() as any;
        const { filename, mimeType } = inferAudioUploadMeta(uri);
        const rawEntityName = Array.isArray(pEntityName) ? pEntityName[0] : pEntityName;
        const resolvedEntityName = rawEntityName || activity?.relatedTo?.[0]?.name || 'General';
        const resolvedEntityType = activity?.entityType || 'Lead';

        formData.append('entityType', resolvedEntityType);
        formData.append('entityName', resolvedEntityName);
        formData.append('docCategory', 'Call Recordings');
        formData.append('docType', 'Call Recording');

        if (Platform.OS === 'web' && typeof fetch === 'function') {
            const resp = await fetch(uri);
            const blob = await resp.blob();
            const mime = (blob.type && blob.type.startsWith('audio/')) ? blob.type : mimeType;
            const fileObj = typeof File !== 'undefined' ? new File([blob], filename, { type: mime }) : blob;
            formData.append('file', fileObj);
            const response = await api.post('/upload', formData, { timeout: 60000 });
            const url = response.data?.url || response.data?.downloadUrl;
            if (url) uploadedAudioUrlRef.current = { uri, url };
            return url;
        }

        formData.append('file', {
            uri: Platform.OS === 'ios' ? uri.replace('file://', '') : uri,
            name: filename,
            type: mimeType,
        });

        const response = await api.post('/upload', formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
            timeout: 60000,
        });

        const url = response.data?.url || response.data?.downloadUrl;
        if (url) uploadedAudioUrlRef.current = { uri, url };
        return url;
    };

    const handleJarvisCallAnalysis = async () => {
        setIsAnalyzingJarvis(true);
        jarvisService.speak("Sir, call details analyze kar raha hoon...");
        
        try {
            let uploadedUrl = null;
            if (recordingUri) {
                try {
                    uploadedUrl = await uploadAudio(recordingUri);
                } catch (err) {
                    console.warn('[Outcome] Audio upload fallback:', err);
                }
            }

            const mobileNumber = Array.isArray(pMobile) ? pMobile[0] : (pMobile || '');
            const { mimeType } = recordingUri ? inferAudioUploadMeta(recordingUri) : { mimeType: 'audio/mp4' };
            const userNotes = feedback.trim();
            const transcriptText = userNotes || (!uploadedUrl
                ? `Phone call with ${pEntityName || 'Client'}. Discussion on property requirement, budget, and follow-up.`
                : '');

            const res = await jarvisService.processCallIntelligence({
                clientPhone: mobileNumber,
                clientName: pEntityName || '',
                callType: (callDirection.includes('Incom') ? 'INCOMING' : 'OUTGOING') as any,
                recordingUrl: uploadedUrl || undefined,
                recordingSource: autoFetched ? 'native_oem' : 'in_app',
                audioMimeType: mimeType,
                transcript: transcriptText,
                duration: recordingDuration || 60
            });

            if (res.success && res.extractedEntities) {
                setJarvisAnalysisResult(res.extractedEntities);
                setOutcomeStatus("Answered / Connected");
                setResult("Interested");

                if (res.extractedEntities.callSummary) {
                    setFeedback(res.extractedEntities.callSummary);
                }

                if (res.extractedEntities.followUp?.date) {
                    const parsedDate = new Date(res.extractedEntities.followUp.date);
                    if (!isNaN(parsedDate.getTime())) {
                        setCompletionDate(parsedDate);
                    }
                }

                Vibration.vibrate(200);
                if (res.speechResponse) {
                    jarvisService.speak(res.speechResponse);
                }
                Alert.alert("JARVIS Intelligence Extracted", res.speechResponse || "Call analyzed and details populated successfully!");
            } else {
                Alert.alert("Notice", res.speechResponse || "Could not extract specific details. Please check connection.");
            }
        } catch (err: any) {
            Alert.alert("Error", err.message || "Failed to analyze with JARVIS");
        } finally {
            setIsAnalyzingJarvis(false);
        }
    };

    const handleSave = async () => {
        if (!outcomeStatus) return Alert.alert("Required", "Please select a status");

        setSaving(true);
        Vibration.vibrate(50);
        try {
            let audioUrl = null;
            let audioUploadFailed = false;
            if (recordingUri) {
                try {
                    audioUrl = await uploadAudio(recordingUri);
                    if (!audioUrl) audioUploadFailed = true;
                } catch (err) {
                    console.error('Audio upload failed:', err);
                    audioUploadFailed = true;
                }
            }

            const payload = {
                ...activity,
                status: "Completed",
                completedAt: new Date(`${completionDate.toISOString().split('T')[0]}T${completionTime.toTimeString().slice(0, 5)}`),
                details: {
                    ...activity.details,
                    meetingOutcomeStatus: outcomeStatus,
                    callDirection: activity.type === "Call" ? callDirection : undefined,
                    completionResult: result,
                    clientFeedback: feedback,
                    completionDate: completionDate.toISOString().split('T')[0],
                    completionTime: completionTime.toTimeString().slice(0, 5),
                    audioUrl: audioUrl,
                    ...(audioUrl ? { recordingUrl: audioUrl } : {}),
                    ...(activity.type === "Site Visit"
                        ? {
                            visitedProperties,
                            clientRating: visitRating,
                        }
                        : {}),
                }
            };

            let savedActivity;
            let partialCommit = false;
            if (!activeIdempotencyKeyRef.current) {
                activeIdempotencyKeyRef.current = createIdempotencyKey('outcome');
            }
            const idempotencyKey = activeIdempotencyKeyRef.current;
            try {
                if (id === 'new') {
                    const res = await api.post("/activities", payload, {
                        headers: { 'X-Idempotency-Key': idempotencyKey },
                    });
                    savedActivity = res.data?.data || res.data;
                } else if (activity.type === "Site Visit" && outcomeStatus === "Cancelled") {
                    const cancelRes = await cancelSiteVisit(String(id), {
                        reason: feedback.trim() || result.trim() || "Cancelled from Mobile CRM",
                    });
                    savedActivity = cancelRes?.data || activity;
                } else if (activity.type === "Site Visit" && outcomeStatus === "Rescheduled") {
                    const reschedRes = await rescheduleSiteVisit(String(id), {
                        newDate: completionDate.toISOString().split('T')[0],
                        newTime: completionTime.toTimeString().slice(0, 5),
                        reason: feedback.trim() || result.trim() || "Rescheduled from Mobile CRM",
                    });
                    savedActivity = reschedRes?.data || activity;
                } else {
                    let handledSiteVisit = false;
                    if (activity.type === "Site Visit") {
                        const firstPropResult = visitedProperties.find((p) => p?.result)?.result;
                        const resolvedOutcome = result || firstPropResult || outcomeStatus || "Conducted";
                        const linkedDealId = activity.relatedTo?.find((r: any) => String(r.model || "").toLowerCase() === "deal")?.id;
                        try {
                            const svCompleteRes = await completeSiteVisit(String(id), {
                                outcome: resolvedOutcome,
                                visitedProperties: visitedProperties.length > 0 ? visitedProperties : undefined,
                                dealId: linkedDealId || undefined,
                                completionNotes: feedback || undefined,
                                clientRating: visitRating,
                            });
                            savedActivity = svCompleteRes?.data || activity;
                            handledSiteVisit = true;
                        } catch (svErr: any) {
                            if (!svErr?.response?.status) throw svErr;
                            // Non-pending or non-Lead visit falls back cleanly to unified activity completion
                        }
                    }

                    if (!handledSiteVisit) {
                        try {
                            const completeRes = await completeActivityWithForm(String(id), {
                                outcome: outcomeStatus || result || "Completed",
                                outcomeReason: result || undefined,
                                completionNotes: feedback || undefined,
                                stageFormData: payload.details,
                            });
                            savedActivity = completeRes?.data || activity;
                        } catch (completeErr: any) {
                            const errData = completeErr?.response?.data;
                            if (completeErr?.response?.status === 422 && errData?.requiresForm) {
                                const missing = Array.isArray(errData.missingFields) ? errData.missingFields.join(', ') : 'required stage fields';
                                Alert.alert("Additional Info Required", `Please fill ${missing} to complete stage transition.`);
                                setSaving(false);
                                return;
                            }
                            const res = await api.put(`/activities/${id}`, payload, {
                                headers: { 'X-Idempotency-Key': idempotencyKey },
                            });
                            savedActivity = res.data?.data || activity;
                        }
                    }
                }
                activeIdempotencyKeyRef.current = null;
            } catch (saveErr: any) {
                if (id === 'new' && isActivityCommittedPartialError(saveErr)) {
                    let reconciledActivity = extractCommittedActivity(saveErr);
                    try {
                        const verifyRes = await api.post("/activities", payload, {
                            headers: { 'X-Idempotency-Key': idempotencyKey },
                        });
                        reconciledActivity = verifyRes?.data?.data || verifyRes?.data || reconciledActivity;
                    } catch {
                        // Server already returned activityCommitted: true with the committed Activity payload
                    }
                    savedActivity = reconciledActivity;
                    partialCommit = true;
                    activeIdempotencyKeyRef.current = null;
                } else {
                    const isOfflineError =
                        isNetworkOfflineError(saveErr) ||
                        (!saveErr?.response?.status && Boolean(saveErr?.request));
                    if (isOfflineError) {
                        await enqueueOfflineMutation({
                            method: id === 'new' ? 'POST' : 'PUT',
                            url: id === 'new' ? '/activities' : `/activities/${id}`,
                            payload,
                            idempotencyKey,
                            entityLabel: payload.subject || 'Activity Outcome',
                        });
                        activeIdempotencyKeyRef.current = null;
                        Alert.alert(
                            "Saved Offline",
                            "No network connection. Your outcome has been safely queued and will sync automatically when online.",
                            [{ text: "OK", onPress: () => router.back() }]
                        );
                        return;
                    }
                    reportError('ui', saveErr, { screen: 'outcome', action: 'save' });
                    throw saveErr;
                }
            }

            // ── Stage Engine: backend rules-driven stage update ─────────────────
            // When activity is saved with status:'Completed', the backend's
            // activity controller fires autoTriggerStageChange() which calls
            // StageTransitionEngine.evaluateAndTransition() with the outcome details.
            // The engine reads admin-configured rules from SystemSetting and
            // automatically updates the lead stage. No extra API call needed here.
            //
            // We only need to sync the Deal stage if there's a linked deal.
            const entityId = savedActivity?.entityId || savedActivity?.relatedTo?.[0]?.id;
            const entityType = (savedActivity?.entityType || savedActivity?.relatedTo?.[0]?.model || savedActivity?.relatedTo?.[0]?.entityType || "Lead").toLowerCase();
            const dealId = savedActivity?.relatedTo?.find((r: any) => r.model?.toLowerCase() === "deal" || r.entityType?.toLowerCase() === "deal")?.id;

            if (entityId && entityType === "lead" && dealId) {
                // Sync deal stage after a short delay to let backend process the stage change first
                setTimeout(() => {
                    syncDealStage(dealId, [outcomeStatus], {
                        reason: `Lead activity completed: ${activity.type} — ${result || outcomeStatus}`
                    }).catch(e => console.warn("[StageEngine] deal sync failed", e));
                }, 1500);
            }
            // ────────────────────────────────────────────────────────────────────

            Alert.alert(
                partialCommit ? "Outcome Saved" : (audioUploadFailed ? "Saved (Voice Memo Skipped)" : "Success"),
                partialCommit
                    ? "Your outcome was saved, though background notifications were deferred by the server."
                    : (audioUploadFailed
                        ? "Outcome saved, but the audio voice memo upload could not complete."
                        : "Outcome logged successfully"),
                [{ text: "Done", onPress: () => router.back() }]
            );
        } catch (e) {
            Alert.alert("Error", "Failed to save outcome");
        } finally {
            setSaving(false);
        }
    };

    if (loading) return <View style={[styles.center, { backgroundColor: ft.pageBg }]}><ActivityIndicator size="large" color={ft.accentBlue} /></View>;
    if (!activity) return <View style={[styles.center, { backgroundColor: ft.pageBg }]}><Text style={{ color: ft.primaryText }}>Activity not found</Text></View>;

    const outcomes = getDynamicOutcomes();
    const statusOptions = activity.type === "Call"
        ? ["Answered / Connected", "No Answer", "Busy", "Wrong Number", "Left Voicemail"]
        : activity.type === "Meeting"
            ? ["Conducted", "Rescheduled", "Cancelled", "No Show"]
            : activity.type === "Site Visit"
                ? ["Conducted", "Rescheduled", "Cancelled", "Did Not Visit"]
                : ["Completed", "Cancelled"];

    return (
        <SafeAreaView style={[styles.container, { backgroundColor: ft.pageBg }]} edges={['left', 'right', 'bottom']}>
            <FormHeroHeader
                title="Log Outcome"
                subtitle={activity?.subject || "Record Activity Result"}
                badgeLabel={String(activity?.type || "OUTCOME").toUpperCase()}
                onBack={() => router.back()}
                rightActionLabel="Save"
                onRightAction={handleSave}
                rightActionDisabled={saving}
                rightActionLoading={saving}
            />

            <ScrollView contentContainerStyle={styles.content}>
                <FormCard>
                    <View style={[styles.typeBadge, { backgroundColor: ft.accentSoft }]}>
                        <Ionicons
                            name={activity.type === "Call" ? "call" : activity.type === "Meeting" ? "people" : "map"}
                            size={14} color={ft.accentBlue}
                        />
                        <Text style={[styles.typeText, { color: ft.accentBlue }]}>{String(activity.type || "ACTIVITY").toUpperCase()}</Text>
                    </View>
                    <Text style={[styles.subject, { color: ft.primaryText }]}>{activity.subject}</Text>
                    <Text style={[styles.subInfo, { color: ft.secondaryText }]}>{(activity as any).relatedTo?.[0]?.name || "General Client"}</Text>
                </FormCard>

                {activity.type === "Call" && (
                    <FormCard>
                        <FormSectionHeader title="Call Direction" icon="call-outline" color={ft.accentBlue} />
                        <View style={styles.chipGrid}>
                            {["Outgoing Call", "Incoming Call"].map(d => {
                                const active = callDirection === d;
                                return (
                                    <TouchableOpacity
                                        key={d}
                                        style={[
                                            styles.chip,
                                            { backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder },
                                            active && { backgroundColor: ft.accentBlueSolid, borderColor: ft.accentBlueSolid },
                                        ]}
                                        onPress={() => setCallDirection(d)}
                                    >
                                        <Text style={[styles.chipText, { color: ft.secondaryText }, active && styles.chipTextActive]}>{d}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </FormCard>
                )}

                <FormCard>
                    <FormSectionHeader title="Outcome Status" icon="checkmark-circle-outline" color={ft.accentBlue} />
                    <View style={styles.chipGrid}>
                        {statusOptions.map(s => {
                            const active = outcomeStatus === s;
                            return (
                                <TouchableOpacity
                                    key={s}
                                    style={[
                                        styles.chip,
                                        { backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder },
                                        active && { backgroundColor: ft.accentBlueSolid, borderColor: ft.accentBlueSolid },
                                    ]}
                                    onPress={() => {
                                        setOutcomeStatus(s);
                                        setResult("");
                                    }}
                                >
                                    <Text style={[styles.chipText, { color: ft.secondaryText }, active && styles.chipTextActive]}>{s}</Text>
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                </FormCard>

                {outcomes.length > 0 && (
                    <FormCard>
                        <FormSectionHeader title="Result / Detail" icon="list-outline" color="#7C3AED" />
                        <View style={styles.chipGrid}>
                            {outcomes.map((o: any) => {
                                const active = result === o.label;
                                return (
                                    <TouchableOpacity
                                        key={o.label}
                                        style={[
                                            styles.resultChip,
                                            { backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder },
                                            active && { backgroundColor: ft.accentBlueSolid, borderColor: ft.accentBlueSolid },
                                        ]}
                                        onPress={() => setResult(o.label)}
                                    >
                                        <Text style={[styles.chipText, { color: ft.secondaryText }, active && styles.chipTextActive]}>{o.label}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </FormCard>
                )}

                {activity.type === "Site Visit" && outcomeStatus === "Conducted" && (
                    <FormCard>
                        <FormSectionHeader title="Client Rating & Property Outcomes" icon="home-outline" color="#10B981" />
                        <Text style={[styles.label, { color: ft.secondaryText }]}>Overall Experience Rating</Text>
                        <View style={{ flexDirection: "row", gap: 8, marginBottom: 14 }}>
                            {[1, 2, 3, 4, 5].map((star) => (
                                <TouchableOpacity
                                    key={star}
                                    onPress={() => setVisitRating(star)}
                                    style={{
                                        paddingHorizontal: 10,
                                        paddingVertical: 6,
                                        borderRadius: 10,
                                        borderWidth: 1,
                                        borderColor: star <= visitRating ? "#F59E0B" : ft.cardBorder,
                                        backgroundColor: star <= visitRating ? "rgba(245, 158, 11, 0.14)" : ft.subBoxBg,
                                        flexDirection: "row",
                                        alignItems: "center",
                                        gap: 4,
                                    }}
                                >
                                    <Ionicons name={star <= visitRating ? "star" : "star-outline"} size={16} color="#F59E0B" />
                                    <Text style={{ fontSize: 12, fontWeight: "700", color: ft.primaryText }}>{star}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>

                        {visitedProperties.length > 0 && (
                            <View style={{ gap: 12 }}>
                                {visitedProperties.map((row: any, idx: number) => {
                                    const updateRow = (patch: Record<string, any>) => {
                                        setVisitedProperties((prev) =>
                                            prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
                                        );
                                    };
                                    return (
                                        <View
                                            key={`${row.inventoryId || row.property || row.unitNo || "prop"}-${idx}`}
                                            style={{
                                                padding: 12,
                                                borderRadius: 12,
                                                backgroundColor: ft.subBoxBg,
                                                borderWidth: 1,
                                                borderColor: ft.cardBorder,
                                            }}
                                        >
                                            <Text style={{ fontSize: 13, fontWeight: "800", color: ft.primaryText, marginBottom: 8 }}>
                                                Stop {idx + 1}: {row.project || "Project"}{row.block ? ` · ${row.block}` : ""}{row.property || row.unitNo ? ` - Unit ${row.property || row.unitNo}` : ""}
                                            </Text>

                                            {outcomes.length > 0 && (
                                                <>
                                                    <Text style={{ fontSize: 11, fontWeight: "700", color: ft.mutedText, marginBottom: 6 }}>Property Result</Text>
                                                    <View style={[styles.chipGrid, { marginBottom: 10 }]}>
                                                        {outcomes.map((o: any) => {
                                                            const active = row.result === o.label;
                                                            return (
                                                                <TouchableOpacity
                                                                    key={o.label}
                                                                    style={[
                                                                        styles.chip,
                                                                        { backgroundColor: ft.cardBg, borderColor: ft.cardBorder, paddingVertical: 6 },
                                                                        active && { backgroundColor: "#10B981", borderColor: "#10B981" },
                                                                    ]}
                                                                    onPress={() => updateRow({ result: o.label })}
                                                                >
                                                                    <Text style={[styles.chipText, { color: ft.secondaryText, fontSize: 11 }, active && styles.chipTextActive]}>
                                                                        {o.label}
                                                                    </Text>
                                                                </TouchableOpacity>
                                                            );
                                                        })}
                                                    </View>
                                                </>
                                            )}

                                            <Text style={{ fontSize: 11, fontWeight: "700", color: ft.mutedText, marginBottom: 6 }}>Interest Level</Text>
                                            <View style={[styles.chipGrid, { marginBottom: 10 }]}>
                                                {["Hot", "Warm", "Cold", "Not Interested"].map((lvl) => {
                                                    const active = (row.interestLevel || "Warm") === lvl;
                                                    return (
                                                        <TouchableOpacity
                                                            key={lvl}
                                                            style={[
                                                                styles.chip,
                                                                { backgroundColor: ft.cardBg, borderColor: ft.cardBorder, paddingVertical: 6 },
                                                                active && { backgroundColor: ft.accentBlueSolid, borderColor: ft.accentBlueSolid },
                                                            ]}
                                                            onPress={() => updateRow({ interestLevel: lvl })}
                                                        >
                                                            <Text style={[styles.chipText, { color: ft.secondaryText, fontSize: 11 }, active && styles.chipTextActive]}>
                                                                {lvl}
                                                            </Text>
                                                        </TouchableOpacity>
                                                    );
                                                })}
                                            </View>

                                            <Text style={{ fontSize: 11, fontWeight: "700", color: ft.mutedText, marginBottom: 6 }}>Next Action</Text>
                                            <View style={styles.chipGrid}>
                                                {["None", "Shortlist for Offer", "Second Visit", "Negotiate Rent", "Proceed to Application", "Follow Up Call", "Drop Property"].map((act) => {
                                                    const active = (row.nextAction || "None") === act;
                                                    return (
                                                        <TouchableOpacity
                                                            key={act}
                                                            style={[
                                                                styles.chip,
                                                                { backgroundColor: ft.cardBg, borderColor: ft.cardBorder, paddingVertical: 6 },
                                                                active && { backgroundColor: "#7C3AED", borderColor: "#7C3AED" },
                                                            ]}
                                                            onPress={() => updateRow({ nextAction: act })}
                                                        >
                                                            <Text style={[styles.chipText, { color: ft.secondaryText, fontSize: 11 }, active && styles.chipTextActive]}>
                                                                {act}
                                                            </Text>
                                                        </TouchableOpacity>
                                                    );
                                                })}
                                            </View>
                                        </View>
                                    );
                                })}
                            </View>
                        )}
                    </FormCard>
                )}

                <FormCard>
                    <FormSectionHeader title="Completion Date & Time" icon="calendar-outline" color="#0EA5E9" />
                    <View style={styles.dateTimeRow}>
                        <TouchableOpacity style={[styles.dateTimeBtn, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder }]} onPress={() => setShowDatePicker(true)}>
                            <Ionicons name="calendar-outline" size={18} color={ft.accentBlue} />
                            <Text style={[styles.dateTimeText, { color: ft.primaryText }]}>{completionDate.toLocaleDateString()}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={[styles.dateTimeBtn, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder }]} onPress={() => setShowTimePicker(true)}>
                            <Ionicons name="time-outline" size={18} color={ft.accentBlue} />
                            <Text style={[styles.dateTimeText, { color: ft.primaryText }]}>{completionTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>
                        </TouchableOpacity>
                    </View>
                </FormCard>

                {showDatePicker && (
                    <DateTimePicker
                        value={completionDate}
                        mode="date"
                        display="default"
                        onChange={(event, selectedDate) => {
                            setShowDatePicker(false);
                            if (selectedDate) setCompletionDate(selectedDate);
                        }}
                    />
                )}

                {showTimePicker && (
                    <DateTimePicker
                        value={completionTime}
                        mode="time"
                        display="default"
                        onChange={(event, selectedTime) => {
                            setShowTimePicker(false);
                            if (selectedTime) setCompletionTime(selectedTime);
                        }}
                    />
                )}

                <FormCard>
                    <FormSectionHeader title="Feedback / Notes" icon="chatbox-ellipses-outline" color="#F59E0B" />
                    <TextInput
                        style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]}
                        placeholder="Write a brief summary of the outcome..."
                        placeholderTextColor={ft.mutedText}
                        multiline
                        numberOfLines={4}
                        value={feedback}
                        onChangeText={setFeedback}
                    />
                </FormCard>

                {/* ⚡ JARVIS AI Call Intelligence Card */}
                <View style={styles.jarvisCard}>
                    <View style={styles.jarvisHeader}>
                        <View style={styles.jarvisIconBox}>
                            <Ionicons name="sparkles" size={18} color="#38BDF8" />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.jarvisTitle}>JARVIS Call Intelligence</Text>
                            <Text style={styles.jarvisSubtitle}>Auto-extract budget, location, requirement & follow-up</Text>
                        </View>
                    </View>

                    {jarvisAnalysisResult ? (
                        <View style={styles.jarvisResultBox}>
                            <View style={styles.jarvisTagRow}>
                                {jarvisAnalysisResult.requirement ? (
                                    <View style={styles.jarvisPill}>
                                        <Text style={styles.jarvisPillText}>🏡 {jarvisAnalysisResult.requirement}</Text>
                                    </View>
                                ) : null}
                                {jarvisAnalysisResult.budget ? (
                                    <View style={styles.jarvisPill}>
                                        <Text style={styles.jarvisPillText}>💰 {jarvisAnalysisResult.budget}</Text>
                                    </View>
                                ) : null}
                                {jarvisAnalysisResult.intentScore !== undefined ? (
                                    <View style={[styles.jarvisPill, { backgroundColor: 'rgba(16, 185, 129, 0.2)', borderColor: '#10B981' }]}>
                                        <Text style={[styles.jarvisPillText, { color: '#10B981' }]}>⚡ Intent: {jarvisAnalysisResult.intentScore}%</Text>
                                    </View>
                                ) : null}
                            </View>
                            <Text style={styles.jarvisSummaryText}>{jarvisAnalysisResult.callSummary}</Text>
                        </View>
                    ) : null}

                    <TouchableOpacity
                        style={[styles.jarvisActionBtn, isAnalyzingJarvis && { opacity: 0.7 }]}
                        onPress={handleJarvisCallAnalysis}
                        disabled={isAnalyzingJarvis}
                    >
                        {isAnalyzingJarvis ? (
                            <ActivityIndicator size="small" color="#0F172A" />
                        ) : (
                            <>
                                <Ionicons name="flash" size={16} color="#0F172A" />
                                <Text style={styles.jarvisBtnText}>
                                    {recordingUri ? "Analyze Voice Recording with JARVIS" : "Analyze Call Notes with JARVIS"}
                                </Text>
                            </>
                        )}
                    </TouchableOpacity>
                </View>

                {/* Voice Memo Section */}
                {activity.type === "Call" && (
                    <FormCard>
                        <View style={styles.sectionHeaderRow}>
                            <Text style={[styles.label, { color: ft.secondaryText, marginBottom: 0 }]}>Voice Memo / Call Recording</Text>
                            {Platform.OS === 'android' && (
                                <View style={styles.autoSyncRow}>
                                    <TouchableOpacity
                                        onPress={handleEnableAutoSync}
                                        style={[styles.autoSyncBadge, { backgroundColor: ft.subBoxBg }, folderUri && styles.autoSyncBadgeActive]}
                                    >
                                        <Ionicons name={folderUri ? "sync-circle" : "sync-circle-outline"} size={14} color={folderUri ? "#22C55E" : ft.mutedText} />
                                        <Text style={[styles.autoSyncBadgeText, { color: ft.mutedText }, folderUri && { color: "#22C55E" }]}>
                                            {folderUri ? "AUTO-SYNC ON" : "ENABLE AUTO-SYNC"}
                                        </Text>
                                    </TouchableOpacity>
                                    {folderUri && (
                                        <TouchableOpacity onPress={checkAndScanRecording} style={styles.rescanBtn}>
                                            <Ionicons name="refresh" size={12} color={ft.accentBlue} />
                                            <Text style={[styles.rescanText, { color: ft.accentBlue }]}>RE-SCAN</Text>
                                        </TouchableOpacity>
                                    )}
                                </View>
                            )}
                        </View>

                        <View style={[styles.audioCard, { backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder }]}>
                            {isScanning ? (
                                <View style={styles.scanningContainer}>
                                    <ActivityIndicator size="small" color={ft.accentBlue} />
                                    <Text style={[styles.scanningText, { color: ft.secondaryText }]}>Scanning for latest call recording...</Text>
                                </View>
                            ) : !recordingUri ? (
                                <View>
                                    <TouchableOpacity
                                        style={[styles.recordBtn, isRecording && styles.recordBtnActive]}
                                        onPress={isRecording ? stopRecording : startRecording}
                                    >
                                        <Ionicons name={isRecording ? "stop" : "mic"} size={28} color="#fff" />
                                        <View style={styles.recordTextContainer}>
                                            <Text style={styles.recordTitle}>{isRecording ? "Stop Recording" : "Tap to Record Summary"}</Text>
                                            <Text style={styles.recordTimer}>
                                                {isRecording ? `${Math.floor(recordingDuration / 60)}:${(recordingDuration % 60).toString().padStart(2, '0')}` : "Maximum 2 minutes recommended"}
                                            </Text>
                                        </View>
                                    </TouchableOpacity>
                                    {Platform.OS === 'android' && !folderUri && (
                                        <Text style={[styles.hintText, { color: ft.mutedText }]}>
                                            Tip: Enable Auto-Sync to automatically fetch Samsung call recordings.
                                        </Text>
                                    )}
                                </View>
                            ) : (
                                <View>
                                    {autoFetched && (
                                        <View style={styles.autoFetchedTag}>
                                            <Ionicons name="sparkles" size={12} color="#7C3AED" />
                                            <Text style={styles.autoFetchedText}>NATIVE RECORDING DETECTED</Text>
                                        </View>
                                    )}
                                    <View style={styles.playbackContainer}>
                                        <TouchableOpacity style={styles.playBtn} onPress={playRecording}>
                                            <Ionicons name={isPlaying ? "pause" : "play"} size={24} color={ft.accentBlue} />
                                        </TouchableOpacity>
                                        <View style={styles.waveformPlaceholder}>
                                            <View style={styles.audioProgressBase}>
                                                <View style={[styles.audioProgressFill, { width: '100%' }]} />
                                            </View>
                                            <Text style={[styles.audioDurationText, { color: ft.mutedText }]}>
                                                {autoFetched ? "Attached from Samsung Recordings" : "Recording Saved"}
                                            </Text>
                                        </View>
                                        <TouchableOpacity style={styles.deleteAudioBtn} onPress={() => { deleteRecording(); setAutoFetched(false); }}>
                                            <Ionicons name="trash-outline" size={20} color="#EF4444" />
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            )}
                        </View>
                    </FormCard>
                )}

                <View style={[styles.infoBanner, { backgroundColor: ft.accentSoft, borderWidth: 1, borderColor: ft.accentBorder }]}>
                    <Ionicons name="information-circle-outline" size={16} color={ft.accentBlue} />
                    <Text style={[styles.infoText, { color: ft.accentBlue }]}>Submitting will mark this activity as completed.</Text>
                </View>

                <View style={{ height: 24 }} />
            </ScrollView>

            <FormStickyFooter
                primaryLabel="Submit Outcome"
                onPrimaryPress={handleSave}
                primaryLoading={saving}
            />
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: "#F8FAFC" },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },
    header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 16, borderBottomWidth: 1, borderBottomColor: "#F1F5F9" },
    headerTitle: { fontSize: 18, fontWeight: "900", color: "#0F172A" },
    backBtn: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
    saveBtn: { color: '#2563EB', fontWeight: '800', fontSize: 16 },

    content: { padding: 16 },
    card: { marginBottom: 18, backgroundColor: '#FFFFFF', padding: 16, borderRadius: 16, borderWidth: 1, borderColor: '#E2E8F0' },
    typeBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: '#EFF6FF', marginBottom: 10 },
    typeText: { fontSize: 10, fontWeight: "900", color: "#2563EB" },
    subject: { fontSize: 18, fontWeight: "900", color: "#0F172A", marginBottom: 4 },
    subInfo: { fontSize: 13, color: "#64748B", fontWeight: "700" },

    section: { marginBottom: 20, backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#E2E8F0' },
    label: { fontSize: 12, fontWeight: "800", color: "#475569", marginBottom: 12, textTransform: 'uppercase', letterSpacing: 0.6 },
    chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#F8FAFC' },
    chipActive: { backgroundColor: '#0B1E3D', borderColor: '#0B1E3D' },
    resultChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#fff' },
    resultChipActive: { backgroundColor: '#2563EB', borderColor: '#2563EB' },
    chipText: { fontSize: 13, fontWeight: "700", color: "#64748B" },
    chipTextActive: { color: "#fff" },

    input: { backgroundColor: '#F8FAFC', borderRadius: 12, padding: 14, fontSize: 14, color: '#0F172A', borderWidth: 1, borderColor: '#E2E8F0', textAlignVertical: 'top', height: 110, fontWeight: '600' },

    dateTimeRow: { flexDirection: 'row', gap: 10 },
    dateTimeBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F8FAFC', padding: 14, borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0' },
    dateTimeText: { fontSize: 14, fontWeight: '700', color: '#0F172A' },

    infoBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, padding: 12, backgroundColor: '#F1F5F9', borderRadius: 12 },
    infoText: { fontSize: 12, color: '#64748B', fontWeight: '600' },

    submitBtn: { backgroundColor: '#0B1E3D', borderRadius: 14, paddingVertical: 16, alignItems: 'center', marginTop: 16, marginBottom: 24, shadowColor: "#0B1E3D", shadowOpacity: 0.2, shadowRadius: 10, shadowOffset: { width: 0, height: 6 } },
    submitText: { color: '#fff', fontSize: 15, fontWeight: "800" },

    // Audio Styles
    audioCard: { backgroundColor: '#F8FAFC', borderRadius: 20, padding: 16, borderWidth: 1, borderColor: '#F1F5F9' },
    recordBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#2563EB', padding: 16, borderRadius: 16, gap: 15 },
    recordBtnActive: { backgroundColor: '#EF4444' },
    recordTextContainer: { flex: 1 },
    recordTitle: { color: '#fff', fontSize: 15, fontWeight: '800' },
    recordTimer: { color: 'rgba(255,255,255,0.7)', fontSize: 12, fontWeight: '600', marginTop: 2 },

    playbackContainer: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    playBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#DBEAFE', justifyContent: 'center', alignItems: 'center' },
    waveformPlaceholder: { flex: 1 },
    audioProgressBase: { height: 4, backgroundColor: '#E2E8F0', borderRadius: 2, overflow: 'hidden' },
    audioProgressFill: { height: '100%', backgroundColor: '#2563EB' },
    audioDurationText: { fontSize: 10, color: '#64748B', fontWeight: '700', marginTop: 4 },
    deleteAudioBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FEE2E2', justifyContent: 'center', alignItems: 'center' },

    sectionHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
    autoSyncBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#F1F5F9', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12 },
    autoSyncBadgeActive: { backgroundColor: '#DCFCE7' },
    autoSyncBadgeText: { fontSize: 9, fontWeight: '900', color: '#64748B' },
    autoSyncRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    rescanBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4 },
    rescanText: { fontSize: 9, fontWeight: '900', color: '#2563EB' },
    scanningContainer: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
    scanningText: { fontSize: 13, color: '#64748B', fontWeight: '600' },
    autoFetchedTag: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 10, backgroundColor: '#DCFCE7', alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
    autoFetchedText: { fontSize: 9, fontWeight: '900', color: '#166534' },
    hintText: { fontSize: 11, color: '#94A3B8', fontWeight: '600', marginTop: 12, textAlign: 'center' },

    // ⚡ JARVIS Call Intelligence Styles
    jarvisCard: {
        backgroundColor: '#0F172A',
        borderRadius: 20,
        padding: 16,
        marginBottom: 20,
        borderWidth: 1.5,
        borderColor: '#0284C7',
        shadowColor: '#00f2fe',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.25,
        shadowRadius: 10,
        elevation: 6
    },
    jarvisHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
    jarvisIconBox: {
        width: 38,
        height: 38,
        borderRadius: 12,
        backgroundColor: 'rgba(2, 132, 199, 0.25)',
        borderWidth: 1,
        borderColor: '#38BDF8',
        justifyContent: 'center',
        alignItems: 'center'
    },
    jarvisTitle: { fontSize: 15, fontWeight: '900', color: '#F8FAFC', letterSpacing: 0.5 },
    jarvisSubtitle: { fontSize: 11, color: '#94A3B8', marginTop: 2 },
    jarvisResultBox: {
        backgroundColor: 'rgba(30, 41, 59, 0.7)',
        borderRadius: 12,
        padding: 12,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: '#334155'
    },
    jarvisTagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
    jarvisPill: {
        backgroundColor: 'rgba(56, 189, 248, 0.15)',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: 'rgba(56, 189, 248, 0.3)'
    },
    jarvisPillText: { fontSize: 11, fontWeight: '700', color: '#38BDF8' },
    jarvisSummaryText: { fontSize: 12, color: '#E2E8F0', lineHeight: 18 },
    jarvisActionBtn: {
        backgroundColor: '#38BDF8',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingVertical: 12,
        borderRadius: 14
    },
    jarvisBtnText: { color: '#0F172A', fontWeight: '900', fontSize: 13, letterSpacing: 0.3 }
});
