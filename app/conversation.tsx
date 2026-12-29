import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
    AppState, View, Text, StyleSheet, TextInput, TouchableOpacity,
    KeyboardAvoidingView, Platform, ActivityIndicator, Image, Linking,
    Dimensions, Alert, Pressable, Modal, StatusBar, ScrollView
} from 'react-native';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import ListSkeleton from '@/components/common/ListSkeleton';
import OptimizedImage from '@/components/common/OptimizedImage';
import { useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { getMessagingStream, sendReply } from '@/services/activities.service';
import {
    getThreadHistory,
    getConversationMessages,
    markAiConversationRead,
    updateAiConversationStatus,
    getEmailContent,
    sendEmail,
    convertEmailToLead,
    getWhatsAppAccounts,
    getWhatsAppTemplates,
    sendWhatsAppTemplateMessage,
    getSmsTemplates,
    sendSmsMessage,
    requestActivityStreamTicket,
} from '@/services/communication.service';
import api from '@/services/api';
import * as DocumentPicker from 'expo-document-picker';
import { safeApiCall, safeApiCallSingle } from '@/services/api.helpers';
import { validateUploadAsset } from '@/utils/uploadPolicy';
import {
    isValidPhase11Entity,
    Phase11EntityType,
    uploadPhase11Document,
} from '@/services/documents.service';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActionSheetHeader, ActionGridTile, actionSheetStyles } from '@/components/ActionSheetPrimitives';
import { useAppWidth } from '@/utils/responsive';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const CHANNEL_COLOR_MAP: Record<string, { color: string; icon: string }> = {
    AI: { color: '#8b5cf6', icon: 'chatbox-ellipses-outline' },
    Voice: { color: '#ec4899', icon: 'call-outline' },
    WhatsApp: { color: '#22c55e', icon: 'logo-whatsapp' },
    WhatsApp_API: { color: '#22c55e', icon: 'logo-whatsapp' },
    WhatsApp_App: { color: '#0284c7', icon: 'phone-portrait-outline' },
    WhatsApp_Web: { color: '#10b981', icon: 'phone-landscape-outline' },
    Web_Chat: { color: '#06b6d4', icon: 'chatbubbles-outline' },
    SMS: { color: '#f59e0b', icon: 'phone-portrait-outline' },
    Email: { color: '#0ea5e9', icon: 'mail-outline' },
};

export default function ConversationScreen() {
    const {
        id,
        participant,
        phone,
        via,
        email,
        status: paramStatus,
        entityType: paramEntityType,
        entityId: paramEntityId,
        businessPhoneNumberId,
        integrationId: paramIntegrationId,
        platform: paramPlatform,
        isHandedOff: paramHandedOff,
    } = useLocalSearchParams();
    const { theme, isDarkMode } = useTheme();
    const appWidth = useAppWidth();
    const isDark = Boolean(isDarkMode) || theme.background === '#121212' || theme.background === '#0F172A';
    const pageBg = isDark ? (theme.background || '#121212') : '#F8FAFC';
    const cardBg = isDark ? (theme.card || '#181818') : '#FFFFFF';
    const cardBorder = isDark ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0';
    const primaryText = isDark ? (theme.text || '#FFFFFF') : '#0F172A';
    const mutedText = isDark ? (theme.textMuted || theme.textLight || '#94A3B8') : (theme.textMuted || theme.textLight || '#64748B');
    const accentBlue = isDark ? '#60A5FA' : '#2563EB';
    const channelMeta = CHANNEL_COLOR_MAP[String(via || '')] || { color: '#2563EB', icon: 'chatbubbles-outline' };
    const insets = useSafeAreaInsets();
    const router = useRouter();
    const flatListRef = useRef<FlashListRef<any>>(null);

    const [messages, setMessages] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [inputText, setInputText] = useState('');
    const [sending, setSending] = useState(false);
    const [actionSheetVisible, setActionSheetVisible] = useState(false);
    const [previewImage, setPreviewImage] = useState<string | null>(null);
    const [isActionLoading, setIsActionLoading] = useState(false);
    const [matched, setMatched] = useState(false);
    const [aiStatus, setAiStatus] = useState<string>(
        String(paramStatus || (String(paramHandedOff || '') === 'true' ? 'handed_off' : 'active'))
    );
    const [emailSubject, setEmailSubject] = useState<string>('');
    const [recipientEmail, setRecipientEmail] = useState<string>(() => {
        const raw = String(email || (String(participant || '').includes('@') ? participant : '') || '').trim();
        return raw.includes('@') ? raw : '';
    });
    const [outboundChannel, setOutboundChannel] = useState<string>(() => {
        const v = String(via || 'whatsapp_api').toLowerCase();
        if (v === 'sms') return 'sms';
        if (v === 'email') return 'email';
        if (v === 'whatsapp_app' || String(paramPlatform || '') === 'WhatsApp App') return 'whatsapp_api';
        if (v.includes('web') && !v.includes('chat')) return 'whatsapp_web';
        return 'whatsapp_api';
    });
    const [templateModalVisible, setTemplateModalVisible] = useState(false);
    const [templates, setTemplates] = useState<any[]>([]);
    const [loadingTemplates, setLoadingTemplates] = useState(false);
    const [waAccounts, setWaAccounts] = useState<any[]>([]);
    const [selectedAccountId, setSelectedAccountId] = useState<string>(() =>
        paramIntegrationId ? String(paramIntegrationId) : ''
    );
    const [linkedEntity, setLinkedEntity] = useState<{ entityType: Phase11EntityType; entityId: string } | null>(() => {
        if (isValidPhase11Entity(paramEntityType, paramEntityId)) {
            return { entityType: paramEntityType as Phase11EntityType, entityId: String(paramEntityId) };
        }
        return null;
    });
    const pendingUploadRef = useRef<{ signature: string; documentId: string; fileName: string; type: 'image' | 'document'; idempotencyKey: string } | null>(null);

    const mapThreadMessage = useCallback((m: any, idx: number, fallbackId: string) => {
        const sender = m.sender === 'inbound' || m.direction === 'inbound' || m.sender === 'customer' || m.role === 'user'
            ? 'customer'
            : (m.sender === 'ai' || m.role === 'assistant' ? 'ai' : 'agent');
        const rawStatus = m.status || m.metadata?.status || m.outcome || (sender === 'customer' ? 'Received' : 'Delivered');
        const errorReason = m.error || m.metadata?.error || m.metadata?.failureReason || null;
        return {
            id: m.id || m._id || `${fallbackId}_${idx}`,
            text: m.text || m.content || m.body || m.message || '',
            sender,
            time: m.time || m.timestamp || m.createdAt || new Date().toISOString(),
            status: String(rawStatus),
            errorReason: errorReason ? String(errorReason) : undefined,
            type: m.attachment || m.metadata?.url ? 'media' : 'text',
            metadata: m.metadata || m.attachment,
            source: m.source || m.metadata?.source,
            edited: Boolean(m.edited || m.metadata?.edited),
            revoked: Boolean(m.revoked || m.metadata?.revoked),
            via: m.via || m.platform,
        };
    }, []);

    const fetchMessages = useCallback(async () => {
        try {
            const viaStr = String(via || '');
            const identifier = String(phone || participant || id || '');

            if (viaStr === 'Email' && id) {
                const emailAddr = recipientEmail || (String(participant || '').includes('@') ? String(participant) : '');
                const [emailRes, threadRes] = await Promise.all([
                    getEmailContent(String(id)),
                    emailAddr
                        ? safeApiCallSingle(() => getThreadHistory(emailAddr, { via: 'Email' })).catch(() => ({ raw: null, data: null }))
                        : Promise.resolve({ raw: null, data: null }),
                ]);
                const emailData = emailRes?.data || emailRes;
                const combined: any[] = [];
                if (emailData) {
                    const subj = emailData.subject || '(No Subject)';
                    setEmailSubject(subj);
                    if (!recipientEmail && emailData.from && String(emailData.from).includes('@')) {
                        const m = String(emailData.from).match(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/);
                        if (m) setRecipientEmail(m[0]);
                    }
                    const plainBody = emailData.text || (emailData.html ? String(emailData.html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '');
                    combined.push({
                        id: String(id),
                        text: `Subject: ${subj}\n\n${plainBody || 'No readable email body.'}`,
                        sender: 'customer',
                        time: emailData.date || new Date().toISOString(),
                        status: 'Received',
                        type: 'text',
                    });
                }
                const tPayload: any = threadRes?.raw || threadRes?.data;
                const rawThread = Array.isArray(tPayload?.data) ? tPayload.data : [];
                rawThread.forEach((m: any, idx: number) => combined.push(mapThreadMessage(m, idx, emailAddr || String(id))));
                if (combined.length > 0) {
                    const seen = new Set<string>();
                    const deduped = combined
                        .sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime())
                        .filter((m) => {
                            const key = `${m.sender}_${String(m.text || '').slice(0, 80)}_${String(m.time || '').slice(0, 16)}`;
                            if (seen.has(key)) return false;
                            seen.add(key);
                            return true;
                        });
                    setMessages(deduped);
                }
                return;
            }

            if (viaStr === 'AI' && id) {
                markAiConversationRead(String(id)).catch(() => {});
                const [aiRes, threadRes] = await Promise.all([
                    safeApiCall(() => getConversationMessages(String(id))),
                    phone
                        ? safeApiCallSingle(() => getThreadHistory(String(phone), { via: 'all' })).catch(() => ({ raw: null, data: null }))
                        : Promise.resolve({ raw: null, data: null }),
                ]);
                const conv: any = aiRes.data;
                const rawMsgs = Array.isArray(conv) ? conv : (conv?.messages || []);
                if (conv?.status) setAiStatus(conv.status);
                const tPayload: any = threadRes?.raw || threadRes?.data;
                if (tPayload?.email && !recipientEmail) setRecipientEmail(String(tPayload.email));
                if (tPayload?.matchedLead?._id) setLinkedEntity({ entityType: 'Lead', entityId: String(tPayload.matchedLead._id) });
                else if (tPayload?.matchedContact?._id) setLinkedEntity({ entityType: 'Contact', entityId: String(tPayload.matchedContact._id) });

                const aiMapped = Array.isArray(rawMsgs)
                    ? rawMsgs.map((m: any, idx: number) =>
                        mapThreadMessage(
                            {
                                ...m,
                                status: m.metadata?.status || (m.role === 'user' ? 'Received' : 'Delivered'),
                            },
                            idx,
                            String(id)
                        )
                    )
                    : [];
                const rawThread = Array.isArray(tPayload?.data) ? tPayload.data : [];
                const threadMapped = rawThread.map((m: any, idx: number) => mapThreadMessage(m, idx, identifier || String(id)));

                const merged = [...aiMapped, ...threadMapped];
                if (merged.length > 0) {
                    const seen = new Set<string>();
                    const deduped = merged
                        .sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime())
                        .filter((m) => {
                            const key = `${m.sender}_${String(m.text || '').trim()}_${Math.floor(new Date(m.time).getTime() / 5000)}`;
                            if (seen.has(key)) return false;
                            seen.add(key);
                            return true;
                        });
                    setMessages(deduped);
                    return;
                }
            }

            if (identifier) {
                const threadRes = await safeApiCallSingle(() =>
                    getThreadHistory(identifier, {
                        via: viaStr || undefined,
                        ...(businessPhoneNumberId ? { businessPhoneNumberId: String(businessPhoneNumberId) } : {}),
                        ...(paramIntegrationId ? { integrationId: String(paramIntegrationId) } : {}),
                    })
                );
                const tPayload: any = threadRes.raw || threadRes.data;
                const rawThread = Array.isArray(tPayload?.data)
                    ? tPayload.data
                    : (Array.isArray(tPayload) ? tPayload : (tPayload?.messages || tPayload?.thread || []));
                if (tPayload?.matchedLead?._id) setLinkedEntity({ entityType: 'Lead', entityId: String(tPayload.matchedLead._id) });
                else if (tPayload?.matchedContact?._id) setLinkedEntity({ entityType: 'Contact', entityId: String(tPayload.matchedContact._id) });
                const resolvedEmail = tPayload?.email || tPayload?.matchedLead?.email || tPayload?.matchedContact?.email;
                if (resolvedEmail && String(resolvedEmail).includes('@')) setRecipientEmail(String(resolvedEmail));
                if (tPayload?.aiStatus || tPayload?.conversationStatus) {
                    setAiStatus(String(tPayload.aiStatus || tPayload.conversationStatus));
                }
                if (tPayload?.conversationId) markAiConversationRead(String(tPayload.conversationId)).catch(() => {});

                if (Array.isArray(rawThread) && rawThread.length > 0) {
                    const mapped = rawThread.map((m: any, idx: number) => mapThreadMessage(m, idx, identifier));
                    setMessages(mapped.sort((a: any, b: any) => new Date(a.time).getTime() - new Date(b.time).getTime()));
                    return;
                }
            }

            // Graceful fallback to unified stream filter
            const res = await safeApiCall(() => getMessagingStream());
            if (res.data) {
                const participantKey = (phone as string) || (participant as string);
                const thread = res.data.filter((act: any) => {
                    const actKey = act.phone || act.phoneNumber || act.participant || act.details?.from || '';
                    return actKey === participantKey;
                });

                if (!linkedEntity) {
                    const linkedAct: any = thread.find((act: any) => isValidPhase11Entity(act.entityType, act.entityId));
                    if (linkedAct) {
                        setLinkedEntity({
                            entityType: linkedAct.entityType as Phase11EntityType,
                            entityId: String(linkedAct.entityId),
                        });
                    }
                }

                const allMsgs: any[] = [];
                thread.forEach((act: any) => {
                    if (act.thread && act.thread.length > 0) {
                        allMsgs.push(...act.thread.map((m: any) => ({
                            id: m.id || `${act._id}_${m.time}`,
                            text: m.text,
                            sender: m.sender,
                            time: m.time,
                            type: m.type || 'text',
                            metadata: m.metadata
                        })));
                    } else {
                        allMsgs.push({
                            id: act._id,
                            text: act.subject || act.description || act.details?.message,
                            sender: act.outcome === 'Received' ? 'customer' : 'agent',
                            time: act.date || act.createdAt,
                            type: act.details?.attachment ? 'media' : 'text',
                            metadata: act.details?.attachment
                        });
                    }
                });

                const sorted = allMsgs.sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());
                const seen = new Set();
                const unique = sorted.filter(m => {
                    const key = `${m.time}_${m.text}`;
                    if (seen.has(key)) return false;
                    seen.add(key);
                    return true;
                });
                setMessages(unique);
            }
        } catch (e) {
            console.error("[Conversation] Fetch error:", e);
        } finally {
            setLoading(false);
        }
    }, [id, participant, phone, via]);

    useEffect(() => {
        getWhatsAppAccounts()
            .then((res) => {
                const accs = Array.isArray(res?.accounts) ? res.accounts : (Array.isArray(res?.data) ? res.data : []);
                setWaAccounts(accs);
                if (accs.length > 0 && !selectedAccountId) {
                    const isCoexThread = String(via || '').toLowerCase() === 'whatsapp_app' || String(paramPlatform || '') === 'WhatsApp App';
                    const preferred =
                        (isCoexThread && accs.find((a: any) => String(a.connectionType || '').toUpperCase() === 'COEXISTENCE')) ||
                        accs.find((a: any) =>
                            outboundChannel === 'whatsapp_web'
                                ? String(a.provider || '').toUpperCase() === 'BAILEYS'
                                : String(a.provider || '').toUpperCase() !== 'BAILEYS'
                        ) ||
                        accs[0];
                    const prefId = preferred?.id || preferred?._id || preferred?.phoneNumberId;
                    if (prefId) setSelectedAccountId(String(prefId));
                }
            })
            .catch(() => {});
    }, []);

    useEffect(() => {
        if (waAccounts.length === 0) return;
        const pool = waAccounts.filter((a: any) =>
            outboundChannel === 'whatsapp_web'
                ? String(a.provider || '').toUpperCase() === 'BAILEYS'
                : String(a.provider || '').toUpperCase() !== 'BAILEYS'
        );
        const alreadyValid = pool.some((a: any) => String(a.id || a._id || a.phoneNumberId || '') === selectedAccountId);
        if (alreadyValid) return;
        const isCoexThread = String(via || '').toLowerCase() === 'whatsapp_app' || String(paramPlatform || '') === 'WhatsApp App';
        const matching =
            (isCoexThread && pool.find((a: any) => String(a.connectionType || '').toUpperCase() === 'COEXISTENCE')) ||
            pool[0];
        const matchId = matching?.id || matching?._id || matching?.phoneNumberId;
        if (matchId) setSelectedAccountId(String(matchId));
    }, [outboundChannel, waAccounts, selectedAccountId, via, paramPlatform]);

    useEffect(() => {
        fetchMessages();
        let currentAppState = AppState.currentState;
        const appSub = AppState.addEventListener('change', (nextState) => {
            if (currentAppState.match(/inactive|background/) && nextState === 'active') {
                fetchMessages();
            }
            currentAppState = nextState;
        });
        const interval = setInterval(() => {
            if (currentAppState === 'active') {
                fetchMessages();
            }
        }, 6000);
        return () => {
            appSub.remove();
            clearInterval(interval);
        };
    }, [fetchMessages]);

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
                const onLive = () => {
                    if (!cancelled) fetchMessages();
                };
                es.onmessage = onLive;
                es.addEventListener('NEW_MESSAGE', onLive);
                es.addEventListener('STATUS_UPDATE', onLive);
            } catch {
                // ignore optional SSE fallback
            }
        })();
        return () => {
            cancelled = true;
            if (es) es.close();
        };
    }, [fetchMessages]);

    const openLocalDeviceChannel = useCallback(async (mode: 'whatsapp' | 'email' | 'sms', messageText: string) => {
        const cleanDigits = String(phone || '').replace(/\D/g, '').slice(-10);
        const intlPhone = cleanDigits.length === 10 ? `91${cleanDigits}` : cleanDigits;
        if (mode === 'whatsapp') {
            if (!intlPhone) {
                Alert.alert("Missing Phone", "Phone number unavailable for local WhatsApp.");
                return;
            }
            const url = `https://wa.me/${intlPhone}?text=${encodeURIComponent(messageText || '')}`;
            await Linking.openURL(url);
            return;
        }
        if (mode === 'email') {
            if (!recipientEmail) {
                Alert.alert("Missing Email", "Recipient email address unavailable.");
                return;
            }
            const subj = emailSubject ? `Re: ${emailSubject.replace(/^Re:\s*/i, '')}` : `Follow-up — ${participant || 'Client'}`;
            const url = `mailto:${encodeURIComponent(recipientEmail)}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(messageText || '')}`;
            await Linking.openURL(url);
            return;
        }
        if (!cleanDigits) {
            Alert.alert("Missing Phone", "Phone number unavailable for local SMS.");
            return;
        }
        const sep = Platform.OS === 'ios' ? '&' : '?';
        await Linking.openURL(`sms:${intlPhone}${sep}body=${encodeURIComponent(messageText || '')}`);
    }, [phone, recipientEmail, emailSubject, participant]);

    const dispatchMessageText = async (text: string, retryId?: string) => {
        const optId = retryId || `opt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        setMessages((prev) => {
            const exists = prev.some((m) => m.id === optId);
            if (exists) {
                return prev.map((m) => (m.id === optId ? { ...m, status: 'Sending', errorReason: undefined } : m));
            }
            return [
                ...prev,
                {
                    id: optId,
                    text,
                    sender: 'agent',
                    time: new Date().toISOString(),
                    status: 'Sending',
                    type: 'text',
                    via: outboundChannel,
                },
            ];
        });
        setSending(true);

        const markFailed = (reason: string) => {
            setMessages((prev) =>
                prev.map((m) => (m.id === optId ? { ...m, status: 'Failed', errorReason: reason } : m))
            );
            Alert.alert("Delivery Failed", reason, [
                ...(phone ? [{ text: "Send via Phone WhatsApp", onPress: () => openLocalDeviceChannel('whatsapp', text) }] : []),
                { text: "OK", style: "cancel" },
            ]);
        };

        try {
            if (outboundChannel === 'email' || String(via) === 'Email') {
                const toAddr = String(recipientEmail || '');
                if (!toAddr) {
                    markFailed("Recipient email address is unavailable.");
                    return;
                }
                const res = await sendEmail({
                    to: toAddr,
                    subject: emailSubject ? `Re: ${emailSubject.replace(/^Re:\s*/i, '')}` : `Message for ${participant || 'Client'}`,
                    body: text,
                    entityId: linkedEntity?.entityId,
                    entityType: linkedEntity?.entityType,
                });
                if (res?.success === false) {
                    markFailed(res?.error || res?.message || "Email gateway rejected dispatch.");
                    return;
                }
                setMessages((prev) => prev.map((m) => (m.id === optId ? { ...m, status: 'Sent' } : m)));
                return;
            }

            if (outboundChannel === 'sms') {
                if (!phone) {
                    markFailed("Recipient mobile number is unavailable.");
                    return;
                }
                const res = await sendSmsMessage({
                    to: String(phone),
                    message: text,
                    entityId: linkedEntity?.entityId,
                    entityType: linkedEntity?.entityType,
                });
                if (res?.success === false) {
                    markFailed(res?.error || res?.message || "SMS gateway rejected dispatch.");
                    return;
                }
                setMessages((prev) => prev.map((m) => (m.id === optId ? { ...m, status: 'Sent' } : m)));
                fetchMessages();
                return;
            }

            const res = await sendReply({
                phoneNumber: phone as string,
                message: text,
                channel: outboundChannel,
                ...(selectedAccountId ? { integrationId: selectedAccountId } : {}),
                entityId: linkedEntity?.entityId,
                entityType: linkedEntity?.entityType,
            });

            if (res?.success) {
                setMessages((prev) => prev.map((m) => (m.id === optId ? { ...m, status: 'Sent' } : m)));
                fetchMessages();
            } else {
                markFailed(res?.error || "Could not send message via CRM gateway.");
            }
        } catch (e: any) {
            markFailed(e?.response?.data?.error || e?.response?.data?.message || e?.message || "Something went wrong while sending.");
        } finally {
            setSending(false);
        }
    };

    const handleSendMessage = async () => {
        if (!inputText.trim() || sending) return;
        const text = inputText.trim();
        setInputText('');
        await dispatchMessageText(text);
    };

    const handleToggleAiTakeover = async () => {
        if (!id) return;
        const nextStatus = aiStatus === 'handed_off' ? 'active' : 'handed_off';
        setIsActionLoading(true);
        try {
            await updateAiConversationStatus(String(id), nextStatus);
            setAiStatus(nextStatus);
            Alert.alert(
                nextStatus === 'handed_off' ? "Manual Mode Enabled" : "AI Bot Resumed",
                nextStatus === 'handed_off' ? "AI paused; your replies now go out manually." : "AI assistant resumed for this thread."
            );
        } catch (err: any) {
            Alert.alert("Failed", err?.response?.data?.message || "Could not update AI status.");
        } finally {
            setIsActionLoading(false);
        }
    };

    const handleOpenTemplates = async () => {
        setTemplateModalVisible(true);
        setLoadingTemplates(true);
        try {
            if (outboundChannel === 'sms') {
                const res = await getSmsTemplates();
                setTemplates(Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []));
            } else {
                const res = await getWhatsAppTemplates();
                const list = Array.isArray(res?.templates) ? res.templates : (Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []));
                setTemplates(list);
            }
        } catch {
            setTemplates([]);
        } finally {
            setLoadingTemplates(false);
        }
    };

    const handleConvertToLead = async () => {
        if (String(via) === 'Email' && id && !isActionLoading) {
            setIsActionLoading(true);
            try {
                await convertEmailToLead(String(id));
                Alert.alert("Success", "Email converted to Lead successfully!");
                setMatched(true);
                fetchMessages();
            } catch (e: any) {
                Alert.alert("Error", e?.response?.data?.message || "Could not convert email to lead.");
            } finally {
                setIsActionLoading(false);
            }
            return;
        }
        if (!phone || isActionLoading) return;
        
        setIsActionLoading(true);
        try {
            // Using the same central endpoint I just added to the backend
            const res = await api.post('/activities/messaging/convert-to-lead', {
                phoneNumber: phone as string,
                name: participant as string,
                source: `Mobile ${via || 'Messaging'}`
            });
            
            if (res.data?.success) {
                Alert.alert("Success", "Contact converted to Lead successfully!");
                setMatched(true);
                // Refresh messages to see updated metadata if any
                fetchMessages();
            } else {
                Alert.alert("Failed", res.data?.error || "Could not convert to lead.");
            }
        } catch (e: any) {
            console.error("Conversion error:", e);
            Alert.alert("Error", "Something went wrong during conversion.");
        } finally {
            setIsActionLoading(false);
        }
    };

    const handlePickMedia = async () => {
        try {
            const result = await DocumentPicker.getDocumentAsync({
                type: ['image/jpeg', 'image/png', 'application/pdf'],
                copyToCacheDirectory: true
            });

            if (!result.canceled && result.assets && result.assets.length > 0) {
                const file = result.assets[0];
                const check = validateUploadAsset(file);
                if (!check.valid) {
                    Alert.alert(
                        check.reason === 'VIDEO_NOT_SUPPORTED' ? "Video Unavailable" : "Unsupported File",
                        check.message || "This file cannot be uploaded."
                    );
                    return;
                }

                // Confirm sending
                Alert.alert(
                    "Send File?",
                    `Do you want to send ${check.normalizedFileName}?`,
                    [
                        { text: "Cancel", style: "cancel" },
                        { 
                            text: "Send", 
                            onPress: () => uploadAndSendMedia(file)
                        }
                    ]
                );
            }
        } catch (e) {
            console.error("Picker error:", e);
        }
    };

    const uploadAndSendMedia = async (file: any) => {
        const check = validateUploadAsset(file);
        if (!check.valid || !check.normalizedMimeType || !check.normalizedFileName) {
            Alert.alert(
                check.reason === 'VIDEO_NOT_SUPPORTED' ? "Video Unavailable" : "Unsupported File",
                check.message || "This file cannot be uploaded."
            );
            return;
        }

        const resolvedEntity = isValidPhase11Entity(paramEntityType, paramEntityId)
            ? { entityType: paramEntityType as Phase11EntityType, entityId: String(paramEntityId) }
            : linkedEntity;

        if (!resolvedEntity) {
            Alert.alert(
                "Entity Required",
                "Link this conversation to a Lead or Contact before sending a secure attachment."
            );
            return;
        }

        const signature = `${file.uri}|${check.normalizedFileName}|${file.size ?? ''}`;
        const existingPending = pendingUploadRef.current?.signature === signature ? pendingUploadRef.current : null;
        const attachmentType: 'image' | 'document' = check.normalizedMimeType.startsWith('image/') ? 'image' : 'document';

        setSending(true);
        try {
            let documentId = existingPending?.documentId || '';
            let idempotencyKey = existingPending?.idempotencyKey || `msg_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

            if (!documentId) {
                const uploaded = await uploadPhase11Document(
                    resolvedEntity.entityType,
                    resolvedEntity.entityId,
                    file,
                    {
                        docCategory: 'Messaging',
                        docType: attachmentType === 'image' ? 'Image' : 'Document',
                        name: check.normalizedFileName,
                    }
                );
                documentId = uploaded.documentId;
                pendingUploadRef.current = {
                    signature,
                    documentId,
                    fileName: check.normalizedFileName,
                    type: attachmentType,
                    idempotencyKey,
                };
            }

            // Never send client-supplied URLs or signed URLs — backend resolves documentId strictly server-side
            const res = await sendReply({
                phoneNumber: phone as string,
                channel: (outboundChannel || (via ? String(via).toLowerCase() : 'whatsapp')),
                entityType: resolvedEntity.entityType,
                entityId: resolvedEntity.entityId,
                idempotencyKey,
                attachment: {
                    type: attachmentType,
                    documentId,
                    filename: check.normalizedFileName,
                },
            });

            if (res?.success) {
                pendingUploadRef.current = null;
                fetchMessages();
            } else {
                const code = res?.code;
                if (code === 'DOCUMENT_SECURITY_BLOCKED') {
                    pendingUploadRef.current = null;
                    Alert.alert("Security Blocked", "This file failed security screening and cannot be sent.");
                } else if (code === 'DOCUMENT_SCAN_PENDING') {
                    Alert.alert("Scan Pending", "Security scan is still in progress. Tap Send again shortly to retry without re-uploading.");
                } else {
                    Alert.alert("Failed", res?.error || "Could not send media message.");
                }
            }
        } catch (e: any) {
            const status = e?.response?.status;
            const code = e?.response?.data?.code;
            const serverError = e?.response?.data?.error;
            if (status === 409 || code === 'DOCUMENT_SCAN_PENDING') {
                Alert.alert("Scan Pending", serverError || "Security scan is still in progress. Retry shortly without re-uploading.");
            } else if (status === 403 && code === 'DOCUMENT_SECURITY_BLOCKED') {
                pendingUploadRef.current = null;
                Alert.alert("Security Blocked", serverError || "This file failed security screening and cannot be sent.");
            } else {
                Alert.alert("Error", serverError || e?.message || "Media sending failed.");
            }
        } finally {
            setSending(false);
        }
    };

    const renderMessage = ({ item }: { item: any }) => {
        const isMe = item.sender === 'agent' || item.sender === 'ai';
        const isAI = item.sender === 'ai';
        const msgSource = item.source || item.metadata?.source;
        const isEcho = msgSource === 'smb_message_echo';
        const isHistory = msgSource === 'history_import';
        const isEdited = Boolean(item.edited || item.metadata?.edited);
        const isRevoked = Boolean(item.revoked || item.metadata?.revoked);

        return (
            <View style={[styles.messageRow, isMe ? styles.messageRowMe : styles.messageRowThem]}>
                <View style={[
                    styles.bubble,
                    { maxWidth: appWidth * 0.78 },
                    isMe ? { backgroundColor: isEcho ? '#0369A1' : '#2563EB' } : { backgroundColor: cardBg, borderColor: cardBorder, borderWidth: 1 },
                    isAI && { backgroundColor: '#8b5cf6' },
                    isRevoked && { opacity: 0.72 },
                ]}>
                    {(isEcho || isHistory) && (
                        <View style={styles.coexTagRow}>
                            <Text style={[styles.coexTagText, { color: isMe ? 'rgba(255,255,255,0.92)' : '#0284C7' }]}>
                                {isEcho ? '📱 Sent from WhatsApp Business App' : '🕒 Synced Phone History'}
                            </Text>
                        </View>
                    )}
                    {item.type === 'media' || item.metadata?.url ? (
                        <TouchableOpacity onPress={() => item.metadata?.type === 'image' && setPreviewImage(item.metadata.url)}>
                            <View style={styles.mediaContainer}>
                                {item.metadata?.type === 'image' ? (
                                    <OptimizedImage uri={item.metadata.url} style={styles.mediaImage} />
                                ) : (
                                    <View style={styles.fileContainer}>
                                        <Ionicons name="document-text" size={24} color={isMe ? "#fff" : accentBlue} />
                                        <Text style={[styles.fileName, { color: isMe ? "#fff" : primaryText }]} numberOfLines={1}>
                                            {item.metadata?.filename || 'Document'}
                                        </Text>
                                    </View>
                                )}
                                {item.text && <Text style={[styles.bubbleText, { color: isMe ? '#fff' : primaryText, marginTop: 5 }]}>{item.text}</Text>}
                            </View>
                        </TouchableOpacity>
                    ) : (
                        <Text
                            style={[
                                styles.bubbleText,
                                { color: isMe ? '#fff' : primaryText },
                                isRevoked && { fontStyle: 'italic' },
                            ]}
                        >
                            {isRevoked && !item.text ? 'This message was deleted in WhatsApp' : item.text}
                        </Text>
                    )}
                    <View style={styles.bubbleFooter}>
                        {isAI && <Text style={styles.aiBadge}>AI Bot</Text>}
                        {isEdited && (
                            <Text style={[styles.timeText, { color: isMe ? 'rgba(255,255,255,0.8)' : mutedText, fontStyle: 'italic' }]}>
                                Edited ·
                            </Text>
                        )}
                        {isRevoked && (
                            <Text style={[styles.timeText, { color: isMe ? '#FDE68A' : '#DC2626' }]}>
                                Deleted ·
                            </Text>
                        )}
                        <Text style={[styles.timeText, { color: isMe ? 'rgba(255,255,255,0.75)' : mutedText }]}>
                            {new Date(item.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </Text>
                        {isMe && (() => {
                            const st = String(item.status || 'Delivered').toLowerCase();
                            if (st === 'failed') {
                                return (
                                    <TouchableOpacity
                                        onPress={() => item.text && dispatchMessageText(item.text, item.id)}
                                        style={{ flexDirection: 'row', alignItems: 'center', gap: 3, marginLeft: 2 }}
                                        accessibilityLabel="Retry failed message"
                                    >
                                        <Ionicons name="alert-circle" size={11} color="#FECACA" />
                                        <Text style={{ fontSize: 9, fontWeight: '800', color: '#FECACA' }}>Failed · Retry</Text>
                                    </TouchableOpacity>
                                );
                            }
                            if (st === 'sending') {
                                return (
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                                        <Ionicons name="time-outline" size={11} color="rgba(255,255,255,0.75)" />
                                        <Text style={{ fontSize: 9, fontWeight: '700', color: 'rgba(255,255,255,0.75)' }}>Sending</Text>
                                    </View>
                                );
                            }
                            if (st === 'read') {
                                return <Ionicons name="checkmark-done" size={12} color="#38BDF8" />;
                            }
                            if (st === 'delivered') {
                                return <Ionicons name="checkmark-done" size={12} color="rgba(255,255,255,0.85)" />;
                            }
                            if (st === 'unconfirmed') {
                                return <Ionicons name="help-circle-outline" size={11} color="#FDE68A" />;
                            }
                            return <Ionicons name="checkmark" size={12} color="rgba(255,255,255,0.8)" />;
                        })()}
                    </View>
                    {isMe && String(item.status || '').toLowerCase() === 'failed' && Boolean(item.errorReason) && (
                        <Text style={{ fontSize: 9.5, color: '#FECACA', marginTop: 3, fontWeight: '600' }} numberOfLines={2}>
                            {item.errorReason}
                        </Text>
                    )}
                </View>
            </View>
        );
    };

    const participantStr = String(participant || 'Conversation');
    const initials = participantStr.split(' ').slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

    return (
        <View style={{ flex: 1, backgroundColor: pageBg }}>
            <StatusBar barStyle="light-content" backgroundColor="#0B1E3D" />
            <Stack.Screen options={{ headerShown: false }} />

            {/* Deep Navy Hero Header matching Lead Details UI */}
            <View style={styles.heroWrapper}>
                <SafeAreaView style={styles.navyHero} edges={['top', 'left', 'right']}>
                    <View style={styles.heroGlow} pointerEvents="none" />
                    <View style={styles.heroTopRow}>
                        <TouchableOpacity onPress={() => router.back()} style={styles.heroIconBtn} accessibilityLabel="Go back">
                            <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
                        </TouchableOpacity>

                        <View style={[styles.heroAvatar, { backgroundColor: channelMeta.color + '28', borderColor: channelMeta.color + '60' }]}>
                            <Text style={[styles.heroAvatarText, { color: '#FFFFFF' }]}>{initials}</Text>
                        </View>

                        <View style={{ flex: 1 }}>
                            <Text style={styles.heroTitle} numberOfLines={1}>{participantStr}</Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                                <View style={[styles.channelPill, { backgroundColor: channelMeta.color + '30' }]}>
                                    <Ionicons name={channelMeta.icon as any} size={11} color="#FFFFFF" />
                                    <Text style={styles.channelPillText}>{String(via || 'Channel')}</Text>
                                </View>
                                {phone ? <Text style={styles.heroSub} numberOfLines={1}>{String(phone)}</Text> : null}
                            </View>
                        </View>

                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                            {String(via) === 'AI' && (
                                <TouchableOpacity
                                    onPress={handleToggleAiTakeover}
                                    disabled={isActionLoading}
                                    style={[
                                        styles.heroIconBtn,
                                        {
                                            width: 'auto',
                                            paddingHorizontal: 10,
                                            backgroundColor: aiStatus === 'handed_off' ? '#F59E0B' : '#8B5CF6',
                                        },
                                    ]}
                                    accessibilityLabel="Toggle AI takeover"
                                >
                                    <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '800' }}>
                                        {aiStatus === 'handed_off' ? 'Resume AI' : 'Takeover'}
                                    </Text>
                                </TouchableOpacity>
                            )}
                            {!matched && !linkedEntity && (
                                <TouchableOpacity
                                    onPress={handleConvertToLead}
                                    disabled={isActionLoading}
                                    style={[styles.heroIconBtn, { backgroundColor: '#2563EB' }]}
                                    accessibilityLabel="Convert to lead"
                                >
                                    {isActionLoading ? (
                                        <ActivityIndicator size="small" color="#FFFFFF" />
                                    ) : (
                                        <Ionicons name="person-add-outline" size={18} color="#FFFFFF" />
                                    )}
                                </TouchableOpacity>
                            )}
                            <TouchableOpacity
                                onPress={() => setActionSheetVisible(true)}
                                style={styles.heroIconBtn}
                                accessibilityLabel="Open conversation actions"
                            >
                                <Ionicons name="ellipsis-vertical" size={18} color="#FFFFFF" />
                            </TouchableOpacity>
                        </View>
                    </View>
                </SafeAreaView>
            </View>

            {aiStatus === 'handed_off' && (
                <View style={[styles.handedOffBanner, { backgroundColor: isDark ? 'rgba(245, 158, 11, 0.16)' : '#FEF3C7', borderColor: isDark ? 'rgba(251, 191, 36, 0.35)' : '#FDE68A' }]}>
                    <Ionicons name="hand-left-outline" size={14} color={isDark ? '#FBBF24' : '#B45309'} />
                    <Text style={[styles.handedOffBannerText, { color: isDark ? '#FDE68A' : '#92400E' }]}>
                        AI Paused — Manual human conversation active (WhatsApp Business App / CRM)
                    </Text>
                </View>
            )}

            <FlashList
                ref={flatListRef}
                data={messages}
                keyExtractor={(item: any, index: number) => String(item.id || `${item.time || 'msg'}_${index}`)}
                renderItem={renderMessage}
                contentContainerStyle={styles.listContent}
                onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
                ListEmptyComponent={
                    loading ? (
                        <ListSkeleton count={6} variant="compact" />
                    ) : (
                        <View style={[styles.emptyContainer, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <Ionicons name="chatbubbles-outline" size={38} color={accentBlue} />
                            <Text style={{ color: primaryText, fontSize: 16, fontWeight: '800', marginTop: 10 }}>No message history found</Text>
                            <Text style={{ color: mutedText, fontSize: 12, marginTop: 4 }}>Send a message below to start the thread.</Text>
                        </View>
                    )
                }
            />

            <KeyboardAvoidingView 
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
            >
                {String(via) !== 'Email' && (
                    <View style={{ backgroundColor: cardBg, borderTopWidth: 1, borderTopColor: cardBorder, paddingTop: 8 }}>
                        <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                            {[
                                { id: 'whatsapp_api', label: 'WA API', color: '#22C55E', ready: waAccounts.some((a: any) => String(a.provider || '').toUpperCase() !== 'BAILEYS' && a.status === 'ACTIVE') },
                                { id: 'whatsapp_web', label: 'WA Web', color: '#10B981', ready: waAccounts.some((a: any) => String(a.provider || '').toUpperCase() === 'BAILEYS' && a.status === 'ACTIVE') },
                                { id: 'sms', label: 'SMS', color: '#F59E0B', ready: Boolean(phone) },
                                { id: 'email', label: 'Email', color: '#0EA5E9', ready: Boolean(recipientEmail) },
                            ].map((ch) => {
                                const active = outboundChannel === ch.id;
                                return (
                                    <TouchableOpacity
                                        key={ch.id}
                                        onPress={() => {
                                            if (ch.id === 'email' && !recipientEmail) {
                                                Alert.alert("Email Unavailable", "No email address linked to this lead/contact.");
                                                return;
                                            }
                                            setOutboundChannel(ch.id);
                                        }}
                                        style={{
                                            flexDirection: 'row',
                                            alignItems: 'center',
                                            gap: 4,
                                            paddingHorizontal: 10,
                                            paddingVertical: 4,
                                            borderRadius: 8,
                                            opacity: ch.id === 'email' && !recipientEmail ? 0.55 : 1,
                                            backgroundColor: active ? ch.color : (isDark ? 'rgba(255,255,255,0.06)' : '#F1F5F9'),
                                        }}
                                    >
                                        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: active ? '#FFFFFF' : (ch.ready ? '#22C55E' : '#94A3B8') }} />
                                        <Text style={{ fontSize: 11, fontWeight: '800', color: active ? '#FFFFFF' : mutedText }}>{ch.label}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                            <TouchableOpacity
                                onPress={handleOpenTemplates}
                                style={{ marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, backgroundColor: isDark ? 'rgba(37,99,235,0.18)' : '#EFF6FF' }}
                            >
                                <Ionicons name="flash-outline" size={12} color={accentBlue} />
                                <Text style={{ fontSize: 11, fontWeight: '800', color: accentBlue }}>Templates</Text>
                            </TouchableOpacity>
                        </View>
                        {(outboundChannel === 'whatsapp_api' || outboundChannel === 'whatsapp_web') && waAccounts.length > 0 && (
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12, paddingTop: 6, gap: 6 }}>
                                {waAccounts
                                    .filter((a: any) =>
                                        outboundChannel === 'whatsapp_web'
                                            ? String(a.provider || '').toUpperCase() === 'BAILEYS'
                                            : String(a.provider || '').toUpperCase() !== 'BAILEYS'
                                    )
                                    .map((acc: any, idx: number) => {
                                        const accId = String(acc.id || acc._id || acc.phoneNumberId || acc.accountLabel || `wa_${idx}`);
                                        const isSel = accId === selectedAccountId;
                                        const isCoex = String(acc.connectionType || '').toUpperCase() === 'COEXISTENCE';
                                        return (
                                            <TouchableOpacity
                                                key={accId}
                                                onPress={() => setSelectedAccountId(accId)}
                                                style={{
                                                    paddingHorizontal: 8,
                                                    paddingVertical: 3,
                                                    borderRadius: 6,
                                                    borderWidth: 1,
                                                    borderColor: isSel ? (isCoex ? '#0284C7' : accentBlue) : cardBorder,
                                                    backgroundColor: isSel ? (isDark ? 'rgba(37,99,235,0.16)' : (isCoex ? '#E0F2FE' : '#EFF6FF')) : 'transparent',
                                                }}
                                            >
                                                <Text style={{ fontSize: 10, fontWeight: '700', color: isSel ? (isCoex ? '#0369A1' : accentBlue) : mutedText }}>
                                                    From: {isCoex ? '📱 ' : ''}{acc.accountLabel || acc.displayPhoneNumber || acc.provider}
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                            </ScrollView>
                        )}
                    </View>
                )}
                <View style={[styles.inputContainer, { backgroundColor: cardBg, borderTopColor: String(via) === 'Email' ? cardBorder : 'transparent', paddingBottom: Math.max(insets.bottom, 15) }]}>
                    <TouchableOpacity style={[styles.attachBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#EFF6FF', borderColor: cardBorder }]} onPress={handlePickMedia}>
                        <Ionicons name="add" size={22} color={accentBlue} />
                    </TouchableOpacity>
                    
                    <TextInput 
                        style={[styles.input, { backgroundColor: isDark ? (theme.inputBg || '#282828') : '#F1F5F9', color: primaryText }]}
                        value={inputText}
                        onChangeText={setInputText}
                        placeholder={String(via) === 'Email' ? "Write email reply..." : "Type a message..."}
                        placeholderTextColor={mutedText}
                        multiline
                    />

                    <TouchableOpacity 
                        style={[styles.sendBtn, { backgroundColor: '#2563EB' }, !inputText.trim() && { opacity: 0.5 }]} 
                        onPress={handleSendMessage}
                        disabled={!inputText.trim() || sending}
                    >
                        {sending ? (
                            <ActivityIndicator size="small" color="#fff" />
                        ) : (
                            <Ionicons name="send" size={18} color="#fff" />
                        )}
                    </TouchableOpacity>
                </View>
            </KeyboardAvoidingView>

            {/* Quick Template Picker Modal */}
            <Modal visible={templateModalVisible} transparent animationType="slide" onRequestClose={() => setTemplateModalVisible(false)}>
                <Pressable style={actionSheetStyles.modalOverlay} onPress={() => setTemplateModalVisible(false)}>
                    <View style={[actionSheetStyles.sheetContainer, { backgroundColor: cardBg, borderColor: cardBorder, maxHeight: '72%' }]}>
                        <ActionSheetHeader
                            title={outboundChannel === 'sms' ? "DLT SMS Templates" : "WhatsApp Templates"}
                            subtitle="Tap to insert into compose box"
                            accentColor={outboundChannel === 'sms' ? '#F59E0B' : '#22C55E'}
                            icon="flash-outline"
                            onClose={() => setTemplateModalVisible(false)}
                        />
                        <ScrollView style={{ padding: 16 }}>
                            {loadingTemplates ? (
                                <ActivityIndicator size="large" color={accentBlue} style={{ marginVertical: 30 }} />
                            ) : templates.length === 0 ? (
                                <Text style={{ color: mutedText, textAlign: 'center', marginVertical: 24 }}>No templates found for this channel.</Text>
                            ) : (
                                templates.map((tpl: any, idx: number) => {
                                    const bodyText = tpl.body || tpl.content || tpl.text || tpl.components?.find((c: any) => c.type === 'BODY')?.text || '';
                                    const metaTemplateId = tpl.name || tpl._id || tpl.id;
                                    const isMetaApproved = outboundChannel === 'whatsapp_api' && String(tpl.status || '').toUpperCase() === 'APPROVED' && tpl.name;
                                    const interpolated = String(bodyText)
                                        .replace(/\{\{name\}\}/gi, String(participant || 'Client'))
                                        .replace(/\{\{1\}\}/g, String(participant || 'Client'));
                                    return (
                                        <View
                                            key={tpl._id || tpl.id || idx}
                                            style={{ padding: 14, borderRadius: 14, borderWidth: 1, borderColor: cardBorder, marginBottom: 10, gap: 8 }}
                                        >
                                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                                                <Text style={{ fontSize: 14, fontWeight: '800', color: primaryText, flex: 1 }}>{tpl.name || tpl.title || 'Template'}</Text>
                                                {tpl.status ? (
                                                    <Text style={{ fontSize: 10, fontWeight: '800', color: '#059669' }}>{String(tpl.status).toUpperCase()}</Text>
                                                ) : null}
                                            </View>
                                            <Text style={{ fontSize: 12, color: mutedText }} numberOfLines={3}>{bodyText}</Text>
                                            <View style={{ flexDirection: 'row', gap: 8 }}>
                                                <TouchableOpacity
                                                    onPress={() => {
                                                        setInputText(interpolated);
                                                        setTemplateModalVisible(false);
                                                    }}
                                                    style={{ flex: 1, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: cardBorder, alignItems: 'center' }}
                                                >
                                                    <Text style={{ fontSize: 12, fontWeight: '700', color: primaryText }}>Insert Text</Text>
                                                </TouchableOpacity>
                                                {isMetaApproved && phone ? (
                                                    <TouchableOpacity
                                                        onPress={async () => {
                                                            setTemplateModalVisible(false);
                                                            setSending(true);
                                                            try {
                                                                const res = await sendWhatsAppTemplateMessage({
                                                                    mobile: String(phone),
                                                                    type: 'template',
                                                                    templateId: String(metaTemplateId),
                                                                    message: interpolated,
                                                                    language: tpl.language || 'en',
                                                                    channel: outboundChannel,
                                                                    ...(selectedAccountId ? { integrationId: selectedAccountId } : {}),
                                                                });
                                                                if (res?.success) {
                                                                    fetchMessages();
                                                                } else {
                                                                    Alert.alert("Template Send Failed", res?.error || res?.message || "Could not send template.");
                                                                }
                                                            } catch (err: any) {
                                                                Alert.alert("Template Error", err?.response?.data?.error || err?.message || "Failed to send WhatsApp template.");
                                                            } finally {
                                                                setSending(false);
                                                            }
                                                        }}
                                                        style={{ flex: 1, paddingVertical: 8, borderRadius: 8, backgroundColor: '#16A34A', alignItems: 'center' }}
                                                    >
                                                        <Text style={{ fontSize: 12, fontWeight: '800', color: '#FFFFFF' }}>Send Template</Text>
                                                    </TouchableOpacity>
                                                ) : null}
                                            </View>
                                        </View>
                                    );
                                })
                            )}
                        </ScrollView>
                    </View>
                </Pressable>
            </Modal>

            {/* Quick Action Sheet matching Contact Action Hub */}
            <Modal visible={actionSheetVisible} transparent animationType="fade" onRequestClose={() => setActionSheetVisible(false)}>
                <Pressable style={actionSheetStyles.modalOverlay} onPress={() => setActionSheetVisible(false)}>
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
                            title={participantStr}
                            subtitle={`${String(via || 'Conversation')} • ${String(phone || 'No Phone')}`}
                            accentColor={channelMeta.color}
                            icon={channelMeta.icon}
                            onClose={() => setActionSheetVisible(false)}
                            accessibilityLabel="Close conversation actions"
                        />
                        <View style={actionSheetStyles.sheetBody}>
                            <View style={actionSheetStyles.actionGrid}>
                                {!matched && !linkedEntity && (
                                    <ActionGridTile
                                        icon="person-add-outline"
                                        label="Convert to Lead"
                                        color="#2563EB"
                                        loading={isActionLoading}
                                        onPress={() => {
                                            setActionSheetVisible(false);
                                            handleConvertToLead();
                                        }}
                                    />
                                )}
                                <ActionGridTile
                                    icon="attach-outline"
                                    label="Send Attachment"
                                    color="#7C3AED"
                                    onPress={() => {
                                        setActionSheetVisible(false);
                                        handlePickMedia();
                                    }}
                                />
                                <ActionGridTile
                                    icon="refresh-outline"
                                    label="Refresh Thread"
                                    color="#10B981"
                                    onPress={() => {
                                        setActionSheetVisible(false);
                                        fetchMessages();
                                    }}
                                />
                                {Boolean(phone) && (
                                    <ActionGridTile
                                        icon="logo-whatsapp"
                                        label="Phone WhatsApp"
                                        color="#22C55E"
                                        onPress={() => {
                                            setActionSheetVisible(false);
                                            openLocalDeviceChannel('whatsapp', inputText.trim());
                                        }}
                                    />
                                )}
                                {Boolean(recipientEmail) && (
                                    <ActionGridTile
                                        icon="mail-outline"
                                        label="Phone Email"
                                        color="#0EA5E9"
                                        onPress={() => {
                                            setActionSheetVisible(false);
                                            openLocalDeviceChannel('email', inputText.trim());
                                        }}
                                    />
                                )}
                                {Boolean(phone) && (
                                    <ActionGridTile
                                        icon="chatbox-outline"
                                        label="Phone SMS"
                                        color="#F59E0B"
                                        onPress={() => {
                                            setActionSheetVisible(false);
                                            openLocalDeviceChannel('sms', inputText.trim());
                                        }}
                                    />
                                )}
                            </View>
                        </View>
                    </View>
                </Pressable>
            </Modal>

            {/* Image Preview Modal */}
            <Modal visible={!!previewImage} transparent animationType="fade">
                <Pressable style={styles.previewOverlay} onPress={() => setPreviewImage(null)}>
                    <OptimizedImage uri={previewImage || ''} style={styles.fullImage} resizeMode="contain" />
                    <TouchableOpacity style={styles.closePreview} onPress={() => setPreviewImage(null)}>
                        <Ionicons name="close-circle" size={40} color="#fff" />
                    </TouchableOpacity>
                </Pressable>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    heroWrapper: { zIndex: 10 },
    navyHero: {
        backgroundColor: '#0B1E3D',
        paddingHorizontal: 14,
        paddingTop: 6,
        paddingBottom: 14,
        position: 'relative',
        overflow: 'hidden',
    },
    heroGlow: {
        position: 'absolute',
        top: -40,
        right: -30,
        width: 160,
        height: 160,
        borderRadius: 80,
        backgroundColor: 'rgba(59, 130, 246, 0.12)',
    },
    heroTopRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    heroIconBtn: {
        width: 36,
        height: 36,
        borderRadius: 10,
        backgroundColor: 'rgba(255, 255, 255, 0.10)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    heroAvatar: {
        width: 40,
        height: 40,
        borderRadius: 12,
        borderWidth: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    heroAvatarText: { fontSize: 15, fontWeight: '800' },
    heroTitle: { fontSize: 17, fontWeight: '800', color: '#FFFFFF' },
    heroSub: { fontSize: 11, fontWeight: '600', color: '#94A3B8', flexShrink: 1 },
    channelPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
    channelPillText: { fontSize: 10, fontWeight: '800', color: '#FFFFFF' },

    listContent: { padding: 15 },
    messageRow: { marginBottom: 10, flexDirection: 'row', width: '100%' },
    messageRowMe: { justifyContent: 'flex-end' },
    messageRowThem: { justifyContent: 'flex-start' },
    bubble: {
        maxWidth: SCREEN_WIDTH * 0.75,
        paddingHorizontal: 13,
        paddingVertical: 9,
        borderRadius: 16,
    },
    bubbleText: { fontSize: 15, fontWeight: '500', lineHeight: 20 },
    bubbleFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginTop: 4, gap: 5 },
    coexTagRow: { marginBottom: 4 },
    coexTagText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.2 },
    handedOffBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 14,
        paddingVertical: 7,
        borderBottomWidth: 1,
    },
    handedOffBannerText: { flex: 1, fontSize: 11, fontWeight: '700' },
    timeText: { fontSize: 9, fontWeight: '600' },
    aiBadge: { fontSize: 8, fontWeight: '800', color: '#fff', backgroundColor: 'rgba(0,0,0,0.2)', paddingHorizontal: 4, borderRadius: 4 },
    
    inputContainer: { flexDirection: 'row', alignItems: 'center', padding: 10, borderTopWidth: 1 },
    attachBtn: { width: 40, height: 40, borderRadius: 12, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
    input: { flex: 1, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 9, fontSize: 15, maxHeight: 100, marginHorizontal: 8 },
    sendBtn: { width: 40, height: 40, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
    
    mediaContainer: { width: 200, overflow: 'hidden' },
    mediaImage: { width: '100%', height: 150, borderRadius: 12 },
    fileContainer: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 5 },
    fileName: { fontSize: 13, fontWeight: '600', flex: 1 },
    
    emptyContainer: { justifyContent: 'center', alignItems: 'center', marginTop: 60, paddingVertical: 36, paddingHorizontal: 24, borderRadius: 16, borderWidth: 1 },
    previewOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', justifyContent: 'center', alignItems: 'center' },
    fullImage: { width: '100%', height: '100%' },
    closePreview: { position: 'absolute', top: 50, right: 20 },
});
