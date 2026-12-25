import { Platform } from 'react-native';
import api from './api';

export interface ParsingRule {
    _id: string;
    type: 'CITY' | 'LOCATION' | 'TYPE';
    value: string;
    category?: string;
}

async function appendUploadFile(formData: FormData, field: string, uri: string, name: string, mimeType: string) {
    if (Platform.OS === 'web' && typeof fetch === 'function') {
        try {
            const resp = await fetch(uri);
            const blob = await resp.blob();
            const fileObj = typeof File !== 'undefined' ? new File([blob], name, { type: mimeType || blob.type }) : blob;
            formData.append(field, fileObj as any);
            return;
        } catch {
            // fallback to native descriptor
        }
    }
    formData.append(field, { uri, name, type: mimeType } as any);
}

export const parsingService = {
    getRules: async () => {
        const response = await api.get('/public/parsing-rules');
        return response.data;
    },

    getIntakes: async (limit = 50, params: Record<string, any> = {}, options?: { signal?: AbortSignal }) => {
        const response = await api.get('/intake', { params: { limit, ...params }, signal: options?.signal });
        return response.data;
    },

    getIntakeById: async (id: string) => {
        const response = await api.get(`/intake/${encodeURIComponent(id)}`);
        return response.data;
    },

    updateIntakeStatus: async (id: string, status: string) => {
        const response = await api.patch(`/intake/${encodeURIComponent(id)}`, { status });
        return response.data;
    },

    deleteIntake: async (id: string) => {
        const response = await api.delete(`/intake/${encodeURIComponent(id)}`);
        return response.data;
    },

    claimIntake: async (id: string) => {
        const response = await api.post(`/intake/${encodeURIComponent(id)}/claim`);
        return response.data;
    },

    processURL: async (url: string, source: string = 'Mobile URL') => {
        const response = await api.post('/intake/url', { url, source, source_type: 'public_url' }, { timeout: 60000 });
        return response.data;
    },

    getIntakeGroups: async () => {
        const response = await api.get('/intake/groups');
        return response.data;
    },

    scanGroupsNow: async () => {
        const response = await api.post('/intake/groups/scan-now');
        return response.data;
    },

    previewWAVerification: async (id: string) => {
        const response = await api.post(`/intake/${encodeURIComponent(id)}/wa-verification-preview`);
        return response.data;
    },

    sendWAVerification: async (id: string, payload: {
        targetPhone: string;
        targetType?: string;
        message: string;
        provider?: 'BAILEYS' | 'META';
        integrationId?: string;
    }) => {
        const response = await api.post(`/intake/${encodeURIComponent(id)}/wa-verification-send`, payload);
        return response.data;
    },

    getWAVerificationStatus: async (id: string) => {
        const response = await api.get(`/intake/${encodeURIComponent(id)}/wa-verification-status`);
        return response.data;
    },

    processOCR: async (imageUri: string) => {
        const formData = new FormData();
        const filename = imageUri.split('/').pop() || 'image.jpg';
        const match = /\.(\w+)$/.exec(filename);
        const type = match ? `image/${match[1]}` : `image/jpeg`;

        await appendUploadFile(formData, 'image', imageUri, filename, type);

        const response = await api.post('/intake/ocr', formData, {
            timeout: 120000, // 2 minutes for OCR
        });
        return response.data;
    },

    processZip: async (fileUri: string, fileName: string) => {
        const formData = new FormData();
        await appendUploadFile(formData, 'file', fileUri, fileName, 'application/zip');

        const response = await api.post('/intake/zip', formData, {
            timeout: 120000, 
        });
        return response.data;
    },

    createIntake: async (content: string, source: string = 'Mobile App') => {
        const response = await api.post('/intake', { content, source });
        return response.data;
    },

    processPdf: async (fileUri: string, fileName: string) => {
        const formData = new FormData();
        await appendUploadFile(formData, 'file', fileUri, fileName, 'application/pdf');

        const response = await api.post('/intake/pdf', formData, {
            timeout: 120000,
        });
        return response.data;
    }
};


