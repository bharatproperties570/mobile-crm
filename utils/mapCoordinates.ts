export interface LatLngPoint {
    latitude: number;
    longitude: number;
}

export interface MapRegion {
    latitude: number;
    longitude: number;
    latitudeDelta: number;
    longitudeDelta: number;
}

const DEFAULT_REGION: MapRegion = {
    latitude: 29.9695,
    longitude: 76.8783,
    latitudeDelta: 0.35,
    longitudeDelta: 0.35,
};

function toValidCoordPair(rawLat: unknown, rawLng: unknown): LatLngPoint | null {
    if (rawLat === null || rawLat === undefined || rawLat === '' || rawLng === null || rawLng === undefined || rawLng === '') {
        return null;
    }
    const latitude = typeof rawLat === 'number' ? rawLat : Number(String(rawLat).trim());
    const longitude = typeof rawLng === 'number' ? rawLng : Number(String(rawLng).trim());
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
    if (latitude === 0 && longitude === 0) return null;
    return { latitude, longitude };
}

function fromGeoJsonPair(coords: unknown): LatLngPoint | null {
    if (!Array.isArray(coords) || coords.length < 2) return null;
    // GeoJSON stores [longitude, latitude]
    return toValidCoordPair(coords[1], coords[0]);
}

function findProjectFallback(record: any, projects?: any[]): any | null {
    if (!Array.isArray(projects) || projects.length === 0) return null;
    const rawPid = typeof record.projectId === 'object' ? record.projectId?._id : record.projectId;
    if (rawPid) {
        const byId = projects.find((p) => String(p?._id) === String(rawPid));
        if (byId) return byId;
    }
    const rawName = String(record.projectName || '').trim().toLowerCase();
    if (rawName) {
        return projects.find((p) => String(p?.name || p?.projectName || '').trim().toLowerCase() === rawName) || null;
    }
    return null;
}

/**
 * Extracts validated finite numeric coordinates from Deal, Inventory, or Project records.
 * Coerces MongoDB string coordinates safely and rejects NaN / [0, 0] / out-of-range points
 * so native MapView/Marker components never crash.
 */
export function parseEntityCoordinates(record: any, projects?: any[]): LatLngPoint | null {
    if (!record || typeof record !== 'object') return null;

    const inv = typeof record.inventoryId === 'object' && record.inventoryId ? record.inventoryId : null;
    const directProj = typeof record.projectId === 'object' && record.projectId ? record.projectId : null;
    const contextProj = findProjectFallback(record, projects);
    const proj = directProj || contextProj;

    const candidates: Array<LatLngPoint | null> = [
        fromGeoJsonPair(record.geoPoint?.coordinates),
        fromGeoJsonPair(record.location?.coordinates),
        fromGeoJsonPair(record.locationCoordinates),
        toValidCoordPair(record.latitude ?? record.lat, record.longitude ?? record.lng),
        record.address ? toValidCoordPair(record.address.latitude ?? record.address.lat, record.address.longitude ?? record.address.lng) : null,
        inv ? fromGeoJsonPair(inv.location?.coordinates) : null,
        inv ? toValidCoordPair(inv.latitude ?? inv.lat, inv.longitude ?? inv.lng) : null,
        inv?.address ? toValidCoordPair(inv.address.latitude ?? inv.address.lat, inv.address.longitude ?? inv.address.lng) : null,
        proj ? fromGeoJsonPair(proj.location?.coordinates) : null,
        proj ? toValidCoordPair(proj.latitude ?? proj.lat, proj.longitude ?? proj.lng) : null,
        contextProj ? fromGeoJsonPair(contextProj.location?.coordinates) : null,
        contextProj ? toValidCoordPair(contextProj.latitude ?? contextProj.lat, contextProj.longitude ?? contextProj.lng) : null,
    ];

    for (const point of candidates) {
        if (point) return point;
    }
    return null;
}

export function parseDealCoordinates(deal: any, projects?: any[]): LatLngPoint | null {
    return parseEntityCoordinates(deal, projects);
}

/**
 * Computes a bounded MapView region around all valid mapped coordinates.
 */
export function getMapRegion(points: LatLngPoint[]): MapRegion {
    if (!Array.isArray(points) || points.length === 0) {
        return DEFAULT_REGION;
    }

    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;

    for (const pt of points) {
        if (!pt || !Number.isFinite(pt.latitude) || !Number.isFinite(pt.longitude)) continue;
        if (pt.latitude < minLat) minLat = pt.latitude;
        if (pt.latitude > maxLat) maxLat = pt.latitude;
        if (pt.longitude < minLng) minLng = pt.longitude;
        if (pt.longitude > maxLng) maxLng = pt.longitude;
    }

    if (!Number.isFinite(minLat) || !Number.isFinite(minLng)) {
        return DEFAULT_REGION;
    }

    const latSpan = Math.max(maxLat - minLat, 0.02);
    const lngSpan = Math.max(maxLng - minLng, 0.02);

    return {
        latitude: (minLat + maxLat) / 2,
        longitude: (minLng + maxLng) / 2,
        latitudeDelta: Math.min(Math.max(latSpan * 1.35, 0.04), 30),
        longitudeDelta: Math.min(Math.max(lngSpan * 1.35, 0.04), 30),
    };
}
