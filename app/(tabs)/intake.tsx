import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
    View, Text, StyleSheet, ScrollView, TouchableOpacity,
    TextInput, Modal, Alert, KeyboardAvoidingView, Platform,
    ActivityIndicator, StatusBar, Pressable
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { useTheme } from "@/context/ThemeContext";
import { resolveThemeAccents } from "@/utils/themeAccents";
import { splitIntakeMessage, parseDealContent, ParsedDeal, ParserConfig } from "@/utils/dealParser";
import { parseWhatsAppZip } from "@/utils/importParsers";
import { parsingService, ParsingRule } from "@/services/parsing.service";
import IntakeItemCard, { IntakeCardMeta } from "@/components/IntakeItemCard";
import HeaderAddIcon from "@/components/common/HeaderAddIcon";
import { ActionSheetHeader, actionSheetStyles } from "@/components/ActionSheetPrimitives";

export default function IntakeScreen() {
    const router = useRouter();
    const themeCtx = useTheme() as any;
    const { theme } = themeCtx;
    const accents = resolveThemeAccents(themeCtx);
    const isDark = accents.isDark;
    const pageBg = isDark ? theme.background : '#F8FAFC';
    const cardBg = isDark ? (theme.card || '#181818') : '#FFFFFF';
    const cardBorder = isDark ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0';
    const primaryText = isDark ? (theme.text || '#FFFFFF') : '#0F172A';
    const secondaryText = isDark ? (theme.textSecondary || '#CBD5E1') : (theme.textSecondary || '#475569');
    const mutedText = isDark ? (theme.textMuted || theme.textLight || '#94A3B8') : (theme.textLight || theme.textMuted || '#64748B');
    const inputBg = isDark ? (theme.inputBg || '#282828') : '#F8FAFC';
    const accentBlue = accents.primary;
    const [pastedText, setPastedText] = useState('');
    const [urlInput, setUrlInput] = useState('');
    const [modalMode, setModalMode] = useState<'text' | 'url'>('text');
    const [parsedItems, setParsedItems] = useState<ParsedDeal[]>([]);
    const [itemMetas, setItemMetas] = useState<Record<number, IntakeCardMeta & { rawText?: string; wa_verification?: any }>>({});
    const [queueFilter, setQueueFilter] = useState<'all' | 'new' | 'review' | 'verified' | 'duplicates'>('all');
    const [inspectIdx, setInspectIdx] = useState<number | null>(null);
    const [waDraft, setWaDraft] = useState('');
    const [waTargets, setWaTargets] = useState<Array<{ phone: string; label?: string; type?: string }>>([]);
    const [selectedWaPhone, setSelectedWaPhone] = useState('');
    const [waProvider, setWaProvider] = useState<'BAILEYS' | 'META'>('BAILEYS');
    const [waLoading, setWaLoading] = useState(false);
    const [waStatusData, setWaStatusData] = useState<any>(null);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isProcessing, setIsProcessing] = useState(false);
    const [parserConfig, setParserConfig] = useState<ParserConfig | undefined>(undefined);
    const [search, setSearch] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [searchingIntakes, setSearchingIntakes] = useState(false);
    const [intakePage, setIntakePage] = useState(1);
    const [intakeHasMore, setIntakeHasMore] = useState(false);
    const [loadingMoreIntakes, setLoadingMoreIntakes] = useState(false);
    const intakeAbortRef = useRef<AbortController | null>(null);
    const intakeReqIdRef = useRef<number>(0);
    const didInitSearchRef = useRef(false);

    const DEFAULT_CITIES = ['Chandigarh', 'Mohali', 'Zirakpur', 'Panchkula', 'Kharar', 'New Chandigarh', 'Derabassi'];
    const DEFAULT_LOCATIONS = ['Sector', 'Aerocity', 'IT City', 'Eco City', 'JLPL', 'TDP', 'Bestech', 'Homeland', 'Marbella', 'Green Lotus', 'Escon Arena'];

    useEffect(() => {
        if (!didInitSearchRef.current) {
            didInitSearchRef.current = true;
            return;
        }
        setSearchingIntakes(search.trim().length > 0);
        const timer = setTimeout(() => {
            setDebouncedSearch(search.trim());
        }, 350);
        return () => clearTimeout(timer);
    }, [search]);

    // Fetch dynamic rules on mount
    useEffect(() => {
        loadRules();
        return () => {
            if (intakeAbortRef.current) intakeAbortRef.current.abort();
        };
    }, []);

    const loadSavedIntakes = useCallback(async (forceRefresh = false, targetPage = 1, shouldAppend = false) => {
        if (typeof parsingService.getIntakes !== 'function') return;
        if (intakeAbortRef.current) intakeAbortRef.current.abort();
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        intakeAbortRef.current = controller;
        const reqId = ++intakeReqIdRef.current;

        if (shouldAppend) setLoadingMoreIntakes(true);
        try {
            const limit = 25;
            const res = await parsingService.getIntakes(
                limit,
                {
                    page: targetPage,
                    ...(debouncedSearch ? { search: debouncedSearch } : {}),
                },
                controller ? { signal: controller.signal } : undefined
            );
            if (reqId !== intakeReqIdRef.current) return;

            const list = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
            const nextMetas: Record<number, IntakeCardMeta & { rawText?: string; wa_verification?: any }> = {};
            const mapped: ParsedDeal[] = [];
            list.forEach((doc: any) => {
                const raw = doc?.raw_source_data?.text || doc?.description || doc?.contentSnippet || '';
                let parsed: ParsedDeal | null = doc?.meta?.parsedData
                    ? doc.meta.parsedData
                    : (raw && typeof raw === 'string' ? parseDealContent(raw, parserConfig) : null);

                if (!parsed && (doc?._id || doc?.title || doc?.status)) {
                    const entities = doc?.extracted_entities || {};
                    const fallbackContacts = Array.isArray(doc?.contact_numbers)
                        ? doc.contact_numbers.map((num: any) => ({ name: 'Contact', mobile: String(num) }))
                        : (entities.phone ? [{ name: entities.contactName || 'Contact', mobile: String(entities.phone) }] : []);
                    const priceVal = doc?.price ?? entities.price ?? entities.budget ?? '';
                    const sizeVal = doc?.size ?? entities.size ?? '';
                    const unitVal = doc?.unitNo ?? entities.unitNumber ?? '';
                    parsed = {
                        intent: (doc?.seller_intent as any) || entities.intent || 'SELL',
                        category: doc?.category || entities.category || 'Residential',
                        type: doc?.source_type || entities.propertyType || 'Property',
                        title: doc?.title || `${doc?.source_type || 'Intake'} (${doc?.status || 'Queued'})`,
                        location: doc?.location || entities.location || '',
                        city: doc?.city || entities.city || '',
                        specs: {
                            price: priceVal ? String(priceVal) : '',
                            size: sizeVal ? String(sizeVal) : '',
                        },
                        address: {
                            unitNumber: unitVal ? String(unitVal) : '',
                        },
                        contacts: fallbackContacts,
                        tags: Array.isArray(doc?.tags) ? doc.tags : [],
                        confidenceScore: doc?.status === 'Queued' ? 50 : 60,
                        rawText: raw || doc?.source_url || doc?.title || '',
                    } as unknown as ParsedDeal;
                } else if (parsed) {
                    parsed = {
                        ...parsed,
                        specs: parsed.specs || { price: (parsed as any).price || '', size: (parsed as any).size || '' },
                        address: parsed.address || { unitNumber: '' },
                        contacts: Array.isArray(parsed.contacts) ? parsed.contacts : [],
                        tags: Array.isArray((parsed as any).tags) ? (parsed as any).tags : [],
                    } as ParsedDeal;
                }

                if (parsed) {
                    const i = mapped.length;
                    mapped.push(parsed);
                    nextMetas[i] = {
                        _id: doc._id,
                        status: doc.status,
                        source_type: doc.source_type,
                        verification_status: doc.verification_status,
                        duplicateCount: doc.duplicate_intelligence?.totalDuplicates || doc.duplicateCount || 0,
                        groupName: doc.raw_source_data?.groupName || doc.source,
                        rawText: raw,
                        wa_verification: doc.wa_verification,
                    };
                }
            });

            if (shouldAppend) {
                setParsedItems((prev) => {
                    const offset = prev.length;
                    setItemMetas((prevMetas) => {
                        const shifted: Record<number, IntakeCardMeta & { rawText?: string; wa_verification?: any }> = { ...prevMetas };
                        Object.entries(nextMetas).forEach(([k, v]) => {
                            shifted[offset + Number(k)] = v;
                        });
                        return shifted;
                    });
                    return [...prev, ...mapped];
                });
            } else if (mapped.length > 0 || debouncedSearch || forceRefresh) {
                setParsedItems((prev) => (forceRefresh || debouncedSearch || prev.length === 0 ? mapped : prev));
                setItemMetas((prev) => (forceRefresh || debouncedSearch || Object.keys(prev).length === 0 ? nextMetas : prev));
            }

            const totalPages = Number(res?.totalPages || 1);
            setIntakePage(targetPage);
            setIntakeHasMore(targetPage < totalPages && list.length >= limit);
        } catch (err: any) {
            if (err?.name !== 'AbortError' && err?.name !== 'CanceledError' && err?.code !== 'ERR_CANCELED') {
                // Non-blocking initial load
            }
        } finally {
            if (reqId === intakeReqIdRef.current) {
                setSearchingIntakes(false);
                setLoadingMoreIntakes(false);
            }
        }
    }, [debouncedSearch, parserConfig]);

    useEffect(() => {
        loadSavedIntakes(Boolean(debouncedSearch), 1, false);
    }, [debouncedSearch, loadSavedIntakes]);

    const loadRules = async () => {
        try {
            // Use a timeout or specific check to avoid global logout on this non-critical fetch
            const response = await parsingService.getRules().catch(err => {
                console.warn("[Intake] Rules fetch failed, using defaults:", err.message);
                return { success: false };
            });

            if (response.success) {
                const rules: ParsingRule[] = response.data;
                const config: ParserConfig = {
                    cities: rules.filter(r => r.type === 'CITY').map(r => r.value),
                    locations: rules.filter(r => r.type === 'LOCATION').map(r => r.value),
                    types: {}
                };

                // Group types
                const typeRules = rules.filter(r => r.type === 'TYPE');
                const typesMap: Record<string, string[]> = {};
                typeRules.forEach(r => {
                    const cat = r.category || 'Residential';
                    if (!typesMap[cat]) typesMap[cat] = [];
                    typesMap[cat].push(r.value);
                });
                config.types = typesMap;

                // Sync with state, favor DB but keep defaults as baseline
                if (config.cities?.length === 0) config.cities = DEFAULT_CITIES;
                if (config.locations?.length === 0) config.locations = DEFAULT_LOCATIONS;

                setParserConfig(config);
                console.log("[Intake] Professional rules synchronized with backend.");
            }
        } catch (error) {
            console.error("Failed to load parsing rules:", error);
            // Fallback to static defaults to ensure the scanner never breaks
            setParserConfig({
                cities: DEFAULT_CITIES,
                locations: DEFAULT_LOCATIONS,
                types: {}
            });
        }
    };

    const handleParse = useCallback(async () => {
        if (!pastedText.trim()) {
            Alert.alert("Empty Content", "Please paste some deal or requirement text first.");
            return;
        }

        setIsProcessing(true);
        try {
            // Save to backend for persistence and sync
            const res = await parsingService.createIntake(pastedText);

            if (res.success) {
                // Favor backend parsing results for 100% rule alignment
                const backendParsed = res.data?.meta?.parsedData;
                const docMeta: IntakeCardMeta & { rawText?: string } = {
                    _id: res.data?._id,
                    status: res.data?.status,
                    verification_status: res.data?.verification_status,
                    rawText: pastedText,
                };
                if (backendParsed) {
                    setParsedItems(prev => [backendParsed, ...prev]);
                    setItemMetas(prev => {
                        const shifted: any = { 0: docMeta };
                        Object.entries(prev).forEach(([k, v]) => { shifted[Number(k) + 1] = v; });
                        return shifted;
                    });
                } else {
                    // Fallback to local if meta is missing, shifting existing itemMetas so indexes stay aligned
                    const segments = splitIntakeMessage(pastedText);
                    const parsed = segments.map(seg => parseDealContent(seg, parserConfig));
                    const shiftBy = parsed.length;
                    setParsedItems(prev => [...parsed, ...prev]);
                    if (shiftBy > 0) {
                        setItemMetas(prev => {
                            const shifted: Record<number, IntakeCardMeta & { rawText?: string; wa_verification?: any }> = {
                                0: docMeta,
                            };
                            Object.entries(prev).forEach(([k, v]) => {
                                shifted[Number(k) + shiftBy] = v;
                            });
                            return shifted;
                        });
                    }
                }

                setPastedText('');
                setIsModalOpen(false);
                Alert.alert("Success", "Deals extracted and synced with professional rules.");
            } else {
                throw new Error(res.message || "Failed to sync with server");
            }
        } catch (error: any) {
            Alert.alert("Sync Error", error.message || "Could not save to server.");
        } finally {
            setIsProcessing(false);
        }
    }, [pastedText, parserConfig]);

    const handleParseUrl = async () => {
        if (!urlInput.trim()) {
            Alert.alert("URL Required", "Paste a property listing URL (e.g. 99acres, Magicbricks) first.");
            return;
        }
        if (typeof parsingService.processURL !== 'function') return;
        setIsProcessing(true);
        try {
            const res = await parsingService.processURL(urlInput.trim());
            const parsed = res?.data?.meta?.parsedData || (res?.data?.raw_source_data?.text ? parseDealContent(res.data.raw_source_data.text, parserConfig) : null);
            if (parsed) {
                setParsedItems(prev => [parsed, ...prev]);
                setItemMetas(prev => {
                    const shifted: any = { 0: { _id: res?.data?._id, status: res?.data?.status, verification_status: res?.data?.verification_status, rawText: urlInput.trim() } };
                    Object.entries(prev).forEach(([k, v]) => { shifted[Number(k) + 1] = v; });
                    return shifted;
                });
                setUrlInput('');
                setIsModalOpen(false);
                Alert.alert("URL Extracted", "Property listing parsed and added to Intake queue.");
            } else if (res?.success) {
                setUrlInput('');
                setIsModalOpen(false);
                Alert.alert("URL Queued", res?.message || "Listing queued for background extraction.");
                await loadSavedIntakes(true);
            } else {
                Alert.alert("No Deal Found", res?.message || "Could not extract structured deal data from URL.");
            }
        } catch (err: any) {
            Alert.alert("URL Parse Error", err?.response?.data?.message || err?.message || "Failed to fetch URL.");
        } finally {
            setIsProcessing(false);
        }
    };

    const handleScanGroups = async () => {
        if (typeof parsingService.scanGroupsNow !== 'function') return;
        setIsProcessing(true);
        try {
            const res = await parsingService.scanGroupsNow();
            Alert.alert("Group Scan Triggered", res?.message || "WhatsApp groups queued for fresh scan.");
            await loadSavedIntakes(true);
        } catch (err: any) {
            Alert.alert("Scan Failed", err?.response?.data?.message || "Could not scan WhatsApp groups.");
        } finally {
            setIsProcessing(false);
        }
    };

    const openInspector = async (idx: number) => {
        setInspectIdx(idx);
        const meta = itemMetas[idx];
        const item = parsedItems[idx];
        setWaDraft('');
        setWaTargets(item?.contacts?.map(c => ({ phone: c.mobile, label: c.name || 'Contact', type: 'extracted' })) || []);
        setSelectedWaPhone(item?.contacts?.[0]?.mobile || '');
        setWaStatusData(meta?.wa_verification || null);

        if (meta?._id && typeof parsingService.previewWAVerification === 'function') {
            setWaLoading(true);
            try {
                const [prevRes, statRes] = await Promise.all([
                    parsingService.previewWAVerification(meta._id).catch(() => null),
                    parsingService.getWAVerificationStatus(meta._id).catch(() => null),
                ]);
                if (prevRes?.draftMessage) setWaDraft(prevRes.draftMessage);
                if (Array.isArray(prevRes?.targetPhones) && prevRes.targetPhones.length > 0) {
                    setWaTargets(prevRes.targetPhones);
                    setSelectedWaPhone(prevRes.targetPhones[0]?.phone || prevRes.targetPhones[0] || '');
                }
                if (statRes?.wa_verification) setWaStatusData(statRes.wa_verification);
            } finally {
                setWaLoading(false);
            }
        }
    };

    const handleSendWAVerification = async () => {
        if (inspectIdx === null) return;
        const meta = itemMetas[inspectIdx];
        if (!meta?._id) {
            Alert.alert("Sync Required", "Save this intake item on server before triggering WhatsApp Verification.");
            return;
        }
        if (!selectedWaPhone || !waDraft.trim()) {
            Alert.alert("Missing Details", "Select a target phone and verification message.");
            return;
        }
        setWaLoading(true);
        try {
            const res = await parsingService.sendWAVerification(meta._id, {
                targetPhone: selectedWaPhone,
                message: waDraft.trim(),
                provider: waProvider,
            });
            Alert.alert("Verification Sent", res?.message || "WhatsApp verification inquiry dispatched.");
            const statRes = await parsingService.getWAVerificationStatus(meta._id).catch(() => null);
            if (statRes?.wa_verification) setWaStatusData(statRes.wa_verification);
        } catch (err: any) {
            Alert.alert("Send Failed", err?.response?.data?.message || "Could not dispatch verification inquiry.");
        } finally {
            setWaLoading(false);
        }
    };

    const handleDeleteIntakeItem = async (idx: number) => {
        const meta = itemMetas[idx];
        if (meta?._id && typeof parsingService.deleteIntake === 'function') {
            parsingService.deleteIntake(meta._id).catch(() => {});
        }
        setParsedItems(prev => prev.filter((_, i) => i !== idx));
        setItemMetas(prev => {
            const reindexed: Record<number, IntakeCardMeta & { rawText?: string; wa_verification?: any }> = {};
            Object.entries(prev).forEach(([k, v]) => {
                const n = Number(k);
                if (n < idx) reindexed[n] = v;
                else if (n > idx) reindexed[n - 1] = v;
            });
            return reindexed;
        });
    };

    const handleScanPhoto = async () => {
        try {
            const result = await DocumentPicker.getDocumentAsync({
                type: ['image/*'],
                copyToCacheDirectory: true
            });

            if (result.canceled) return;

            const file = result.assets[0];
            setIsProcessing(true);

            // Professional backend OCR processing
            const ocrRes = await parsingService.processOCR(file.uri);

            if (ocrRes.success) {
                const backendData = ocrRes.data?.meta?.parsedData;
                const rawText = typeof (ocrRes.data?.content || ocrRes.data?.text) === 'string'
                    ? (ocrRes.data.content || ocrRes.data.text)
                    : '';
                if (backendData) {
                    setParsedItems(prev => [backendData, ...prev]);
                    setItemMetas(prev => {
                        const shifted: any = { 0: { _id: ocrRes.data?._id, status: ocrRes.data?.status } };
                        Object.entries(prev).forEach(([k, v]) => { shifted[Number(k) + 1] = v; });
                        return shifted;
                    });
                    Alert.alert("Success", "Professional OCR complete. Deal extracted.");
                } else if (rawText.trim()) {
                    const segments = splitIntakeMessage(rawText);
                    const parsed = segments.map(seg => parseDealContent(seg, parserConfig)).filter(p => p.confidenceScore > 10);
                    const shiftBy = parsed.length;
                    setParsedItems(prev => [...parsed, ...prev]);
                    if (shiftBy > 0) {
                        setItemMetas(prev => {
                            const shifted: any = { 0: { _id: ocrRes.data?._id, status: ocrRes.data?.status, rawText } };
                            Object.entries(prev).forEach(([k, v]) => { shifted[Number(k) + shiftBy] = v; });
                            return shifted;
                        });
                    }
                    Alert.alert("Success", `OCR extracted ${parsed.length} deal(s).`);
                } else {
                    Alert.alert("OCR Queued", ocrRes.message || "Photo queued for background OCR processing.");
                    await loadSavedIntakes(true);
                }
            } else {
                throw new Error(ocrRes.message || "OCR processing failed.");
            }
        } catch (error: any) {
            Alert.alert("Extraction Error", error.message || "Failed to process photo.");
        } finally {
            setIsProcessing(false);
        }
    };


    const handleImportFile = async () => {
        try {
            const result = await DocumentPicker.getDocumentAsync({
                type: ['application/zip', 'application/pdf', 'image/*'],
                copyToCacheDirectory: true
            });

            if (result.canceled) return;

            const file = result.assets[0];
            setIsProcessing(true);

            if (file.name.toLowerCase().endsWith('.zip')) {
                // 1. Try Local WhatsApp parsing
                try {
                    const messages = await parseWhatsAppZip(file.uri);
                    if (messages.length > 0) {
                        const parsed = messages.map(msg => parseDealContent(msg.content, parserConfig))
                            .filter(p => p.confidenceScore > 20);

                        setParsedItems(prev => [...parsed, ...prev]);
                        Alert.alert("Success", `Extracted ${parsed.length} potential deals from archive.`);
                        return;
                    }
                } catch (e) {
                    console.log("Local parse fail, trying backend fallback...");
                }

                // 2. Professional Backend ZIP Parser Fallback (Multi-file support)
                const zipRes = await parsingService.processZip(file.uri, file.name);
                if (zipRes.success && zipRes.data) {
                    const backendItems = zipRes.data.meta?.parsedData;
                    if (Array.isArray(backendItems)) {
                        setParsedItems(prev => [...backendItems, ...prev]);
                        Alert.alert("Success", `Extracted ${backendItems.length} deals from archive.`);
                    } else if (backendItems) {
                        setParsedItems(prev => [backendItems, ...prev]);
                    } else {
                        Alert.alert("Archive Queued", zipRes.message || "ZIP archive queued for background processing.");
                        await loadSavedIntakes(true);
                    }
                } else {
                    Alert.alert("Invalid Archive", "This ZIP file structure is not supported.");
                }
            } else if (file.mimeType?.startsWith('image/') || file.name.match(/\.(jpg|jpeg|png)$/i)) {
                // OCR Path
                const ocrRes = await parsingService.processOCR(file.uri);
                if (ocrRes.success) {
                    const rawText = typeof (ocrRes.data?.text || ocrRes.data?.content) === 'string'
                        ? (ocrRes.data.text || ocrRes.data.content)
                        : '';
                    if (rawText.trim()) {
                        const segments = splitIntakeMessage(rawText);
                        const parsed = segments.map(seg => parseDealContent(seg, parserConfig))
                            .filter(p => p.confidenceScore > 10);
                        setParsedItems(prev => [...parsed, ...prev]);
                    } else {
                        Alert.alert("OCR Queued", ocrRes.message || "Photo queued for background OCR processing.");
                        await loadSavedIntakes(true);
                    }
                }
            } else if (file.name.toLowerCase().endsWith('.pdf')) {
                const pdfRes = await parsingService.processPdf(file.uri, file.name);
                if (pdfRes.success && pdfRes.data) {
                    const text = typeof pdfRes.data.content === 'string' ? pdfRes.data.content : '';
                    if (text.trim()) {
                        const segments = splitIntakeMessage(text);
                        const parsed = segments.map(seg => parseDealContent(seg, parserConfig))
                            .filter(p => p.confidenceScore > 20);
                        setParsedItems(prev => [...parsed, ...prev]);
                        Alert.alert("Success", `Processed PDF and extracted ${parsed.length} deals.`);
                    } else {
                        Alert.alert("PDF Queued", pdfRes.message || "PDF queued for background extraction.");
                        await loadSavedIntakes(true);
                    }
                } else {
                    Alert.alert("Error", pdfRes.message || "Failed to process PDF.");
                }
            }
        } catch (error: any) {
            Alert.alert("Import Error", error.message || "Failed to process selection.");
        } finally {
            setIsProcessing(false);
        }
    };


    const handleClear = () => {
        setParsedItems([]);
        setItemMetas({});
    };

    const filteredIndexedItems = useMemo(() => {
        return parsedItems
            .map((item, idx) => ({ item, idx, meta: itemMetas[idx] }))
            .filter(({ meta }) => {
                if (queueFilter === 'all') return true;
                if (queueFilter === 'new') return !meta?.status || meta.status === 'New' || meta.status === 'Queued';
                if (queueFilter === 'review') return meta?.verification_status === 'needs_review' || meta?.status === 'Needs Review';
                if (queueFilter === 'verified') return meta?.verification_status === 'verified' || meta?.status === 'Verified';
                if (queueFilter === 'duplicates') return (meta?.duplicateCount || 0) > 0;
                return true;
            });
    }, [parsedItems, itemMetas, queueFilter]);

    const processIntake = (item: ParsedDeal, idx?: number) => {
        const meta = idx !== undefined ? itemMetas[idx] : undefined;

        const params = new URLSearchParams();
        params.append('prefill', 'true');
        if (meta?._id) params.append('intakeId', String(meta._id));
        if (item.location && item.location !== 'Unspecified') params.append('location', item.location);
        if (item.specs?.price) params.append('price', item.specs.price);
        if (item.specs?.size) params.append('size', item.specs.size);
        if (item.type && item.type !== 'Unknown') params.append('type', item.type);
        if (item.address?.unitNumber) params.append('unitNo', item.address.unitNumber);
        if (Array.isArray(item.contacts) && item.contacts.length > 0) {
            params.append('mobile', item.contacts[0].mobile);
            params.append('name', item.contacts[0].name);
        }

        if (item.intent === 'BUYER' || item.intent === 'TENANT') {
            router.push(`/add-lead?${params.toString()}`);
        } else {
            router.push(`/add-deal?${params.toString()}`);
        }
    };

    return (
        <View style={[styles.container, { backgroundColor: pageBg }]}>
            <StatusBar barStyle="light-content" backgroundColor={accents.heroBg} />

            {/* Deep Navy Hero Header matching Lead/Contact Details UI */}
            <View style={[styles.heroWrapper, { backgroundColor: accents.heroBg }]}>
                <SafeAreaView style={[styles.navyHero, { backgroundColor: accents.heroBg }]} edges={['top', 'left', 'right']}>
                    <View style={[styles.heroGlow, { backgroundColor: accents.heroGlow }]} pointerEvents="none" />

                    <View style={styles.header}>
                        <View style={{ flex: 1 }}>
                            <View style={styles.headerTitleLine}>
                                <Text style={styles.headerTitle}>Deal Intake</Text>
                                <View style={styles.whiteCountBadge}>
                                    <Text style={[styles.whiteCountBadgeText, { color: accents.heroBg }]}>{parsedItems.length}</Text>
                                </View>
                            </View>
                            <Text style={styles.headerSub}>AI-powered automated parsing engine</Text>
                        </View>

                        <View style={styles.headerActions}>
                            <TouchableOpacity
                                onPress={handleScanGroups}
                                style={styles.heroIconBtn}
                                accessibilityRole="button"
                                accessibilityLabel="Scan WhatsApp groups"
                            >
                                <Ionicons name="logo-whatsapp" size={18} color="#4ADE80" />
                            </TouchableOpacity>
                            <TouchableOpacity
                                onPress={handleScanPhoto}
                                style={styles.heroIconBtn}
                                accessibilityRole="button"
                                accessibilityLabel="Scan photo"
                            >
                                <Ionicons name="camera-outline" size={20} color="#E2E8F0" />
                            </TouchableOpacity>
                            <TouchableOpacity
                                onPress={handleImportFile}
                                style={styles.heroIconBtn}
                                accessibilityRole="button"
                                accessibilityLabel="Import file"
                            >
                                <Ionicons name="document-text-outline" size={20} color="#E2E8F0" />
                            </TouchableOpacity>
                            <TouchableOpacity
                                onPress={() => setIsModalOpen(true)}
                                style={[styles.heroIconBtn, { backgroundColor: accents.primary }]}
                                accessibilityRole="button"
                                accessibilityLabel="Paste raw deal"
                            >
                                <HeaderAddIcon icon="scan-outline" badgeBgColor={accents.primary} />
                            </TouchableOpacity>
                        </View>
                    </View>

                    <View style={styles.heroSearchBar}>
                        <Ionicons name="search" size={16} color="#94A3B8" />
                        <TextInput
                            style={styles.heroSearchInput}
                            placeholder="Search unit, phone, message, project..."
                            placeholderTextColor="#94A3B8"
                            value={search}
                            onChangeText={setSearch}
                        />
                        {searchingIntakes && <ActivityIndicator size="small" color={accents.primary} style={{ marginRight: 6 }} />}
                        {search.length > 0 && (
                            <TouchableOpacity onPress={() => setSearch('')} accessibilityLabel="Clear intake search">
                                <Ionicons name="close-circle" size={16} color="#94A3B8" />
                            </TouchableOpacity>
                        )}
                    </View>
                </SafeAreaView>
            </View>

            {/* Queue Filter Pills */}
            {parsedItems.length > 0 && (
                <View style={{ backgroundColor: cardBg, borderBottomWidth: 1, borderBottomColor: cardBorder, paddingVertical: 8 }}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, gap: 8 }}>
                        {[
                            { id: 'all', label: 'All' },
                            { id: 'new', label: 'New' },
                            { id: 'review', label: 'Needs Review' },
                            { id: 'verified', label: 'Verified' },
                            { id: 'duplicates', label: 'Duplicates' },
                        ].map((f: any) => {
                            const active = queueFilter === f.id;
                            return (
                                <TouchableOpacity
                                    key={f.id}
                                    onPress={() => setQueueFilter(f.id)}
                                    style={{
                                        paddingHorizontal: 12,
                                        paddingVertical: 6,
                                        borderRadius: 10,
                                        borderWidth: 1,
                                        backgroundColor: active ? accents.primary : inputBg,
                                        borderColor: active ? accents.primary : cardBorder,
                                    }}
                                >
                                    <Text style={{ fontSize: 12, fontWeight: '700', color: active ? '#FFFFFF' : secondaryText }}>{f.label}</Text>
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>
                </View>
            )}

            {/* List Content */}
            <ScrollView contentContainerStyle={styles.scrollContent}>
                {isProcessing && (
                    <View
                        style={[
                            styles.processingBar,
                            {
                                backgroundColor: accents.primaryTint,
                                borderColor: accents.borderFocus,
                            },
                        ]}
                    >
                        <ActivityIndicator size="small" color={accentBlue} />
                        <Text style={[styles.processingText, { color: secondaryText }]}>Analyzing content...</Text>
                    </View>
                )}

                {parsedItems.length === 0 ? (
                    <View style={[styles.emptyState, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                        <View
                            style={[
                                styles.emptyIconBox,
                                {
                                    backgroundColor: accents.primaryTint,
                                    borderColor: accents.borderFocus,
                                },
                            ]}
                        >
                            <Ionicons name="scan-outline" size={44} color={accentBlue} />
                        </View>
                        <Text style={[styles.emptyTitle, { color: primaryText }]}>No Intakes Yet</Text>
                        <Text style={[styles.emptySub, { color: mutedText }]}>
                            Import WhatsApp exports or paste messages to extract structured deals instantly.
                        </Text>
                        <View style={styles.emptyActionsRow}>
                            <TouchableOpacity
                                style={[
                                    styles.emptyAction,
                                    {
                                        borderColor: accents.primary,
                                        backgroundColor: accents.primaryTint,
                                    },
                                ]}
                                onPress={() => setIsModalOpen(true)}
                            >
                                <Text style={{ color: accentBlue, fontWeight: '700' }}>Paste Content</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[styles.emptyAction, { backgroundColor: accents.primary, borderColor: accents.primary }]}
                                onPress={handleImportFile}
                            >
                                <Text style={{ color: '#fff', fontWeight: '700' }}>Import File</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                ) : (
                    <>
                        <View style={styles.listHeader}>
                            <Text style={[styles.listTitle, { color: mutedText }]}>
                                {parsedItems.length} ITEMS EXTRACTED
                            </Text>
                            <TouchableOpacity
                                onPress={handleClear}
                                style={[
                                    styles.clearBtn,
                                    {
                                        backgroundColor: isDark ? 'rgba(239, 68, 68, 0.16)' : '#FEF2F2',
                                        borderColor: isDark ? 'rgba(248, 113, 113, 0.30)' : '#FECACA',
                                    },
                                ]}
                            >
                                <Text style={styles.clearBtnText}>Clear All</Text>
                            </TouchableOpacity>
                        </View>
                        {filteredIndexedItems.map(({ item, idx, meta }) => (
                            <IntakeItemCard
                                key={meta?._id || idx}
                                item={item}
                                meta={meta}
                                onProcess={() => processIntake(item, idx)}
                                onInspect={() => openInspector(idx)}
                                onDelete={() => handleDeleteIntakeItem(idx)}
                            />
                        ))}
                        {intakeHasMore && (
                            <TouchableOpacity
                                onPress={() => loadSavedIntakes(true, intakePage + 1, true)}
                                disabled={loadingMoreIntakes}
                                style={{
                                    alignItems: 'center',
                                    paddingVertical: 12,
                                    borderRadius: 12,
                                    borderWidth: 1,
                                    borderColor: cardBorder,
                                    backgroundColor: cardBg,
                                    marginTop: 8,
                                }}
                            >
                                {loadingMoreIntakes ? (
                                    <ActivityIndicator size="small" color={accentBlue} />
                                ) : (
                                    <Text style={{ fontSize: 13, fontWeight: '700', color: accentBlue }}>Load More Intakes</Text>
                                )}
                            </TouchableOpacity>
                        )}
                    </>
                )}
            </ScrollView>

            {/* Input Modal */}
            <Modal visible={isModalOpen} animationType="slide" transparent>
                <KeyboardAvoidingView
                    behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                    style={styles.modalBg}
                >
                    <View
                        style={[
                            styles.modalContent,
                            {
                                backgroundColor: cardBg,
                                borderColor: cardBorder,
                                borderTopWidth: isDark ? 1 : 0,
                            },
                        ]}
                    >
                        <ActionSheetHeader
                            title="Paste Raw Deal"
                            subtitle="Extract deals, unit details & contacts"
                            accentColor={accents.primary}
                            icon="flash"
                            onClose={() => setIsModalOpen(false)}
                            accessibilityLabel="Close paste modal"
                        />

                        <View style={styles.modalBody}>
                            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                                <TouchableOpacity
                                    onPress={() => setModalMode('text')}
                                    style={{ flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: 'center', backgroundColor: modalMode === 'text' ? accents.primary : inputBg, borderWidth: 1, borderColor: modalMode === 'text' ? accents.primary : cardBorder }}
                                >
                                    <Text style={{ fontWeight: '800', fontSize: 12, color: modalMode === 'text' ? '#FFFFFF' : secondaryText }}>Paste Text</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    onPress={() => setModalMode('url')}
                                    style={{ flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: 'center', backgroundColor: modalMode === 'url' ? accents.primary : inputBg, borderWidth: 1, borderColor: modalMode === 'url' ? accents.primary : cardBorder }}
                                >
                                    <Text style={{ fontWeight: '800', fontSize: 12, color: modalMode === 'url' ? '#FFFFFF' : secondaryText }}>Listing URL</Text>
                                </TouchableOpacity>
                            </View>

                            {modalMode === 'text' ? (
                                <>
                                    <TextInput
                                        style={[
                                            styles.textInput,
                                            {
                                                color: primaryText,
                                                borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : '#CBD5E1',
                                                backgroundColor: inputBg,
                                            },
                                        ]}
                                        placeholder="Paste your WhatsApp message or deal text here..."
                                        placeholderTextColor={mutedText}
                                        multiline
                                        numberOfLines={10}
                                        textAlignVertical="top"
                                        value={pastedText}
                                        onChangeText={setPastedText}
                                        autoFocus
                                    />

                                    <TouchableOpacity
                                        style={[styles.parseBtn, { backgroundColor: accents.primary }]}
                                        onPress={handleParse}
                                    >
                                        <Ionicons name="flash" size={18} color="#fff" />
                                        <Text style={styles.parseBtnText}>Detect & Split Deals</Text>
                                    </TouchableOpacity>
                                </>
                            ) : (
                                <>
                                    <TextInput
                                        style={[
                                            styles.textInput,
                                            {
                                                height: 54,
                                                color: primaryText,
                                                borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : '#CBD5E1',
                                                backgroundColor: inputBg,
                                            },
                                        ]}
                                        placeholder="https://www.99acres.com/... or Magicbricks URL"
                                        placeholderTextColor={mutedText}
                                        value={urlInput}
                                        onChangeText={setUrlInput}
                                        autoCapitalize="none"
                                        keyboardType="url"
                                    />
                                    <TouchableOpacity
                                        style={[styles.parseBtn, { backgroundColor: accents.primary }]}
                                        onPress={handleParseUrl}
                                    >
                                        <Ionicons name="globe-outline" size={18} color="#fff" />
                                        <Text style={styles.parseBtnText}>Fetch & Parse URL</Text>
                                    </TouchableOpacity>
                                </>
                            )}

                            <Text style={[styles.modalTip, { color: mutedText }]}>
                                Smart Engine will automatically detect intent, location, unit numbers, and contacts.
                            </Text>
                        </View>
                    </View>
                </KeyboardAvoidingView>
            </Modal>

            {/* Intake Detail & 1-Tap WhatsApp Broker Verification Modal */}
            <Modal visible={inspectIdx !== null} animationType="slide" transparent onRequestClose={() => setInspectIdx(null)}>
                <Pressable style={actionSheetStyles.modalOverlay} onPress={() => setInspectIdx(null)}>
                    <View style={[actionSheetStyles.sheetContainer, { backgroundColor: cardBg, borderColor: cardBorder, maxHeight: '88%' }]}>
                        <ActionSheetHeader
                            title="Intake Verification Desk"
                            subtitle={inspectIdx !== null ? parsedItems[inspectIdx]?.location : ''}
                            accentColor="#10B981"
                            icon="logo-whatsapp"
                            onClose={() => setInspectIdx(null)}
                        />
                        {inspectIdx !== null && parsedItems[inspectIdx] && (
                            <ScrollView style={{ padding: 16 }}>
                                {itemMetas[inspectIdx]?.rawText ? (
                                    <View style={{ backgroundColor: inputBg, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: cardBorder, marginBottom: 12 }}>
                                        <Text style={{ fontSize: 11, fontWeight: '800', color: mutedText, marginBottom: 4 }}>ORIGINAL RAW MESSAGE</Text>
                                        <Text style={{ fontSize: 13, color: primaryText, lineHeight: 19 }}>{itemMetas[inspectIdx].rawText}</Text>
                                    </View>
                                ) : null}

                                <View style={{ backgroundColor: inputBg, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: cardBorder, marginBottom: 12 }}>
                                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#10B981', marginBottom: 6 }}>WHATSAPP BROKER VERIFICATION</Text>
                                    {waStatusData?.status ? (
                                        <Text style={{ fontSize: 12, color: accentBlue, fontWeight: '700', marginBottom: 8 }}>
                                            Status: {String(waStatusData.status).toUpperCase()}
                                        </Text>
                                    ) : null}

                                    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                                        {waTargets.map((t: any, i: number) => {
                                            const ph = t?.phone || t;
                                            const active = selectedWaPhone === ph;
                                            return (
                                                <TouchableOpacity
                                                    key={`${ph}_${i}`}
                                                    onPress={() => setSelectedWaPhone(ph)}
                                                    style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: active ? accents.primary : cardBg, borderWidth: 1, borderColor: active ? accents.primary : cardBorder }}
                                                >
                                                    <Text style={{ fontSize: 11, fontWeight: '700', color: active ? '#FFFFFF' : primaryText }}>
                                                        {t?.label || 'Broker'}: {ph}
                                                    </Text>
                                                </TouchableOpacity>
                                            );
                                        })}
                                    </View>

                                    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
                                        {(['BAILEYS', 'META'] as const).map((prov) => (
                                            <TouchableOpacity
                                                key={prov}
                                                onPress={() => setWaProvider(prov)}
                                                style={{ flex: 1, paddingVertical: 6, borderRadius: 8, alignItems: 'center', backgroundColor: waProvider === prov ? '#10B981' : cardBg, borderWidth: 1, borderColor: waProvider === prov ? '#10B981' : cardBorder }}
                                            >
                                                <Text style={{ fontSize: 11, fontWeight: '800', color: waProvider === prov ? '#FFFFFF' : secondaryText }}>
                                                    {prov === 'BAILEYS' ? 'WhatsApp Web' : 'Meta API'}
                                                </Text>
                                            </TouchableOpacity>
                                        ))}
                                    </View>

                                    <TextInput
                                        style={[styles.textInput, { height: 90, color: primaryText, borderColor: cardBorder, backgroundColor: cardBg }]}
                                        value={waDraft}
                                        onChangeText={setWaDraft}
                                        placeholder="AI Hinglish inquiry draft..."
                                        placeholderTextColor={mutedText}
                                        multiline
                                    />

                                    <View style={{ flexDirection: 'row', gap: 8 }}>
                                        <TouchableOpacity
                                            onPress={handleSendWAVerification}
                                            disabled={waLoading}
                                            style={{ flex: 1, backgroundColor: '#10B981', paddingVertical: 12, borderRadius: 12, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 6 }}
                                        >
                                            {waLoading ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="logo-whatsapp" size={16} color="#FFFFFF" />}
                                            <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 13 }}>Send WA Inquiry</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            onPress={() => {
                                                const idx = inspectIdx;
                                                setInspectIdx(null);
                                                processIntake(parsedItems[idx], idx);
                                            }}
                                            style={{ backgroundColor: accents.primary, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }}
                                        >
                                            <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 13 }}>Process</Text>
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            </ScrollView>
                        )}
                    </View>
                </Pressable>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
    },
    heroWrapper: {
        zIndex: 10,
    },
    navyHero: {
        backgroundColor: '#0B1E3D',
        paddingHorizontal: 12,
        paddingTop: 8,
        paddingBottom: 16,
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
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    headerTitleLine: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    headerTitle: {
        fontSize: 22,
        fontWeight: '800',
        color: '#FFFFFF',
        letterSpacing: -0.3,
    },
    whiteCountBadge: {
        backgroundColor: '#FFFFFF',
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 7,
    },
    whiteCountBadgeText: {
        fontSize: 12,
        fontWeight: '800',
        color: '#0B1E3D',
    },
    headerSub: {
        fontSize: 12,
        color: '#94A3B8',
        fontWeight: '600',
        marginTop: 2,
    },
    headerActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    heroIconBtn: {
        width: 36,
        height: 36,
        borderRadius: 10,
        backgroundColor: 'rgba(255, 255, 255, 0.10)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    heroSearchBar: {
        marginTop: 10,
        height: 40,
        borderRadius: 12,
        borderWidth: 1,
        backgroundColor: 'rgba(255, 255, 255, 0.09)',
        borderColor: 'rgba(255, 255, 255, 0.15)',
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
    },
    heroSearchInput: {
        flex: 1,
        marginLeft: 8,
        fontSize: 13.5,
        color: '#FFFFFF',
        fontWeight: '500',
    },
    scrollContent: {
        paddingHorizontal: 10,
        paddingTop: 12,
        paddingBottom: 160, // Tab bar + Jarvis orb clearance
    },
    processingBar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        borderWidth: 1,
        paddingVertical: 10,
        borderRadius: 12,
        marginBottom: 16,
    },
    processingText: {
        fontSize: 12,
        fontWeight: '600',
    },
    emptyState: {
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 24,
        borderRadius: 16,
        borderWidth: 1,
        paddingVertical: 36,
        paddingHorizontal: 20,
    },
    emptyIconBox: {
        width: 92,
        height: 92,
        borderRadius: 24,
        borderWidth: 1,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 18,
    },
    emptyTitle: {
        fontSize: 19,
        fontWeight: '800',
        marginBottom: 8,
        letterSpacing: -0.2,
    },
    emptySub: {
        fontSize: 13,
        textAlign: 'center',
        lineHeight: 20,
        paddingHorizontal: 14,
        marginBottom: 24,
    },
    emptyActionsRow: {
        flexDirection: 'row',
        gap: 12,
    },
    emptyAction: {
        paddingHorizontal: 18,
        paddingVertical: 12,
        borderRadius: 12,
        borderWidth: 1.5,
        minWidth: 136,
        alignItems: 'center',
    },
    listHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 12,
    },
    listTitle: {
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 1,
    },
    clearBtn: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 8,
        borderWidth: 1,
    },
    clearBtnText: {
        color: '#EF4444',
        fontSize: 12,
        fontWeight: '700',
    },
    modalBg: {
        flex: 1,
        backgroundColor: 'rgba(11, 30, 61, 0.55)',
        justifyContent: 'flex-end',
    },
    modalContent: {
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        overflow: 'hidden',
        minHeight: 450,
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        backgroundColor: '#0B1E3D',
        paddingHorizontal: 20,
        paddingVertical: 16,
    },
    modalTitle: {
        fontSize: 18,
        fontWeight: '800',
        color: '#FFFFFF',
    },
    modalSubtitle: {
        fontSize: 12,
        fontWeight: '600',
        color: '#94A3B8',
        marginTop: 2,
    },
    modalBody: {
        padding: 20,
    },
    textInput: {
        height: 200,
        borderRadius: 14,
        borderWidth: 1,
        padding: 16,
        fontSize: 15,
        marginBottom: 16,
    },
    parseBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 15,
        borderRadius: 14,
        gap: 10,
        marginBottom: 14,
    },
    parseBtnText: {
        color: '#fff',
        fontSize: 15,
        fontWeight: '800',
    },
    modalTip: {
        fontSize: 12,
        textAlign: 'center',
        fontStyle: 'italic',
    }
});
