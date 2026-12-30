import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
    View, Text, StyleSheet, ScrollView, TouchableOpacity,
    TextInput, ActivityIndicator, Alert, Platform, KeyboardAvoidingView, Linking
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ProgressSubmitButton, SquashPressable, TactileSwitch } from '@/components/common/MotionPrimitives';
import { useTheme } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import { useLookup } from "@/context/LookupContext";
import {
    PILOT_LOOKUP_CACHE_SPECS,
    readPilotCacheJson,
    writePilotCacheJson,
} from "@/services/encryptedCacheAdapter";
import { getInventoryById, updateInventory } from "@/services/inventory.service";
import { getSystemSettingsByKey } from "@/services/system-settings.service";
import { addActivity } from "@/services/activities.service";
import {
    getSmsTemplates,
    getWhatsAppTemplates,
    sendEmail,
    sendWhatsAppTemplateMessage,
} from "@/services/communication.service";
import api from "@/services/api";
import { createIdempotencyKey } from "@/services/offlineQueue.service";
import { emitSyncEvent, SyncEvents } from "@/utils/sync-events";
import { buildFeedbackAutomationMessages } from "@/utils/inventoryFeedbackTemplates";
import AsyncStorage from "@react-native-async-storage/async-storage";
import FormHeroHeader from "@/components/form/FormHeroHeader";

const CACHE_KEY_PREFIX = "@cache_inv_feedback_";

function combineFollowUpDueDate(dateStr?: string, timeStr?: string): string {
    const cleanDate = String(dateStr || '').trim();
    if (!cleanDate) return new Date().toISOString();
    const cleanTime = String(timeStr || '10:00').trim();
    const ampmMatch = cleanTime.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    let hh = '10';
    let mm = '00';
    if (ampmMatch) {
        let h = parseInt(ampmMatch[1], 10);
        const m = ampmMatch[2];
        const mer = ampmMatch[3].toUpperCase();
        if (mer === 'PM' && h < 12) h += 12;
        if (mer === 'AM' && h === 12) h = 0;
        hh = String(h).padStart(2, '0');
        mm = m;
    } else {
        const hhmmMatch = cleanTime.match(/^(\d{1,2}):(\d{2})/);
        if (hhmmMatch) {
            hh = String(Math.min(23, Math.max(0, parseInt(hhmmMatch[1], 10)))).padStart(2, '0');
            mm = hhmmMatch[2];
        }
    }
    const isoCandidate = `${cleanDate}T${hh}:${mm}:00+05:30`;
    const parsed = new Date(isoCandidate);
    return Number.isNaN(parsed.getTime()) ? cleanDate : parsed.toISOString();
}

function normalizeFollowUpActionType(raw?: string): string {
    const clean = String(raw || '').trim();
    if (!clean) return 'Call';
    if (/^follow[-\s_]?up$/i.test(clean)) return 'Follow Up';
    if (/^call[-\s_]?back$/i.test(clean)) return 'Call Back';
    if (/^site[-\s_]?visit$/i.test(clean)) return 'Site Visit';
    return clean;
}

export default function InventoryFeedbackScreen() {
    const { id, initialIntent } = useLocalSearchParams<{ id: string, initialIntent?: string }>();
    const router = useRouter();
    const insets = typeof useSafeAreaInsets === 'function' ? useSafeAreaInsets() : { top: 0, bottom: 0, left: 0, right: 0 };
    const { theme } = useTheme();
    const { getLookupValue } = useLookup();
    const getLookupValueRef = useRef(getLookupValue);
    getLookupValueRef.current = getLookupValue;
    const { isAuthenticated, user, sessionGeneration, lastCacheCleanup } = useAuth();
    const userId = user?._id || user?.id ? String(user._id || user.id) : null;
    const cleanupUncertain = lastCacheCleanup?.success === false;

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [saveSuccess, setSaveSuccess] = useState(false);
    const [inventory, setInventory] = useState<any>(null);
    const [masterFields, setMasterFields] = useState<any>(null);
    const [crmWaTemplates, setCrmWaTemplates] = useState<any[]>([]);
    const [metaWaTemplates, setMetaWaTemplates] = useState<any[]>([]);
    const [smsTemplatesList, setSmsTemplatesList] = useState<any[]>([]);
    const [triggersList, setTriggersList] = useState<any[]>([]);
    const activityKeyMapRef = useRef<Record<string, string>>({});

    const [formData, setFormData] = useState({
        selectedOwner: '',
        selectedOwnerRole: '',
        result: '',
        reason: '',
        feedback: '',
        nextActionType: 'Call',
        nextActionDate: '',
        nextActionTime: '10:00',
        markAsSold: false
    });

    const [scheduleFollowUp, setScheduleFollowUp] = useState(false);
    const [activeTriggers, setActiveTriggers] = useState({ whatsapp: true, sms: false, email: false });
    const [channelMessages, setChannelMessages] = useState({ whatsapp: '', sms: '', email: '' });
    const [emailSubject, setEmailSubject] = useState('');
    const [waTemplateName, setWaTemplateName] = useState('property_owner_feedback');
    const [smsTemplateId, setSmsTemplateId] = useState('');
    const [waTemplateComponents, setWaTemplateComponents] = useState<any[]>([]);
    const [previewChannel, setPreviewChannel] = useState<'whatsapp' | 'sms' | 'email'>('whatsapp');

    useEffect(() => {
        const loadData = async () => {
            if (!id) return;
            const cacheKey = `${CACHE_KEY_PREFIX}${id}`;
            const pilotSession = {
                isAuthenticated,
                userId,
                sessionGeneration,
                cleanupUncertain,
            };

            try {
                const [cachedInv, cachedSettingsRes] = await Promise.all([
                    AsyncStorage.getItem(cacheKey),
                    readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.masterFields, pilotSession),
                ]);

                if (cachedInv) setInventory(JSON.parse(cachedInv));
                if (cachedSettingsRes.value) setMasterFields(cachedSettingsRes.value);
                if (cachedInv && cachedSettingsRes.value) setLoading(false);

                const [invSettled, fieldsSettled, waLocalSettled, waMetaSettled, smsTplSettled, triggersSettled] = await Promise.allSettled([
                    getInventoryById(id as string),
                    getSystemSettingsByKey('masterFields'),
                    getSystemSettingsByKey('crm_whatsapp_templates'),
                    getWhatsAppTemplates(),
                    getSmsTemplates(),
                    api.get('/automations/triggers').then((r) => r.data),
                ]);

                const invRes = invSettled.status === 'fulfilled' ? invSettled.value : null;
                const settingsRes = fieldsSettled.status === 'fulfilled' ? fieldsSettled.value : null;
                const invData = invRes?.records?.[0] || invRes?.data || invRes;
                const fields = settingsRes?.value || settingsRes?.data?.value || settingsRes;

                if (waLocalSettled.status === 'fulfilled') {
                    const localList = waLocalSettled.value?.value || waLocalSettled.value?.data?.value || [];
                    if (Array.isArray(localList)) setCrmWaTemplates(localList);
                }
                if (waMetaSettled.status === 'fulfilled') {
                    const rawMeta = waMetaSettled.value;
                    const metaList = Array.isArray(rawMeta) ? rawMeta : (rawMeta?.templates || rawMeta?.data || []);
                    if (Array.isArray(metaList)) setMetaWaTemplates(metaList);
                }
                if (smsTplSettled.status === 'fulfilled') {
                    const rawSms = smsTplSettled.value;
                    const smsList = Array.isArray(rawSms) ? rawSms : (rawSms?.data || rawSms?.templates || []);
                    if (Array.isArray(smsList)) setSmsTemplatesList(smsList);
                }
                if (triggersSettled.status === 'fulfilled') {
                    const rawTrg = triggersSettled.value;
                    const trgList = Array.isArray(rawTrg) ? rawTrg : (rawTrg?.data || []);
                    if (Array.isArray(trgList)) setTriggersList(trgList);
                }

                if (invData) {
                    setInventory(invData);
                    AsyncStorage.setItem(cacheKey, JSON.stringify(invData)).catch(() => {});
                }
                if (fields) {
                    setMasterFields(fields);
                    writePilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.masterFields, fields, pilotSession).catch(() => {});
                }

                // Default Triggers from Global Settings (matching Web CRM InventoryFeedbackModal)
                const savedTriggers = fields?.triggers?.['Feedback Received'];
                const globalTriggers = savedTriggers
                    ? { whatsapp: false, sms: false, email: false, ...savedTriggers }
                    : { whatsapp: true, sms: false, email: false };
                setActiveTriggers(globalTriggers);

                let initialOwner = '', initialRole = '';
                if (invData?.owners?.length > 0) {
                    initialOwner = invData.owners[0].name || invData.owners[0].fullName || invData.ownerName || '';
                    initialRole = 'Owner';
                } else if (invData?.ownerName) {
                    initialOwner = invData.ownerName;
                    initialRole = 'Owner';
                } else if (invData?.associatedContact) {
                    initialOwner = invData.associatedContact;
                    initialRole = 'Associate';
                }

                const tomorrow = new Date();
                tomorrow.setDate(tomorrow.getDate() + 1);
                const dateStr = tomorrow.toISOString().split('T')[0];

                let initialResult = '', initialReason = '';
                if (initialIntent) {
                    initialResult = 'Interested / Warm';
                    if (initialIntent === 'Sell') initialReason = 'For Sale';
                    else if (initialIntent === 'Rent') initialReason = 'For Rent';
                    else if (initialIntent === 'Lease') initialReason = 'For Lease';
                }

                setFormData(prev => ({
                    ...prev,
                    selectedOwner: prev.selectedOwner || initialOwner,
                    selectedOwnerRole: prev.selectedOwnerRole || initialRole,
                    result: prev.result || initialResult,
                    reason: prev.reason || initialReason,
                    nextActionDate: prev.nextActionDate || dateStr
                }));

            } catch (error) {
                console.warn("Error loading feedback data:", error);
            } finally {
                setLoading(false);
            }
        };

        loadData();
    }, [id, isAuthenticated, userId, sessionGeneration, cleanupUncertain]);

    // Effect 1: Apply Outcome/Reason Rules ONLY when Outcome, Reason, or MasterFields changes.
    // Never runs when the user manually flips the Follow-up Switch or edits date/time/triggers!
    useEffect(() => {
        if (!formData.result || !inventory) return;
        const rule = masterFields?.feedbackRules?.[formData.result]?.[formData.reason] || {};

        if (rule.sendWhatsapp !== undefined || rule.sendSms !== undefined || rule.sendEmail !== undefined) {
            setActiveTriggers(prev => ({
                ...prev,
                whatsapp: rule.sendWhatsapp ?? prev.whatsapp,
                sms: rule.sendSms ?? prev.sms,
                email: rule.sendEmail ?? prev.email
            }));
        } else if (rule.sendMsg === false) {
            setActiveTriggers({ whatsapp: false, sms: false, email: false });
        }

        if (rule.inventoryStatus === 'InActive') {
            setFormData(prev => ({ ...prev, markAsSold: true }));
        } else if (rule.inventoryStatus === 'Active') {
            setFormData(prev => ({ ...prev, markAsSold: false }));
        }

        // Auto Follow-up Default Logic (matching Web CRM InventoryFeedbackModal)
        const followUpOutcomes = ['Follow Up', 'Interested', 'Call Back', 'Budget Issue', 'Need Time', 'Rescheduled', 'Interested / Warm', 'Interested / Hot', 'Request Call Back'];
        if (rule.actionType === 'None') {
            setScheduleFollowUp(false);
        } else if (rule.actionType) {
            setScheduleFollowUp(true);
            setFormData(prev => ({ ...prev, nextActionType: rule.actionType }));
        } else if (followUpOutcomes.includes(formData.result) || (formData.result === 'Not Interested' && formData.reason === 'Not Selling but Buying')) {
            setScheduleFollowUp(true);
        } else if (formData.result === 'Not Interested' || formData.result === 'Wrong Number / Invalid') {
            setScheduleFollowUp(false);
        }
    }, [formData.result, formData.reason, inventory, masterFields]);

    // Effect 2: Keep automation preview channel valid when triggers change
    useEffect(() => {
        if (activeTriggers[previewChannel]) return;
        if (activeTriggers.whatsapp) setPreviewChannel('whatsapp');
        else if (activeTriggers.sms) setPreviewChannel('sms');
        else if (activeTriggers.email) setPreviewChannel('email');
    }, [activeTriggers, previewChannel]);

    // Effect 3: Rebuild interpolated message previews cleanly without touching Switch/Trigger state
    useEffect(() => {
        if (formData.result && inventory) {
            const built = buildFeedbackAutomationMessages(
                {
                    inventory,
                    selectedOwner: formData.selectedOwner,
                    result: formData.result,
                    reason: formData.reason,
                    nextActionType: formData.nextActionType,
                    nextActionDate: formData.nextActionDate,
                    nextActionTime: formData.nextActionTime,
                    scheduleFollowUp,
                    employeeName: user?.fullName || user?.name || 'Your Agent',
                    employeeMobile: user?.mobile || user?.phone || 'our support team',
                    getLookupValue: getLookupValueRef.current,
                },
                {
                    crmWaTemplates,
                    metaWaTemplates,
                    smsTemplatesList,
                    triggersList,
                    masterFields,
                }
            );

            setChannelMessages(built.channelMessages);
            setEmailSubject(built.emailSubject);
            setWaTemplateName(built.waTemplateName);
            setSmsTemplateId(built.smsTemplateId);
            setWaTemplateComponents(built.waTemplateComponents);
        }
    }, [
        formData.result,
        formData.reason,
        formData.selectedOwner,
        formData.nextActionType,
        formData.nextActionDate,
        formData.nextActionTime,
        scheduleFollowUp,
        inventory,
        masterFields,
        crmWaTemplates,
        metaWaTemplates,
        smsTemplatesList,
        triggersList,
        user?.fullName,
        user?.name,
        user?.mobile,
        user?.phone,
    ]);

    const ownersList: Array<{
        contactId?: string;
        leadId?: string;
        name: string;
        role: string;
        label: string;
        mobile?: string;
        email?: string;
    }> = [];
    const addUniqueEntry = (
        name: string,
        role: string,
        mobile?: string,
        email?: string,
        contactId?: string,
        leadId?: string
    ) => {
        const cleanName = String(name || '').trim();
        if (!cleanName || cleanName === 'undefined' || cleanName === 'null') return;
        const cleanCid = contactId ? String(contactId).trim() : undefined;
        const cleanLid = leadId ? String(leadId).trim() : undefined;
        const existing = ownersList.find(
            o => (cleanCid && o.contactId === cleanCid) || o.name.toLowerCase() === cleanName.toLowerCase()
        );
        if (!existing) {
            ownersList.push({
                contactId: cleanCid,
                leadId: cleanLid,
                name: cleanName,
                role,
                label: `${cleanName} (${role})`,
                mobile,
                email
            });
        } else {
            if (!existing.contactId && cleanCid) existing.contactId = cleanCid;
            if (!existing.leadId && cleanLid) existing.leadId = cleanLid;
            if (!existing.mobile && mobile) existing.mobile = mobile;
            if (!existing.email && email) existing.email = email;
        }
    };

    if (inventory) {
        if (inventory.owners && Array.isArray(inventory.owners)) {
            inventory.owners.forEach((o: any) => {
                if (!o) return;
                const oName = [o.name, o.surname].filter(Boolean).join(' ').trim() || o.fullName || o.ownerName;
                const cid = typeof o === 'string' ? o : (o._id || o.id);
                addUniqueEntry(
                    oName,
                    o.role || 'Owner',
                    o.phones?.[0]?.number || o.phone || o.mobile,
                    o.emails?.[0]?.address || o.email,
                    cid,
                    o.leadId
                );
            });
        }
        addUniqueEntry(inventory.ownerName, 'Owner', inventory.ownerPhone, inventory.ownerEmail, inventory.ownerId, inventory.leadId);
        
        if (inventory.associates && Array.isArray(inventory.associates)) {
            inventory.associates.forEach((a: any) => {
                if (!a) return;
                const cObj = a.contact && typeof a.contact === 'object' ? a.contact : null;
                const aName = [cObj?.name, cObj?.surname].filter(Boolean).join(' ').trim() || a.name || cObj?.fullName || a.fullName;
                const cid = cObj?._id || cObj?.id || (typeof a.contact === 'string' ? a.contact : undefined) || a._id || a.id;
                addUniqueEntry(
                    aName,
                    a.relationship || a.role || 'Associate',
                    a.mobile || a.phone || cObj?.phones?.[0]?.number || cObj?.mobile,
                    a.email || cObj?.emails?.[0]?.address || cObj?.email,
                    cid,
                    cObj?.leadId || a.leadId
                );
            });
        }
        addUniqueEntry(inventory.associatedContact, 'Associate', inventory.associatedPhone, inventory.associatedEmail);
    }

    const handleSave = async () => {
        if (ownersList.length > 0 && !formData.selectedOwner) {
            Alert.alert("Required", "Please select a contact person.");
            return;
        }
        if (!formData.result) {
            Alert.alert("Required", "Please select an outcome.");
            return;
        }

        const reasons = masterFields?.feedbackReasons?.[formData.result];
        if (reasons?.length > 0 && !formData.reason) {
            Alert.alert("Required", "Please select a specific reason.");
            return;
        }

        setSaving(true);
        try {
            const now = new Date();
            const dateStr = now.toISOString();
            
            let hours = now.getHours();
            const ampm = hours >= 12 ? 'PM' : 'AM';
            hours = hours % 12;
            hours = hours ? hours : 12;
            const minutes = String(now.getMinutes()).padStart(2, '0');
            const timeStr = `${hours}:${minutes} ${ampm}`;

            let newRemark = `${formData.result}`;
            if (formData.reason) newRemark += ` (${formData.reason})`;
            if (formData.feedback) newRemark += `: ${formData.feedback}`;

            let newStatus = inventory.status;
            if (formData.markAsSold) {
                if (String(formData.reason).toLowerCase().includes('sold')) newStatus = 'Sold Out';
                else if (String(formData.reason).toLowerCase().includes('rent')) newStatus = 'Rented Out';
                else newStatus = 'Inactive';
            } else {
                newStatus = 'Active';
            }

            const interactionActor = formData.selectedOwner ? `${formData.selectedOwner} (${formData.selectedOwnerRole})` : 'Mobile User';
            
            const matchedOwnerForSave = ownersList.find(o => o.name === formData.selectedOwner) || ownersList[0];
            const selectedMobile = matchedOwnerForSave?.mobile || inventory?.ownerPhone || inventory?.associatedPhone || '';
            const selectedEmail = matchedOwnerForSave?.email || inventory?.ownerEmail || inventory?.associatedEmail || '';

            const newInteraction = {
                note: `${formData.result}${formData.reason ? ` (${formData.reason})` : ''} - ${formData.feedback || 'No additional notes'}`,
                actor: formData.selectedOwner || 'Mobile User',
                details: { 
                    result: formData.result, 
                    outcome: formData.result,
                    reason: formData.reason,
                    specificReason: formData.reason,
                    feedback: formData.feedback,
                    owner: formData.selectedOwner,
                    ownerRole: formData.selectedOwnerRole,
                    ownerId: matchedOwnerForSave?.contactId,
                    mobile: selectedMobile,
                    email: selectedEmail
                }
            };

            const statusId = (typeof newStatus === 'object' && newStatus !== null) ? (newStatus as any)._id : newStatus;

            const updates: any = {
                remarks: `${formData.result}${formData.reason ? ` (${formData.reason})` : ''}: ${formData.feedback || ''}`,
                status: statusId,
                interactions: [newInteraction],
                lastContactedAt: new Date().toISOString(),
                lastContactDate: new Date().toLocaleDateString('en-GB'),
                lastContactUser: 'You'
            };

            if (initialIntent && (formData.result.includes('Interested') || formData.result === 'Interested')) {
                let newIntents = [...(inventory.intent || [])].map((i: any) => (i && typeof i === 'object' ? i.lookup_value : i));
                if (!newIntents.includes(initialIntent)) {
                    newIntents.push(initialIntent);
                    updates.intent = newIntents;
                }
            }
            
            if (scheduleFollowUp && formData.nextActionDate) {
                updates.followUpDate = `${formData.nextActionDate}T${formData.nextActionTime || '10:00'}:00`;
            }

            const response = await updateInventory(id as string, updates);
            const isSuccess = response?.success === true || response?._id || response?.id;

            if (isSuccess) {
                // Log and Dispatch communication activities
                const activeChannels = Object.entries(activeTriggers).filter(([_, active]) => active).map(([key]) => key);
                
                // Try to find the correct phone number
                let recipientPhone = selectedMobile;
                const matchedOwner = matchedOwnerForSave;
                const unitLabel = inventory.unitNo || inventory.unitNumber || String(id);
                const relatedToEntities: Array<{ id: string; name: string; model: string; mobile?: string }> = [
                    { id: String(inventory._id || id), name: unitLabel, model: 'Inventory' }
                ];
                const contactIdsToNotify: string[] = [];
                const leadIdsToNotify: string[] = [];
                const orderedOwners = matchedOwner
                    ? [matchedOwner, ...ownersList.filter(o => o !== matchedOwner)]
                    : ownersList;
                for (const entry of orderedOwners) {
                    if (entry.contactId && !relatedToEntities.some(r => String(r.id) === String(entry.contactId))) {
                        relatedToEntities.push({
                            id: String(entry.contactId),
                            name: entry.name,
                            model: 'Contact',
                            ...(entry.mobile ? { mobile: entry.mobile } : {}),
                        });
                        contactIdsToNotify.push(String(entry.contactId));
                    }
                    if (entry.leadId && !relatedToEntities.some(r => String(r.id) === String(entry.leadId))) {
                        relatedToEntities.push({
                            id: String(entry.leadId),
                            name: entry.name,
                            model: 'Lead',
                            ...(entry.mobile ? { mobile: entry.mobile } : {}),
                        });
                        leadIdsToNotify.push(String(entry.leadId));
                    }
                }
                const activityParticipants = [
                    {
                        name: formData.selectedOwner || matchedOwner?.name || 'Owner',
                        ...(recipientPhone ? { mobile: recipientPhone } : {}),
                        ...(selectedEmail ? { email: selectedEmail } : {}),
                    },
                ];

                for (const channel of activeChannels) {
                    const activityType = channel === 'whatsapp' ? 'WhatsApp' : channel === 'sms' ? 'SMS' : 'Email';
                    const messageContent = channelMessages[channel as keyof typeof channelMessages];
                    
                    let dispatchSuccess = false;
                    let errorMsg = '';

                    // Attempt actual physical dispatch matching Web CRM communicationDispatcher
                    if (channel === 'whatsapp' && recipientPhone) {
                        try {
                            await sendWhatsAppTemplateMessage({
                                mobile: recipientPhone,
                                message: messageContent,
                                type: waTemplateName ? 'template' : 'text',
                                ...(waTemplateName
                                    ? {
                                          templateId: waTemplateName,
                                          templateComponents: waTemplateComponents,
                                          ...(waTemplateName === 'property_owner_feedback'
                                              ? { headerImageUrl: '/uploads/whatsapp_feedback_header.jpg' }
                                              : {}),
                                      }
                                    : {}),
                            });
                            dispatchSuccess = true;
                        } catch (e: any) {
                            console.warn('Physical WhatsApp dispatch failed:', e);
                            errorMsg = e?.response?.data?.message || e?.response?.data?.error || e?.message || 'WhatsApp dispatch failed';
                        }
                    } else if (channel === 'sms' && recipientPhone) {
                        try {
                            await api.post('/sms-gateway/send', {
                                recipients: [{ phone: recipientPhone }],
                                content: {
                                    body: messageContent,
                                    ...(smsTemplateId ? { templateId: smsTemplateId } : {}),
                                },
                            });
                            dispatchSuccess = true;
                        } catch (e: any) {
                            console.warn('Physical SMS dispatch failed:', e);
                            errorMsg = e?.response?.data?.message || e?.response?.data?.error || e?.message || 'SMS dispatch failed';
                        }
                    } else if (channel === 'email') {
                        const recipientEmail =
                            matchedOwner?.email ||
                            inventory?.ownerEmail ||
                            inventory?.associatedEmail ||
                            '';
                        if (recipientEmail) {
                            try {
                                await sendEmail({
                                    to: recipientEmail,
                                    subject: emailSubject || `Update regarding Unit ${inventory?.unitNo || inventory?.unitNumber || id}`,
                                    body: messageContent,
                                    entityId: id as string,
                                    entityType: 'Inventory',
                                });
                                dispatchSuccess = true;
                            } catch (e: any) {
                                console.warn('Physical email dispatch failed:', e);
                                errorMsg = e?.response?.data?.message || e.message || 'Email dispatch failed';
                            }
                        } else {
                            errorMsg = 'No recipient email address on record';
                        }
                    } else {
                        errorMsg = `No ${channel} recipient contact details available`;
                    }

                    const channelKeySlot = `ch_${channel}`;
                    if (!activityKeyMapRef.current[channelKeySlot]) {
                        activityKeyMapRef.current[channelKeySlot] = createIdempotencyKey(`inv_fb_${channel}`);
                    }
                    await addActivity({
                        type: activityType,
                        subject: `${dispatchSuccess ? '✅' : '❌'} ${activityType} ${dispatchSuccess ? 'Sent' : 'Failed'}: ${formData.result}`,
                        status: dispatchSuccess ? 'Completed' : 'Pending',
                        priority: 'Normal',
                        entityType: 'Inventory',
                        entityId: id,
                        ...(userId ? { assignedTo: userId } : {}),
                        dueDate: new Date().toISOString(),
                        relatedTo: relatedToEntities,
                        participants: activityParticipants,
                        description: dispatchSuccess 
                            ? `Auto ${activityType} dispatched to ${formData.selectedOwner}: ${messageContent}` 
                            : `${activityType} dispatch failed: ${errorMsg}`,
                        details: {
                            feedback: formData.result,
                            outcome: formData.result,
                            specificReason: formData.reason,
                            message: messageContent,
                            project: inventory.projectName,
                            block: inventory.block,
                            unitNo: unitLabel,
                            inventoryId: String(inventory._id || id),
                            formSource: 'InventoryFeedbackForm',
                            dispatchSuccess,
                        }
                    }, { idempotencyKey: activityKeyMapRef.current[channelKeySlot] })
                        .then(() => { delete activityKeyMapRef.current[channelKeySlot]; })
                        .catch(e => console.warn("Failed to log activity", e));
                }

                // Log Follow-up activity
                if (scheduleFollowUp) {
                    const followupSlot = 'followup';
                    if (!activityKeyMapRef.current[followupSlot]) {
                        activityKeyMapRef.current[followupSlot] = createIdempotencyKey('inv_fb_followup');
                    }
                    const followUpType = normalizeFollowUpActionType(formData.nextActionType);
                    const followUpDueDate = combineFollowUpDueDate(formData.nextActionDate, formData.nextActionTime);
                    await addActivity({
                        type: followUpType,
                        subject: `Follow-up: ${followUpType} for Unit ${unitLabel}`,
                        status: 'Pending',
                        priority: 'High',
                        entityType: 'Inventory',
                        entityId: id,
                        ...(userId ? { assignedTo: userId } : {}),
                        dueDate: followUpDueDate,
                        dueTime: formData.nextActionTime,
                        relatedTo: relatedToEntities,
                        participants: activityParticipants,
                        description: `Follow up with ${formData.selectedOwner || 'Owner'} regarding Unit ${unitLabel}${inventory.projectName ? ` (${inventory.projectName})` : ''}${formData.feedback ? ` - ${formData.feedback}` : ''}`,
                        details: {
                            agenda: `${followUpType} to discuss ${formData.result}${formData.reason ? ` (${formData.reason})` : ''}`,
                            outcome: formData.result,
                            specificReason: formData.reason,
                            feedback: formData.feedback,
                            project: inventory.projectName,
                            block: inventory.block,
                            unitNo: unitLabel,
                            inventoryId: String(inventory._id || id),
                            scheduledFor: 'Follow Up',
                            formSource: 'InventoryFeedbackForm',
                        }
                    }, { idempotencyKey: activityKeyMapRef.current[followupSlot] })
                        .then(() => { delete activityKeyMapRef.current[followupSlot]; })
                        .catch(e => console.warn("Failed to log follow-up", e));
                }

                AsyncStorage.removeItem(`${CACHE_KEY_PREFIX}${id}`).catch(() => {});
                emitSyncEvent(SyncEvents.INVENTORY_UPDATED, {
                    id: String(id),
                    entityId: String(id),
                    feedbackSaved: true,
                    contactIds: contactIdsToNotify,
                    leadIds: leadIdsToNotify,
                });
                emitSyncEvent(SyncEvents.ACTIVITY_COMPLETED, {
                    entityId: String(id),
                    contactIds: contactIdsToNotify,
                    leadIds: leadIdsToNotify,
                    formSource: 'InventoryFeedbackForm',
                });
                for (const cid of contactIdsToNotify) {
                    emitSyncEvent(SyncEvents.CONTACT_UPDATED, { id: cid, entityId: cid });
                }
                for (const lid of leadIdsToNotify) {
                    emitSyncEvent(SyncEvents.LEAD_UPDATED, { id: lid, entityId: lid });
                }

                setSaveSuccess(true);
                Alert.alert("Success", "Feedback and automated activities recorded", [
                    { text: "OK", onPress: () => router.canGoBack() ? router.back() : router.replace("/(tabs)/inventory") }
                ]);
            } else {
                throw new Error("Backend failed to confirm save.");
            }
        } catch (error: any) {
            console.error("Error saving feedback:", error);
            const isLock = error?.response?.status === 503 && (error?.response?.data?.error === 'INVENTORY_WRITE_LOCK_ACTIVE' || error?.response?.data?.code === 'INVENTORY_WRITE_LOCK_ACTIVE');
            Alert.alert(isLock ? "Maintenance Mode" : "Save Error", isLock ? (error?.response?.data?.message || "Inventory maintenance in progress. Please try again later.") : (error.response?.data?.error || error.message || "Failed to save feedback."));
        } finally {
            setSaving(false);
        }
    };

    const accentBlue = theme.background === '#121212' || theme.background === '#0F172A' ? '#60A5FA' : '#2563EB';

    if (loading) {
        return (
            <View style={[styles.center, { backgroundColor: theme.background }]}>
                <ActivityIndicator size="large" color={accentBlue} />
            </View>
        );
    }

    const outcomeOptions = masterFields?.propertyOwnerFeedback || [];
    const reasonOptions = masterFields?.feedbackReasons?.[formData.result] || [];
    
    const showDealButton = (formData.result.includes('Interested') || formData.result === 'Interested') &&
        ['For Sale', 'For Rent', 'For Lease', 'Sell & Buy (Re-invest)', 'Ready to Sell Now', 'High Intent (Urgent)', 'Wants to Buy (Invest)'].includes(formData.reason);

    const showLeadButton = ((formData.result.includes('Interested') || formData.result === 'Interested') && ['Wants to Buy (Invest)', 'Sell & Buy (Re-invest)'].includes(formData.reason)) ||
        (formData.result === 'Not Interested' && formData.reason === 'Not Selling but Buying');

    // Target Status UI
    const rule = masterFields?.feedbackRules?.[formData.result]?.[formData.reason] || {};
    const isInactiveManual = formData.markAsSold;
    const isInactiveResult = ['Not Interested', 'Wrong Number / Invalid'].includes(formData.result);
    const isInactive = rule.inventoryStatus === 'InActive' || isInactiveManual || isInactiveResult;
    const targetStatusLabel = isInactive ? 'Inactive' : 'Active';
    const targetStatusColor = isInactive ? '#64748B' : '#10B981';

    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            <FormHeroHeader
                title="Log Interaction"
                subtitle={inventory ? `Unit #${inventory.unitNo || id}` : "Owner Follow-Up & Feedback"}
                badgeLabel="FEEDBACK"
                onBack={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/inventory")}
                bottomContent={
                    <View style={styles.heroQuickRow}>
                        <View style={styles.heroQuickItemWrap}>
                            <TouchableOpacity
                                onPress={() => {
                                    const selected = ownersList.find(o => o.name === formData.selectedOwner);
                                    const telNumber = selected?.mobile || inventory?.ownerPhone || inventory?.associatedPhone || "";
                                    if (!telNumber) {
                                        Alert.alert("Unavailable", `No phone number available for ${formData.selectedOwner || "owner"}.`);
                                        return;
                                    }
                                    Linking.openURL(`tel:${String(telNumber).replace(/[^\d+]/g, "")}`);
                                }}
                                style={styles.heroQuickBtn}
                            >
                                <Ionicons name="call" size={16} color="#10B981" />
                                <Text style={styles.heroQuickText}>Call Owner</Text>
                            </TouchableOpacity>
                        </View>
                        <SquashPressable
                            onPress={() => setActiveTriggers(p => ({...p, whatsapp: !p.whatsapp}))}
                            containerStyle={styles.heroQuickItemWrap}
                            style={[styles.heroQuickBtn, activeTriggers.whatsapp && { backgroundColor: '#25D366', borderColor: '#25D366' }]}
                        >
                            <Ionicons name="logo-whatsapp" size={16} color={activeTriggers.whatsapp ? "#fff" : "#34D399"} />
                            <Text style={[styles.heroQuickText, activeTriggers.whatsapp && { color: "#fff" }]}>WhatsApp</Text>
                        </SquashPressable>
                        <SquashPressable
                            onPress={() => setActiveTriggers(p => ({...p, sms: !p.sms}))}
                            containerStyle={styles.heroQuickItemWrap}
                            style={[styles.heroQuickBtn, activeTriggers.sms && { backgroundColor: '#3B82F6', borderColor: '#3B82F6' }]}
                        >
                            <Ionicons name="chatbubble" size={16} color={activeTriggers.sms ? "#fff" : "#60A5FA"} />
                            <Text style={[styles.heroQuickText, activeTriggers.sms && { color: "#fff" }]}>SMS</Text>
                        </SquashPressable>
                        <SquashPressable
                            onPress={() => setActiveTriggers(p => ({...p, email: !p.email}))}
                            containerStyle={styles.heroQuickItemWrap}
                            style={[styles.heroQuickBtn, activeTriggers.email && { backgroundColor: '#F97316', borderColor: '#F97316' }]}
                        >
                            <Ionicons name="mail" size={16} color={activeTriggers.email ? "#fff" : "#FDBA74"} />
                            <Text style={[styles.heroQuickText, activeTriggers.email && { color: "#fff" }]}>Email</Text>
                        </SquashPressable>
                    </View>
                }
            />

            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                keyboardVerticalOffset={Platform.OS === 'ios' ? 16 : 0}
                style={{ flex: 1 }}
            >
                <ScrollView
                    style={{ flex: 1 }}
                    contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(insets.bottom, 16) + 32 }]}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                >
                    {/* Action Buttons dynamically showing based on intent */}
                    {(showDealButton || showLeadButton) && (
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
                            {showDealButton && (
                                <TouchableOpacity
                                    onPress={() => router.push({ pathname: "/add-deal", params: { inventoryId: String(id || ""), projectName: String(inventory?.projectName || ""), unitNo: String(inventory?.unitNo || inventory?.unitNumber || "") } })}
                                    style={[styles.actionBadge, { backgroundColor: '#4F46E5' }]}
                                >
                                    <Ionicons name="hand-right" size={16} color="#fff" />
                                    <Text style={styles.actionBadgeText}>Create Deal</Text>
                                </TouchableOpacity>
                            )}
                            {showLeadButton && (
                                <TouchableOpacity
                                    onPress={() => router.push({ pathname: "/add-lead", params: { inventoryId: String(id || ""), projectName: String(inventory?.projectName || "") } })}
                                    style={[styles.actionBadge, { backgroundColor: '#059669' }]}
                                >
                                    <Ionicons name="person-add" size={16} color="#fff" />
                                    <Text style={styles.actionBadgeText}>Create Lead</Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    )}

                    <View style={[styles.infoCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                            <View style={{ flex: 1, flexShrink: 1 }}>
                                <Text style={[styles.unitLabel, { color: theme.textLight }]}>PROPERTY INFO</Text>
                                <Text style={[styles.unitValue, { color: theme.text }]}>Unit {inventory?.unitNumber || inventory?.unitNo || "N/A"} - {inventory?.projectName || inventory?.area || "Unknown Project"}</Text>
                            </View>
                            <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
                                <Text style={[styles.unitLabel, { color: theme.textLight }]}>TARGET STATUS</Text>
                                <View style={[styles.statusBadge, { borderColor: targetStatusColor, backgroundColor: targetStatusColor + '20' }]}>
                                    <View style={[styles.statusDot, { backgroundColor: targetStatusColor }]} />
                                    <Text style={{ color: targetStatusColor, fontSize: 12, fontWeight: '700' }}>{targetStatusLabel}</Text>
                                </View>
                            </View>
                        </View>
                    </View>

                    {/* Contact Selection */}
                    <Text style={[styles.sectionTitle, { color: theme.textLight }]}>CONTACT PERSON</Text>
                    <View style={styles.pillsRow}>
                        {ownersList.map((o, idx) => (
                            <TouchableOpacity key={idx} onPress={() => setFormData({ ...formData, selectedOwner: o.name, selectedOwnerRole: o.role })}
                                style={[styles.pill, { backgroundColor: formData.selectedOwner === o.name ? '#2563EB20' : theme.card, borderColor: formData.selectedOwner === o.name ? '#2563EB' : theme.border }]}>
                                <Text style={[styles.pillText, { color: formData.selectedOwner === o.name ? accentBlue : theme.textLight }]}>{o.name} ({o.role})</Text>
                            </TouchableOpacity>
                        ))}
                    </View>

                    {/* Outcome */}
                    <Text style={[styles.sectionTitle, { color: theme.textLight }]}>OUTCOME</Text>
                    <View style={styles.pillsRow}>
                        {outcomeOptions.map((opt: string) => (
                            <TouchableOpacity key={opt} onPress={() => setFormData({ ...formData, result: opt, reason: '' })}
                                style={[styles.pill, { backgroundColor: formData.result === opt ? '#2563EB20' : theme.card, borderColor: formData.result === opt ? '#2563EB' : theme.border }]}>
                                <Text style={[styles.pillText, { color: formData.result === opt ? accentBlue : theme.textLight }]}>{opt}</Text>
                            </TouchableOpacity>
                        ))}
                    </View>

                    {/* Specific Reason */}
                    {reasonOptions.length > 0 && (
                        <View>
                            <Text style={[styles.sectionTitle, { color: theme.textLight }]}>SPECIFIC REASON</Text>
                            <View style={styles.pillsRow}>
                                {reasonOptions.map((opt: string) => (
                                    <TouchableOpacity key={opt} onPress={() => {
                                            const isInactive = masterFields?.feedbackRules?.[formData.result]?.[opt]?.inventoryStatus === 'InActive';
                                            setFormData({ ...formData, reason: opt, markAsSold: isInactive });
                                        }}
                                        style={[styles.pillSmall, { backgroundColor: formData.reason === opt ? '#F59E0B20' : theme.card, borderColor: formData.reason === opt ? '#F59E0B' : theme.border }]}>
                                        <Text style={[styles.pillTextSmall, { color: formData.reason === opt ? '#F59E0B' : theme.textLight }]}>{opt}</Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                        </View>
                    )}

                    {formData.markAsSold && (
                        <View style={[styles.alertCard, { backgroundColor: '#F0F9FF', borderColor: '#BBF7D0' }]}>
                            <Ionicons name="information-circle" size={20} color="#0EA5E9" />
                            <Text style={styles.alertText}>
                                {String(formData.reason).toLowerCase().includes('sold') || String(formData.reason).toLowerCase().includes('rent')
                                    ? `Setting status to ${String(formData.reason).toLowerCase().includes('sold') ? 'Sold Out' : 'Rented Out'} automatically.`
                                    : `Marking property as InActive based on feedback outcome.`}
                            </Text>
                        </View>
                    )}

                    {/* Automation Preview */}
                    {(activeTriggers.whatsapp || activeTriggers.sms || activeTriggers.email) && (
                        <View style={{ marginTop: 24 }}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                                <Text style={[styles.sectionTitle, { marginTop: 0 }]}>AUTOMATION PREVIEW</Text>
                                <View style={{ flexDirection: 'row', gap: 4, backgroundColor: theme.card, padding: 4, borderRadius: 16 }}>
                                    {activeTriggers.whatsapp && <TouchableOpacity onPress={() => setPreviewChannel('whatsapp')} style={[styles.previewTab, previewChannel === 'whatsapp' && { backgroundColor: theme.background }]}><Ionicons name="logo-whatsapp" size={14} color={previewChannel === 'whatsapp' ? '#25D366' : theme.textLight} /></TouchableOpacity>}
                                    {activeTriggers.sms && <TouchableOpacity onPress={() => setPreviewChannel('sms')} style={[styles.previewTab, previewChannel === 'sms' && { backgroundColor: theme.background }]}><Ionicons name="chatbubble" size={14} color={previewChannel === 'sms' ? '#3B82F6' : theme.textLight} /></TouchableOpacity>}
                                    {activeTriggers.email && <TouchableOpacity onPress={() => setPreviewChannel('email')} style={[styles.previewTab, previewChannel === 'email' && { backgroundColor: theme.background }]}><Ionicons name="mail" size={14} color={previewChannel === 'email' ? '#F97316' : theme.textLight} /></TouchableOpacity>}
                                </View>
                            </View>
                            <TextInput
                                style={[styles.textArea, { backgroundColor: theme.card, borderColor: theme.border, color: theme.text, height: 80, fontSize: 13 }]}
                                multiline
                                value={channelMessages[previewChannel]}
                                onChangeText={(t) => setChannelMessages(p => ({ ...p, [previewChannel]: t }))}
                            />
                            <Text style={{ fontSize: 10, color: theme.textLight, marginTop: 4 }}>This message will be dispatched automatically on save.</Text>
                        </View>
                    )}

                    {/* Notes */}
                    <Text style={[styles.sectionTitle, { color: theme.textLight }]}>ADDITIONAL NOTES</Text>
                    <TextInput
                        style={[styles.textArea, { backgroundColor: theme.card, borderColor: theme.border, color: theme.text }]}
                        placeholder="Enter any internal notes..."
                        placeholderTextColor={theme.textLight}
                        multiline
                        numberOfLines={4}
                        value={formData.feedback}
                        onChangeText={(text) => setFormData({ ...formData, feedback: text })}
                    />

                    {/* Follow-up */}
                    <View style={styles.switchRow}>
                        <TouchableOpacity
                            activeOpacity={0.7}
                            onPress={() => setScheduleFollowUp(prev => !prev)}
                            style={{ flex: 1, paddingVertical: 4 }}
                        >
                            <Text style={[styles.switchLabel, { color: theme.text }]}>Schedule Follow-up?</Text>
                        </TouchableOpacity>
                        <TactileSwitch
                            testID="schedule-followup-switch"
                            accessibilityLabel="Schedule Follow-up"
                            value={scheduleFollowUp}
                            onValueChange={(nextVal) => setScheduleFollowUp(Boolean(nextVal))}
                            trackColor={{ false: '#CBD5E1', true: '#2563EB' }}
                            thumbColor="#FFFFFF"
                        />
                    </View>

                    {scheduleFollowUp && (
                        <View style={[styles.followUpBox, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.unitLabel, { color: theme.textLight }]}>ACTION TYPE</Text>
                            <View style={styles.pillsRow}>
                                {((Array.isArray(masterFields?.followUpActions) && masterFields.followUpActions.length > 0)
                                    ? masterFields.followUpActions.map((a: any) =>
                                          typeof a === 'object' ? (a.lookup_value || a.name || a.label || String(a._id || '')) : String(a)
                                      ).filter(Boolean)
                                    : ['Call', 'Call Back', 'Meeting', 'Site Visit']
                                ).map((a: string) => (
                                    <TouchableOpacity key={a} onPress={() => setFormData({ ...formData, nextActionType: a })}
                                        style={[styles.pillSmall, { backgroundColor: formData.nextActionType === a ? '#2563EB20' : theme.background, borderColor: formData.nextActionType === a ? '#2563EB' : theme.border }]}>
                                        <Text style={[styles.pillTextSmall, { color: formData.nextActionType === a ? accentBlue : theme.textLight }]}>{a}</Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                            <View style={styles.dateTimeRow}>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.unitLabel, { color: theme.textLight }]}>DATE</Text>
                                    <TextInput style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]} value={formData.nextActionDate} onChangeText={(text) => setFormData({ ...formData, nextActionDate: text })} />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.unitLabel, { color: theme.textLight }]}>TIME</Text>
                                    <TextInput style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]} value={formData.nextActionTime} onChangeText={(text) => setFormData({ ...formData, nextActionTime: text })} />
                                </View>
                            </View>
                        </View>
                    )}
                </ScrollView>
            </KeyboardAvoidingView>

            <View style={[styles.footer, { backgroundColor: theme.background, borderTopColor: theme.border, paddingBottom: Math.max(insets.bottom, 16) }]}>
                <ProgressSubmitButton
                    label="Save Update"
                    loadingLabel="Saving Feedback..."
                    successLabel="Saved"
                    onPress={handleSave}
                    loading={saving}
                    succeeded={saveSuccess}
                    backgroundColor="#0B1E3D"
                    textStyle={styles.saveBtnText}
                />
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#F1F1F1' },
    headerTitle: { fontSize: 18, fontWeight: '700' },
    backBtn: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center' },
    quickBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#F1F5F9', justifyContent: 'center', alignItems: 'center' },
    heroQuickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
    heroQuickItemWrap: { width: '48.5%', flexGrow: 1 },
    heroQuickBtn: { width: '100%', minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
    heroQuickText: { fontSize: 12, fontWeight: '700', color: '#E2E8F0' },
    scroll: { padding: 16, paddingBottom: 40 },
    infoCard: { padding: 16, borderRadius: 16, borderWidth: 1, borderLeftWidth: 4, marginBottom: 20 },
    unitLabel: { fontSize: 10, fontWeight: '800', marginBottom: 4, letterSpacing: 0.5 },
    unitValue: { fontSize: 16, fontWeight: '700' },
    statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, borderWidth: 1 },
    statusDot: { width: 8, height: 8, borderRadius: 4 },
    sectionTitle: { fontSize: 11, fontWeight: '800', marginTop: 14, marginBottom: 10, letterSpacing: 1 },
    pillsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    pill: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12, borderWidth: 1.5 },
    pillSmall: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1 },
    pillText: { fontSize: 13, fontWeight: '700' },
    pillTextSmall: { fontSize: 12, fontWeight: '600' },
    textArea: { borderRadius: 12, borderWidth: 1, padding: 14, height: 100, fontSize: 14, textAlignVertical: 'top' },
    switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 20, marginBottom: 14 },
    switchLabel: { fontSize: 15, fontWeight: '700' },
    followUpBox: { padding: 16, borderRadius: 16, borderWidth: 1, gap: 14 },
    dateTimeRow: { flexDirection: 'row', gap: 12 },
    input: { borderRadius: 12, borderWidth: 1, padding: 12, fontSize: 14 },
    alertCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, marginTop: 12 },
    alertText: { fontSize: 13, color: '#0369A1', fontWeight: '600', flex: 1 },
    footer: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1 },
    saveBtn: { padding: 15, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
    saveBtnText: { color: '#fff', fontSize: 16, fontWeight: '800' },
    actionBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
    actionBadgeText: { color: '#fff', fontSize: 12, fontWeight: '700' },
    previewTab: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12 }
});
