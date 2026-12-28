import React from "react";
import { View, Text, TouchableOpacity, StyleSheet, Linking } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";
import { DetailEmptyBox } from "./DetailPrimitives";

export interface ContactPhoneItem {
    number: string;
    type?: string;
}

export interface ContactEmailItem {
    address: string;
    type?: string;
}

const HEX_ID_REGEX = /^[0-9a-f]{24}$/i;

function resolveText(val: unknown, getLookupValue?: (type: string, v: any) => string, findUser?: (id: string) => any, lookupType?: string): string {
    if (val === null || val === undefined || val === "" || val === "null" || val === "undefined") return "";
    if (typeof val === "object") {
        const obj = val as Record<string, any>;
        if (obj.lookup_value) return String(obj.lookup_value);
        if (obj.fullName) return String(obj.fullName);
        if (obj.name && obj.surname) return `${obj.name} ${obj.surname}`.trim();
        if (obj.name) return String(obj.name);
        if (obj.firstName) return [obj.firstName, obj.lastName].filter(Boolean).join(" ");
        if (obj.label) return String(obj.label);
        if (obj._id && getLookupValue && lookupType) {
            const looked = getLookupValue(lookupType, obj._id);
            if (looked && looked !== "—") return looked;
        }
        return "";
    }
    const str = String(val).trim();
    if (!str) return "";
    if (HEX_ID_REGEX.test(str)) {
        if (findUser) {
            const u = findUser(str);
            if (u?.fullName || u?.name) return u.fullName || u.name;
        }
        if (getLookupValue && lookupType) {
            const looked = getLookupValue(lookupType, str);
            if (looked && looked !== "—") return looked;
        }
        return "";
    }
    return str;
}

export function resolveOwnerDisplayName(
    person: any,
    getLookupValue?: (type: string, val: any) => string,
    findUser?: (id: string) => any
): string {
    if (!person) return "Unknown Owner";
    if (typeof person === "string") {
        return resolveText(person, getLookupValue, findUser) || "Unknown Owner";
    }
    const partsName = [person.name, person.surname].filter(Boolean).join(" ").trim();
    if (partsName) return partsName;
    if (person.fullName) return String(person.fullName).trim();
    const flName = [person.firstName, person.lastName].filter(Boolean).join(" ").trim();
    if (flName) return flName;
    return resolveText(person, getLookupValue, findUser) || "Unknown Owner";
}

export function extractContactPhones(person: any): ContactPhoneItem[] {
    if (!person || typeof person !== "object") return [];
    const seenDigits = new Set<string>();
    const results: ContactPhoneItem[] = [];

    const addPhone = (num: unknown, type?: string) => {
        if (!num) return;
        const cleanDisplay = String(num).trim();
        const digits = cleanDisplay.replace(/\D/g, "");
        if (!cleanDisplay || !digits || seenDigits.has(digits)) return;
        seenDigits.add(digits);
        results.push({ number: cleanDisplay, type: type || "Phone" });
    };

    if (Array.isArray(person.phones)) {
        person.phones.forEach((p: any) => {
            if (typeof p === "string") addPhone(p);
            else if (p?.number) addPhone(p.number, p.type);
        });
    }
    if (Array.isArray(person.contacts)) {
        person.contacts.forEach((c: any) => {
            if (c?.number) addPhone(c.number, c.type);
        });
    }
    addPhone(person.mobile, "Mobile");
    addPhone(person.phone, "Phone");
    addPhone(person.alternatePhone, "Alternate");
    addPhone(person.whatsapp, "WhatsApp");

    return results;
}

export function extractContactEmails(person: any): ContactEmailItem[] {
    if (!person || typeof person !== "object") return [];
    const seen = new Set<string>();
    const results: ContactEmailItem[] = [];

    const addEmail = (addr: unknown, type?: string) => {
        if (!addr) return;
        const cleaned = String(addr).trim();
        const lower = cleaned.toLowerCase();
        if (!cleaned || seen.has(lower)) return;
        seen.add(lower);
        results.push({ address: cleaned, type: type || "Email" });
    };

    if (Array.isArray(person.emails)) {
        person.emails.forEach((e: any) => {
            if (typeof e === "string") addEmail(e);
            else if (e?.address) addEmail(e.address, e.type);
        });
    }
    addEmail(person.email, "Primary");

    return results;
}

export function formatContactFullAddress(
    addr: any,
    getLookupValue?: (type: string, val: any) => string
): string {
    if (!addr) return "";
    if (typeof addr === "string") {
        return HEX_ID_REGEX.test(addr.trim()) ? "" : addr.trim();
    }
    if (typeof addr !== "object") return "";

    const parts = [
        resolveText(addr.hNo),
        resolveText(addr.street),
        resolveText(addr.area, getLookupValue, undefined, "Area"),
        resolveText(addr.location, getLookupValue, undefined, "Location"),
        resolveText(addr.tehsil, getLookupValue, undefined, "Tehsil"),
        resolveText(addr.postOffice, getLookupValue, undefined, "PostOffice"),
        resolveText(addr.city, getLookupValue, undefined, "City"),
        resolveText(addr.state, getLookupValue, undefined, "State"),
        resolveText(addr.country, getLookupValue, undefined, "Country"),
        resolveText(addr.pinCode || addr.pincode, getLookupValue, undefined, "Pincode"),
    ].filter(Boolean);

    // Deduplicate adjacent identical segments (e.g. area == location)
    const uniqueParts: string[] = [];
    for (const part of parts) {
        if (!uniqueParts.some((u) => u.toLowerCase() === part.toLowerCase())) {
            uniqueParts.push(part);
        }
    }
    return uniqueParts.join(", ");
}

export interface OwnershipListContentProps {
    owners: any[];
    associates?: any[];
    fallbackOwnerName?: string;
    fallbackOwnerPhone?: string;
    fallbackAssociateName?: string;
    fallbackAssociatePhone?: string;
    fallbackAssociateRelation?: string;
    getLookupValue?: (type: string, val: any) => string;
    findUser?: (id: string) => any;
    onPressContact?: (contactId: string) => void;
    onCallPhone?: (phoneNumber: string, contactName: string) => void;
    emptyMessage?: string;
}

export function OwnershipListContent({
    owners,
    associates = [],
    fallbackOwnerName,
    fallbackOwnerPhone,
    fallbackAssociateName,
    fallbackAssociatePhone,
    fallbackAssociateRelation,
    getLookupValue,
    findUser,
    onPressContact,
    onCallPhone,
    emptyMessage = "No owners linked.",
}: OwnershipListContentProps) {
    const { theme, isDarkMode } = useTheme();
    const isDark = isDarkMode || theme.background === "#121212" || theme.background === "#0F172A";

    const normalizedOwners = (() => {
        if (Array.isArray(owners) && owners.length > 0) return owners.filter(Boolean);
        if (fallbackOwnerName) {
            return [{ name: fallbackOwnerName, phone: fallbackOwnerPhone }];
        }
        return [];
    })();

    const normalizedAssociates = (() => {
        if (Array.isArray(associates) && associates.length > 0) return associates.filter(Boolean);
        if (fallbackAssociateName) {
            return [{ name: fallbackAssociateName, phone: fallbackAssociatePhone, relationship: fallbackAssociateRelation }];
        }
        return [];
    })();

    if (normalizedOwners.length === 0 && normalizedAssociates.length === 0) {
        return <DetailEmptyBox icon="people-outline" message={emptyMessage} />;
    }

    const triggerCall = (number: string, contactName: string) => {
        if (onCallPhone) {
            onCallPhone(number, contactName);
        } else {
            Linking.openURL(`tel:${number.replace(/\D/g, "")}`);
        }
    };

    const renderPersonProfileCard = ({
        person,
        keyValue,
        badgeLabel,
        isAssociate,
        relationLabel,
    }: {
        person: any;
        keyValue: string;
        badgeLabel: string;
        isAssociate?: boolean;
        relationLabel?: string;
    }) => {
        const contactId = typeof person === "object" ? person._id || person.id : undefined;
        const displayName = resolveOwnerDisplayName(person, getLookupValue, findUser);
        const fatherName =
            typeof person === "object"
                ? (person.fatherName || person.relationName || person.father_name || "").trim()
                : "";
        const phones = extractContactPhones(person);
        const emails = extractContactEmails(person);
        const personalAddress =
            typeof person === "object"
                ? formatContactFullAddress(person.personalAddress || person.address, getLookupValue)
                : "";
        const correspondenceAddress =
            typeof person === "object"
                ? formatContactFullAddress(person.correspondenceAddress, getLookupValue)
                : "";
        const showCorrespondence =
            Boolean(correspondenceAddress) &&
            correspondenceAddress.toLowerCase() !== personalAddress.toLowerCase();

        return (
            <View
                key={keyValue}
                style={[
                    styles.ownerCard,
                    {
                        backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC",
                        borderColor: theme.border,
                    },
                ]}
            >
                <TouchableOpacity
                    style={styles.ownerHeader}
                    activeOpacity={contactId && onPressContact ? 0.7 : 1}
                    disabled={!contactId || !onPressContact}
                    onPress={() => contactId && onPressContact?.(String(contactId))}
                >
                    <View
                        style={[
                            styles.avatarBox,
                            { backgroundColor: isAssociate ? "#F59E0B18" : "#2563EB18" },
                        ]}
                    >
                        <Ionicons
                            name={isAssociate ? "people" : "person"}
                            size={17}
                            color={isAssociate ? "#F59E0B" : "#2563EB"}
                        />
                    </View>
                    <View style={{ flex: 1 }}>
                        <Text style={[styles.ownerName, { color: theme.text }]}>{displayName}</Text>
                        <Text style={[styles.fatherSubText, { color: theme.textSecondary }]}>
                            Father&apos;s Name: {fatherName || "—"}
                        </Text>
                    </View>
                    <View style={styles.ownerBadgesRight}>
                        <View
                            style={[
                                styles.navyMiniPill,
                                isAssociate
                                    ? {
                                          backgroundColor: "#F59E0B20",
                                          borderWidth: 1,
                                          borderColor: "#F59E0B40",
                                      }
                                    : { backgroundColor: "#0B1E3D" },
                            ]}
                        >
                            <Text
                                style={[
                                    styles.navyMiniPillText,
                                    isAssociate ? { color: "#D97706" } : undefined,
                                ]}
                            >
                                {badgeLabel}
                            </Text>
                        </View>
                        {contactId && onPressContact ? (
                            <Ionicons name="chevron-forward" size={15} color={theme.textSecondary} />
                        ) : null}
                    </View>
                </TouchableOpacity>

                <View style={[styles.ownerDetailsStack, { borderTopColor: theme.border }]}>
                    {isAssociate ? (
                        <View style={styles.detailRow}>
                            <View style={[styles.miniIconBadge, { backgroundColor: "#F59E0B18" }]}>
                                <Ionicons name="git-network-outline" size={13} color="#F59E0B" />
                            </View>
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.detailLabel, { color: theme.textSecondary }]}>
                                    Relation with Owner
                                </Text>
                                <Text style={[styles.detailValue, { color: relationLabel ? theme.text : theme.textSecondary }]}>
                                    {relationLabel || "—"}
                                </Text>
                            </View>
                        </View>
                    ) : null}

                    {/* All Phone Numbers */}
                    {phones.length > 0 ? (
                        phones.map((ph, pIdx) => (
                            <TouchableOpacity
                                key={`ph-${pIdx}-${ph.number}`}
                                style={styles.detailRow}
                                activeOpacity={0.7}
                                onPress={() => triggerCall(ph.number, displayName)}
                            >
                                <View style={[styles.miniIconBadge, { backgroundColor: "#10B98118" }]}>
                                    <Ionicons name="call-outline" size={13} color="#10B981" />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.detailLabel, { color: theme.textSecondary }]}>
                                        {ph.type ? `${ph.type} Phone` : "Phone"}
                                    </Text>
                                    <Text style={[styles.detailValue, { color: theme.text }]}>
                                        {ph.number}
                                    </Text>
                                </View>
                                <View style={[styles.callActionPill, { backgroundColor: "#10B98118" }]}>
                                    <Ionicons name="call" size={12} color="#10B981" />
                                    <Text style={styles.callActionText}>Call</Text>
                                </View>
                            </TouchableOpacity>
                        ))
                    ) : (
                        <View style={styles.detailRow}>
                            <View style={[styles.miniIconBadge, { backgroundColor: "#94A3B818" }]}>
                                <Ionicons name="call-outline" size={13} color={theme.textSecondary} />
                            </View>
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.detailLabel, { color: theme.textSecondary }]}>Phone</Text>
                                <Text style={[styles.detailValue, { color: theme.textSecondary }]}>—</Text>
                            </View>
                        </View>
                    )}

                    {/* All Email Addresses */}
                    {emails.length > 0 ? (
                        emails.map((em, eIdx) => (
                            <TouchableOpacity
                                key={`em-${eIdx}-${em.address}`}
                                style={styles.detailRow}
                                activeOpacity={0.7}
                                onPress={() => Linking.openURL(`mailto:${em.address}`)}
                            >
                                <View style={[styles.miniIconBadge, { backgroundColor: "#0EA5E918" }]}>
                                    <Ionicons name="mail-outline" size={13} color="#0EA5E9" />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.detailLabel, { color: theme.textSecondary }]}>
                                        {em.type ? `${em.type} Email` : "Email"}
                                    </Text>
                                    <Text style={[styles.detailValue, { color: theme.text }]}>
                                        {em.address}
                                    </Text>
                                </View>
                            </TouchableOpacity>
                        ))
                    ) : (
                        <View style={styles.detailRow}>
                            <View style={[styles.miniIconBadge, { backgroundColor: "#94A3B818" }]}>
                                <Ionicons name="mail-outline" size={13} color={theme.textSecondary} />
                            </View>
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.detailLabel, { color: theme.textSecondary }]}>Email</Text>
                                <Text style={[styles.detailValue, { color: theme.textSecondary }]}>—</Text>
                            </View>
                        </View>
                    )}

                    {/* Full Personal / Permanent Address */}
                    <View style={styles.detailRow}>
                        <View style={[styles.miniIconBadge, { backgroundColor: "#EF444418" }]}>
                            <Ionicons name="location-outline" size={13} color="#EF4444" />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={[styles.detailLabel, { color: theme.textSecondary }]}>
                                Full Address
                            </Text>
                            <Text
                                style={[
                                    styles.detailValue,
                                    { color: personalAddress ? theme.text : theme.textSecondary },
                                ]}
                            >
                                {personalAddress || correspondenceAddress || "—"}
                            </Text>
                        </View>
                    </View>

                    {showCorrespondence && (
                        <View style={styles.detailRow}>
                            <View style={[styles.miniIconBadge, { backgroundColor: "#F59E0B18" }]}>
                                <Ionicons name="navigate-outline" size={13} color="#F59E0B" />
                            </View>
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.detailLabel, { color: theme.textSecondary }]}>
                                    Correspondence Address
                                </Text>
                                <Text style={[styles.detailValue, { color: theme.text }]}>
                                    {correspondenceAddress}
                                </Text>
                            </View>
                        </View>
                    )}
                </View>
            </View>
        );
    };

    return (
        <View style={{ gap: 12 }}>
            {normalizedOwners.map((owner: any, idx: number) => {
                const ownerId = typeof owner === "object" ? owner._id || owner.id : undefined;
                return renderPersonProfileCard({
                    person: owner,
                    keyValue: ownerId ? String(ownerId) : `owner-${idx}`,
                    badgeLabel: normalizedOwners.length > 1 ? `OWNER #${idx + 1}` : "OWNER",
                });
            })}

            {normalizedAssociates.length > 0 && (
                <View style={{ gap: 10, marginTop: normalizedOwners.length > 0 ? 4 : 0 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 2 }}>
                        <Text style={[styles.detailLabel, { color: "#D97706", fontSize: 11 }]}>
                            Associates ({normalizedAssociates.length})
                        </Text>
                    </View>
                    {normalizedAssociates.map((assoc: any, idx: number) => {
                        const contactObj =
                            assoc?.contact && typeof assoc.contact === "object"
                                ? assoc.contact
                                : assoc?.contactId && typeof assoc.contactId === "object"
                                ? assoc.contactId
                                : assoc;
                        const assocId =
                            (contactObj && typeof contactObj === "object" ? contactObj._id || contactObj.id : undefined) ||
                            assoc?._id ||
                            assoc?.id;
                        const rawRel =
                            assoc?.relationship ??
                            assoc?.relation ??
                            assoc?.relationName ??
                            assoc?.contact?.relationship ??
                            (assoc?.role && assoc.role !== "Associate" && assoc.role !== "Property Owner"
                                ? assoc.role
                                : "");
                        const relationship =
                            resolveText(rawRel, getLookupValue, findUser, "Relation") ||
                            resolveText(rawRel, getLookupValue, findUser, "Relationship");
                        return renderPersonProfileCard({
                            person: contactObj,
                            keyValue: assocId ? `assoc-${String(assocId)}` : `assoc-${idx}`,
                            badgeLabel: relationship ? `ASSOCIATE · ${relationship.toUpperCase()}` : "ASSOCIATE",
                            isAssociate: true,
                            relationLabel: relationship,
                        });
                    })}
                </View>
            )}
        </View>
    );
}

export function filterPreviousOwnerHistory(
    ownerHistory: any[],
    currentOwners: any[] = [],
    getLookupValue?: (type: string, val: any) => string,
    findUser?: (id: string) => any
): any[] {
    if (!Array.isArray(ownerHistory) || ownerHistory.length === 0) return [];

    const currentIds = new Set<string>();
    const currentNames = new Set<string>();
    const currentPhones = new Set<string>();

    (Array.isArray(currentOwners) ? currentOwners : []).forEach((o) => {
        if (!o) return;
        if (typeof o === "string") {
            const trimmed = o.trim();
            if (HEX_ID_REGEX.test(trimmed)) currentIds.add(trimmed);
            else if (trimmed) currentNames.add(trimmed.toLowerCase());
            return;
        }
        const id = o._id || o.id;
        if (id) currentIds.add(String(id));
        const name = resolveOwnerDisplayName(o, getLookupValue, findUser);
        if (name && name !== "Unknown Owner") currentNames.add(name.toLowerCase());
        extractContactPhones(o).forEach((p) => {
            const digits = p.number.replace(/\D/g, "");
            if (digits) currentPhones.add(digits);
        });
    });

    const isCurrentOwnerEntry = (h: any): boolean => {
        const cId =
            h?.contactId && typeof h.contactId === "object"
                ? h.contactId._id || h.contactId.id
                : h?.contactId;
        if (cId && currentIds.has(String(cId))) return true;
        if (!cId) {
            const entryName = (
                h?.contactName ||
                h?.name ||
                h?.ownerName ||
                ""
            )
                .trim()
                .toLowerCase();
            if (entryName && currentNames.has(entryName)) return true;
            const entryPhoneDigits = String(
                h?.contactMobile || h?.contactPhone || h?.phone || h?.mobile || ""
            ).replace(/\D/g, "");
            if (entryPhoneDigits && currentPhones.has(entryPhoneDigits)) return true;
        }
        return false;
    };

    const previousEntries = ownerHistory.filter((h) => h && !isCurrentOwnerEntry(h));

    // Deduplicate Added vs Removed for the same previous owner, keeping the Removed transfer record
    const removedContactIds = new Set(
        previousEntries
            .filter((h) => String(h?.type || "").toLowerCase() === "removed" && h?.contactId)
            .map((h) =>
                String(
                    typeof h.contactId === "object" ? h.contactId._id || h.contactId.id : h.contactId
                )
            )
    );

    return previousEntries.filter((h) => {
        if (String(h?.type || "").toLowerCase() === "added" && h?.contactId) {
            const cid = String(
                typeof h.contactId === "object" ? h.contactId._id || h.contactId.id : h.contactId
            );
            if (removedContactIds.has(cid)) return false;
        }
        return true;
    });
}

export interface OwnershipHistoryListProps {
    ownerHistory: any[];
    currentOwners?: any[];
    getLookupValue?: (type: string, val: any) => string;
    findUser?: (id: string) => any;
    onCallPhone?: (phoneNumber: string, contactName: string) => void;
    emptyMessage?: string;
}

function formatHistoryDateTime(raw: unknown): string {
    if (!raw) return "Date not recorded";
    const d = new Date(String(raw));
    if (Number.isNaN(d.getTime())) return "Date not recorded";
    const datePart = d.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
    });
    const timePart = d.toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
    });
    return `${datePart} · ${timePart}`;
}

export function OwnershipHistoryList({
    ownerHistory,
    currentOwners = [],
    getLookupValue,
    findUser,
    onCallPhone,
    emptyMessage = "No previous owner recorded.",
}: OwnershipHistoryListProps) {
    const { theme, isDarkMode } = useTheme();
    const isDark = isDarkMode || theme.background === "#121212" || theme.background === "#0F172A";

    const filteredHistory = filterPreviousOwnerHistory(
        ownerHistory,
        currentOwners,
        getLookupValue,
        findUser
    );

    if (filteredHistory.length === 0) {
        return <DetailEmptyBox icon="time-outline" message={emptyMessage} />;
    }

    // Show newest ownership change events first while keeping deterministic order for same timestamps
    const orderedHistory = [...filteredHistory]
        .map((entry, originalIdx) => ({ entry, originalIdx }))
        .sort((a, b) => {
            const ta = new Date(a.entry?.date || a.entry?.createdAt || 0).getTime();
            const tb = new Date(b.entry?.date || b.entry?.createdAt || 0).getTime();
            if (Number.isNaN(ta) && Number.isNaN(tb)) return b.originalIdx - a.originalIdx;
            if (ta !== tb) return tb - ta;
            return b.originalIdx - a.originalIdx;
        })
        .map((x) => x.entry);

    return (
        <View>
            {orderedHistory.map((h: any, idx: number) => {
                const contactObj = h?.contactId && typeof h.contactId === "object" ? h.contactId : null;
                const ownerName =
                    (h?.contactName && String(h.contactName).trim()) ||
                    (h?.name && String(h.name).trim()) ||
                    (contactObj ? resolveOwnerDisplayName(contactObj, getLookupValue, findUser) : "") ||
                    (h?.ownerName && String(h.ownerName).trim()) ||
                    "Unknown Owner";
                const fatherName =
                    h?.contactFatherName || contactObj?.fatherName || h?.fatherName || "";
                const contactNo =
                    h?.contactMobile ||
                    h?.contactPhone ||
                    h?.phone ||
                    h?.mobile ||
                    contactObj?.phones?.[0]?.number ||
                    "";
                const accentColor = "#EF4444";
                const statusBadgeLabel = "PREVIOUS OWNER";
                const changeDateStr = formatHistoryDateTime(h?.date || h?.changedAt || h?.createdAt);
                const sourceReason =
                    resolveText(h?.source || h?.reason || h?.ownershipSource, getLookupValue, findUser) ||
                    "Manual Update";
                const roleLabel = h?.role ? resolveText(h.role, getLookupValue, findUser) : "Property Owner";
                const authorName =
                    h?.authorName ||
                    (typeof h?.author === "object" ? h.author?.fullName || h.author?.name : "") ||
                    (typeof h?.author === "string" ? findUser?.(h.author)?.fullName || findUser?.(h.author)?.name : "") ||
                    "";

                return (
                    <View
                        key={h?._id || `hist-${idx}`}
                        style={[
                            styles.timelineItem,
                            {
                                borderLeftColor: theme.border,
                                paddingBottom: idx === orderedHistory.length - 1 ? 0 : 14,
                            },
                        ]}
                    >
                        <View style={[styles.timelineDot, { backgroundColor: accentColor }]} />
                        <View
                            style={[
                                styles.historyCard,
                                {
                                    backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC",
                                    borderColor: theme.border,
                                },
                            ]}
                        >
                            <View style={styles.historyTopRow}>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.historyName, { color: theme.text }]}>
                                        {ownerName}
                                    </Text>
                                    {fatherName ? (
                                        <Text style={[styles.historyMetaSmall, { color: theme.textSecondary }]}>
                                            S/O {fatherName}
                                        </Text>
                                    ) : null}
                                </View>

                                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                                    <View style={[styles.typeBadge, { backgroundColor: accentColor + "18" }]}>
                                        <Text style={[styles.typeBadgeText, { color: accentColor }]}>
                                            {statusBadgeLabel}
                                        </Text>
                                    </View>
                                    {contactNo ? (
                                        <TouchableOpacity
                                            onPress={() =>
                                                onCallPhone
                                                    ? onCallPhone(contactNo, ownerName)
                                                    : Linking.openURL(`tel:${contactNo.replace(/\D/g, "")}`)
                                            }
                                            style={[styles.historyCallBtn, { backgroundColor: "#2563EB18" }]}
                                        >
                                            <Ionicons name="call" size={14} color="#2563EB" />
                                        </TouchableOpacity>
                                    ) : null}
                                </View>
                            </View>

                            {/* Change Date + Source/Reason */}
                            <View style={styles.historyChipsRow}>
                                <View
                                    style={[
                                        styles.historyChip,
                                        { backgroundColor: isDark ? "rgba(255,255,255,0.06)" : "#FFFFFF", borderColor: theme.border },
                                    ]}
                                >
                                    <Ionicons name="calendar-outline" size={11} color={theme.textSecondary} />
                                    <Text style={[styles.historyChipText, { color: theme.textSecondary }]}>
                                        {changeDateStr}
                                    </Text>
                                </View>

                                <View
                                    style={[
                                        styles.historyChip,
                                        { backgroundColor: "#2563EB12", borderColor: "#2563EB30" },
                                    ]}
                                >
                                    <Ionicons name="swap-horizontal-outline" size={11} color="#2563EB" />
                                    <Text style={[styles.historyChipText, { color: "#2563EB" }]}>
                                        Source: {sourceReason}
                                    </Text>
                                </View>

                                {roleLabel ? (
                                    <View
                                        style={[
                                            styles.historyChip,
                                            { backgroundColor: isDark ? "rgba(255,255,255,0.06)" : "#FFFFFF", borderColor: theme.border },
                                        ]}
                                    >
                                        <Text style={[styles.historyChipText, { color: theme.textSecondary }]}>
                                            {roleLabel}
                                        </Text>
                                    </View>
                                ) : null}
                            </View>

                            {(contactNo || authorName) ? (
                                <View style={styles.historyBottomMeta}>
                                    {contactNo ? (
                                        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                                            <Ionicons name="call-outline" size={11} color="#10B981" />
                                            <Text style={[styles.historyMetaSmall, { color: theme.text }]}>
                                                {contactNo}
                                            </Text>
                                        </View>
                                    ) : null}
                                    {authorName ? (
                                        <Text style={[styles.historyMetaSmall, { color: theme.textSecondary }]}>
                                            Updated by: {authorName}
                                        </Text>
                                    ) : null}
                                </View>
                            ) : null}
                        </View>
                    </View>
                );
            })}
        </View>
    );
}

const styles = StyleSheet.create({
    ownerCard: {
        borderRadius: 14,
        borderWidth: 1,
        padding: 13,
    },
    ownerHeader: {
        flexDirection: "row",
        alignItems: "center",
        gap: 11,
    },
    avatarBox: {
        width: 38,
        height: 38,
        borderRadius: 11,
        alignItems: "center",
        justifyContent: "center",
    },
    ownerName: {
        fontSize: 15,
        fontWeight: "800",
    },
    fatherSubText: {
        fontSize: 12,
        fontWeight: "600",
        marginTop: 2,
    },
    ownerBadgesRight: {
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
    },
    navyMiniPill: {
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 7,
    },
    navyMiniPillText: {
        color: "#FFFFFF",
        fontSize: 9.5,
        fontWeight: "800",
    },
    ownerDetailsStack: {
        marginTop: 11,
        paddingTop: 10,
        borderTopWidth: 1,
        gap: 8,
    },
    detailRow: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 9,
    },
    miniIconBadge: {
        width: 24,
        height: 24,
        borderRadius: 7,
        alignItems: "center",
        justifyContent: "center",
        marginTop: 1,
    },
    detailLabel: {
        fontSize: 10.5,
        fontWeight: "700",
        textTransform: "uppercase",
        letterSpacing: 0.3,
    },
    detailValue: {
        fontSize: 13,
        fontWeight: "600",
        marginTop: 1,
        lineHeight: 18,
    },
    callActionPill: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 9,
        paddingVertical: 4,
        borderRadius: 8,
        alignSelf: "center",
    },
    callActionText: {
        fontSize: 11,
        fontWeight: "800",
        color: "#10B981",
    },
    timelineItem: {
        paddingLeft: 18,
        borderLeftWidth: 2,
        position: "relative",
    },
    timelineDot: {
        position: "absolute",
        left: -6,
        top: 12,
        width: 10,
        height: 10,
        borderRadius: 5,
    },
    historyCard: {
        borderRadius: 12,
        borderWidth: 1,
        padding: 12,
    },
    historyTopRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "flex-start",
        gap: 8,
    },
    historyName: {
        fontSize: 14.5,
        fontWeight: "800",
    },
    typeBadge: {
        paddingHorizontal: 7,
        paddingVertical: 3,
        borderRadius: 6,
    },
    typeBadgeText: {
        fontSize: 9.5,
        fontWeight: "800",
    },
    historyCallBtn: {
        width: 30,
        height: 30,
        borderRadius: 9,
        alignItems: "center",
        justifyContent: "center",
    },
    historyChipsRow: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 6,
        marginTop: 8,
    },
    historyChip: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 7,
        borderWidth: 1,
    },
    historyChipText: {
        fontSize: 11,
        fontWeight: "700",
    },
    historyBottomMeta: {
        flexDirection: "row",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 8,
        marginTop: 8,
    },
    historyMetaSmall: {
        fontSize: 12,
        fontWeight: "600",
    },
});
