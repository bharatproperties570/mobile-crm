import api from './api';

export interface AuthorityLinkPayload {
    inventoryId: string;
    authorityCode: string;
    propertyId?: string;
    sectorNumber?: string;
    phaseCode?: string;
    blockCode?: string;
    fileNumber?: string;
    urbanEstate?: string;
    propertyCategory?: string;
    propertyType?: string;
    targetedPlotId?: string;
}

export const authorityService = {
    getSettings: () => api.get('/authority/settings').then((res) => res.data),
    getSettingByCode: (code: string) =>
        api.get(`/authority/settings/${encodeURIComponent(code)}`).then((res) => res.data),
    getLinks: (inventoryId: string) =>
        api.get(`/authority/links/${encodeURIComponent(inventoryId)}`).then((res) => res.data),
    saveLink: (data: AuthorityLinkPayload) =>
        api.post('/authority/links', data).then((res) => res.data),
    createRun: (data: {
        authorityCode: string;
        runMode?: 'SINGLE' | 'BULK';
        inventoryIds: string[];
        isFixtureMode?: boolean;
    }) => api.post('/authority/runs', data).then((res) => res.data),
    processRun: (runId: string, data: { isFixtureMode?: boolean; batchSize?: number }) =>
        api.post(`/authority/runs/${encodeURIComponent(runId)}/process`, data).then((res) => res.data),
    getRunById: (runId: string) =>
        api.get(`/authority/runs/${encodeURIComponent(runId)}`).then((res) => res.data),
    submitReview: (
        itemId: string,
        data: { decision: 'APPROVED' | 'PARTIAL' | 'REJECTED'; approvedFields: string[]; notes?: string }
    ) => api.post(`/authority/review/${encodeURIComponent(itemId)}`, data).then((res) => res.data),
    applyApprovedChanges: (itemId: string) =>
        api.post(`/authority/apply/${encodeURIComponent(itemId)}`).then((res) => res.data),
    getHistory: (inventoryId: string) =>
        api.get(`/authority/history/${encodeURIComponent(inventoryId)}`).then((res) => res.data),
};

export default authorityService;
