import React, { useState, useEffect, useMemo } from "react";
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    ActivityIndicator,
    Alert,
    Switch,
    TextInput,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import api from "@/services/api";
import { getDealById } from "@/services/deals.service";
import { getProjectById, getProjectLeads } from "@/services/projects.service";
import { getMatchingLeads } from "@/services/leads.service";
import { getCompanyGroups, type CompanyGroup } from "@/services/companyGroups.service";
import { getWhatsAppAccounts, getBaileysGroups } from "@/services/communication.service";
import { marketingService } from "@/services/marketing.service";
import LiveBroadcastBoard from "@/components/marketing/LiveBroadcastBoard";
import * as Haptics from "expo-haptics";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import { FormCard, FormSectionHeader, FormStickyFooter, useFormTheme } from "@/components/form/FormPrimitives";
import { useLookup } from "@/context/LookupContext";
import { resolveDisplayValue } from "@/utils/resolveDisplay";

export default function MarketingBroadcastScreen() {
    const params = useLocalSearchParams<{
        dealId?: string;
        projectId?: string;
        id?: string;
        type?: string;
    }>();
    const router = useRouter();
    const ft = useFormTheme();
    const isDark = ft.isDark;
    const { getLookupValue } = useLookup();

    const isProjectMode = Boolean(
        params.projectId || String(params.type || "").toLowerCase() === "project"
    );
    const dealId = !isProjectMode ? String(params.dealId || params.id || "").trim() : "";
    const projectId = isProjectMode ? String(params.projectId || params.id || "").trim() : "";
    const targetId = projectId || dealId;

    const [loading, setLoading] = useState(true);
    const [sending, setSending] = useState(false);
    const [entity, setEntity] = useState<any>(null);
    const [groups, setGroups] = useState<CompanyGroup[]>([]);
    const [contactGroups, setContactGroups] = useState<any[]>([]);
    const [matchedLeads, setMatchedLeads] = useState<any[]>([]);
    const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
    const [selectedContactGroups, setSelectedContactGroups] = useState<string[]>([]);
    const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
    const [leadSearch, setLeadSearch] = useState("");

    // WhatsApp Sender Account & Baileys Groups
    const [waAccounts, setWaAccounts] = useState<any[]>([]);
    const [selectedWaAccount, setSelectedWaAccount] = useState<any>(null);
    const [baileysGroups, setBaileysGroups] = useState<any[]>([]);
    const [selectedWaGroups, setSelectedWaGroups] = useState<string[]>([]);
    const [loadingBaileysGroups, setLoadingBaileysGroups] = useState(false);

    // Templates & Channels
    const [templates, setTemplates] = useState<any[]>([]);
    const [selectedTemplate, setSelectedTemplate] = useState<any>(null);
    const [customMessage, setCustomMessage] = useState("");
    const [registry, setRegistry] = useState<any>({});
    const [channels, setChannels] = useState({
        whatsapp: true,
        rcs: false,
        sms: false,
        email: false,
    });

    // Scheduling
    const [scheduleEnabled, setScheduleEnabled] = useState(false);
    const [scheduleHours, setScheduleHours] = useState(2);

    useEffect(() => {
        const fetchData = async () => {
            if (!targetId) {
                setLoading(false);
                return;
            }
            setLoading(true);
            try {
                const [
                    entityRes,
                    groupsRes,
                    contactGroupsRes,
                    templatesRes,
                    registryRes,
                    leadsRes,
                    accountsRes,
                ] = await Promise.all([
                    isProjectMode
                        ? getProjectById(projectId).catch(() => null)
                        : getDealById(dealId).catch(() => null),
                    getCompanyGroups().catch(() => ({ data: { data: [] } })),
                    api.get("/contact-groups").catch(() => ({ data: { data: [] } })),
                    api.get("/marketing/whatsapp/templates").catch(() => ({ data: { templates: [] } })),
                    api
                        .get("/marketing/whatsapp/variable-registry")
                        .catch(() => ({ data: { data: { "1": "customer_name", "2": "property_list_default" } } })),
                    isProjectMode
                        ? getProjectLeads(projectId).catch(() => ({ data: [] }))
                        : getMatchingLeads(dealId).catch(() => ({ data: [] })),
                    getWhatsAppAccounts().catch(() => ({ data: [] })),
                ]);

                const rec = entityRes?.data?.data || entityRes?.data || entityRes?.record || entityRes;
                setEntity(rec);

                setGroups(groupsRes?.data?.data || (Array.isArray(groupsRes?.data) ? groupsRes.data : []));
                const cGroups = contactGroupsRes?.data?.data || contactGroupsRes?.data?.records || [];
                setContactGroups(Array.isArray(cGroups) ? cGroups : []);

                const leadsList = Array.isArray(leadsRes?.matchingLeads)
                    ? leadsRes.matchingLeads
                    : Array.isArray(leadsRes?.data)
                    ? leadsRes.data
                    : Array.isArray(leadsRes)
                    ? leadsRes
                    : [];
                setMatchedLeads(leadsList);

                const approved = (templatesRes?.data?.templates || []).filter((t: any) => t.status === "APPROVED");
                setTemplates(approved);
                setRegistry(registryRes?.data?.data || {});

                const accts = accountsRes?.accounts || accountsRes?.data || (Array.isArray(accountsRes) ? accountsRes : []);
                setWaAccounts(Array.isArray(accts) ? accts : []);
                if (Array.isArray(accts) && accts.length > 0) {
                    setSelectedWaAccount(accts[0]);
                }
            } catch (error) {
                console.error("[MarketingBroadcast] Fetch error:", error);
                Alert.alert("Error", "Could not load broadcast details.");
            } finally {
                setLoading(false);
            }
        };
        fetchData();
    }, [targetId, isProjectMode, dealId, projectId]);

    const isSelectedBaileys = Boolean(
        selectedWaAccount &&
            (String(selectedWaAccount.type || "").toLowerCase() === "baileys" ||
                String(selectedWaAccount.provider || "").toLowerCase() === "baileys" ||
                Boolean(selectedWaAccount.isBaileys))
    );

    useEffect(() => {
        if (!selectedWaAccount || !isSelectedBaileys) {
            setBaileysGroups([]);
            setSelectedWaGroups([]);
            return;
        }
        const acctId = String(selectedWaAccount._id || selectedWaAccount.id || selectedWaAccount.sessionId || "");
        if (!acctId) return;
        let cancelled = false;
        setLoadingBaileysGroups(true);
        getBaileysGroups(acctId)
            .then((res) => {
                if (cancelled) return;
                const list = res?.groups || res?.data || (Array.isArray(res) ? res : []);
                setBaileysGroups(Array.isArray(list) ? list : []);
            })
            .catch(() => {
                if (!cancelled) setBaileysGroups([]);
            })
            .finally(() => {
                if (!cancelled) setLoadingBaileysGroups(false);
            });
        return () => {
            cancelled = true;
        };
    }, [selectedWaAccount, isSelectedBaileys]);

    const toggleId = (setter: React.Dispatch<React.SetStateAction<string[]>>, id: string) => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        setter((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    };

    const meta = entity?.broadcastMetadata;

    const entityHeadline = useMemo(() => {
        if (!entity) return isProjectMode ? "Project Broadcast" : "Deal Broadcast";
        if (isProjectMode) return resolveDisplayValue(entity.name, { fallback: "Project" });
        const proj = resolveDisplayValue(entity.projectName || entity.projectId, { getLookupValue, fallback: "" });
        const unit = resolveDisplayValue(entity.unitNo || entity.unitNumber, { getLookupValue, fallback: "" });
        const floor = /^(rent|lease)$/i.test(String(resolveDisplayValue(entity.intent, { getLookupValue, fallback: "" }) || "")) && entity.floor
            ? String(entity.floor).trim()
            : (entity.rentalScope === "FLOOR_WISE" && entity.floor ? String(entity.floor).trim() : "");
        return meta?.title || [proj, unit ? `#${unit}` : "", floor].filter(Boolean).join(" ") || entity.dealId || "Deal";
    }, [entity, isProjectMode, meta?.title, getLookupValue]);

    const entitySubline = useMemo(() => {
        if (!entity) return "";
        if (isProjectMode) {
            const loc = [
                resolveDisplayValue(entity.address?.location, { getLookupValue, fallback: "" }),
                resolveDisplayValue(entity.address?.city, { getLookupValue, fallback: "" }),
            ]
                .filter(Boolean)
                .join(", ");
            return loc || entity.locationSearch || "Active Project Inventory";
        }
        return meta?.location || resolveDisplayValue(entity.location, { getLookupValue, fallback: "Kurukshetra" });
    }, [entity, isProjectMode, meta?.location, getLookupValue]);

    const handleLaunch = async () => {
        if (
            selectedGroups.length === 0 &&
            selectedContactGroups.length === 0 &&
            selectedLeadIds.length === 0 &&
            selectedWaGroups.length === 0
        ) {
            Alert.alert("Audience Required", "Select at least one broker group, contact group, WA group, or lead.");
            return;
        }

        const selectedChannels = Object.entries(channels)
            .filter(([_, val]) => val)
            .map(([key]) => key);

        if (selectedChannels.length === 0) {
            Alert.alert("Channel Missing", "Select at least one distribution channel.");
            return;
        }

        if (
            selectedChannels.includes("whatsapp") &&
            !isSelectedBaileys &&
            !selectedTemplate &&
            !customMessage.trim() &&
            templates.length > 0
        ) {
            Alert.alert("Template Required", "Select a Meta WhatsApp template or switch to Baileys / enter custom text.");
            return;
        }

        setSending(true);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

        try {
            const payload: Record<string, any> = {
                entityType: isProjectMode ? "project" : "deal",
                ...(isProjectMode ? { projectId } : { dealId }),
                groupIds: selectedGroups,
                contactGroupIds: selectedContactGroups,
                leadIds: selectedLeadIds,
                whatsappGroupJids: selectedWaGroups,
                channels: selectedChannels,
                integrationId: selectedWaAccount?._id || selectedWaAccount?.id || undefined,
                isBaileys: isSelectedBaileys,
                templateId: selectedTemplate?.name || undefined,
                language: selectedTemplate?.language || undefined,
                templateText: customMessage.trim() || undefined,
                scheduledTime: scheduleEnabled
                    ? new Date(Date.now() + scheduleHours * 3600 * 1000).toISOString()
                    : undefined,
            };

            const res = await marketingService.launchBnaBroadcast(payload);
            if (res?.success) {
                const count = res?.dispatchCount ?? res?.totalRecipients ?? "selected";
                Alert.alert(
                    scheduleEnabled ? "Broadcast Scheduled" : "Broadcast Launched",
                    `Queued ${count} recipient(s) across ${selectedChannels.join(", ").toUpperCase()}.`,
                    [{ text: "OK", onPress: () => (router.canGoBack() ? router.back() : router.replace("/(tabs)")) }]
                );
            } else {
                Alert.alert("Broadcast Failed", res?.error || "Could not launch broadcast.");
            }
        } catch (error: any) {
            Alert.alert("Broadcast Failed", error?.response?.data?.error || error?.message || "System error during distribution.");
        } finally {
            setSending(false);
        }
    };

    if (loading) {
        return (
            <View style={[styles.center, { backgroundColor: ft.pageBg }]}>
                <ActivityIndicator size="large" color={ft.accentBlue} />
            </View>
        );
    }

    return (
        <View style={[styles.container, { backgroundColor: ft.pageBg }]}>
            <FormHeroHeader
                title={isProjectMode ? "Broadcast Project" : "Broadcast Deal"}
                subtitle={entityHeadline}
                badgeLabel={isProjectMode ? "PROJECT BNA" : "BNA"}
                onBack={() =>
                    router.canGoBack()
                        ? router.back()
                        : router.replace(isProjectMode ? "/(tabs)/projects" : "/(tabs)/deals")
                }
            />

            <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: 120 }]} showsVerticalScrollIndicator={false}>
                {/* Summary Card */}
                <FormCard>
                    <Text style={[styles.dealTitle, { color: ft.primaryText }]}>{entityHeadline}</Text>
                    <Text style={[styles.dealPrice, { color: ft.accentBlue }]}>
                        {meta?.price ||
                            (entity?.price ? `₹${Number(entity.price).toLocaleString("en-IN")}` : null) ||
                            entity?.priceRange ||
                            "Price on Request"}
                    </Text>
                    <View style={styles.locRow}>
                        <Ionicons name="location" size={14} color={ft.mutedText} />
                        <Text style={[styles.locText, { color: ft.mutedText }]}>{entitySubline}</Text>
                    </View>
                </FormCard>

                {/* Broker / Company Groups */}
                <FormCard>
                    <FormSectionHeader title="Broker / Company Groups" icon="people-outline" color="#2563EB" />
                    {groups.length === 0 ? (
                        <Text style={{ color: ft.mutedText, fontStyle: "italic" }}>
                            No broker groups found.
                        </Text>
                    ) : (
                        <View style={styles.groupsContainer}>
                            {groups.map((group) => {
                                const selected = selectedGroups.includes(group._id);
                                return (
                                    <TouchableOpacity
                                        key={group._id}
                                        style={[
                                            styles.groupBtn,
                                            {
                                                backgroundColor: selected ? ft.accentBlueSolid : ft.subBoxBg,
                                                borderColor: selected ? ft.accentBlueSolid : ft.cardBorder,
                                            },
                                        ]}
                                        onPress={() => toggleId(setSelectedGroups, group._id)}
                                    >
                                        <Ionicons
                                            name={selected ? "checkbox" : "square-outline"}
                                            size={18}
                                            color={selected ? "#fff" : ft.mutedText}
                                        />
                                        <Text style={[styles.groupName, { color: selected ? "#fff" : ft.primaryText }]}>
                                            {group.name}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    )}
                </FormCard>

                {/* Contact Groups */}
                {contactGroups.length > 0 && (
                    <FormCard>
                        <FormSectionHeader title="Contact Groups" icon="albums-outline" color="#8B5CF6" />
                        <View style={styles.groupsContainer}>
                            {contactGroups.map((cg: any) => {
                                const cgId = String(cg._id || cg.id);
                                const selected = selectedContactGroups.includes(cgId);
                                return (
                                    <TouchableOpacity
                                        key={cgId}
                                        style={[
                                            styles.groupBtn,
                                            {
                                                backgroundColor: selected ? "#8B5CF6" : ft.subBoxBg,
                                                borderColor: selected ? "#8B5CF6" : ft.cardBorder,
                                            },
                                        ]}
                                        onPress={() => toggleId(setSelectedContactGroups, cgId)}
                                    >
                                        <Ionicons
                                            name={selected ? "checkbox" : "square-outline"}
                                            size={18}
                                            color={selected ? "#fff" : ft.mutedText}
                                        />
                                        <Text style={[styles.groupName, { color: selected ? "#fff" : ft.primaryText }]}>
                                            {cg.name || cg.title}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </FormCard>
                )}

                {/* Matched Leads / Prospects */}
                {matchedLeads.length > 0 && (
                    <FormCard>
                        <FormSectionHeader
                            title={`${isProjectMode ? "Project Prospects" : "Matched Leads"} (${matchedLeads.length})`}
                            icon="sparkles-outline"
                            color="#10B981"
                        />
                        {matchedLeads.length > 6 && (
                            <TextInput
                                style={{
                                    backgroundColor: ft.inputBg,
                                    borderColor: ft.cardBorder,
                                    borderWidth: 1,
                                    borderRadius: 10,
                                    paddingHorizontal: 12,
                                    paddingVertical: 8,
                                    color: ft.primaryText,
                                    fontSize: 13,
                                    marginBottom: 10,
                                }}
                                placeholder="Filter prospects by name or phone..."
                                placeholderTextColor={ft.mutedText}
                                value={leadSearch}
                                onChangeText={setLeadSearch}
                            />
                        )}
                        <View style={styles.groupsContainer}>
                            {matchedLeads
                                .filter((m: any) => {
                                    const q = leadSearch.trim().toLowerCase();
                                    if (!q) return true;
                                    const l = m.lead || m;
                                    const name = [l.firstName, l.lastName, l.name, l.mobile].filter(Boolean).join(" ").toLowerCase();
                                    return name.includes(q);
                                })
                                .slice(0, 40)
                                .map((m: any, idx: number) => {
                                const l = m.lead || m;
                                const lId = String(l._id || idx);
                                const selected = selectedLeadIds.includes(lId);
                                const lName =
                                    [l.firstName, l.lastName].filter(Boolean).join(" ") || l.name || "Prospect";
                                return (
                                    <TouchableOpacity
                                        key={lId}
                                        style={[
                                            styles.groupBtn,
                                            {
                                                backgroundColor: selected ? "#10B981" : ft.subBoxBg,
                                                borderColor: selected ? "#10B981" : ft.cardBorder,
                                            },
                                        ]}
                                        onPress={() => toggleId(setSelectedLeadIds, lId)}
                                    >
                                        <Ionicons
                                            name={selected ? "checkbox" : "square-outline"}
                                            size={18}
                                            color={selected ? "#fff" : ft.mutedText}
                                        />
                                        <Text style={[styles.groupName, { color: selected ? "#fff" : ft.primaryText }]}>
                                            {lName}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </FormCard>
                )}

                {/* Channels */}
                <FormCard>
                    <FormSectionHeader title="Distribution Channels" icon="megaphone-outline" color="#7C3AED" />
                    <View style={[styles.card, { backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder }]}>
                        {[
                            { key: "whatsapp" as const, label: "WhatsApp Business / Baileys", icon: "logo-whatsapp" as const, color: "#128C7E" },
                            { key: "rcs" as const, label: "Google RCS Rich Card", icon: "chatbox-ellipses-outline" as const, color: "#2563EB" },
                            { key: "sms" as const, label: "SMS (DLT)", icon: "chatbubble-ellipses" as const, color: "#F59E0B" },
                            { key: "email" as const, label: "Professional Email", icon: "mail" as const, color: "#EF4444" },
                        ].map((ch, idx) => (
                            <React.Fragment key={ch.key}>
                                {idx > 0 && <View style={[styles.divider, { backgroundColor: ft.cardBorder }]} />}
                                <View style={styles.channelRow}>
                                    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                                        <Ionicons name={ch.icon} size={22} color={ch.color} />
                                        <Text style={[styles.channelLabel, { color: ft.primaryText }]}>{ch.label}</Text>
                                    </View>
                                    <Switch
                                        value={channels[ch.key]}
                                        onValueChange={(val) => setChannels((c) => ({ ...c, [ch.key]: val }))}
                                        trackColor={{ false: "#767577", true: ft.accentBlueSolid }}
                                    />
                                </View>
                            </React.Fragment>
                        ))}
                    </View>
                </FormCard>

                {/* WhatsApp Sender Account & Baileys Groups */}
                {channels.whatsapp && waAccounts.length > 0 && (
                    <FormCard>
                        <FormSectionHeader title="WhatsApp Sender Account" icon="phone-portrait-outline" color="#128C7E" />
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                            {waAccounts.map((acct: any, idx: number) => {
                                const aId = String(acct._id || acct.id || acct.sessionId || idx);
                                const curId = String(selectedWaAccount?._id || selectedWaAccount?.id || selectedWaAccount?.sessionId || "");
                                const active = curId === aId;
                                const label = acct.name || acct.displayName || acct.phoneNumber || acct.sessionId || `Account ${idx + 1}`;
                                return (
                                    <TouchableOpacity
                                        key={aId}
                                        onPress={() => setSelectedWaAccount(acct)}
                                        style={[
                                            styles.templateTab,
                                            {
                                                backgroundColor: active ? "#128C7E" : ft.subBoxBg,
                                                borderColor: active ? "#128C7E" : ft.cardBorder,
                                            },
                                        ]}
                                    >
                                        <Text style={[styles.templateTabText, { color: active ? "#FFF" : ft.primaryText }]}>
                                            {label}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>

                        {isSelectedBaileys && (
                            <View style={{ marginTop: 12 }}>
                                <Text style={[styles.sectionTitle, { color: ft.mutedText }]}>BAILEYS WHATSAPP GROUPS</Text>
                                {loadingBaileysGroups ? (
                                    <ActivityIndicator size="small" color="#128C7E" />
                                ) : baileysGroups.length === 0 ? (
                                    <Text style={{ color: ft.mutedText, fontSize: 12 }}>No active WhatsApp groups synced for this session.</Text>
                                ) : (
                                    <View style={styles.groupsContainer}>
                                        {baileysGroups.map((g: any, i: number) => {
                                            const jid = String(g.id || g.jid || i);
                                            const selected = selectedWaGroups.includes(jid);
                                            return (
                                                <TouchableOpacity
                                                    key={jid}
                                                    onPress={() => toggleId(setSelectedWaGroups, jid)}
                                                    style={[
                                                        styles.groupBtn,
                                                        {
                                                            backgroundColor: selected ? "#128C7E" : ft.subBoxBg,
                                                            borderColor: selected ? "#128C7E" : ft.cardBorder,
                                                        },
                                                    ]}
                                                >
                                                    <Ionicons
                                                        name={selected ? "checkbox" : "square-outline"}
                                                        size={18}
                                                        color={selected ? "#FFF" : ft.mutedText}
                                                    />
                                                    <Text style={[styles.groupName, { color: selected ? "#FFF" : ft.primaryText }]}>
                                                        {g.subject || g.name || jid}
                                                    </Text>
                                                </TouchableOpacity>
                                            );
                                        })}
                                    </View>
                                )}
                            </View>
                        )}
                    </FormCard>
                )}

                {/* Template & Custom Copy */}
                {channels.whatsapp && (
                    <FormCard>
                        <FormSectionHeader title="WhatsApp Template & Message" icon="chatbubbles-outline" color="#22C55E" />
                        {templates.length > 0 && !isSelectedBaileys && (
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.templatesScroll}>
                                {templates.map((t) => {
                                    const selected = (selectedTemplate?.id || selectedTemplate?.name) === (t.id || t.name);
                                    return (
                                        <TouchableOpacity
                                            key={t.id || t.name}
                                            style={[
                                                styles.templateTab,
                                                {
                                                    backgroundColor: selected ? ft.accentBlueSolid : ft.subBoxBg,
                                                    borderColor: selected ? ft.accentBlueSolid : ft.cardBorder,
                                                },
                                            ]}
                                            onPress={() => setSelectedTemplate(t)}
                                        >
                                            <Text style={[styles.templateTabText, { color: selected ? "#fff" : ft.primaryText }]}>
                                                {String(t.name || "").replace(/_/g, " ")}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                        )}

                        <TextInput
                            style={[
                                styles.customInput,
                                {
                                    color: ft.primaryText,
                                    backgroundColor: ft.subBoxBg,
                                    borderColor: ft.cardBorder,
                                },
                            ]}
                            placeholder="Optional custom broadcast message or pitch override..."
                            placeholderTextColor={ft.mutedText}
                            value={customMessage}
                            onChangeText={setCustomMessage}
                            multiline
                            textAlignVertical="top"
                        />
                    </FormCard>
                )}

                {/* Message Preview */}
                <FormCard>
                    <FormSectionHeader title="Live Preview" icon="eye-outline" color="#0EA5E9" />
                    <View
                        style={[
                            styles.previewBox,
                            {
                                backgroundColor: isDark ? "#1E293B" : "#DCF8C6",
                                borderLeftWidth: 4,
                                borderLeftColor: "#25D366",
                            },
                        ]}
                    >
                        <Text style={[styles.previewText, { color: isDark ? "#CBD5E1" : "#075E54" }]}>
                            {customMessage.trim()
                                ? customMessage.trim()
                                : selectedTemplate
                                ? (() => {
                                      const bodyComp = selectedTemplate.components?.find(
                                          (c: any) => c.type?.toUpperCase() === "BODY"
                                      );
                                      const body = bodyComp?.text || selectedTemplate.body || selectedTemplate.content || "";
                                      const resolveSource = (source: string) => {
                                          switch (source) {
                                              case "customer_name":
                                                  return "[Recipient Name]";
                                              case "floor":
                                              case "floor_level":
                                              case "floorLevel":
                                                  return entity?.floor ? String(entity.floor) : "";
                                              case "property_list_default":
                                              case "matchListDefault":
                                                  return `1️⃣ 🏢 ${entityHeadline}${entity?.floor ? ` (${entity.floor})` : ""} | 📐 ${meta?.features?.[0] || "Specs"} | 💰 ${meta?.price || "Price on Request"}`;
                                              default:
                                                  return `[${source}]`;
                                          }
                                      };
                                      let preview = body;
                                      const varMatches = preview.match(/{{(\d+)}}/g) || [];
                                      varMatches.forEach((m: string) => {
                                          const idx = m.replace(/[{}]/g, "");
                                          const config = registry[idx];
                                          const source = typeof config === "object" ? config.source : config;
                                          preview = preview.replace(m, resolveSource(source || idx));
                                      });
                                      return preview || "Message content loading...";
                                  })()
                                : `🏢 ${isProjectMode ? "PROJECT UPDATE" : "BROKER UPDATE"}: ${entityHeadline}\n📍 Location: ${entitySubline}`}
                        </Text>
                    </View>
                </FormCard>

                {/* Schedule */}
                <FormCard>
                    <View style={styles.channelRow}>
                        <View style={{ flex: 1 }}>
                            <Text style={[styles.channelLabel, { color: ft.primaryText }]}>Schedule Broadcast</Text>
                            <Text style={{ fontSize: 11, color: ft.mutedText, marginTop: 2 }}>
                                {scheduleEnabled ? `Queued for ${scheduleHours} hour(s) from now` : "Dispatch immediately"}
                            </Text>
                        </View>
                        <Switch
                            value={scheduleEnabled}
                            onValueChange={setScheduleEnabled}
                            trackColor={{ false: "#767577", true: ft.accentBlueSolid }}
                        />
                    </View>
                    {scheduleEnabled && (
                        <View style={[styles.groupsContainer, { marginTop: 8 }]}>
                            {[1, 2, 6, 24].map((h) => (
                                <TouchableOpacity
                                    key={h}
                                    onPress={() => setScheduleHours(h)}
                                    style={[
                                        styles.groupBtn,
                                        {
                                            backgroundColor: scheduleHours === h ? ft.accentBlueSolid : ft.subBoxBg,
                                            borderColor: scheduleHours === h ? ft.accentBlueSolid : ft.cardBorder,
                                        },
                                    ]}
                                >
                                    <Text style={{ fontSize: 12, fontWeight: "700", color: scheduleHours === h ? "#FFF" : ft.primaryText }}>
                                        +{h}h
                                    </Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                    )}
                </FormCard>

                {/* Live Broadcast Board */}
                <LiveBroadcastBoard dealId={dealId || undefined} projectId={projectId || undefined} />
            </ScrollView>

            <FormStickyFooter
                primaryLabel={scheduleEnabled ? "Schedule Broadcast" : "Launch Broadcast"}
                onPrimaryPress={handleLaunch}
                primaryLoading={sending}
                primaryDisabled={sending}
                primaryIcon="rocket"
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    scroll: { padding: 16, gap: 12 },
    center: { flex: 1, alignItems: "center", justifyContent: "center" },
    dealTitle: { fontSize: 18, fontWeight: "800", marginBottom: 6 },
    dealPrice: { fontSize: 20, fontWeight: "900", marginBottom: 8 },
    locRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    locText: { fontSize: 13, fontWeight: "600" },
    sectionTitle: { fontSize: 10, fontWeight: "900", marginBottom: 8, letterSpacing: 0.8 },
    groupsContainer: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    groupBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 10,
        borderWidth: 1,
    },
    groupName: { fontSize: 13, fontWeight: "700" },
    card: { borderRadius: 14, borderWidth: 1, overflow: "hidden" },
    channelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 14 },
    channelLabel: { fontSize: 14, fontWeight: "700" },
    divider: { height: 1 },
    templatesScroll: { marginBottom: 10 },
    templateTab: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10, borderWidth: 1, marginRight: 8 },
    templateTabText: { fontSize: 12, fontWeight: "700", textTransform: "capitalize" },
    customInput: {
        minHeight: 84,
        borderRadius: 10,
        borderWidth: 1,
        padding: 10,
        fontSize: 13,
        marginTop: 6,
    },
    previewBox: { padding: 14, borderRadius: 12 },
    previewText: { fontSize: 13, lineHeight: 20 },
});
