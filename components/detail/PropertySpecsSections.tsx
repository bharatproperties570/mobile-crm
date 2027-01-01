import React, { useMemo, useState } from 'react';
import {
    Alert,
    Image,
    Linking,
    Modal,
    Platform,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { useLookup } from '@/context/LookupContext';
import { DetailCard, DetailSectionHeader } from './DetailPrimitives';
import OptimizedImage from '@/components/common/OptimizedImage';
import {
    resolveBuiltupSpecs,
    resolveLocationIntelligence,
    resolveUnitSpecs,
} from '@/utils/unitSpecs';
import { isFloorScopedDeal } from '@/utils/floorScope';

interface MobileSpecRowProps {
    label: string;
    value: string;
    icon: keyof typeof Ionicons.glyphMap;
    accentColor?: string;
    accentValue?: boolean;
    isLast?: boolean;
}

/**
 * Native Mobile CRM key-value row matching `DetailInfoRow` density and typography,
 * preserving '—' for unset fields so every Web CRM parity field remains visible.
 */
const MobileSpecRow: React.FC<MobileSpecRowProps> = ({
    label,
    value,
    icon,
    accentColor = '#2563EB',
    accentValue = false,
    isLast = false,
}) => {
    const { theme, isDarkMode } = useTheme();
    const isDark = Boolean(isDarkMode) || theme.background === '#121212' || theme.background === '#0F172A';
    return (
        <View
            style={[
                styles.mobileRow,
                !isLast && {
                    borderBottomWidth: 1,
                    borderBottomColor: isDark ? 'rgba(255,255,255,0.06)' : '#F1F5F9',
                },
            ]}
        >
            <View style={styles.mobileLabelGroup}>
                <View style={[styles.mobileIconBadge, { backgroundColor: `${accentColor}16` }]}>
                    <Ionicons name={icon} size={13} color={accentColor} />
                </View>
                <Text style={[styles.mobileLabel, { color: theme.textSecondary || theme.textLight }]}>
                    {label}
                </Text>
            </View>
            <Text
                style={[
                    styles.mobileValue,
                    { color: accentValue ? '#2563EB' : theme.text },
                ]}
                numberOfLines={2}
            >
                {value || '—'}
            </Text>
        </View>
    );
};

interface SectionProps {
    item: any;
    linkedInventory?: any;
    onEdit?: () => void;
    onEditLocation?: () => void;
}

/**
 * Mobile-native Unit Specifications + Dimensions & Scale section.
 */
export const UnitSpecificationsSection: React.FC<SectionProps> = ({ item, linkedInventory }) => {
    const { theme, isDarkMode } = useTheme();
    const lookupCtx = (useLookup() as any) || {};
    const getLookupValue = lookupCtx.getLookupValue;
    const getLookupsByType = lookupCtx.getLookupsByType;
    const isDark = Boolean(isDarkMode) || theme.background === '#121212' || theme.background === '#0F172A';

    const sizeLookups = useMemo(
        () => (typeof getLookupsByType === 'function' ? getLookupsByType('Size') : []),
        [getLookupsByType]
    );

    const specs = useMemo(
        () => resolveUnitSpecs(item, { linkedInventory, sizes: sizeLookups, getLookupValue }),
        [item, linkedInventory, sizeLookups, getLookupValue]
    );

    return (
        <>
            <DetailCard>
                <DetailSectionHeader
                    title="Unit Specifications"
                    icon="home-outline"
                    color="#2563EB"
                />
                <MobileSpecRow label="Category" value={specs.category} icon="pricetag-outline" accentColor="#2563EB" />
                <MobileSpecRow label="Subcategory" value={specs.subCategory} icon="layers-outline" accentColor="#8B5CF6" />
                <MobileSpecRow label="Unit Type" value={specs.unitType} icon="shapes-outline" accentColor="#0891B2" />
                <MobileSpecRow label="Direction" value={specs.direction} icon="compass-outline" accentColor="#059669" />
                <MobileSpecRow label="Facing" value={specs.facing} icon="expand-outline" accentColor="#0284C7" />
                <MobileSpecRow label="Road Width" value={specs.roadWidth} icon="trail-sign-outline" accentColor="#D97706" />
                <MobileSpecRow label="Ownership" value={specs.ownership} icon="card-outline" accentColor="#6366F1" isLast />
            </DetailCard>

            <DetailCard>
                <DetailSectionHeader
                    title="Dimensions & Scale"
                    icon="resize-outline"
                    color="#2563EB"
                />
                <View
                    style={[
                        styles.mobilePrimaryBanner,
                        {
                            backgroundColor: isDark ? 'rgba(37, 99, 235, 0.14)' : '#EFF6FF',
                            borderColor: isDark ? 'rgba(96, 165, 250, 0.30)' : '#DBEAFE',
                        },
                    ]}
                >
                    <Text style={[styles.mobileSubCaption, { color: isDark ? '#93C5FD' : '#2563EB' }]}>
                        SIZE LABEL (PRIMARY)
                    </Text>
                    <Text style={[styles.mobilePrimaryText, { color: theme.text }]}>
                        {specs.dimensions.fullSizeText}
                    </Text>
                </View>
                <MobileSpecRow
                    label="Width"
                    value={specs.dimensions.formattedWidth}
                    icon="swap-horizontal-outline"
                    accentColor="#2563EB"
                />
                <MobileSpecRow
                    label="Length"
                    value={specs.dimensions.formattedLength}
                    icon="swap-vertical-outline"
                    accentColor="#0891B2"
                    isLast
                />
            </DetailCard>
        </>
    );
};

/**
 * Mobile-native Built-up Details section:
 * Floor-wise compact cards (mobile rows + layout zoom thumbnail + video link),
 * Overall Built-up Specs rows, Furnished Items chips, and Edit / Configure action.
 */
export const BuiltupDetailsSection: React.FC<SectionProps> = ({ item, linkedInventory, onEdit }) => {
    const { theme, isDarkMode } = useTheme();
    const lookupCtx = (useLookup() as any) || {};
    const getLookupValue = lookupCtx.getLookupValue;
    const isDark = Boolean(isDarkMode) || theme.background === '#121212' || theme.background === '#0F172A';
    const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);

    const builtup = useMemo(
        () => resolveBuiltupSpecs(item, { linkedInventory, getLookupValue }),
        [item, linkedInventory, getLookupValue]
    );
    const floorScoped = isFloorScopedDeal(item);
    const scopedFloorLabel = floorScoped ? String(item?.floor || '').trim() : '';

    return (
        <DetailCard>
            <DetailSectionHeader
                title={floorScoped && scopedFloorLabel ? `Built-up · ${scopedFloorLabel}` : 'Built-up Details'}
                icon="business-outline"
                color="#4F46E5"
                count={builtup.floors.length > 0 ? builtup.floors.length : undefined}
                rightElement={
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        {builtup.builtupVideoUrl ? (
                            <TouchableOpacity
                                onPress={() => Linking.openURL(builtup.builtupVideoUrl!).catch(() => {})}
                                style={styles.videoPillBtn}
                            >
                                <Ionicons name="play-circle" size={14} color="#FFFFFF" />
                                <Text style={styles.videoPillText}>Video</Text>
                            </TouchableOpacity>
                        ) : null}
                        {onEdit ? (
                            <TouchableOpacity
                                onPress={onEdit}
                                accessibilityLabel="Edit Built-up Details"
                                style={[
                                    styles.editIconBtn,
                                    { backgroundColor: isDark ? 'rgba(79,70,229,0.22)' : 'rgba(79,70,229,0.1)' },
                                ]}
                            >
                                <Ionicons name="create-outline" size={16} color={isDark ? '#A5B4FC' : '#4F46E5'} />
                            </TouchableOpacity>
                        ) : null}
                    </View>
                }
            />

            {builtup.floors.map((floor, idx) => (
                <View
                    key={`${floor.floor}-${idx}`}
                    style={[
                        styles.floorCard,
                        {
                            backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC',
                            borderColor: isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0',
                        },
                    ]}
                >
                    <View style={[styles.floorHeader, { borderBottomColor: isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0' }]}>
                        <Ionicons name="layers-outline" size={14} color="#2563EB" />
                        <Text style={[styles.floorTitle, { color: theme.text }]}>{floor.floor}</Text>
                    </View>

                    <MobileSpecRow label="Plan / Cluster" value={floor.cluster} icon="git-network-outline" accentColor="#4F46E5" />
                    <MobileSpecRow label="Width" value={floor.width} icon="swap-horizontal-outline" accentColor="#2563EB" />
                    <MobileSpecRow label="Length" value={floor.length} icon="swap-vertical-outline" accentColor="#0891B2" />
                    <MobileSpecRow label="Total Area" value={floor.totalArea} icon="resize-outline" accentColor="#10B981" isLast />

                    {(floor.imageUrl || floor.videoUrl) ? (
                        <View style={styles.floorMediaRow}>
                            {floor.imageUrl ? (
                                <TouchableOpacity
                                    onPress={() => setZoomImageUrl(floor.imageUrl!)}
                                    style={[styles.floorThumbWrap, { borderColor: theme.border }]}
                                >
                                    <OptimizedImage uri={floor.imageUrl} style={styles.floorThumb} resizeMode="cover" />
                                    <View style={styles.floorZoomBadge}>
                                        <Ionicons name="search" size={12} color="#FFFFFF" />
                                    </View>
                                </TouchableOpacity>
                            ) : null}
                            {floor.videoUrl ? (
                                <TouchableOpacity
                                    onPress={() => Linking.openURL(floor.videoUrl!).catch(() => {})}
                                    style={styles.walkthroughBtn}
                                >
                                    <Ionicons name="videocam-outline" size={14} color="#16A34A" />
                                    <Text style={styles.walkthroughText}>Walkthrough</Text>
                                </TouchableOpacity>
                            ) : null}
                        </View>
                    ) : null}
                </View>
            ))}

            <MobileSpecRow label="Built-up Type" value={builtup.builtupType} icon="business-outline" accentColor="#4F46E5" />
            <MobileSpecRow label="Possession Status" value={builtup.possessionStatus} icon="key-outline" accentColor="#10B981" />
            <MobileSpecRow label="Occupation Date" value={builtup.occupationDate} icon="calendar-outline" accentColor="#2563EB" />
            <MobileSpecRow label="Age of Construction" value={builtup.ageOfConstruction} icon="time-outline" accentColor="#D97706" />
            <MobileSpecRow label="Furnish Status" value={builtup.furnishType} icon="bed-outline" accentColor="#8B5CF6" isLast />

            {builtup.furnishType !== 'Unfurnished' && builtup.furnishedItems.length > 0 ? (
                <View
                    style={[
                        styles.furnishedBox,
                        {
                            backgroundColor: isDark ? 'rgba(79, 70, 229, 0.12)' : 'rgba(79, 70, 229, 0.05)',
                            borderColor: isDark ? 'rgba(129, 140, 248, 0.25)' : 'rgba(79, 70, 229, 0.15)',
                        },
                    ]}
                >
                    <Text style={[styles.mobileSubCaption, { color: isDark ? '#A5B4FC' : '#4F46E5', marginBottom: 8 }]}>
                        FURNISHED ITEMS
                    </Text>
                    <View style={styles.furnishedChips}>
                        {builtup.furnishedItems.map((fi, idx) => (
                            <View
                                key={`${fi}-${idx}`}
                                style={[
                                    styles.furnishedChip,
                                    { backgroundColor: theme.card, borderColor: theme.border },
                                ]}
                            >
                                <Text style={[styles.furnishedChipText, { color: theme.textSecondary || theme.text }]}>
                                    {fi}
                                </Text>
                            </View>
                        ))}
                    </View>
                </View>
            ) : null}

            {!builtup.hasAnyBuiltup && onEdit ? (
                <View
                    style={[
                        styles.emptyBuiltupBanner,
                        {
                            backgroundColor: isDark ? 'rgba(59, 130, 246, 0.10)' : '#F0F9FF',
                            borderColor: isDark ? 'rgba(59, 130, 246, 0.30)' : '#BAE6FD',
                        },
                    ]}
                >
                    <Text style={[styles.emptyBuiltupTitle, { color: isDark ? '#F1F5F9' : '#0369A1' }]}>
                        Built-up details not yet configured
                    </Text>
                    <Text style={[styles.emptyBuiltupSub, { color: isDark ? '#94A3B8' : '#0284C7' }]}>
                        Structure type, floor dimensions, layout plans & furnishing details can be added here.
                    </Text>
                    <TouchableOpacity onPress={onEdit} style={styles.configureBtn}>
                        <Ionicons name="add" size={16} color="#FFFFFF" />
                        <Text style={styles.configureBtnText}>Configure Built-up Details</Text>
                    </TouchableOpacity>
                </View>
            ) : null}

            <Modal visible={Boolean(zoomImageUrl)} transparent animationType="fade" onRequestClose={() => setZoomImageUrl(null)}>
                <View style={styles.lightboxBackdrop}>
                    <TouchableOpacity style={styles.lightboxClose} onPress={() => setZoomImageUrl(null)}>
                        <Ionicons name="close" size={24} color="#FFFFFF" />
                    </TouchableOpacity>
                    {zoomImageUrl ? (
                        <OptimizedImage uri={zoomImageUrl} style={styles.lightboxImg} resizeMode="contain" />
                    ) : null}
                </View>
            </Modal>
        </DetailCard>
    );
};

/**
 * Mobile-native Location Intelligence + Geospatial Verification section.
 */
export const LocationIntelligenceSection: React.FC<SectionProps> = ({
    item,
    linkedInventory,
    onEditLocation,
}) => {
    const { theme, isDarkMode } = useTheme();
    const lookupCtx = (useLookup() as any) || {};
    const getLookupValue = lookupCtx.getLookupValue;
    const isDark = Boolean(isDarkMode) || theme.background === '#121212' || theme.background === '#0F172A';

    const loc = useMemo(
        () => resolveLocationIntelligence(item, { linkedInventory, getLookupValue }),
        [item, linkedInventory, getLookupValue]
    );

    const handleOpenMaps = () => {
        if (loc.hasValidCoords) {
            const url =
                Platform.OS === 'web'
                    ? `https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lng}`
                    : `geo:${loc.lat},${loc.lng}?q=${loc.lat},${loc.lng}`;
            Linking.openURL(url).catch(() => {
                Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lng}`).catch(() =>
                    Alert.alert('Error', 'Unable to open maps.')
                );
            });
            return;
        }
        if (loc.fullAddress && loc.fullAddress !== 'Full address details not specified') {
            const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(loc.fullAddress)}`;
            Linking.openURL(mapsUrl).catch(() => Alert.alert('No Location', 'GPS coordinates are not available.'));
            return;
        }
        Alert.alert('No Location', 'GPS coordinates are not available.');
    };

    return (
        <>
            <DetailCard>
                <DetailSectionHeader
                    title="Location Intelligence"
                    icon="location-outline"
                    color="#EF4444"
                    rightElement={
                        onEditLocation ? (
                            <TouchableOpacity
                                onPress={onEditLocation}
                                accessibilityLabel="Edit Location Details"
                                style={[
                                    styles.editIconBtn,
                                    { backgroundColor: isDark ? 'rgba(37,99,235,0.22)' : 'rgba(37,99,235,0.1)' },
                                ]}
                            >
                                <Ionicons name="create-outline" size={16} color={isDark ? '#93C5FD' : '#2563EB'} />
                            </TouchableOpacity>
                        ) : undefined
                    }
                />

                <MobileSpecRow label="Country" value={loc.country} icon="globe-outline" accentColor="#2563EB" />
                <MobileSpecRow label="State" value={loc.state} icon="map-outline" accentColor="#4F46E5" />
                <MobileSpecRow label="City" value={loc.city} icon="business-outline" accentColor="#2563EB" />
                <MobileSpecRow label="Location" value={loc.location} icon="pin-outline" accentColor="#EF4444" />
                <MobileSpecRow label="Tehsil" value={loc.tehsil} icon="flag-outline" accentColor="#0891B2" />
                <MobileSpecRow label="Post Office" value={loc.postOffice} icon="mail-outline" accentColor="#8B5CF6" />
                <MobileSpecRow label="Pin Code" value={loc.pincode} icon="locate-outline" accentColor="#D97706" />
                <MobileSpecRow label="House Number" value={loc.houseNumber} icon="home-outline" accentColor="#10B981" />
                <MobileSpecRow label="Street / Road" value={loc.streetRoad} icon="navigate-outline" accentColor="#0284C7" />
                <MobileSpecRow label="Area" value={loc.area} icon="grid-outline" accentColor="#6366F1" isLast />

                <View
                    style={[
                        styles.fullAddressBox,
                        {
                            backgroundColor: isDark ? 'rgba(79, 70, 229, 0.14)' : 'rgba(79, 70, 229, 0.06)',
                            borderColor: isDark ? 'rgba(129, 140, 248, 0.30)' : 'rgba(79, 70, 229, 0.18)',
                        },
                    ]}
                >
                    <Text style={[styles.mobileSubCaption, { color: isDark ? '#A5B4FC' : '#4F46E5', marginBottom: 4 }]}>
                        FULL OFFICIAL ADDRESS
                    </Text>
                    <Text style={[styles.fullAddressText, { color: theme.text }]}>
                        {loc.fullAddress}
                    </Text>
                </View>
            </DetailCard>

            <DetailCard>
                <DetailSectionHeader
                    title="Geospatial Verification"
                    icon="navigate-circle-outline"
                    color="#10B981"
                    rightElement={
                        loc.hasValidCoords ? (
                            <View style={styles.geoVerifiedBadge}>
                                <Ionicons name="checkmark-circle" size={12} color="#FFFFFF" />
                                <Text style={styles.geoVerifiedText}>GEOSPATIAL VERIFIED</Text>
                            </View>
                        ) : undefined
                    }
                />

                <MobileSpecRow
                    label="Latitude"
                    value={loc.lat !== null ? String(loc.lat) : '—'}
                    icon="compass-outline"
                    accentColor="#10B981"
                />
                <MobileSpecRow
                    label="Longitude"
                    value={loc.lng !== null ? String(loc.lng) : '—'}
                    icon="compass-outline"
                    accentColor="#10B981"
                    isLast
                />

                <TouchableOpacity
                    style={[styles.mapsBtn, { backgroundColor: '#0B1E3D' }]}
                    onPress={handleOpenMaps}
                >
                    <Ionicons name="map" size={18} color="#60A5FA" />
                    <Text style={styles.mapsBtnText}>
                        {loc.hasValidCoords ? 'Open in Google Maps' : 'Search Address on Maps'}
                    </Text>
                </TouchableOpacity>
            </DetailCard>
        </>
    );
};

const styles = StyleSheet.create({
    mobileRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 10,
        gap: 12,
    },
    mobileLabelGroup: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        flexShrink: 0,
    },
    mobileIconBadge: {
        width: 24,
        height: 24,
        borderRadius: 7,
        alignItems: 'center',
        justifyContent: 'center',
    },
    mobileLabel: {
        fontSize: 13,
        fontWeight: '600',
    },
    mobileValue: {
        fontSize: 13.5,
        fontWeight: '700',
        textAlign: 'right',
        flex: 1,
    },
    mobilePrimaryBanner: {
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 6,
        gap: 3,
    },
    mobileSubCaption: {
        fontSize: 9.5,
        fontWeight: '800',
        letterSpacing: 0.6,
        textTransform: 'uppercase',
    },
    mobilePrimaryText: {
        fontSize: 14.5,
        fontWeight: '800',
    },
    videoPillBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        backgroundColor: '#10B981',
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 999,
    },
    videoPillText: {
        color: '#FFFFFF',
        fontSize: 11,
        fontWeight: '800',
    },
    editIconBtn: {
        width: 32,
        height: 32,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    floorCard: {
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
        marginBottom: 10,
    },
    floorHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingBottom: 8,
        marginBottom: 4,
        borderBottomWidth: 1,
    },
    floorTitle: {
        fontSize: 13,
        fontWeight: '800',
        textTransform: 'uppercase',
        letterSpacing: 0.4,
    },
    floorMediaRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginTop: 8,
    },
    floorThumbWrap: {
        width: 84,
        height: 54,
        borderRadius: 10,
        overflow: 'hidden',
        borderWidth: 1,
        position: 'relative',
    },
    floorThumb: {
        width: '100%',
        height: '100%',
    },
    floorZoomBadge: {
        position: 'absolute',
        right: 4,
        bottom: 4,
        width: 20,
        height: 20,
        borderRadius: 10,
        backgroundColor: 'rgba(15, 23, 42, 0.72)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    walkthroughBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 10,
        backgroundColor: '#F0FDF4',
        borderWidth: 1,
        borderColor: '#BBF7D0',
    },
    walkthroughText: {
        color: '#16A34A',
        fontSize: 12,
        fontWeight: '700',
    },
    furnishedBox: {
        marginTop: 10,
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
    },
    furnishedChips: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
    },
    furnishedChip: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 8,
        borderWidth: 1,
    },
    furnishedChipText: {
        fontSize: 11.5,
        fontWeight: '700',
    },
    emptyBuiltupBanner: {
        marginTop: 10,
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderStyle: 'dashed',
        gap: 4,
    },
    emptyBuiltupTitle: {
        fontSize: 13,
        fontWeight: '800',
    },
    emptyBuiltupSub: {
        fontSize: 11.5,
        lineHeight: 16,
    },
    configureBtn: {
        marginTop: 6,
        alignSelf: 'flex-start',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: '#2563EB',
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 9,
    },
    configureBtnText: {
        color: '#FFFFFF',
        fontSize: 12,
        fontWeight: '800',
    },
    fullAddressBox: {
        marginTop: 10,
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
    },
    fullAddressText: {
        fontSize: 13,
        fontWeight: '700',
        lineHeight: 19,
    },
    geoVerifiedBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: '#10B981',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
    },
    geoVerifiedText: {
        color: '#FFFFFF',
        fontSize: 9.5,
        fontWeight: '900',
    },
    mapsBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingVertical: 13,
        borderRadius: 12,
        marginTop: 10,
    },
    mapsBtnText: {
        color: '#FFFFFF',
        fontSize: 13.5,
        fontWeight: '800',
    },
    lightboxBackdrop: {
        flex: 1,
        backgroundColor: 'rgba(15, 23, 42, 0.92)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 16,
    },
    lightboxClose: {
        position: 'absolute',
        top: 40,
        right: 20,
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: 'rgba(255,255,255,0.14)',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 10,
    },
    lightboxImg: {
        width: '100%',
        height: '75%',
    },
});
