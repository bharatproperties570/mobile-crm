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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MapView, Marker } from '@/components/MapComponent';
import { getMapRegion, LatLngPoint } from '@/utils/mapCoordinates';

function resolveNativeWebView(): React.ComponentType<any> | null {
    if (Platform.OS === 'web') return null;
    try {
        const mod = require('react-native-webview');
        return mod?.WebView || mod?.default || null;
    } catch {
        return null;
    }
}

export const MAP_TAB_BAR_HEIGHT = 66;
export const MAP_TAB_BAR_MIN_OFFSET = 12;
export const MAP_DECK_TAB_GAP = 12;

export function getMapBottomDeckOffset(bottomInset = 0): number {
    return Math.max(bottomInset || 0, MAP_TAB_BAR_MIN_OFFSET) + MAP_TAB_BAR_HEIGHT + MAP_DECK_TAB_GAP;
}

export interface MappedEntityEntry<T = any> {
    item: T;
    id: string;
    coordinate: LatLngPoint;
    unitNo: string;
    projectName: string;
    primaryMetric: string;
    badgeText: string;
    pinLabel: string;
    pinColor: string;
}

interface EntityMapViewProps<T = any, E extends MappedEntityEntry<T> = MappedEntityEntry<T>> {
    entries: E[];
    totalRecordsCount: number;
    entityPluralLabel: string;
    entitySingularLabel: string;
    theme: any;
    isDark: boolean;
    accentColor: string;
    onOpenItem: (entry: E) => void;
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
        console.warn('[EntityMapView] Native map fallback triggered:', err?.message || err);
    }

    render() {
        if (this.state.hasError) return this.props.fallback;
        return this.props.children;
    }
}

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function buildLeafletMapHtml(
    entries: MappedEntityEntry[],
    selectedId: string | null,
    isDark: boolean,
    bottomFitPadding = 220
): string {
    const seenCoords = new Map<string, number>();
    const payload = JSON.stringify(
        entries.map((e) => {
            const key = `${e.coordinate.latitude.toFixed(5)}:${e.coordinate.longitude.toFixed(5)}`;
            const dupIndex = seenCoords.get(key) || 0;
            seenCoords.set(key, dupIndex + 1);
            // Apply tiny deterministic spiral jitter when units share identical project coordinates
            const angle = dupIndex * 0.9;
            const radius = dupIndex > 0 ? 0.00018 * Math.ceil(dupIndex / 6) : 0;
            return {
                id: e.id,
                lat: e.coordinate.latitude + Math.sin(angle) * radius,
                lng: e.coordinate.longitude + Math.cos(angle) * radius,
                unitNo: escapeHtml(e.unitNo),
                projectName: escapeHtml(e.projectName),
                pinLabel: escapeHtml(e.pinLabel || e.unitNo),
                color: e.pinColor,
            };
        })
    );

    const tileUrl = isDark
        ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
        : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1.0,maximum-scale=1.0,user-scalable=no" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<style>
  html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: ${isDark ? '#0F172A' : '#E2E8F0'}; font-family: -apple-system, BlinkMacSystemFont, sans-serif; }
  .entity-pin {
    display: inline-flex; align-items: center; gap: 4px;
    padding: 4px 8px; border-radius: 999px; color: #fff;
    font-size: 11px; font-weight: 800; white-space: nowrap;
    border: 2px solid #fff; box-shadow: 0 3px 10px rgba(0,0,0,0.28);
    transform: translate(-50%, -50%); cursor: pointer;
  }
  .entity-pin.active { transform: translate(-50%, -50%) scale(1.14); border-color: #FDE047; z-index: 9999 !important; }
</style>
</head>
<body>
<div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
(function() {
  var items = ${payload};
  var selectedId = ${JSON.stringify(selectedId)};
  function emitMessage(msg) {
    try {
      if (window.ReactNativeWebView && typeof window.ReactNativeWebView.postMessage === 'function') {
        window.ReactNativeWebView.postMessage(JSON.stringify(msg));
      }
      if (window.parent && window.parent !== window && typeof window.parent.postMessage === 'function') {
        window.parent.postMessage(msg, '*');
      }
    } catch (e) {}
  }
  if (typeof L === 'undefined') {
    document.getElementById('map').innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#64748b;font-size:13px;padding:16px;text-align:center;">Map tiles unavailable offline. Use the cards below to inspect coordinates.</div>';
    emitMessage({ type: 'ENTITY_MAP_ERROR' });
    return;
  }
  var map = L.map('map', { zoomControl: false }).setView([29.9695, 76.8783], 12);
  L.control.zoom({ position: 'topright' }).addTo(map);
  L.tileLayer('${tileUrl}', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
  var markersById = {};
  var bounds = [];
  function highlightMarker(activeId) {
    Object.keys(markersById).forEach(function(key) {
      var el = markersById[key].getElement && markersById[key].getElement();
      var pin = el && el.querySelector('.entity-pin');
      if (pin) {
        if (key === activeId) pin.classList.add('active');
        else pin.classList.remove('active');
      }
    });
  }
  items.forEach(function(item) {
    bounds.push([item.lat, item.lng]);
    var isActive = item.id === selectedId;
    var icon = L.divIcon({
      className: '',
      html: '<div class="entity-pin' + (isActive ? ' active' : '') + '" style="background:' + item.color + '">' + item.pinLabel + '</div>',
      iconSize: [0, 0]
    });
    var m = L.marker([item.lat, item.lng], { icon: icon }).addTo(map);
    m.bindTooltip('<b>' + item.unitNo + '</b><br/>' + item.projectName, { direction: 'top', offset: [0, -10] });
    m.on('click', function() {
      highlightMarker(item.id);
      emitMessage({ type: 'ENTITY_MAP_SELECT', id: item.id });
    });
    markersById[item.id] = m;
  });
  if (bounds.length === 1) {
    map.setView(bounds[0], 15);
  } else if (bounds.length > 1) {
    map.fitBounds(bounds, { paddingTopLeft: [48, 56], paddingBottomRight: [48, ${Math.max(140, Math.round(bottomFitPadding))}], maxZoom: 15 });
  }
  window.__focusEntityMarker = function(id) {
    if (!id || !markersById[id]) return;
    highlightMarker(id);
    var ll = markersById[id].getLatLng();
    map.setView(ll, Math.max(map.getZoom(), 15), { animate: true });
  };
  window.addEventListener('message', function(ev) {
    var d = ev && ev.data;
    if (d && d.type === 'ENTITY_MAP_FOCUS' && d.id) {
      window.__focusEntityMarker(d.id);
    }
  });
})();
</script>
</body>
</html>`;
}

export default function EntityMapView<T = any, E extends MappedEntityEntry<T> = MappedEntityEntry<T>>({
    entries,
    totalRecordsCount,
    entityPluralLabel,
    entitySingularLabel,
    theme,
    isDark,
    accentColor,
    onOpenItem,
    onSwitchToList,
}: EntityMapViewProps<T, E>) {
    const insets = useSafeAreaInsets();
    const bottomDeckOffset = getMapBottomDeckOffset(insets?.bottom);
    const mapRef = useRef<any>(null);
    const iframeRef = useRef<any>(null);
    const webViewRef = useRef<any>(null);
    const [selectedId, setSelectedId] = useState<string | null>(entries[0]?.id || null);
    const [leafletLoadError, setLeafletLoadError] = useState(false);
    const NativeWebView = useMemo(() => resolveNativeWebView(), []);

    useEffect(() => {
        setLeafletLoadError(false);
    }, [entries]);

    useEffect(() => {
        if (entries.length === 0) {
            setSelectedId(null);
            return;
        }
        if (!selectedId || !entries.some((e) => e.id === selectedId)) {
            setSelectedId(entries[0].id);
        }
    }, [entries, selectedId]);

    const selectedEntry = useMemo(
        () => entries.find((e) => e.id === selectedId) || entries[0] || null,
        [entries, selectedId]
    );

    const region = useMemo(
        () => getMapRegion(entries.map((e) => e.coordinate)),
        [entries]
    );

    const hasAndroidGoogleMapsKey = Boolean(
        (Constants.expoConfig?.android as any)?.config?.googleMaps?.apiKey
    );
    const canMountNativeMap =
        Platform.OS !== 'web' && (Platform.OS === 'ios' || hasAndroidGoogleMapsKey);

    useEffect(() => {
        if (Platform.OS !== 'web' || typeof window === 'undefined') return;
        const handler = (event: MessageEvent) => {
            const data = event?.data;
            if (data?.type === 'ENTITY_MAP_SELECT' && typeof data.id === 'string') {
                if (entries.some((e) => e.id === data.id)) {
                    setSelectedId(data.id);
                }
            }
        };
        window.addEventListener('message', handler);
        return () => window.removeEventListener('message', handler);
    }, [entries]);

    useEffect(() => {
        if (!canMountNativeMap || entries.length === 0) return;
        const timer = setTimeout(() => {
            try {
                if (entries.length === 1 && mapRef.current?.animateToRegion) {
                    mapRef.current.animateToRegion(
                        { ...entries[0].coordinate, latitudeDelta: 0.03, longitudeDelta: 0.03 },
                        350
                    );
                } else if (entries.length > 1 && mapRef.current?.fitToCoordinates) {
                    mapRef.current.fitToCoordinates(
                        entries.map((e) => e.coordinate),
                        { edgePadding: { top: 70, right: 48, bottom: bottomDeckOffset + 145, left: 48 }, animated: true }
                    );
                }
            } catch {
                // Ignore transient ref timing issues
            }
        }, 120);
        return () => clearTimeout(timer);
    }, [canMountNativeMap, entries, bottomDeckOffset]);

    const handleSelectEntry = (entry: E) => {
        setSelectedId(entry.id);
        if (Platform.OS === 'web') {
            try {
                iframeRef.current?.contentWindow?.postMessage(
                    { type: 'ENTITY_MAP_FOCUS', id: entry.id },
                    '*'
                );
            } catch {
                // Ignore postMessage restriction
            }
        } else if (canMountNativeMap) {
            try {
                mapRef.current?.animateToRegion?.(
                    { ...entry.coordinate, latitudeDelta: 0.025, longitudeDelta: 0.025 },
                    300
                );
            } catch {
                // Ignore if native map unavailable
            }
        } else {
            try {
                webViewRef.current?.injectJavaScript?.(
                    `window.__focusEntityMarker && window.__focusEntityMarker(${JSON.stringify(entry.id)}); true;`
                );
            } catch {
                // Ignore if webview ref unavailable
            }
        }
    };

    const handleNativeWebViewMessage = (event: any) => {
        try {
            const raw = event?.nativeEvent?.data;
            if (!raw) return;
            const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
            if (data?.type === 'ENTITY_MAP_SELECT' && typeof data.id === 'string') {
                if (entries.some((e) => e.id === data.id)) {
                    setSelectedId(data.id);
                }
            } else if (data?.type === 'ENTITY_MAP_ERROR') {
                setLeafletLoadError(true);
            }
        } catch {
            // Ignore malformed postMessage events
        }
    };

    const openExternalDirections = (entry: E) => {
        const { latitude, longitude } = entry.coordinate;
        const url = `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
        Linking.openURL(url).catch(() => {});
    };

    const initialSelectedIdRef = useRef<string | null>(entries[0]?.id || null);
    useEffect(() => {
        initialSelectedIdRef.current = selectedId || entries[0]?.id || null;
    }, [entries]);

    const leafletHtml = useMemo(
        () =>
            Platform.OS === 'web' || (!canMountNativeMap && NativeWebView && !leafletLoadError)
                ? buildLeafletMapHtml(entries, initialSelectedIdRef.current, isDark, bottomDeckOffset + 140)
                : '',
        [entries, isDark, canMountNativeMap, NativeWebView, leafletLoadError, bottomDeckOffset]
    );

    if (entries.length === 0) {
        return (
            <View style={[styles.emptyWrap, { backgroundColor: isDark ? theme.background : '#F8FAFC', paddingBottom: bottomDeckOffset }]}>
                <View style={[styles.emptyIconBox, { backgroundColor: accentColor + '15' }]}>
                    <Ionicons name="location-outline" size={40} color={accentColor} />
                </View>
                <Text style={[styles.emptyTitle, { color: theme.text }]}>No Mapped {entityPluralLabel} Yet</Text>
                <Text style={[styles.emptySub, { color: theme.textMuted }]}>
                    Current {totalRecordsCount} {totalRecordsCount === 1 ? entitySingularLabel.toLowerCase() : entityPluralLabel.toLowerCase()} do not have latitude/longitude coordinates saved.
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
            <ScrollView contentContainerStyle={[styles.fallbackGrid, { paddingBottom: bottomDeckOffset + 16 }]} showsVerticalScrollIndicator={false}>
                {entries.map((entry) => {
                    const active = selectedEntry?.id === entry.id;
                    return (
                        <TouchableOpacity
                            key={entry.id}
                            onPress={() => handleSelectEntry(entry)}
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
                                {Boolean(entry.primaryMetric) && (
                                    <Text style={[styles.geoMetric, { color: accentColor }]}>{entry.primaryMetric}</Text>
                                )}
                            </View>
                            <Text style={[styles.geoProject, { color: theme.text }]} numberOfLines={1}>
                                {entry.projectName}
                            </Text>
                            <Text style={[styles.geoCoords, { color: theme.textMuted }]}>
                                {entry.coordinate.latitude.toFixed(5)}, {entry.coordinate.longitude.toFixed(5)}
                                {entry.badgeText && entry.badgeText !== '—' ? ` · ${entry.badgeText}` : ''}
                            </Text>
                            <View style={styles.geoActions}>
                                <TouchableOpacity
                                    onPress={() => onOpenItem(entry)}
                                    style={[styles.geoBtn, { backgroundColor: accentColor + '15' }]}
                                >
                                    <Text style={[styles.geoBtnText, { color: accentColor }]}>View {entitySingularLabel}</Text>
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
        const selectedIndex = Math.max(0, entries.findIndex((e) => e.id === selectedEntry.id));
        return (
            <View
                testID="entity-map-bottom-deck"
                style={[styles.bottomDeck, { bottom: bottomDeckOffset }]}
                pointerEvents="box-none"
            >
                <View
                    style={[
                        styles.previewCard,
                        {
                            backgroundColor: isDark ? (theme.card || '#181818') : '#FFFFFF',
                            borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : theme.border,
                        },
                    ]}
                >
                    <View style={styles.previewRow}>
                        <View style={{ flex: 1, paddingRight: 10 }}>
                            <View style={styles.previewTitleRow}>
                                <View style={[styles.pinBadge, { backgroundColor: selectedEntry.pinColor }]}>
                                    <Text style={styles.pinBadgeText}>{selectedEntry.unitNo}</Text>
                                </View>
                                {Boolean(selectedEntry.badgeText && selectedEntry.badgeText !== '—') && (
                                    <View style={[styles.previewBadgePill, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F9' }]}>
                                        <Text style={[styles.previewBadge, { color: theme.textMuted }]} numberOfLines={1}>
                                            {selectedEntry.badgeText}
                                        </Text>
                                    </View>
                                )}
                                {entries.length > 1 && (
                                    <Text style={[styles.previewCounter, { color: theme.textMuted }]}>
                                        {selectedIndex + 1}/{entries.length}
                                    </Text>
                                )}
                            </View>
                            <Text style={[styles.previewProject, { color: theme.text }]} numberOfLines={1}>
                                {selectedEntry.projectName}
                            </Text>
                            {Boolean(selectedEntry.primaryMetric) && (
                                <Text style={[styles.previewMetric, { color: accentColor }]}>
                                    {selectedEntry.primaryMetric}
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
                                onPress={() => onOpenItem(selectedEntry)}
                                style={[styles.openItemBtn, { backgroundColor: accentColor }]}
                                accessibilityRole="button"
                                accessibilityLabel={`Open selected ${entitySingularLabel.toLowerCase()}`}
                            >
                                <Text style={styles.openItemBtnText}>Open</Text>
                                <Ionicons name="chevron-forward" size={14} color="#FFFFFF" />
                            </TouchableOpacity>
                        </View>
                    </View>

                    {entries.length > 1 && (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipStrip}>
                            {entries.map((entry) => {
                                const isSel = entry.id === selectedEntry.id;
                                return (
                                    <TouchableOpacity
                                        key={entry.id}
                                        onPress={() => handleSelectEntry(entry)}
                                        style={[
                                            styles.itemChip,
                                            {
                                                backgroundColor: isSel ? entry.pinColor : (isDark ? 'rgba(255,255,255,0.06)' : '#F1F5F9'),
                                                borderColor: isSel ? entry.pinColor : theme.border,
                                            },
                                        ]}
                                    >
                                        <Text style={[styles.itemChipText, { color: isSel ? '#FFFFFF' : theme.text }]} numberOfLines={1}>
                                            {entry.unitNo}{entry.primaryMetric ? ` · ${entry.primaryMetric}` : ''}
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
                    {entries.length} of {totalRecordsCount} {entityPluralLabel.toLowerCase()} mapped
                </Text>
            </View>

            {Platform.OS === 'web' ? (
                <View style={styles.webFrameWrap}>
                    {/* @ts-ignore react-native-web renders native HTML iframe cleanly */}
                    <iframe
                        ref={iframeRef}
                        title={`${entityPluralLabel} Interactive Map`}
                        srcDoc={leafletHtml}
                        style={{ width: '100%', height: '100%', border: 'none' }}
                    />
                    {renderBottomDeck()}
                </View>
            ) : canMountNativeMap ? (
                <NativeMapErrorBoundary
                    fallback={renderGeoFallback('Map preview fell back safely. Tap Google Maps on any pin for turn-by-turn view.')}
                >
                    <View style={styles.container}>
                        <MapView
                            ref={mapRef}
                            style={styles.container}
                            userInterfaceStyle={isDark ? 'dark' : 'light'}
                            initialRegion={region}
                        >
                            {entries.map((entry) => (
                                <Marker
                                    key={entry.id}
                                    coordinate={entry.coordinate}
                                    tracksViewChanges={false}
                                    onPress={() => handleSelectEntry(entry)}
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
                                        <Text style={styles.nativePinText}>{entry.pinLabel || entry.unitNo}</Text>
                                    </View>
                                </Marker>
                            ))}
                        </MapView>
                        {renderBottomDeck()}
                    </View>
                </NativeMapErrorBoundary>
            ) : NativeWebView && !leafletLoadError ? (
                <View style={styles.container}>
                    <NativeWebView
                        ref={webViewRef}
                        testID="entity-leaflet-webview"
                        originWhitelist={['*']}
                        source={{ html: leafletHtml, baseUrl: 'https://bharatproperties.co/' }}
                        style={styles.container}
                        javaScriptEnabled
                        domStorageEnabled
                        mixedContentMode="compatibility"
                        onMessage={handleNativeWebViewMessage}
                        onError={() => setLeafletLoadError(true)}
                        onHttpError={() => setLeafletLoadError(true)}
                    />
                    {renderBottomDeck()}
                </View>
            ) : (
                renderGeoFallback(`Map tiles unavailable right now; showing mapped ${entitySingularLabel} coordinates with 1-tap Google Maps launch.`)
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
        bottom: 90,
        zIndex: 25,
    },
    previewCard: {
        borderRadius: 18,
        borderWidth: 1,
        padding: 12,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.2,
        shadowRadius: 14,
        elevation: 10,
    },
    previewRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    previewTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4, flexWrap: 'wrap' },
    pinBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
    },
    pinBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
    previewBadgePill: {
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 999,
        maxWidth: 130,
    },
    previewBadge: { fontSize: 10.5, fontWeight: '700' },
    previewCounter: { fontSize: 10.5, fontWeight: '700', marginLeft: 'auto' },
    previewProject: { fontSize: 14, fontWeight: '800' },
    previewMetric: { fontSize: 13.5, fontWeight: '800', marginTop: 2 },
    previewBtns: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    dirBtn: {
        width: 38,
        height: 38,
        borderRadius: 11,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    openItemBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 12,
        height: 38,
        borderRadius: 11,
    },
    openItemBtnText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' },
    chipStrip: { gap: 6, marginTop: 10, paddingRight: 4 },
    itemChip: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 999,
        borderWidth: 1,
        maxWidth: 180,
    },
    itemChipText: { fontSize: 11, fontWeight: '700' },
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
    geoMetric: { fontSize: 13.5, fontWeight: '800' },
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
