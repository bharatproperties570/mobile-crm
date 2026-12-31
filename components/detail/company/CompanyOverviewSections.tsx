import React from "react";
import { View, Text, TouchableOpacity, StyleSheet, Linking, Alert } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";
import { DetailCard, DetailEmptyBox, DetailInfoRow, DetailSectionHeader } from "@/components/detail/DetailPrimitives";
import { extractNormalizedOffices, formatCurrency, lv } from "./companyFormatters";

interface CompanyOverviewSectionsProps {
    company: any;
    stats: {
        projects: number;
        inventory: number;
        deals: number;
        revenue: number;
        leads?: number;
        bookings?: number;
    };
    commercial?: {
        agreementAlert?: {
            status: "none" | "active" | "expiringSoon" | "expired";
            daysRemaining: number | null;
            endDate: string | null;
        };
    } | null;
    getLookupValue?: (type: string, val: any) => string;
    findUser?: (id: string) => any;
    findTeam?: (id: string) => any;
    onCallPhone?: (phone: string) => void;
    onPressWebsite?: (url: string) => void;
}

export function CompanyOverviewSections({
    company,
    stats,
    commercial,
    getLookupValue,
    findUser,
    findTeam,
    onCallPhone,
}: CompanyOverviewSectionsProps) {
    const { theme, isDarkMode } = useTheme();
    const isDark = Boolean(isDarkMode) || theme.background === "#0F172A" || theme.background === "#121212";
    const alertState = commercial?.agreementAlert;
    const websiteRaw = String(company?.website || company?.websiteUrl || "").trim();
    const sig = company?.authorizedSignatory;
    const hasSignatory = Boolean(sig && (sig.name || sig.mobile || sig.email || sig.designation));
    const groups = Array.isArray(company?.groups) ? company.groups : [];

    const openWebsite = () => {
        if (!websiteRaw) return;
        const normalized = /^https?:\/\//i.test(websiteRaw) ? websiteRaw : `https://${websiteRaw}`;
        Linking.openURL(normalized).catch(() => Alert.alert("Error", "Could not open website URL"));
    };

    return (
        <>
            {alertState && (alertState.status === "expired" || alertState.status === "expiringSoon") && (
                <View
                    style={[
                        styles.alertBanner,
                        {
                            backgroundColor:
                                alertState.status === "expired"
                                    ? isDark
                                        ? "rgba(239,68,68,0.16)"
                                        : "#FEF2F2"
                                    : isDark
                                      ? "rgba(245,158,11,0.16)"
                                      : "#FFFBEB",
                            borderColor: alertState.status === "expired" ? "#FCA5A5" : "#FCD34D",
                        },
                    ]}
                >
                    <Ionicons
                        name={alertState.status === "expired" ? "warning-outline" : "time-outline"}
                        size={18}
                        color={alertState.status === "expired" ? "#DC2626" : "#D97706"}
                    />
                    <Text
                        style={[
                            styles.alertText,
                            { color: alertState.status === "expired" ? (isDark ? "#FCA5A5" : "#B91C1C") : isDark ? "#FCD34D" : "#B45309" },
                        ]}
                    >
                        {alertState.status === "expired"
                            ? "Partner commission agreement has expired. Renew terms before closing new bookings."
                            : `Commission agreement expires in ${alertState.daysRemaining ?? 0} day(s).`}
                    </Text>
                </View>
            )}

            {/* Navy Stats Summary Banner matching Lead/Account-360 UI */}
            <View style={styles.navySnapshotBanner}>
                <View style={styles.navySnapCol}>
                    <Text style={styles.navySnapLabel}>PROJECTS</Text>
                    <Text style={styles.navySnapValue}>{stats.projects || 0}</Text>
                </View>
                <View style={styles.navySnapDivider} />
                <View style={styles.navySnapCol}>
                    <Text style={styles.navySnapLabel}>REVENUE</Text>
                    <Text style={[styles.navySnapValue, { color: "#10B981" }]}>{formatCurrency(stats.revenue)}</Text>
                </View>
                <View style={styles.navySnapDivider} />
                <View style={styles.navySnapCol}>
                    <Text style={styles.navySnapLabel}>DEALS</Text>
                    <Text style={[styles.navySnapValue, { color: "#60A5FA" }]}>{stats.deals || 0}</Text>
                </View>
                {typeof stats.leads === "number" && (
                    <>
                        <View style={styles.navySnapDivider} />
                        <View style={styles.navySnapCol}>
                            <Text style={styles.navySnapLabel}>LEADS</Text>
                            <Text style={[styles.navySnapValue, { color: "#FBBF24" }]}>{stats.leads}</Text>
                        </View>
                    </>
                )}
            </View>

            <DetailCard>
                <DetailSectionHeader title="Corporate Identity & KYC" icon="business-outline" color="#2563EB" />
                <DetailInfoRow label="Relationship Type" value={company?.relationshipType} icon="git-network-outline" iconColor="#2563EB" accent />
                <DetailInfoRow label="Industry" value={lv(company?.industry, "Industry", getLookupValue)} icon="business-outline" iconColor="#2563EB" />
                <DetailInfoRow label="Sub-Category" value={lv(company?.companySubCategory, "SubCategory", getLookupValue)} icon="list-outline" iconColor="#8B5CF6" />
                <DetailInfoRow label="Company Size" value={company?.companySize} icon="people-circle-outline" iconColor="#0EA5E9" />
                <DetailInfoRow label="Annual Turnover" value={company?.annualTurnover} icon="cash-outline" iconColor="#10B981" />
                <DetailInfoRow label="Primary Phone" value={company?.phones?.[0]?.phoneNumber} icon="call-outline" iconColor="#10B981" accent />
                <DetailInfoRow label="Primary Email" value={company?.emails?.[0]?.address} icon="mail-outline" iconColor="#3B82F6" />
                <DetailInfoRow label="PAN Number" value={company?.panNumber} icon="card-outline" iconColor="#D97706" />
                <DetailInfoRow label="GST Number" value={company?.gstNumber} icon="receipt-outline" iconColor="#0891B2" />
                <DetailInfoRow label="CIN Number" value={company?.cinNumber} icon="finger-print-outline" iconColor="#8B5CF6" />
                <DetailInfoRow label="RERA Number" value={company?.reraNumber} icon="ribbon-outline" iconColor="#0F766E" />
                {websiteRaw ? (
                    <TouchableOpacity onPress={openWebsite} activeOpacity={0.75}>
                        <DetailInfoRow label="Website" value={websiteRaw} icon="globe-outline" iconColor="#2563EB" accent />
                    </TouchableOpacity>
                ) : null}
                {company?.description ? (
                    <View style={[styles.descBox, { backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC", borderColor: theme.border }]}>
                        <Text style={[styles.descLabel, { color: theme.textSecondary }]}>Profile Notes</Text>
                        <Text style={[styles.descText, { color: theme.text }]}>{company.description}</Text>
                    </View>
                ) : null}
            </DetailCard>

            <DetailCard>
                <DetailSectionHeader title="Assignment & Relationship" icon="people-outline" color="#8B5CF6" />
                <DetailInfoRow label="Assigned To" value={lv(company?.owner, "Any", getLookupValue, findUser, findTeam)} icon="person-circle-outline" iconColor="#2563EB" accent />
                <DetailInfoRow label="Team(s)" value={lv(company?.teams || company?.team, "Team", getLookupValue, findUser, findTeam)} icon="people-outline" iconColor="#8B5CF6" />
                <DetailInfoRow label="Source" value={lv(company?.source, "Source", getLookupValue)} icon="share-social-outline" iconColor="#0891B2" />
                <DetailInfoRow label="Preferred Partner" value={company?.isPreferredPartner ? "Yes" : "No"} icon="star-outline" iconColor="#F59E0B" />
                <DetailInfoRow label="Verified Partner" value={company?.isVerifiedBroker ? "Verified" : "Unverified"} icon="shield-checkmark-outline" iconColor="#10B981" />
                {groups.length > 0 && (
                    <View style={styles.groupRow}>
                        {groups.map((grp: any, idx: number) => (
                            <View
                                key={grp?._id || idx}
                                style={[
                                    styles.groupPill,
                                    {
                                        backgroundColor: isDark ? "rgba(59,130,246,0.16)" : "#EFF6FF",
                                        borderColor: isDark ? "rgba(96,165,250,0.35)" : "#BFDBFE",
                                    },
                                ]}
                            >
                                <Text style={[styles.groupPillText, { color: isDark ? "#93C5FD" : "#1D4ED8" }]}>
                                    {grp?.name || String(grp)}
                                </Text>
                            </View>
                        ))}
                    </View>
                )}
            </DetailCard>

            {hasSignatory && (
                <DetailCard>
                    <DetailSectionHeader title="Authorized Signatory" icon="shield-checkmark-outline" color="#10B981" />
                    <DetailInfoRow label="Name" value={sig.name} icon="person-circle-outline" iconColor="#2563EB" accent />
                    <DetailInfoRow label="Designation" value={lv(sig.designation, "Designation", getLookupValue)} icon="briefcase-outline" iconColor="#8B5CF6" />
                    {sig.mobile ? (
                        <TouchableOpacity onPress={() => onCallPhone?.(sig.mobile)} activeOpacity={0.75}>
                            <DetailInfoRow label="Mobile" value={sig.mobile} icon="call-outline" iconColor="#10B981" accent />
                        </TouchableOpacity>
                    ) : null}
                    {sig.email ? (
                        <TouchableOpacity onPress={() => Linking.openURL(`mailto:${sig.email}`)} activeOpacity={0.75}>
                            <DetailInfoRow label="Email" value={sig.email} icon="mail-outline" iconColor="#3B82F6" />
                        </TouchableOpacity>
                    ) : null}
                </DetailCard>
            )}
        </>
    );
}

export function CompanyAddressSections({
    company,
    getLookupValue,
}: {
    company: any;
    getLookupValue?: (type: string, val: any) => string;
}) {
    const { theme, isDarkMode } = useTheme();
    const isDark = Boolean(isDarkMode) || theme.background === "#0F172A" || theme.background === "#121212";
    const offices = extractNormalizedOffices(company?.addresses, getLookupValue);

    const openInMaps = (query: string) => {
        const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
        Linking.openURL(url).catch(() => Alert.alert("Maps Unavailable", "Could not open maps application."));
    };

    if (offices.length === 0) {
        return (
            <DetailCard>
                <DetailSectionHeader title="Office Locations" icon="location-outline" color="#EF4444" />
                <DetailEmptyBox icon="location-outline" message="No office addresses recorded for this company." />
            </DetailCard>
        );
    }

    return (
        <>
            {offices.map((office) => (
                <DetailCard key={office.key}>
                    <DetailSectionHeader
                        title={office.title}
                        icon={office.icon}
                        color={office.color}
                        rightElement={
                            <TouchableOpacity
                                style={[styles.mapPill, { borderColor: theme.border }]}
                                onPress={() => openInMaps(office.mapQuery)}
                                activeOpacity={0.75}
                            >
                                <Ionicons name="map-outline" size={13} color={office.color} />
                                <Text style={[styles.mapPillText, { color: office.color }]}>Open Maps</Text>
                            </TouchableOpacity>
                        }
                    />
                    <View
                        style={[
                            styles.addressCallout,
                            {
                                backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC",
                                borderColor: theme.border,
                            },
                        ]}
                    >
                        <Ionicons name="location-outline" size={18} color={office.color} style={{ marginTop: 2 }} />
                        <Text style={[styles.addressText, { color: theme.text }]}>{office.formatted}</Text>
                    </View>
                </DetailCard>
            ))}
        </>
    );
}

const styles = StyleSheet.create({
    alertBanner: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 12,
    },
    alertText: { flex: 1, fontSize: 12.5, fontWeight: "700", lineHeight: 18 },
    navySnapshotBanner: {
        backgroundColor: "#0B1E3D",
        borderRadius: 16,
        padding: 16,
        flexDirection: "row",
        alignItems: "center",
        marginBottom: 14,
    },
    navySnapCol: { flex: 1, alignItems: "center" },
    navySnapLabel: {
        fontSize: 9.5,
        fontWeight: "700",
        color: "#94A3B8",
        letterSpacing: 0.6,
        marginBottom: 4,
    },
    navySnapValue: { fontSize: 16, fontWeight: "800", color: "#FFFFFF" },
    navySnapDivider: { width: 1, height: 28, backgroundColor: "rgba(255,255,255,0.14)" },
    descBox: { marginTop: 10, padding: 11, borderRadius: 10, borderWidth: 1 },
    descLabel: { fontSize: 11, fontWeight: "700", marginBottom: 4, textTransform: "uppercase" },
    descText: { fontSize: 13, lineHeight: 19, fontWeight: "500" },
    groupRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 },
    groupPill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 1 },
    groupPillText: { fontSize: 11.5, fontWeight: "700" },
    mapPill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1 },
    mapPillText: { fontSize: 11.5, fontWeight: "700" },
    addressCallout: {
        flexDirection: "row",
        gap: 10,
        alignItems: "flex-start",
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
    },
    addressText: { fontSize: 13.5, fontWeight: "500", lineHeight: 21, flex: 1 },
});
