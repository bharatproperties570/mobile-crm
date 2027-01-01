import React from "react";
import { View, Text, StyleSheet, TouchableOpacity, Linking } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";
import { resolveDisplayValue } from "@/utils/resolveDisplay";
import { formatReferralContactName, getReferralContactPhone } from "@/utils/referralContactFilter";
import { DetailCard, DetailSectionHeader, DetailInfoRow } from "./DetailPrimitives";

export interface ContactLeadDetailsTabProps {
    record: any;
    recordType: "lead" | "contact";
    getLookupValue: (type: string, val: any) => string;
    findUser?: (id: string) => any;
    findTeam?: (id: string) => any;
    insightText?: string;
    rentalSummary?: {
        mandatesCount?: number;
        mandates?: any[];
        tenanciesCount?: number;
        tenancies?: any[];
        pendingSettlementAmount?: number;
    } | null;
}

const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;

function resolveClean(
    val: unknown,
    typeHint: string,
    getLookupValue: (type: string, val: any) => string,
    findUser?: (id: string) => any,
    findTeam?: (id: string) => any
): string {
    const out = resolveDisplayValue(val, {
        typeHint,
        getLookupValue,
        findUser,
        findTeam,
        fallback: "",
    }).trim();
    if (!out || out === "—" || OBJECT_ID_RE.test(out)) return "";
    return out;
}

function formatDateDisplay(val: unknown): string {
    if (!val) return "";
    const d = new Date(val as string);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
    });
}

function formatInrAmount(val: unknown): string {
    if (val === null || val === undefined || val === "") return "";
    const num = Number(String(val).replace(/[^\d.-]/g, ""));
    if (Number.isNaN(num)) return String(val);
    return `₹${num.toLocaleString("en-IN")}`;
}

export function formatFullAddress(
    addr: any,
    getLookupValue: (type: string, val: any) => string
): string {
    if (!addr || typeof addr !== "object") return "";
    const resolveAddr = (type: string, val: unknown) => {
        if (val === null || val === undefined || val === "") return "";
        if (typeof val === "object") {
            const obj = val as Record<string, any>;
            return String(obj.lookup_value || obj.name || obj.label || obj.value || "").trim();
        }
        const raw = String(val).trim();
        if (!raw) return "";
        if (OBJECT_ID_RE.test(raw)) {
            const looked = getLookupValue(type, raw);
            return looked && looked !== "—" ? looked.trim() : "";
        }
        return raw;
    };

    return [
        resolveAddr("Any", addr.hNo),
        resolveAddr("Any", addr.street),
        resolveAddr("Any", addr.area),
        resolveAddr("Location", addr.location),
        resolveAddr("City", addr.city),
        resolveAddr("Tehsil", addr.tehsil),
        resolveAddr("State", addr.state),
        resolveAddr("Country", addr.country),
        resolveAddr("PostOffice", addr.postOffice),
        resolveAddr("Pincode", addr.pincode ?? addr.pinCode),
    ]
        .filter((part, idx, arr) => Boolean(part) && arr.indexOf(part) === idx)
        .join(", ");
}

function formatLeadLocFallback(
    lead: any,
    getLookupValue: (type: string, val: any) => string
): string {
    if (!lead) return "";
    const resolvePart = (type: string, val: unknown) =>
        resolveDisplayValue(val, { typeHint: type, getLookupValue, fallback: "" }).trim();
    return [
        resolvePart("Any", lead.locHNo),
        resolvePart("Any", lead.locStreet || lead.streetAddress),
        resolvePart("Any", lead.locArea),
        resolvePart("Location", lead.location),
        resolvePart("City", lead.locCity),
        resolvePart("State", lead.locState),
        resolvePart("Country", lead.locCountry),
        resolvePart("Pincode", lead.locPincode),
    ]
        .filter((part) => Boolean(part) && part !== "—" && !OBJECT_ID_RE.test(part))
        .join(", ");
}

export const ContactLeadDetailsTab = React.memo(function ContactLeadDetailsTab({
    record,
    recordType,
    getLookupValue,
    findUser,
    findTeam,
    insightText,
    rentalSummary,
}: ContactLeadDetailsTabProps) {
    const { theme, isDarkMode } = useTheme();
    const isDark = Boolean(isDarkMode);

    if (!record) return null;

    // For Leads, nested Contact profile fields live in record.contactDetails when populated
    const profile =
        record.contactDetails && typeof record.contactDetails === "object"
            ? record.contactDetails
            : record;

    // 1. Acquisition, Attribution & Assignment
    const relationLabel =
        recordType === "contact"
            ? resolveClean(record.status, "Status", getLookupValue, findUser, findTeam)
            : "";
    const roleType =
        recordType === "lead" ? String(record.role_type || "").trim() : "";

    const sourceLabel =
        resolveClean(record.source, "Source", getLookupValue, findUser, findTeam) || "Direct";
    const subSourceLabel =
        resolveClean(record.subSource, "Sub-Source", getLookupValue, findUser, findTeam) ||
        resolveClean(profile?.subSource, "Sub-Source", getLookupValue, findUser, findTeam);
    const campaignLabel = resolveClean(
        record.campaign,
        "Campaign",
        getLookupValue,
        findUser,
        findTeam
    );

    const teamLabel = resolveClean(
        record.assignment?.team?.length
            ? record.assignment.team
            : record.teams?.length
            ? record.teams
            : record.team,
        "Any",
        getLookupValue,
        findUser,
        findTeam
    );

    const assignedToName =
        resolveClean(record.assignment?.assignedTo, "Any", getLookupValue, findUser, findTeam) ||
        resolveClean(record.assignedTo, "Any", getLookupValue, findUser, findTeam) ||
        resolveClean(record.owner, "Any", getLookupValue, findUser, findTeam) ||
        "Unassigned";

    const ownerName = resolveClean(record.owner, "Any", getLookupValue, findUser, findTeam);
    const distinctOwner =
        ownerName && ownerName.toLowerCase() !== assignedToName.toLowerCase() ? ownerName : "";

    const rawVisibility =
        record.assignment?.visibleTo || record.visibleTo || record.visibility || "";
    const visibilityLabel =
        rawVisibility === "private"
            ? "Private"
            : rawVisibility === "public"
            ? "Public"
            : rawVisibility
            ? String(rawVisibility)
            : recordType === "lead"
            ? "Public"
            : "Everyone";

    const createdOnText = formatDateDisplay(record.createdAt);

    const utmSource = record.utm_source || record.source_meta?.utm_source || "";
    const utmMedium = record.utm_medium || record.source_meta?.utm_medium || "";
    const utmCampaign = record.utm_campaign || record.source_meta?.utm_campaign || "";
    const hasUtms = Boolean(utmSource || utmMedium || utmCampaign);

    const descriptionText = String(
        record.description || profile?.description || ""
    ).trim();
    const tags: string[] = Array.isArray(record.tags)
        ? record.tags
        : Array.isArray(profile?.tags)
        ? profile.tags
        : [];

    // 2. Alternate Phones/Emails & Social Connect (Hero already displays Primary Mobile/Email)
    const rawPhones: Array<{ number: string; type?: string }> = [];
    const seenPhones = new Set<string>();
    const addPhone = (num: unknown, type?: string) => {
        const clean = String(num || "").trim();
        if (!clean || clean === "—") return;
        const digits = clean.replace(/\D/g, "").slice(-10) || clean;
        if (seenPhones.has(digits)) return;
        seenPhones.add(digits);
        rawPhones.push({ number: clean, type: type || "Mobile" });
    };
    if (Array.isArray(profile?.phones)) {
        profile.phones.forEach((p: any) => addPhone(p?.number ?? p, p?.type));
    }
    if (Array.isArray(record.phones)) {
        record.phones.forEach((p: any) => addPhone(p?.number ?? p, p?.type));
    }
    addPhone(record.mobile || profile?.mobile, "Primary");

    const rawEmails: Array<{ address: string; type?: string }> = [];
    const seenEmails = new Set<string>();
    const addEmail = (addr: unknown, type?: string) => {
        const clean = String(addr || "").trim();
        if (!clean || clean === "—") return;
        const key = clean.toLowerCase();
        if (seenEmails.has(key)) return;
        seenEmails.add(key);
        rawEmails.push({ address: clean, type: type || "Personal" });
    };
    if (Array.isArray(profile?.emails)) {
        profile.emails.forEach((e: any) => addEmail(e?.address ?? e, e?.type));
    }
    if (Array.isArray(record.emails)) {
        record.emails.forEach((e: any) => addEmail(e?.address ?? e, e?.type));
    }
    addEmail(record.email || profile?.email, "Primary");

    const extraPhones = rawPhones.slice(1);
    const extraEmails = rawEmails.slice(1);
    const socialLinks = (Array.isArray(profile?.socialMedia) ? profile.socialMedia : []).filter(
        (soc: any) => soc && soc.url && String(soc.url).trim() !== ""
    );
    const hasSecondaryComm =
        extraPhones.length > 0 || extraEmails.length > 0 || socialLinks.length > 0;

    // 3. Family & Personal Profile (Single unified card — zero duplicate Gender/DOB, matches Web CRM Family Connect)
    const rawFather =
        profile?.fatherName ||
        profile?.father_name ||
        profile?.relationName ||
        record.fatherName ||
        record.father_name ||
        record.relationName ||
        profile?.customFields?.fatherName ||
        record.customFields?.fatherName ||
        "";
    const cleanedFather = String(rawFather).trim();
    const fatherName =
        !cleanedFather ||
        cleanedFather === "null" ||
        cleanedFather === "undefined" ||
        /^[-—\s]+$/.test(cleanedFather)
            ? ""
            : cleanedFather;
    const gender = resolveClean(
        profile?.gender || record.gender,
        "Gender",
        getLookupValue,
        findUser,
        findTeam
    );
    const birthDate = formatDateDisplay(profile?.birthDate || record.birthDate);
    const maritalStatus = resolveClean(
        profile?.maritalStatus || record.maritalStatus,
        "MaritalStatus",
        getLookupValue,
        findUser,
        findTeam
    );
    const anniversaryDate = formatDateDisplay(
        profile?.anniversaryDate || record.anniversaryDate
    );
    const nriLabel = recordType === "lead" && record.nri ? "Yes (NRI)" : "";

    // 4. Location Portfolio (Permanent + Correspondence)
    const permanentAddress =
        formatFullAddress(profile?.personalAddress || record.personalAddress, getLookupValue) ||
        (recordType === "lead" ? formatLeadLocFallback(record, getLookupValue) : "");
    const correspondenceAddress = formatFullAddress(
        profile?.correspondenceAddress || record.correspondenceAddress,
        getLookupValue
    );
    const showCorrespondence =
        Boolean(correspondenceAddress) &&
        correspondenceAddress.toLowerCase() !== permanentAddress.toLowerCase();

    // 5. Professional Identity
    const designation = resolveClean(
        profile?.designation || record.designation,
        "ProfessionalDesignation",
        getLookupValue,
        findUser,
        findTeam
    );
    const companyName = String(profile?.company || record.company || "").trim();
    const workOffice = String(profile?.workOffice || record.workOffice || "").trim();
    const profCategory = resolveClean(
        profile?.professionCategory || record.professionCategory,
        "ProfessionalCategory",
        getLookupValue,
        findUser,
        findTeam
    );
    const profSubCategory = resolveClean(
        profile?.professionSubCategory || record.professionSubCategory,
        "ProfessionalSubCategory",
        getLookupValue,
        findUser,
        findTeam
    );
    const hasProfessional = Boolean(
        designation || companyName || workOffice || profCategory || profSubCategory
    );

    // 6. Academic Background (Education)
    const educations: any[] = Array.isArray(profile?.educations) ? profile.educations : [];

    // 7. Financial Strength (Income & Loans)
    const incomes: any[] = Array.isArray(profile?.incomes) ? profile.incomes : [];
    const loans: any[] = Array.isArray(profile?.loans) ? profile.loans : [];

    return (
        <View style={styles.container}>
            {insightText ? (
                <View
                    style={[
                        styles.insightCard,
                        {
                            backgroundColor: theme.primary + (isDark ? "18" : "0D"),
                            borderColor: theme.primary + "30",
                        },
                    ]}
                >
                    <View style={[styles.insightIconBox, { backgroundColor: theme.primary + "20" }]}>
                        <Ionicons name="sparkles-outline" size={16} color={theme.primary} />
                    </View>
                    <Text style={[styles.insightText, { color: theme.text }]}>{insightText}</Text>
                </View>
            ) : null}

            {/* 1. Family & Personal Profile (Always shown at top like Web CRM Family Connect so Father's Name is never hidden) */}
            <DetailCard>
                <DetailSectionHeader
                    title="Family & Personal Profile"
                    icon="heart-outline"
                    color="#EC4899"
                />
                <DetailInfoRow
                    label="Father's Name"
                    value={fatherName}
                    icon="people-outline"
                    iconColor="#0891B2"
                    showEmpty
                />
                <DetailInfoRow
                    label="Gender"
                    value={gender}
                    icon="transgender-outline"
                    iconColor="#EC4899"
                    showEmpty
                />
                <DetailInfoRow
                    label="Marital Status"
                    value={maritalStatus}
                    icon="heart-outline"
                    iconColor="#EC4899"
                    showEmpty
                />
                <DetailInfoRow
                    label="Date of Birth"
                    value={birthDate}
                    icon="calendar-outline"
                    iconColor="#3B82F6"
                    showEmpty
                />
                <DetailInfoRow
                    label="Anniversary Date"
                    value={anniversaryDate}
                    icon="heart-circle-outline"
                    iconColor="#EC4899"
                    showEmpty
                />
                {nriLabel ? (
                    <DetailInfoRow
                        label="Residency"
                        value={nriLabel}
                        icon="airplane-outline"
                        iconColor="#6366F1"
                    />
                ) : null}
            </DetailCard>

            {/* 2. Acquisition, Assignment & Attribution */}
            <DetailCard>
                <DetailSectionHeader
                    title="Acquisition & Assignment"
                    icon="megaphone-outline"
                    color="#2563EB"
                />
                {relationLabel ? (
                    <DetailInfoRow
                        label="Relation / Status"
                        value={relationLabel}
                        icon="people-circle-outline"
                        iconColor="#2563EB"
                        accent
                    />
                ) : null}
                {roleType ? (
                    <DetailInfoRow
                        label="Buyer Persona"
                        value={roleType}
                        icon="person-outline"
                        iconColor="#7C3AED"
                    />
                ) : null}
                <DetailInfoRow
                    label="Source"
                    value={sourceLabel}
                    icon="megaphone-outline"
                    iconColor="#2563EB"
                    accent={!relationLabel}
                />
                {subSourceLabel ? (
                    <DetailInfoRow
                        label="Sub-Source"
                        value={subSourceLabel}
                        icon="git-branch-outline"
                        iconColor="#8B5CF6"
                    />
                ) : null}
                {campaignLabel ? (
                    <DetailInfoRow
                        label="Campaign"
                        value={campaignLabel}
                        icon="flag-outline"
                        iconColor="#D97706"
                    />
                ) : null}
                {record.referredBy && typeof record.referredBy === "object" ? (
                    <DetailInfoRow
                        label="Referred By"
                        value={[
                            formatReferralContactName(record.referredBy, getLookupValue),
                            getReferralContactPhone(record.referredBy),
                        ]
                            .filter(Boolean)
                            .join(" • ")}
                        icon="person-add-outline"
                        iconColor="#4F46E5"
                    />
                ) : null}
                <DetailInfoRow
                    label="Assigned To"
                    value={assignedToName}
                    icon="person-circle-outline"
                    iconColor="#8B5CF6"
                />
                {distinctOwner ? (
                    <DetailInfoRow
                        label="Owner"
                        value={distinctOwner}
                        icon="shield-checkmark-outline"
                        iconColor="#059669"
                    />
                ) : null}
                <DetailInfoRow
                    label="Team"
                    value={teamLabel || "No Team"}
                    icon="people-outline"
                    iconColor="#0891B2"
                />
                <DetailInfoRow
                    label="Visibility"
                    value={visibilityLabel}
                    icon={
                        visibilityLabel.toLowerCase() === "private"
                            ? "lock-closed-outline"
                            : "earth-outline"
                    }
                    iconColor="#10B981"
                />
                {createdOnText ? (
                    <DetailInfoRow
                        label="Created On"
                        value={createdOnText}
                        icon="calendar-outline"
                        iconColor="#3B82F6"
                    />
                ) : null}

                {hasUtms && (
                    <View style={styles.subBlock}>
                        <Text style={[styles.subBlockLabel, { color: theme.textSecondary }]}>
                            MARKETING ATTRIBUTION (UTM)
                        </Text>
                        <View style={styles.chipWrap}>
                            {utmSource ? (
                                <View
                                    style={[
                                        styles.utmChip,
                                        {
                                            backgroundColor: isDark
                                                ? "rgba(37, 99, 235, 0.16)"
                                                : "#EFF6FF",
                                            borderColor: isDark
                                                ? "rgba(96, 165, 250, 0.35)"
                                                : "#BFDBFE",
                                        },
                                    ]}
                                >
                                    <Text style={[styles.utmKey, { color: "#3B82F6" }]}>SOURCE</Text>
                                    <Text
                                        style={[
                                            styles.utmVal,
                                            { color: isDark ? "#DBEAFE" : "#1E40AF" },
                                        ]}
                                    >
                                        {utmSource}
                                    </Text>
                                </View>
                            ) : null}
                            {utmMedium ? (
                                <View
                                    style={[
                                        styles.utmChip,
                                        {
                                            backgroundColor: isDark
                                                ? "rgba(37, 99, 235, 0.16)"
                                                : "#EFF6FF",
                                            borderColor: isDark
                                                ? "rgba(96, 165, 250, 0.35)"
                                                : "#BFDBFE",
                                        },
                                    ]}
                                >
                                    <Text style={[styles.utmKey, { color: "#3B82F6" }]}>MEDIUM</Text>
                                    <Text
                                        style={[
                                            styles.utmVal,
                                            { color: isDark ? "#DBEAFE" : "#1E40AF" },
                                        ]}
                                    >
                                        {utmMedium}
                                    </Text>
                                </View>
                            ) : null}
                            {utmCampaign ? (
                                <View
                                    style={[
                                        styles.utmChip,
                                        {
                                            backgroundColor: isDark
                                                ? "rgba(37, 99, 235, 0.16)"
                                                : "#EFF6FF",
                                            borderColor: isDark
                                                ? "rgba(96, 165, 250, 0.35)"
                                                : "#BFDBFE",
                                        },
                                    ]}
                                >
                                    <Text style={[styles.utmKey, { color: "#3B82F6" }]}>
                                        CAMPAIGN
                                    </Text>
                                    <Text
                                        style={[
                                            styles.utmVal,
                                            { color: isDark ? "#DBEAFE" : "#1E40AF" },
                                        ]}
                                    >
                                        {utmCampaign}
                                    </Text>
                                </View>
                            ) : null}
                        </View>
                    </View>
                )}

                {descriptionText ? (
                    <View
                        style={[
                            styles.noteCallout,
                            {
                                backgroundColor: isDark ? "rgba(255,255,255,0.04)" : "#F8FAFC",
                                borderColor: isDark ? "rgba(255,255,255,0.08)" : "#E2E8F0",
                            },
                        ]}
                    >
                        <Text style={[styles.subBlockLabel, { color: theme.textSecondary }]}>
                            PROFILE DESCRIPTION
                        </Text>
                        <Text style={[styles.noteText, { color: theme.text }]}>
                            {descriptionText}
                        </Text>
                    </View>
                ) : null}

                {tags.length > 0 && (
                    <View style={styles.tagRow}>
                        {tags.map((t, i) => (
                            <View
                                key={`${t}-${i}`}
                                style={[
                                    styles.tagChip,
                                    {
                                        backgroundColor: isDark
                                            ? "rgba(37, 99, 235, 0.2)"
                                            : "#0B1E3D",
                                    },
                                ]}
                            >
                                <Text
                                    style={[
                                        styles.tagChipText,
                                        { color: isDark ? "#93C5FD" : "#FFFFFF" },
                                    ]}
                                >
                                    #{String(t).toUpperCase()}
                                </Text>
                            </View>
                        ))}
                    </View>
                )}
            </DetailCard>

            {/* 2. Alternate Contact Channels & Social Connect */}
            {hasSecondaryComm && (
                <DetailCard>
                    <DetailSectionHeader
                        title="Alternate Channels & Social"
                        icon="share-social-outline"
                        color="#0891B2"
                    />
                    {extraPhones.map((p, idx) => (
                        <DetailInfoRow
                            key={`alt-phone-${idx}`}
                            label={`Phone (${p.type || "Alternate"})`}
                            value={p.number}
                            icon="call-outline"
                            iconColor="#10B981"
                            accent
                        />
                    ))}
                    {extraEmails.map((e, idx) => (
                        <DetailInfoRow
                            key={`alt-email-${idx}`}
                            label={`Email (${e.type || "Alternate"})`}
                            value={e.address}
                            icon="mail-outline"
                            iconColor="#3B82F6"
                        />
                    ))}
                    {socialLinks.length > 0 && (
                        <View style={styles.subBlock}>
                            <Text style={[styles.subBlockLabel, { color: theme.textSecondary }]}>
                                SOCIAL CONNECT
                            </Text>
                            <View style={styles.chipWrap}>
                                {socialLinks.map((soc: any, i: number) => {
                                    const platformName =
                                        resolveClean(
                                            soc.platform,
                                            "SocialPlatform",
                                            getLookupValue,
                                            findUser,
                                            findTeam
                                        ) || "Profile";
                                    const url = String(soc.url).startsWith("http")
                                        ? String(soc.url)
                                        : `https://${soc.url}`;
                                    return (
                                        <TouchableOpacity
                                            key={`soc-${i}`}
                                            style={[
                                                styles.socialChip,
                                                {
                                                    backgroundColor: isDark
                                                        ? "rgba(255,255,255,0.06)"
                                                        : "#F8FAFC",
                                                    borderColor: theme.border,
                                                },
                                            ]}
                                            onPress={() => Linking.openURL(url).catch(() => {})}
                                        >
                                            <Ionicons
                                                name="globe-outline"
                                                size={13}
                                                color="#2563EB"
                                            />
                                            <Text
                                                style={[
                                                    styles.socialChipText,
                                                    { color: theme.text },
                                                ]}
                                            >
                                                {platformName}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>
                        </View>
                    )}
                </DetailCard>
            )}

            {/* 4. Location Portfolio (Permanent & Correspondence Addresses) */}
            {(permanentAddress || showCorrespondence) && (
                <DetailCard>
                    <DetailSectionHeader
                        title="Location Portfolio"
                        icon="location-outline"
                        color="#F59E0B"
                    />
                    {permanentAddress ? (
                        <View
                            style={[
                                styles.addressCallout,
                                {
                                    backgroundColor: isDark
                                        ? "rgba(255,255,255,0.03)"
                                        : "#F8FAFC",
                                    borderColor: isDark
                                        ? "rgba(255,255,255,0.08)"
                                        : "#E2E8F0",
                                    marginBottom: showCorrespondence ? 10 : 0,
                                },
                            ]}
                        >
                            <View style={styles.addressCalloutHeader}>
                                <Ionicons name="home-outline" size={13} color="#EF4444" />
                                <Text
                                    style={[
                                        styles.subBlockLabel,
                                        { color: theme.textSecondary, marginBottom: 0 },
                                    ]}
                                >
                                    PERMANENT ADDRESS
                                </Text>
                            </View>
                            <Text style={[styles.addressCalloutText, { color: theme.text }]}>
                                {permanentAddress}
                            </Text>
                        </View>
                    ) : null}

                    {showCorrespondence ? (
                        <View
                            style={[
                                styles.addressCallout,
                                {
                                    backgroundColor: isDark
                                        ? "rgba(255,255,255,0.03)"
                                        : "#F8FAFC",
                                    borderColor: isDark
                                        ? "rgba(255,255,255,0.08)"
                                        : "#E2E8F0",
                                },
                            ]}
                        >
                            <View style={styles.addressCalloutHeader}>
                                <Ionicons name="mail-open-outline" size={13} color="#F59E0B" />
                                <Text
                                    style={[
                                        styles.subBlockLabel,
                                        { color: theme.textSecondary, marginBottom: 0 },
                                    ]}
                                >
                                    CORRESPONDENCE ADDRESS
                                </Text>
                            </View>
                            <Text style={[styles.addressCalloutText, { color: theme.text }]}>
                                {correspondenceAddress}
                            </Text>
                        </View>
                    ) : null}
                </DetailCard>
            )}

            {/* 5. Professional Identity */}
            {hasProfessional && (
                <DetailCard>
                    <DetailSectionHeader
                        title="Professional Identity"
                        icon="briefcase-outline"
                        color="#059669"
                    />
                    {(designation || companyName) ? (
                        <View
                            style={[
                                styles.proBanner,
                                {
                                    backgroundColor: isDark
                                        ? "rgba(255,255,255,0.04)"
                                        : "#F8FAFC",
                                    borderColor: isDark
                                        ? "rgba(255,255,255,0.08)"
                                        : "#E2E8F0",
                                },
                            ]}
                        >
                            {designation ? (
                                <Text
                                    style={[
                                        styles.proDesignation,
                                        { color: isDark ? "#60A5FA" : "#0B1E3D" },
                                    ]}
                                >
                                    {designation}
                                </Text>
                            ) : null}
                            {companyName ? (
                                <View style={styles.proCompanyRow}>
                                    <Ionicons name="business-outline" size={14} color="#2563EB" />
                                    <Text style={[styles.proCompanyText, { color: theme.text }]}>
                                        {companyName}
                                    </Text>
                                </View>
                            ) : null}
                        </View>
                    ) : null}

                    {(profCategory || profSubCategory) ? (
                        <View style={[styles.chipWrap, { marginBottom: workOffice ? 8 : 0 }]}>
                            {profCategory ? (
                                <View
                                    style={[
                                        styles.miniBadge,
                                        {
                                            backgroundColor: isDark
                                                ? "rgba(255,255,255,0.08)"
                                                : "#F1F5F9",
                                        },
                                    ]}
                                >
                                    <Text
                                        style={{
                                            fontSize: 11,
                                            fontWeight: "700",
                                            color: theme.textSecondary,
                                        }}
                                    >
                                        {profCategory.toUpperCase()}
                                    </Text>
                                </View>
                            ) : null}
                            {profSubCategory ? (
                                <View
                                    style={[
                                        styles.miniBadge,
                                        {
                                            backgroundColor: isDark
                                                ? "rgba(37, 99, 235, 0.2)"
                                                : "#2563EB15",
                                        },
                                    ]}
                                >
                                    <Text
                                        style={{
                                            fontSize: 11,
                                            fontWeight: "700",
                                            color: isDark ? "#60A5FA" : "#2563EB",
                                        }}
                                    >
                                        {profSubCategory}
                                    </Text>
                                </View>
                            ) : null}
                        </View>
                    ) : null}

                    {workOffice ? (
                        <DetailInfoRow
                            label="Branch / Office"
                            value={workOffice}
                            icon="location-outline"
                            iconColor="#059669"
                        />
                    ) : null}
                </DetailCard>
            )}

            {/* 6. Academic Background */}
            {educations.length > 0 && (
                <DetailCard>
                    <DetailSectionHeader
                        title="Academic Background"
                        icon="school-outline"
                        color="#D97706"
                    />
                    {educations.map((ed: any, i: number) => {
                        const degree = resolveClean(
                            ed.degree,
                            "Degree",
                            getLookupValue,
                            findUser,
                            findTeam
                        );
                        const eduLevel = resolveClean(
                            ed.education,
                            "Education-Level",
                            getLookupValue,
                            findUser,
                            findTeam
                        );
                        const school = String(ed.school || "").trim();
                        return (
                            <View
                                key={`edu-${i}`}
                                style={[
                                    styles.eduBlock,
                                    {
                                        borderLeftColor: isDark
                                            ? "rgba(217, 119, 6, 0.5)"
                                            : "#E2E8F0",
                                        marginBottom: i < educations.length - 1 ? 10 : 0,
                                    },
                                ]}
                            >
                                {degree ? (
                                    <Text style={[styles.eduDegree, { color: theme.text }]}>
                                        {degree}
                                    </Text>
                                ) : null}
                                {school ? (
                                    <Text
                                        style={[
                                            styles.eduSchool,
                                            { color: theme.textSecondary },
                                        ]}
                                    >
                                        {school}
                                    </Text>
                                ) : null}
                                {eduLevel ? (
                                    <Text style={[styles.eduLevel, { color: theme.textLight }]}>
                                        {eduLevel}
                                    </Text>
                                ) : null}
                            </View>
                        );
                    })}
                </DetailCard>
            )}

            {/* 7. Financial Strength */}
            {(incomes.length > 0 || loans.length > 0) && (
                <DetailCard>
                    <DetailSectionHeader
                        title="Financial Strength"
                        icon="wallet-outline"
                        color="#10B981"
                    />
                    {incomes.map((inc: any, i: number) => (
                        <DetailInfoRow
                            key={`inc-${i}`}
                            label={
                                resolveClean(
                                    inc.incomeType,
                                    "Income-Source",
                                    getLookupValue,
                                    findUser,
                                    findTeam
                                ) || "Income"
                            }
                            value={formatInrAmount(inc.amount)}
                            icon="wallet-outline"
                            iconColor="#10B981"
                        />
                    ))}
                    {loans.map((ln: any, i: number) => {
                        const loanType =
                            resolveClean(
                                ln.loanType,
                                "LoanType",
                                getLookupValue,
                                findUser,
                                findTeam
                            ) || "Loan";
                        const bank = resolveClean(
                            ln.bank,
                            "Bank",
                            getLookupValue,
                            findUser,
                            findTeam
                        );
                        const amt = formatInrAmount(ln.loanAmount);
                        return (
                            <DetailInfoRow
                                key={`loan-${i}`}
                                label={`${loanType} Loan`}
                                value={bank ? `${amt} (${bank})` : amt}
                                icon="cash-outline"
                                iconColor="#EF4444"
                            />
                        );
                    })}
                </DetailCard>
            )}

            {/* 8. Rental Portfolio Summary (Contacts) */}
            {rentalSummary && (
                <DetailCard>
                    <DetailSectionHeader
                        title="Rental Portfolio"
                        icon="key-outline"
                        color="#0284C7"
                    />
                    <DetailInfoRow
                        label="Active Mandates"
                        value={String(
                            rentalSummary.mandatesCount ?? rentalSummary.mandates?.length ?? 0
                        )}
                        icon="document-lock-outline"
                        iconColor="#0284C7"
                    />
                    <DetailInfoRow
                        label="Active Tenancies"
                        value={String(
                            rentalSummary.tenanciesCount ?? rentalSummary.tenancies?.length ?? 0
                        )}
                        icon="key-outline"
                        iconColor="#0284C7"
                    />
                    <DetailInfoRow
                        label="Pending Settlements"
                        value={`₹${Number(
                            rentalSummary.pendingSettlementAmount || 0
                        ).toLocaleString("en-IN")}`}
                        icon="wallet-outline"
                        iconColor="#10B981"
                    />
                </DetailCard>
            )}
        </View>
    );
});

const styles = StyleSheet.create({
    container: {
        gap: 12,
    },
    insightCard: {
        flexDirection: "row",
        alignItems: "center",
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
        gap: 10,
    },
    insightIconBox: {
        width: 30,
        height: 30,
        borderRadius: 9,
        alignItems: "center",
        justifyContent: "center",
    },
    insightText: {
        flex: 1,
        fontSize: 12,
        fontWeight: "600",
        lineHeight: 17,
    },
    subBlock: {
        marginTop: 10,
    },
    subBlockLabel: {
        fontSize: 10,
        fontWeight: "800",
        letterSpacing: 0.6,
        marginBottom: 6,
    },
    chipWrap: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 8,
    },
    utmChip: {
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
        borderWidth: 1,
    },
    utmKey: {
        fontSize: 9,
        fontWeight: "800",
        letterSpacing: 0.4,
    },
    utmVal: {
        fontSize: 12,
        fontWeight: "700",
        marginTop: 1,
    },
    noteCallout: {
        marginTop: 10,
        padding: 10,
        borderRadius: 10,
        borderWidth: 1,
    },
    noteText: {
        fontSize: 12.5,
        lineHeight: 18,
    },
    tagRow: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 6,
        marginTop: 10,
    },
    tagChip: {
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 14,
    },
    tagChipText: {
        fontSize: 10,
        fontWeight: "800",
        letterSpacing: 0.3,
    },
    socialChip: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
        borderWidth: 1,
    },
    socialChipText: {
        fontSize: 12,
        fontWeight: "700",
    },
    addressCallout: {
        padding: 10,
        borderRadius: 10,
        borderWidth: 1,
    },
    addressCalloutHeader: {
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        marginBottom: 4,
    },
    addressCalloutText: {
        fontSize: 12.5,
        fontWeight: "600",
        lineHeight: 18,
    },
    proBanner: {
        padding: 10,
        borderRadius: 10,
        borderWidth: 1,
        marginBottom: 8,
    },
    proDesignation: {
        fontSize: 14,
        fontWeight: "800",
        marginBottom: 3,
    },
    proCompanyRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
    },
    proCompanyText: {
        fontSize: 12.5,
        fontWeight: "600",
    },
    miniBadge: {
        paddingHorizontal: 9,
        paddingVertical: 4,
        borderRadius: 6,
    },
    eduBlock: {
        borderLeftWidth: 2,
        paddingLeft: 10,
    },
    eduDegree: {
        fontSize: 13.5,
        fontWeight: "700",
    },
    eduSchool: {
        fontSize: 12,
        fontWeight: "600",
        marginTop: 1,
    },
    eduLevel: {
        fontSize: 11,
        marginTop: 1,
    },
});
