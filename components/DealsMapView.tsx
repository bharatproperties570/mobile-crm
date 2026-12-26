import React, { Component, useEffect, useMemo, useRef, useState } from 'react';
import {
    Linking,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import Constants from 'expo-constants';
import { Ionicons } from '@expo/vector-icons';
import { MapView, Marker } from '@/components/MapComponent';
import { formatPrice } from '@/utils/format.utils';
import { getMapRegion, LatLngPoint, parseDealCoordinates } from '@/utils/mapCoordinates';

export interface MappedDealEntry {
    deal: any;
    id: string;
    coordinate: LatLngPoint;
    unitNo: string;
    projectName: string;
    priceStr: string;
    intent: string;
    stage: string;
    pinColor: string;
}

interface DealsMapViewProps {
    deals: any[];
    theme: any;
    isDark: boolean;
    accentColor: string;
    resolveLabel: (val: any) => string;
    onOpenDeal: (deal: any, entry: MappedDealEntry) => void;
    onSwitchToList: () => void;
}

interface ErrorBoundaryState {
    hasError: boolean;
}

class NativeMapErrorBoundary extends Component<{ children: React.ReactNode; fallback: React.ReactNode }, ErrorBoundaryState> {
    state: ErrorBoundaryState = { hasError: false };

    static getDerivedStateFromError(): ErrorBoundaryState {
        return { hasError: true };
    }

    componentDidCatch(err: any) {
        console.warn('[DealsMapView] Native map fallback triggered:', err?.message || err);
    }

    render() {
        if (this.state.hasError) return this.props.fallback;
        return this.props.children;
    }
}

function getIntentPinColor(intentRaw: string, fallback: string): string {
    const low = intentRaw.toLowerCase();
    if (low.includes('sell') || low.includes('sale')) return '#EC4899';
    if (low.includes('rent')) return '#F59E0B';
    if (low.includes('lease')) return '#3B82F6';
    return fallback;
}

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function buildLeafletMapHtml(entries: MappedDealEntry[], selectedId: string | null, isDark: boolean): string {
    const payload = JSON.stringify(
        entries.map((e) => ({
            id: e.id,
            lat: e.coordinate.latitude,
            lng: e.coordinate.longitude,
            unitNo: escapeHtml(e.unitNo),
            projectName: escapeHtml(e.projectName),
            priceStr: escapeHtml(e.priceStr || 'Price on Req'),
            stage: escapeHtml(e.stage),
            color: e.pinColor,
        }))
    );

    const tileUrl = isDark
        ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
        : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1.0" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<style>
  html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: ${isDark ? '#0F172A' : '#E2E8F0'}; font-family: -apple-system, BlinkMacSystemFont, sans-serif; }
  .deal-pin {
    display: inline-flex; align-items: center; gap: 4px;
    padding: 4px 8px; border-radius: 999px; color: #fff;
    font-size: 11px; font-weight: 800; white-space: nowrap;
    border: 2px solid #fff; box-shadow: 0 3px 10px rgba(0,0,0,0.28);
    transform: translate(-50%, -50%); cursor: pointer;
  }
  .deal-pin.active { transform: translate(-50%, -50%) scale(1.14); border-color: #FDE047; z-index: 9999 !important; }
</style>
</head>
<body>
<div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
(function() {
  var items = ${payload};
  var selectedId = ${JSON.stringify(selectedId)};
  if (typeof L === 'undefined') {
    document.getElementById('map').innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#64748b;font-size:13px;">Map tiles unavailable offline. Use the Deal cards below to inspect coordinates.</div>';
    return;
  }
  var map = L.map('map', { zoomControl: true }).setView([29.9695, 76.8783], 12);
  L.tileLayer('${tileUrl}', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
  var markersById = {};
  var bounds = [];
  items.forEach(function(item) {
    bounds.push([item.lat, item.lng]);
    var isActive = item.id === selectedId;
    var icon = L.divIcon({
      className: '',
      html: '<div class="deal-pin' + (isActive ? ' active' : '') + '" style="background:' + item.color + '">' + item.priceStr + '</div>',
      iconSize: [0, 0]
    });
    var m = L.marker([item.lat, item.lng], { icon: icon }).addTo(map);
    m.bindTooltip('<b>' + item.unitNo + '</b><br/>' + item.projectName, { direction: 'top', offset: [0, -10] });
    m.on('click', function() {
      window.parent && window.parent.postMessage({ type: 'DEAL_MAP_SELECT', dealId: item.id }, '*');
    });
    markersById[item.id] = m;
  });
  if (bounds.length === 1) {
    map.setView(bounds[0], 15);
  } else if (bounds.length > 1) {
    map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15 });
  }
  window.addEventListener('message', function(ev) {
    var d = ev && ev.data;
    if (d && d.type === 'DEAL_MAP_FOCUS' && d.dealId && markersById[d.dealId]) {
      var ll = markersById[d.dealId].getLatLng();
      map.setView(ll, Math.max(map.getZoom(), 15), { animate: true });
    }
  });
})();
</script>
</body>
</html>`;
}

export default function DealsMapView({
    deals,
    theme,
    isDark,
    accentColor,
    resolveLabel,
    onOpenDeal,
    onSwitchToList,
}: DealsMapViewProps) {
    const mapRef = useRef<any>(null);
    const iframeRef = useRef<any>(null);

    const mappedDeals = useMemo<MappedDealEntry[]>(() => {
        const list: MappedDealEntry[] = [];
        for (const deal of deals || []) {
            const coord = parseDealCoordinates(deal);
            if (!coord) continue;
            const unitNo =
                deal.unitNo ||
                deal.unitNumber ||
                (typeof deal.inventoryId === 'object' ? (deal.inventoryId?.unitNo || deal.inventoryId?.unitNumber) : '') ||
                'N/A';
            const projectName =
                deal.projectName ||
                (deal.projectId && typeof deal.projectId === 'object' ? deal.projectId.name : '') ||
                (typeof deal.inventoryId === 'object' ? deal.inventoryId?.projectName : '') ||
                'Unnamed Project';
            const intent = resolveLabel(deal.intent);
            const stage = resolveLabel(deal.stage);
            const priceStr = deal.price ? formatPrice(deal.price) : '';
            list.push({
                deal,
                id: String(deal._id),
                coordinate: coord,
                unitNo: String(unitNo),
                projectName: String(projectName),
                priceStr,
                intent,
                stage,
                pinColor: getIntentPinColor(intent, accentColor),
            });
        }
        return list;
    }, [deals, accentColor, resolveLabel]);

    const [selectedId, setSelectedId] = useState<string | null>(mappedDeals[0]?.id || null);

    useEffect(() => {
        if (mappedDeals.length === 0) {
            setSelectedId(null);
            return;
        }
        if (!selectedId || !mappedDeals.some((e) => e.id === selectedId)) {
            setSelectedId(mappedDeals[0].id);
        }
    }, [mappedDeals, selectedId]);

    const selectedEntry = useMemo(
        () => mappedDeals.find((e) => e.id === selectedId) || mappedDeals[0] || null,
        [mappedDeals, selectedId]
    );

    const region = useMemo(
        () => getMapRegion(mappedDeals.map((e) => e.coordinate)),
        [mappedDeals]
    );

    // Web iframe listener for Leaflet marker clicks
    useEffect(() => {
        if (Platform.OS !== 'web' || typeof window === 'undefined') return;
        const handler = (event: MessageEvent) => {
            const data = event?.data;
            if (data?.type === 'DEAL_MAP_SELECT' && typeof data.dealId === 'string') {
                if (mappedDeals.some((e) => e.id === data.dealId)) {
                    setSelectedId(data.dealId);
                }
            }
        };
        window.addEventListener('message', handler);
        return () => window.removeEventListener('message', handler);
    }, [mappedDeals]);

    // Auto-fit native map whenever mapped deals change
    useEffect(() => {
        if (Platform.OS === 'web' || mappedDeals.length === 0) return;
        const timer = setTimeout(() => {
            try {
                if (mappedDeals.length === 1 && mapRef.current?.animateToRegion) {
                    mapRef.current.animateToRegion(
                        { ...mappedDeals[0].coordinate, latitudeDelta: 0.03, longitudeDelta: 0.03 },
                        350
                    );
                } else if (mappedDeals.length > 1 && mapRef.current?.fitToCoordinates) {
                    mapRef.current.fitToCoordinates(
                        mappedDeals.map((e) => e.coordinate),
                        { edgePadding: { top: 70, right: 48, bottom: 160, left: 48 }, animated: true }
                    );
                }
            } catch {
                // Ignore transient ref timing issues
            }
        }, 120);
        return () => clearTimeout(timer);
    }, [mappedDeals]);

    const handleSelectDeal = (entry: MappedDealEntry) => {
        setSelectedId(entry.id);
        if (Platform.OS === 'web') {
            try {
                iframeRef.current?.contentWindow?.postMessage(
                    { type: 'DEAL_MAP_FOCUS', dealId: entry.id },
                    '*'
                );
            } catch {
                // Ignore postMessage restriction
            }
        } else {
            try {
                mapRef.current?.animateToRegion?.(
                    { ...entry.coordinate, latitudeDelta: 0.025, longitudeDelta: 0.025 },
                    300
                );
            } catch {
                // Ignore if native map unavailable
            }
        }
    };

    const openExternalDirections = (entry: MappedDealEntry) => {
        const { latitude, longitude } = entry.coordinate;
        const url = `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
        Linking.openURL(url).catch(() => {});
    };

    const leafletHtml = useMemo(
        () => (Platform.OS === 'web' ? buildLeafletMapHtml(mappedDeals, selectedEntry?.id || null, isDark) : ''),
        [mappedDeals, selectedEntry?.id, isDark]
    );

    const hasAndroidGoogleMapsKey = Boolean(
        (Constants.expoConfig?.android as any)?.config?.googleMaps?.apiKey
    );
    const canMountNativeMap =
        Platform.OS !== 'web' && (Platform.OS === 'ios' || hasAndroidGoogleMapsKey);

    if (mappedDeals.length === 0) {
        return (
            <View style={[styles.emptyWrap, { backgroundColor: isDark ? theme.background : '#F8FAFC' }]}>
                <View style={[styles.emptyIconBox, { backgroundColor: accentColor + '15' }]}>
                    <Ionicons name="location-outline" size={40} color={accentColor} />
                </View>
                <Text style={[styles.emptyTitle, { color: theme.text }]}>No Mapped Deals Yet</Text>
                <Text style={[styles.emptySub, { color: theme.textMuted }]}>
                    Current {deals.length} deal{deals.length === 1 ? '' : 's'} do not have latitude/longitude coordinates saved.
                </Text>
                <TouchableOpacity
                    onPress={onSwitchToList}
                    style={[styles.emptyBtn, { backgroundColor: accentColor }]}
                    accessibilityRole="button"
                >
                    <Ionicons name="list" size={16} color="#FFFFFF" />
                    <Text style={styles.emptyBtnText}>Back to List View</Text>
                </TouchableOpacity>
            </View>
        );
    }

    const renderGeoFallback = (reasonMessage: string) => (
        <View style={[styles.fallbackWrap, { backgroundColor: isDark ? theme.background : '#F8FAFC' }]}>
            <View style={[styles.fallbackNotice, { backgroundColor: isDark ? '#1E293B' : '#EFF6FF', borderColor: isDark ? '#334155' : '#BFDBFE' }]}>
                <Ionicons name="navigate-circle" size={18} color={accentColor} />
                <Text style={[styles.fallbackNoticeText, { color: isDark ? '#E2E8F0' : '#1E3A8A' }]}>
                    {reasonMessage}
                </Text>
            </View>
            <ScrollView contentContainerStyle={styles.fallbackGrid} showsVerticalScrollIndicator={false}>
                {mappedDeals.map((entry) => {
                    const active = selectedEntry?.id === entry.id;
                    return (
                        <TouchableOpacity
                            key={entry.id}
                            onPress={() => handleSelectDeal(entry)}
                            activeOpacity={0.85}
                            style={[
                                styles.geoCard,
                                {
                                    backgroundColor: isDark ? theme.card : '#FFFFFF',
                                    borderColor: active ? accentColor : theme.border,
                                    borderWidth: active ? 1.5 : 1,
                                },
                            ]}
                        >
                            <View style={styles.geoCardTop}>
                                <View style={[styles.pinBadge, { backgroundColor: entry.pinColor }]}>
                                    <Ionicons name="location" size={12} color="#FFFFFF" />
                                    <Text style={styles.pinBadgeText}>{entry.unitNo}</Text>
                                </View>
                                {Boolean(entry.priceStr) && (
                                    <Text style={[styles.geoPrice, { color: accentColor }]}>{entry.priceStr}</Text>
                                )}
                            </View>
                            <Text style={[styles.geoProject, { color: theme.text }]} numberOfLines={1}>
                                {entry.projectName}
                            </Text>
                            <Text style={[styles.geoCoords, { color: theme.textMuted }]}>
                                {entry.coordinate.latitude.toFixed(5)}, {entry.coordinate.longitude.toFixed(5)}
                                {entry.stage && entry.stage !== '—' ? ` · ${entry.stage}` : ''}
                            </Text>
                            <View style={styles.geoActions}>
                                <TouchableOpacity
                                    onPress={() => onOpenDeal(entry.deal, entry)}
                                    style={[styles.geoBtn, { backgroundColor: accentColor + '15' }]}
                                >
                                    <Text style={[styles.geoBtnText, { color: accentColor }]}>View Deal</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    onPress={() => openExternalDirections(entry)}
                                    style={[styles.geoBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F9' }]}
                                >
                                    <Ionicons name="navigate-outline" size={13} color={theme.text} />
                                    <Text style={[styles.geoBtnText, { color: theme.text }]}>Google Maps</Text>
                                </TouchableOpacity>
                            </View>
                        </TouchableOpacity>
                    );
                })}
            </ScrollView>
        </View>
    );

    const renderBottomDeck = () => {
        if (!selectedEntry) return null;
        return (
            <View style={styles.bottomDeck} pointerEvents="box-none">
                <View
                    style={[
                        styles.previewCard,
                        {
                            backgroundColor: isDark ? (theme.card || '#181818') : '#FFFFFF',
                            borderColor: theme.border,
                        },
                    ]}
                >
                    <View style={styles.previewRow}>
                        <View style={{ flex: 1, paddingRight: 10 }}>
                            <View style={styles.previewTitleRow}>
                                <View style={[styles.pinBadge, { backgroundColor: selectedEntry.pinColor }]}>
                                    <Text style={styles.pinBadgeText}>{selectedEntry.unitNo}</Text>
                                </View>
                                {Boolean(selectedEntry.stage && selectedEntry.stage !== '—') && (
                                    <Text style={[styles.previewStage, { color: theme.textMuted }]} numberOfLines={1}>
                                        {selectedEntry.stage}
                                    </Text>
                                )}
                            </View>
                            <Text style={[styles.previewProject, { color: theme.text }]} numberOfLines={1}>
                                {selectedEntry.projectName}
                            </Text>
                            {Boolean(selectedEntry.priceStr) && (
                                <Text style={[styles.previewPrice, { color: accentColor }]}>
                                    {selectedEntry.priceStr}
                                </Text>
                            )}
                        </View>
                        <View style={styles.previewBtns}>
                            <TouchableOpacity
                                onPress={() => openExternalDirections(selectedEntry)}
                                style={[styles.dirBtn, { borderColor: theme.border, backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#F8FAFC' }]}
                                accessibilityRole="button"
                                accessibilityLabel="Open in Google Maps"
                            >
                                <Ionicons name="navigate" size={16} color={accentColor} />
                            </TouchableOpacity>
                            <TouchableOpacity
                                onPress={() => onOpenDeal(selectedEntry.deal, selectedEntry)}
                                style={[styles.openDealBtn, { backgroundColor: accentColor }]}
                                accessibilityRole="button"
                                accessibilityLabel="Open selected deal"
                            >
                                <Text style={styles.openDealBtnText}>Open</Text>
                                <Ionicons name="chevron-forward" size={14} color="#FFFFFF" />
                            </TouchableOpacity>
                        </View>
                    </View>

                    {mappedDeals.length > 1 && (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipStrip}>
                            {mappedDeals.map((entry) => {
                                const isSel = entry.id === selectedEntry.id;
                                return (
                                    <TouchableOpacity
                                        key={entry.id}
                                        onPress={() => handleSelectDeal(entry)}
                                        style={[
                                            styles.dealChip,
                                            {
                                                backgroundColor: isSel ? entry.pinColor : (isDark ? 'rgba(255,255,255,0.06)' : '#F1F5F9'),
                                                borderColor: isSel ? entry.pinColor : theme.border,
                                            },
                                        ]}
                                    >
                                        <Text style={[styles.dealChipText, { color: isSel ? '#FFFFFF' : theme.text }]} numberOfLines={1}>
                                            {entry.unitNo}{entry.priceStr ? ` · ${entry.priceStr}` : ''}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>
                    )}
                </View>
            </View>
        );
    };

    return (
        <View style={styles.container}>
            <View
                style={[
                    styles.hudPill,
                    {
                        backgroundColor: isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.94)',
                        borderColor: theme.border,
                    },
                ]}
            >
                <Ionicons name="map" size={13} color={accentColor} />
                <Text style={[styles.hudText, { color: theme.text }]}>
                    {mappedDeals.length} of {deals.length} deals mapped
                </Text>
            </View>

            {Platform.OS === 'web' ? (
                <View style={styles.webFrameWrap}>
                    {/* @ts-ignore react-native-web renders native HTML iframe cleanly */}
                    <iframe
                        ref={iframeRef}
                        title="Deals Interactive Map"
                        srcDoc={leafletHtml}
                        style={{ width: '100%', height: '100%', border: 'none' }}
                    />
                    {renderBottomDeck()}
                </View>
            ) : canMountNativeMap ? (
                <NativeMapErrorBoundary
                    fallback={renderGeoFallback('Map preview fell back safely. Tap Google Maps on any deal for turn-by-turn view.')}
                >
                    <View style={styles.container}>
                        <MapView
                            ref={mapRef}
                            style={styles.container}
                            userInterfaceStyle={isDark ? 'dark' : 'light'}
                            initialRegion={region}
                        >
                            {mappedDeals.map((entry) => (
                                <Marker
                                    key={entry.id}
                                    coordinate={entry.coordinate}
                                    tracksViewChanges={false}
                                    onPress={() => handleSelectDeal(entry)}
                                >
                                    <View
                                        style={[
                                            styles.nativePin,
                                            {
                                                backgroundColor: entry.pinColor,
                                                borderColor: selectedEntry?.id === entry.id ? '#FDE047' : '#FFFFFF',
                                            },
                                        ]}
                                    >
                                        <Text style={styles.nativePinText}>{entry.priceStr || entry.unitNo}</Text>
                                    </View>
                                </Marker>
                            ))}
                        </MapView>
                        {renderBottomDeck()}
                    </View>
                </NativeMapErrorBoundary>
            ) : (
                renderGeoFallback('Android build lacks Google Maps SDK key; showing mapped Deal coordinates with 1-tap Google Maps launch.')
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, position: 'relative' },
    webFrameWrap: { flex: 1, position: 'relative' },
    hudPill: {
        position: 'absolute',
        top: 12,
        left: 12,
        zIndex: 20,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 11,
        paddingVertical: 6,
        borderRadius: 999,
        borderWidth: 1,
        shadowColor: '#000',
        shadowOpacity: 0.12,
        shadowRadius: 6,
        elevation: 4,
    },
    hudText: { fontSize: 11.5, fontWeight: '800' },
    nativePin: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 12,
        borderWidth: 2,
    },
    nativePinText: { color: '#FFFFFF', fontSize: 10.5, fontWeight: '800' },
    bottomDeck: {
        position: 'absolute',
        left: 12,
        right: 12,
        bottom: 16,
        zIndex: 25,
    },
    previewCard: {
        borderRadius: 16,
        borderWidth: 1,
        padding: 12,
        shadowColor: '#000',
        shadowOpacity: 0.18,
        shadowRadius: 12,
        elevation: 8,
    },
    previewRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    previewTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
    pinBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
    },
    pinBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
    previewStage: { fontSize: 11, fontWeight: '700', flexShrink: 1 },
    previewProject: { fontSize: 14, fontWeight: '800' },
    previewPrice: { fontSize: 13.5, fontWeight: '800', marginTop: 2 },
    previewBtns: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    dirBtn: {
        width: 38,
        height: 38,
        borderRadius: 11,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    openDealBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 12,
        height: 38,
        borderRadius: 11,
    },
    openDealBtnText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' },
    chipStrip: { gap: 6, marginTop: 10, paddingRight: 4 },
    dealChip: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 999,
        borderWidth: 1,
        maxWidth: 180,
    },
    dealChipText: { fontSize: 11, fontWeight: '700' },
    emptyWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 28 },
    emptyIconBox: { width: 76, height: 76, borderRadius: 24, justifyContent: 'center', alignItems: 'center', marginBottom: 14 },
    emptyTitle: { fontSize: 17, fontWeight: '800', marginBottom: 6 },
    emptySub: { fontSize: 13, textAlign: 'center', lineHeight: 19, marginBottom: 18 },
    emptyBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12 },
    emptyBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
    fallbackWrap: { flex: 1, paddingTop: 50 },
    fallbackNotice: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginHorizontal: 12,
        marginBottom: 10,
        paddingHorizontal: 12,
        paddingVertical: 9,
        borderRadius: 12,
        borderWidth: 1,
    },
    fallbackNoticeText: { flex: 1, fontSize: 11.5, fontWeight: '700', lineHeight: 16 },
    fallbackGrid: { paddingHorizontal: 12, paddingBottom: 110, gap: 10 },
    geoCard: { borderRadius: 14, padding: 12 },
    geoCardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
    geoPrice: { fontSize: 13.5, fontWeight: '800' },
    geoProject: { fontSize: 14, fontWeight: '800', marginBottom: 2 },
    geoCoords: { fontSize: 11.5, fontWeight: '600', marginBottom: 10 },
    geoActions: { flexDirection: 'row', gap: 8 },
    geoBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 11,
        paddingVertical: 7,
        borderRadius: 9,
    },
    geoBtnText: { fontSize: 12, fontWeight: '800' },
});
