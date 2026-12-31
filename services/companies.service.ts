import { Platform } from "react-native";
import api from "./api";
import { validateUploadAsset, UploadAssetCandidate } from "@/utils/uploadPolicy";

export interface CompanyOfficeAddress {
    hNo?: string;
    street?: string;
    area?: string;
    landmark?: string;
    city?: any;
    state?: any;
    country?: any;
    pinCode?: string;
    pincode?: string;
    branchName?: string;
    siteName?: string;
}

export interface CompanyDocument {
    _id?: string;
    id?: string;
    name: string;
    type?: string;
    documentNumber?: string;
    url: string;
    expiryDate?: string;
    notes?: string;
    uploadedAt?: string;
    uploadedBy?: any;
}

export interface Company {
    _id: string;
    name: string;
    website?: string;
    websiteUrl?: string;
    phones: { phoneCode?: string; phoneNumber: string; type?: string }[];
    emails: { address: string; type?: string }[];
    companyType?: any;
    companySubCategory?: any;
    industry?: any;
    description?: string;
    gstNumber?: string;
    panNumber?: string;
    cinNumber?: string;
    reraNumber?: string;
    registrationNo?: string;
    companySize?: string;
    annualTurnover?: string;
    campaign?: string;
    source?: any;
    subSource?: any;
    relationshipType?: "Developer" | "Land Owner" | "Channel Partner" | "Vendor" | "Institutional Owner" | "Other" | string;
    category?: any;
    isPreferredPartner?: boolean;
    isVerifiedBroker?: boolean;
    partnerScore?: number;
    commissionAgreementStatus?: "Active" | "Pending" | "Expired" | "Not Signed" | string;
    creditLimit?: number;
    outstandingAmount?: number;
    authorizedSignatory?: {
        name?: string;
        designation?: any;
        mobile?: string;
        email?: string;
    };
    agreementDetails?: {
        agreementNumber?: string;
        startDate?: string;
        endDate?: string;
        renewalDate?: string;
        paymentTerms?: string;
        commissionSlabs?: any[];
    };
    addresses?: {
        registeredOffice?: CompanyOfficeAddress;
        corporateOffice?: CompanyOfficeAddress;
        headOffice?: CompanyOfficeAddress;
        branchOffice?: CompanyOfficeAddress[] | CompanyOfficeAddress;
        siteOffice?: CompanyOfficeAddress[] | CompanyOfficeAddress;
    };
    documents?: CompanyDocument[];
    employees?: any[];
    groups?: any[];
    owner?: any;
    team?: any;
    teams?: any[];
    visibleTo?: string;
    createdAt?: string;
    updatedAt?: string;
}

export interface CompanyWorkspacePayload {
    company: Company;
    stats: {
        projects: number;
        inventory: number;
        ownedInventory?: number;
        associatedInventory?: number;
        deals: number;
        openDeals?: number;
        closedDeals?: number;
        revenue: number;
        pipelineValue?: number;
        leads: number;
        bookings: number;
        employees: number;
        activities: number;
        documents?: number;
    };
    commercial?: {
        partnerScore?: number;
        commissionAgreementStatus?: string;
        agreementAlert?: {
            status: "none" | "active" | "expiringSoon" | "expired";
            daysRemaining: number | null;
            endDate: string | null;
        };
        creditLimit?: number;
        outstandingAmount?: number;
        creditUtilizationPct?: number;
        agreementDetails?: Company["agreementDetails"];
    };
    projects?: any[];
    inventory?: {
        owned: any[];
        associated: any[];
    };
    deals?: any[];
    leads?: any[];
    bookings?: any[];
    activities?: any[];
    documents?: CompanyDocument[];
    rentalSummary?: {
        contactCount: number;
        mandates: any[];
        tenancies: any[];
        statements: any[];
    } | null;
    meta?: {
        hydratedAt?: string;
        permissions?: Record<string, boolean>;
    };
}

export const getCompanies = async (params?: Record<string, any>, options?: { signal?: AbortSignal }) => {
    const res = await api.get("/companies", { params: { limit: "50", ...params }, signal: options?.signal });
    return res.data;
};

export const getCompanyById = async (id: string) => {
    const res = await api.get(`/companies/${id}`);
    return res.data;
};

export const getCompanyWorkspace = async (id: string) => {
    const res = await api.get(`/companies/${id}/workspace`);
    return res.data as { success?: boolean; data?: CompanyWorkspacePayload; error?: string };
};

export const updateCompany = async (id: string, data: any) => {
    const res = await api.put(`/companies/${id}`, data);
    return res.data;
};

export const addCompanyDocument = async (
    id: string,
    payload: {
        name: string;
        type?: string;
        documentNumber?: string;
        url: string;
        expiryDate?: string;
        notes?: string;
    }
) => {
    const res = await api.post(`/companies/${id}/documents`, payload);
    return res.data;
};

export const removeCompanyDocument = async (id: string, docId: string) => {
    const res = await api.delete(`/companies/${id}/documents/${docId}`);
    return res.data;
};

/**
 * Validate and upload a Company KYC/agreement file via shared /upload storage endpoint.
 * Enforces mobile uploadPolicy checks before issuing any network request.
 */
export const uploadCompanyDocumentFile = async (asset: UploadAssetCandidate): Promise<string> => {
    const check = validateUploadAsset(asset);
    if (!check.valid) {
        throw new Error(check.message || "Selected file does not meet security upload policy.");
    }

    const formData = new FormData();
    const filePayload: any = {
        uri: asset.uri,
        name: check.normalizedFileName || asset.name || `company-doc-${Date.now()}`,
        type: check.normalizedMimeType || asset.mimeType || "application/pdf",
    };

    if (Platform.OS === "web" && (asset as any).file) {
        formData.append("file", (asset as any).file);
    } else {
        formData.append("file", filePayload);
    }

    const res = await api.post("/upload", formData, {
        headers: Platform.OS === "web" ? undefined : { "Content-Type": "multipart/form-data" },
        timeout: 60000,
    });

    const url = res?.data?.url || res?.data?.data?.url;
    if (!url) {
        throw new Error(res?.data?.error || "Upload completed without returning a file URL.");
    }
    return String(url);
};
