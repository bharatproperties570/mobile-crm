import { Alert, Platform } from "react-native";
import * as Print from "expo-print";
import api from "@/services/api";

export type BookingDocumentType =
    | "Short Agreement"
    | "Sale Agreement"
    | "Token Receipt"
    | "Demand Letter"
    | "Brokerage Invoice";

/**
 * Fetches server-rendered legal/receipt HTML for a booking and opens the
 * native print sheet or browser print dialog without duplicating popup logic.
 */
export async function printBookingDocument(bookingId: string, type: BookingDocumentType | string): Promise<boolean> {
    const cleanId = String(bookingId || "").trim();
    if (!cleanId) {
        Alert.alert("Unavailable", "Missing booking identifier for document generation.");
        return false;
    }

    let printWindow: Window | null = null;
    if (Platform.OS === "web" && typeof window !== "undefined") {
        printWindow = window.open("", "_blank", "width=900,height=800");
        if (printWindow) {
            printWindow.document.write(
                `<div style="font-family: sans-serif; padding: 40px; text-align: center;"><h2>Generating ${type}...</h2><p>Fetching official CRM record...</p></div>`
            );
        } else {
            Alert.alert("Popup Blocked", "Please allow popups in your browser to view and print documents.");
            return false;
        }
    }

    try {
        const res = await api.get(`/bookings/${encodeURIComponent(cleanId)}/document?type=${encodeURIComponent(type)}`);
        const htmlStr = res?.data;

        if (!htmlStr || typeof htmlStr !== "string") {
            if (printWindow) printWindow.close();
            Alert.alert("Document Unavailable", "Server returned an unexpected document format.");
            return false;
        }

        if (Platform.OS === "web" && printWindow) {
            printWindow.document.open();
            printWindow.document.write(htmlStr);
            printWindow.document.close();
            setTimeout(() => {
                printWindow?.print();
            }, 400);
            return true;
        }

        await Print.printAsync({ html: htmlStr });
        return true;
    } catch (err: any) {
        if (printWindow) printWindow.close();
        const msg = err?.response?.data?.message || err?.message || "Failed to generate document.";
        Alert.alert("Document Error", msg);
        return false;
    }
}
