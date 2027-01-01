import * as FileSystem from 'expo-file-system/legacy';
const { StorageAccessFramework } = FileSystem as any;
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import api from './api';
import { inferAudioUploadMeta } from '../utils/callAudio';

const STORAGE_KEY = '@samsung_recording_folder_uri';
const UPLOADED_RECORDING_REGISTRY_KEY = '@call_recording_uploaded_registry_v1';
const MAX_UPLOADED_REGISTRY_ENTRIES = 250;

export const SUPPORTED_AUDIO_EXTENSIONS = [
    '.m4a',
    '.mp3',
    '.amr',
    '.awb',
    '.aac',
    '.3gp',
    '.3gpp',
    '.3g2',
    '.3ga',
    '.ogg',
    '.opus',
    '.wav',
    '.flac',
];

export interface RecordingFolderInspection {
    totalAudioCount: number;
    recent24hCount: number;
    recent3hCount: number;
    sampleFileNames: string[];
    safReadable: boolean;
    error?: string;
}

export interface ScannedRecordingFile {
    uri: string;
    name: string;
    mTime: number;
    age: number;
}

export interface CallRecordingMatch {
    uri: string;
    name: string;
    mTime: number;
    age: number;
    exact: boolean;
    matchStrategy: 'phone' | 'contact_name' | 'time_window';
}

export const isSupportedAudioFile = (fileUriOrName: string): boolean => {
    const lower = String(fileUriOrName || '').toLowerCase();
    return SUPPORTED_AUDIO_EXTENSIONS.some((ext) => lower.endsWith(ext));
};

/**
 * Fallback parser when Android SAF content:// URI lacks reliable modificationTime.
 * Parses patterns like `_261230_142210` (YYMMDD_HHMMSS), `20261230-142210` (YYYYMMDD-HHMMSS),
 * or continuous MIUI/Oppo `20261230142210`, using strict calendar bounds so 10-digit phone numbers
 * never false-match as years.
 */
export function parseTimestampFromRecordingName(fileName: string): number {
    const clean = String(fileName || '');
    // Pattern 1: YYYYMMDD[_-]?HHMMSS (year 2000-2099, valid month/day/time, bounded by non-digits)
    const m4 = /(?:^|[^\d])(20\d{2})[-_]?(0[1-9]|1[0-2])[-_]?(0[1-9]|[12]\d|3[01])[-_]?([01]\d|2[0-3])[:_-]?([0-5]\d)[:_-]?([0-5]\d)(?:[^\d]|$)/.exec(clean);
    if (m4) {
        const dt = new Date(
            Number(m4[1]),
            Number(m4[2]) - 1,
            Number(m4[3]),
            Number(m4[4]),
            Number(m4[5]),
            Number(m4[6])
        );
        if (!Number.isNaN(dt.getTime())) return dt.getTime();
    }

    // Pattern 2: YYMMDD[_-]HHMMSS (Samsung / MIUI default, e.g. _261231_191110)
    const m2 = /(?:^|[^\d])(\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[_-]([01]\d|2[0-3])[:_-]?([0-5]\d)[:_-]?([0-5]\d)(?:[^\d]|$)/.exec(clean);
    if (m2) {
        const dt = new Date(
            2000 + Number(m2[1]),
            Number(m2[2]) - 1,
            Number(m2[3]),
            Number(m2[4]),
            Number(m2[5]),
            Number(m2[6])
        );
        if (!Number.isNaN(dt.getTime())) return dt.getTime();
    }

    // Pattern 3: Epoch milliseconds / seconds embedded in filename (e.g. call_1798612217355.m4a)
    const mEpochMs = /(?:^|[^\d])(1[6-9]\d{11})(?:[^\d]|$)/.exec(clean);
    if (mEpochMs) {
        const ms = Number(mEpochMs[1]);
        if (Number.isFinite(ms) && ms > 1e12) return ms;
    }
    const mEpochSec = /(?:^|[^\d])(1[6-9]\d{8})(?:[^\d]|$)/.exec(clean);
    if (mEpochSec) {
        const ms = Number(mEpochSec[1]) * 1000;
        if (Number.isFinite(ms) && ms > 1e12) return ms;
    }

    return 0;
}

export const requestFolderPermission = async () => {
    if (Platform.OS !== 'android') return null;

    try {
        const permissions = await (StorageAccessFramework as any).requestDirectoryPermissionsAsync();
        if (permissions.granted) {
            await AsyncStorage.setItem(STORAGE_KEY, permissions.directoryUri);
            return permissions.directoryUri;
        }
    } catch (e) {
        console.error('[StorageService] Permission error:', e);
    }
    return null;
};

export const getAuthorizedFolder = async () => {
    return await AsyncStorage.getItem(STORAGE_KEY);
};

export const disconnectFolder = async () => {
    await AsyncStorage.removeItem(STORAGE_KEY);
};

async function collectSafAudioFiles(dirUri: string, depth = 0): Promise<string[]> {
    if (!StorageAccessFramework?.readDirectoryAsync) return [];
    const entries = await StorageAccessFramework.readDirectoryAsync(dirUri);
    if (!Array.isArray(entries) || entries.length === 0) return [];

    const collected: string[] = [];
    const childDirs: string[] = [];

    for (const entry of entries) {
        const str = String(entry || '');
        if (!str) continue;
        if (isSupportedAudioFile(str)) {
            collected.push(str);
        } else if (depth < 1) {
            const tail = decodeURIComponent(str.split('%2F').pop() || str.split('/').pop() || '');
            // Likely a subfolder (no extension and not a hidden dot folder)
            if (tail && !tail.startsWith('.') && !/\.[a-z0-9]{2,5}$/i.test(tail)) {
                childDirs.push(str);
            }
        }
    }

    for (const subUri of childDirs) {
        const subFiles = await collectSafAudioFiles(subUri, depth + 1).catch(() => []);
        collected.push(...subFiles);
    }
    return collected;
}

/**
 * Inspects the authorized recording folder without age truncation so Diagnostics can display
 * total audio file count, 24h/3h recent counts, SAF readability status, and latest sample filenames.
 */
export const inspectRecordingFolder = async (): Promise<RecordingFolderInspection> => {
    if (Platform.OS !== 'android') {
        return { totalAudioCount: 0, recent24hCount: 0, recent3hCount: 0, sampleFileNames: [], safReadable: true };
    }

    try {
        const folderUri = await getAuthorizedFolder();
        if (!folderUri) {
            return { totalAudioCount: 0, recent24hCount: 0, recent3hCount: 0, sampleFileNames: [], safReadable: false };
        }
        // Probe root SAF readability first so stale/revoked permissions across APK reinstalls are surfaced
        await StorageAccessFramework.readDirectoryAsync(folderUri);
        const all = await scanRecordingFolder(365 * 24 * 60);
        const now = Date.now();
        const ms3h = 3 * 60 * 60 * 1000;
        const ms24h = 24 * 60 * 60 * 1000;
        return {
            totalAudioCount: all.length,
            recent24hCount: all.filter((f) => f.mTime === 0 || now - f.mTime <= ms24h).length,
            recent3hCount: all.filter((f) => f.mTime === 0 || now - f.mTime <= ms3h).length,
            sampleFileNames: all.slice(0, 3).map((f) => f.name),
            safReadable: true,
        };
    } catch (err: any) {
        return {
            totalAudioCount: 0,
            recent24hCount: 0,
            recent3hCount: 0,
            sampleFileNames: [],
            safReadable: false,
            error: err?.message || 'Folder read permission expired',
        };
    }
};

/**
 * Scans the authorized OEM call recording SAF folder (plus 1 subfolder level) and returns normalized audio entries.
 */
export const scanRecordingFolder = async (windowMinutes = 180): Promise<ScannedRecordingFile[]> => {
    if (Platform.OS !== 'android') return [];

    try {
        const folderUri = await getAuthorizedFolder();
        if (!folderUri) return [];

        const audioFiles = await collectSafAudioFiles(folderUri, 0);
        if (audioFiles.length === 0) return [];

        const now = Date.now();
        const threshold = windowMinutes * 60 * 1000;
        const results: ScannedRecordingFile[] = [];

        for (const fileUri of audioFiles) {
            const rawTail = String(fileUri).split('%2F').pop() || String(fileUri).split('/').pop() || '';
            let fileName = rawTail;
            try {
                fileName = decodeURIComponent(rawTail);
            } catch {
                // Keep rawTail
            }

            let mTime = 0;
            try {
                const info = await FileSystem.getInfoAsync(fileUri);
                if (info.exists && !info.isDirectory && info.modificationTime) {
                    mTime = info.modificationTime > 1e12 ? info.modificationTime : info.modificationTime * 1000;
                }
            } catch {
                // Some OEMs throw on SAF content:// stat; fall back to filename clock
            }

            if (!mTime) {
                mTime = parseTimestampFromRecordingName(fileName);
            }

            const age = mTime > 0 ? Math.max(0, now - mTime) : 0;
            // Include timed files within window OR untimed files (mTime === 0) so Tier 1/2 phone/name match still works
            if (mTime === 0 || age <= threshold) {
                results.push({
                    uri: fileUri,
                    name: fileName,
                    mTime,
                    age,
                });
            }
        }

        results.sort((a, b) => b.mTime - a.mTime);
        return results;
    } catch (e) {
        console.error('[StorageService] Scan error:', e);
        return [];
    }
};

/**
 * Deterministic 3-tier matcher pairing a phone call record to an OEM dialer recording file.
 */
export function matchRecordingForCall(
    call: { number?: string; name?: string | null; timestamp: number; duration?: number },
    scannedFiles: ScannedRecordingFile[]
): CallRecordingMatch | null {
    if (!Array.isArray(scannedFiles) || scannedFiles.length === 0) return null;

    const callStart = Number(call?.timestamp || 0);
    const callDurationMs = Math.max(0, Number(call?.duration || 0)) * 1000;
    const callEnd = callStart + callDurationMs;
    const cleanDigits = String(call?.number || '').replace(/\D/g, '').slice(-10);

    // Tier 1: Exact normalized last-10 phone digits in filename + reasonable +/- 10m window (or untimed SAF entry)
    if (cleanDigits.length >= 10) {
        const phoneMatch = scannedFiles.find((f) => {
            const nameDigits = f.name.replace(/\D/g, '');
            if (!nameDigits.includes(cleanDigits)) return false;
            return callStart <= 0 || f.mTime <= 0 || (f.mTime >= callStart - 10 * 60 * 1000 && f.mTime <= callEnd + 10 * 60 * 1000);
        });
        if (phoneMatch) {
            return { ...phoneMatch, exact: true, matchStrategy: 'phone' };
        }
    }

    // Tier 2: Saved Contact / Caller name token match (e.g. Samsung "Call Deepak Kainwal_261231_191110.m4a")
    const rawName = String(call?.name || '').trim().toLowerCase();
    const tokens = rawName
        .split(/\s+/)
        .filter((t) => t.length >= 3 && !['unknown', 'client', 'incoming', 'outgoing', 'missed', 'call'].includes(t));

    if (tokens.length > 0 && callStart > 0) {
        const nameMatch = scannedFiles.find((f) => {
            const lowerName = f.name.toLowerCase();
            const hasToken = tokens.some((tok) => lowerName.includes(tok));
            if (!hasToken) return false;
            return f.mTime <= 0 || (f.mTime >= callStart - 2 * 60 * 1000 && f.mTime <= callEnd + 5 * 60 * 1000);
        });
        if (nameMatch) {
            return { ...nameMatch, exact: true, matchStrategy: 'contact_name' };
        }
    }

    // Tier 3: Tight time-window proximity for connected calls >= 5s (avoids false cross-client matches)
    if (callStart > 0 && callDurationMs >= 5000) {
        const tightCandidates = scannedFiles.filter(
            (f) => f.mTime >= callStart - 30 * 1000 && f.mTime <= callEnd + 2 * 60 * 1000
        );
        if (tightCandidates.length > 0) {
            tightCandidates.sort((a, b) => Math.abs(a.mTime - callEnd) - Math.abs(b.mTime - callEnd));
            return { ...tightCandidates[0], exact: false, matchStrategy: 'time_window' };
        }
    }

    return null;
}

/**
 * Backward-compatible scan helper used by outcome.tsx.
 * Preserves the exact signature while using expanded OEM audio types and smart matching.
 */
export const findLatestRecording = async (windowMinutes = 15, searchString?: string) => {
    if (Platform.OS !== 'android') return null;

    const scanned = await scanRecordingFolder(windowMinutes);
    if (scanned.length === 0) return null;

    if (searchString) {
        const matched = matchRecordingForCall(
            {
                number: searchString,
                name: searchString,
                timestamp: Date.now() - Math.min(windowMinutes, 5) * 60 * 1000,
                duration: 15,
            },
            scanned
        );
        if (matched) return matched;

        const cleanSearch = searchString.replace(/\D/g, '').slice(-10);
        if (cleanSearch.length >= 10) {
            const exact = scanned.find((m) => m.name.replace(/\D/g, '').includes(cleanSearch));
            if (exact) return { ...exact, exact: true };
        }
    }

    return { ...scanned[0], exact: false };
};

async function readUploadedRegistry(): Promise<Record<string, string>> {
    try {
        const raw = await AsyncStorage.getItem(UPLOADED_RECORDING_REGISTRY_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

export function buildRecordingDedupeKey(file: { uri: string; mTime?: number }): string {
    return `${String(file.uri || '')}::${Number(file.mTime || 0)}`;
}

export async function getUploadedRecordingUrl(file: { uri: string; mTime?: number }): Promise<string | null> {
    const registry = await readUploadedRegistry();
    return registry[buildRecordingDedupeKey(file)] || null;
}

export async function markRecordingUploaded(file: { uri: string; mTime?: number }, remoteUrl: string): Promise<void> {
    if (!remoteUrl) return;
    try {
        const registry = await readUploadedRegistry();
        const key = buildRecordingDedupeKey(file);
        registry[key] = remoteUrl;
        const keys = Object.keys(registry);
        if (keys.length > MAX_UPLOADED_REGISTRY_ENTRIES) {
            const toDelete = keys.slice(0, keys.length - MAX_UPLOADED_REGISTRY_ENTRIES);
            toDelete.forEach((k) => delete registry[k]);
        }
        await AsyncStorage.setItem(UPLOADED_RECORDING_REGISTRY_KEY, JSON.stringify(registry));
    } catch {
        // Non-fatal
    }
}

/**
 * Uploads an OEM recording once to CRM / Google Drive (`Call Recordings` category) and caches its URL.
 */
export async function uploadMatchedRecording(
    file: { uri: string; name?: string; mTime?: number },
    meta?: { entityType?: string; entityName?: string; signal?: AbortSignal }
): Promise<string | null> {
    if (!file?.uri) return null;

    const existingUrl = await getUploadedRecordingUrl(file);
    if (existingUrl) return existingUrl;

    const { filename, mimeType } = inferAudioUploadMeta(file.name || file.uri);
    let uploadUri = Platform.OS === 'ios' ? file.uri.replace('file://', '') : file.uri;
    let tempCacheUri: string | null = null;

    // Android SAF content:// URIs often fail inside FormData streams; stage into cacheDirectory first
    if (Platform.OS === 'android' && String(file.uri).startsWith('content://') && FileSystem.cacheDirectory && FileSystem.copyAsync) {
        try {
            const safeTempName = `rec_${Date.now()}_${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
            const candidateUri = `${FileSystem.cacheDirectory}${safeTempName}`;
            await FileSystem.copyAsync({ from: file.uri, to: candidateUri });
            tempCacheUri = candidateUri;
            uploadUri = candidateUri;
        } catch {
            // Fall back cleanly to original content:// URI if copyAsync is unsupported on ROM
        }
    }

    const formData = new FormData() as any;
    formData.append('entityType', meta?.entityType || 'Lead');
    formData.append('entityName', meta?.entityName || 'Mobile Call Logs');
    formData.append('docCategory', 'Call Recordings');
    formData.append('docType', 'Call Recording');
    formData.append('file', {
        uri: uploadUri,
        name: filename,
        type: mimeType,
    });

    try {
        const response = await api.post('/upload', formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
            timeout: 60000,
            ...(meta?.signal ? { signal: meta.signal } : {}),
        });

        const url = response?.data?.url || response?.data?.downloadUrl || null;
        if (url) {
            await markRecordingUploaded(file, url);
        }
        return url;
    } finally {
        if (tempCacheUri && FileSystem.deleteAsync) {
            FileSystem.deleteAsync(tempCacheUri, { idempotent: true }).catch(() => {});
        }
    }
}
