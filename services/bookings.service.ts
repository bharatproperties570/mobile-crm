import { Platform } from "react-native";
import api from "./api";

export interface Booking {
    _id: string;
    type?: 'Sale' | 'Rent' | 'Lease';
    applicationNo?: string;
    bookingDate: string;
    status: 'Pending' | 'Booked' | 'Agreement' | 'Registry' | 'Cancelled';
    lead?: string | any;
    seller?: string | any;
    deal?: string | any;
    dealId?: string | any;
    project?: string | any;
    block?: string;
    property?: string | any; // Inventory reference
    unitNumber?: string;
    size?: string;
    sizeLabel?: string;
    teams?: string[];
    department?: string;
    
    // Financials
    totalDealAmount?: number;
    tokenAmount?: number;
    tokenPaymentStatus?: 'Paid' | 'Pending';
    tokenPaymentMode?: string;
    tokenBankName?: string;
    tokenReferenceNo?: string;
    tokenPaidDate?: string;
    initializePaymentSchedule?: boolean;
    agreementAmount?: number;
    agreementDate?: string;
    isPartPaymentEnabled?: boolean;
    partPayments?: Array<{ amount: string | number; date: string }>;
    partPaymentAmount?: number;
    partPaymentDate?: string;
    finalPaymentDate?: string;
    
    // Stakeholders
    salesAgent?: string | any;
    executiveIncentivePercent?: number;
    executiveIncentiveAmount?: number;
    isChannelPartnerEnabled?: boolean;
    channelPartner?: string | any;
    partnerSide?: 'Buyer Side' | 'Seller Side';
    buyerSide?: 'Internal' | 'External';
    channelPartnerBrokeragePercent?: number;
    channelPartnerBrokerageAmount?: number;
    
    // Commissions
    sellerBrokeragePercent?: number;
    sellerBrokerageAmount?: number;
    buyerBrokeragePercent?: number;
    buyerBrokerageAmount?: number;
    totalCommissionAmount?: number;
    
    remarks?: string;
    createdAt?: string;
}

export const getBookings = async (params?: any, options?: { signal?: AbortSignal }) => {
    const res = await api.get("/bookings", { params: { limit: "50", ...params }, signal: options?.signal });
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
    scheduleItemId?: string;
    label?: string;
    dueDate?: string;
    dueAmount?: number;
    paidAmount?: number;
    amount?: number;
    paymentMode: string;
    paymentPurpose?: string;
    referenceNo?: string;
    referenceNumber?: string;
    paidDate?: string;
    remarks?: string;
}) => {
    const cleanPayload: Record<string, any> = {
        ...payload,
        paidAmount: payload.paidAmount ?? payload.amount,
        referenceNo: payload.referenceNo ?? payload.referenceNumber,
    };
    delete cleanPayload.amount;
    delete cleanPayload.referenceNumber;
    const res = await api.post(`/bookings/${encodeURIComponent(id)}/payments`, cleanPayload);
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
    formData.append("entityType", "Booking");
    formData.append("entityName", `Booking_${id}`);
    formData.append("docCategory", "PaymentReceipt");
    if (Platform.OS === "web" && typeof fetch === "function") {
        try {
            const resp = await fetch(fileUri);
            const blob = await resp.blob();
            const fileObj = typeof File !== "undefined" ? new File([blob], fileName, { type: mimeType || blob.type }) : blob;
            formData.append("file", fileObj as any);
        } catch {
            formData.append("file", { uri: fileUri, name: fileName, type: mimeType } as any);
        }
    } else {
        formData.append("file", { uri: fileUri, name: fileName, type: mimeType } as any);
    }

    const upRes = await api.post("/upload", formData, { timeout: 60000 });
    const receiptUrl = upRes.data?.url || upRes.data?.downloadUrl || upRes.data?.data?.url;
    if (!receiptUrl) {
        throw new Error("Receipt file upload did not return a URL.");
    }

    const res = await api.post(
        `/bookings/${encodeURIComponent(id)}/payments/${encodeURIComponent(paymentId)}/receipt`,
        { receiptUrl },
        { timeout: 30000 }
    );
    return res.data;
};
