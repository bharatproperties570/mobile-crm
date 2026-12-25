import { Platform } from "react-native";
import api from "./api";

export interface Booking {
    _id: string;
    type?: 'Sale' | 'Rent' | 'Lease';
    applicationNo?: string;
    bookingDate: string;
    status: 'Pending' | 'Booked' | 'Agreement' | 'Registry' | 'Cancelled';
    lead?: string | any;
    deal?: string | any;
    project?: string | any;
    property?: string | any; // Inventory reference
    unitNumber?: string;
    
    // Financials
    totalDealAmount?: number;
    tokenAmount?: number;
    agreementAmount?: number;
    agreementDate?: string;
    isPartPaymentEnabled?: boolean;
    partPayments?: Array<{ amount: string; date: string }>;
    finalPaymentDate?: string;
    
    // Stakeholders
    salesAgent?: string | any;
    executiveIncentivePercent?: number;
    executiveIncentiveAmount?: number;
    isChannelPartnerEnabled?: boolean;
    channelPartner?: string | any;
    partnerSide?: 'Buyer Side' | 'Seller Side';
    
    // Commissions
    sellerBrokeragePercent?: number;
    sellerBrokerageAmount?: number;
    buyerBrokeragePercent?: number;
    buyerBrokerageAmount?: number;
    
    remarks?: string;
    createdAt?: string;
}

export const getBookings = async (params?: any, options?: { signal?: AbortSignal }) => {
    const res = await api.get("/bookings", { params: { limit: "200", ...params }, signal: options?.signal });
    return res.data;
};

export const getBookingById = async (id: string) => {
    const res = await api.get(`/bookings/${id}`);
    return res.data;
};

export const addBooking = async (data: Partial<Booking>) => {
    const res = await api.post("/bookings", data);
    return res.data;
};

export const updateBooking = async (id: string, data: Partial<Booking>) => {
    const res = await api.put(`/bookings/${id}`, data);
    return res.data;
};

export const deleteBooking = async (id: string) => {
    const res = await api.delete(`/bookings/${id}`);
    return res.data;
};

export const closeBooking = async (id: string, payload: Record<string, any> = {}) => {
    const res = await api.post(`/bookings/${encodeURIComponent(id)}/close`, payload);
    return res.data;
};

export const recordBookingPayment = async (id: string, payload: {
    amount: number;
    paymentMode: string;
    paymentPurpose?: string;
    referenceNumber?: string;
    paidDate?: string;
}) => {
    const res = await api.post(`/bookings/${encodeURIComponent(id)}/payments`, payload);
    return res.data;
};

export const editBookingPayment = async (id: string, paymentId: string, payload: Record<string, any>) => {
    const res = await api.put(`/bookings/${encodeURIComponent(id)}/payments/${encodeURIComponent(paymentId)}`, payload);
    return res.data;
};

export const uploadPaymentReceipt = async (
    id: string,
    paymentId: string,
    fileUri: string,
    fileName: string,
    mimeType: string = "image/jpeg"
) => {
    const formData = new FormData();
    if (Platform.OS === "web" && typeof fetch === "function") {
        try {
            const resp = await fetch(fileUri);
            const blob = await resp.blob();
            const fileObj = typeof File !== "undefined" ? new File([blob], fileName, { type: mimeType || blob.type }) : blob;
            formData.append("receipt", fileObj as any);
        } catch {
            formData.append("receipt", { uri: fileUri, name: fileName, type: mimeType } as any);
        }
    } else {
        formData.append("receipt", { uri: fileUri, name: fileName, type: mimeType } as any);
    }
    const res = await api.post(
        `/bookings/${encodeURIComponent(id)}/payments/${encodeURIComponent(paymentId)}/receipt`,
        formData,
        { timeout: 60000 }
    );
    return res.data;
};
