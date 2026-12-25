import api from "./api";
import { extractList } from "./api.helpers";

export interface Contact {
    _id: string;
    name?: string;       // first name in backend
    surname?: string;    // last name
    fullName?: string;   // virtual from backend
    phones?: Array<{ number: string; type?: string }>;
    emails?: Array<{ address: string; type?: string }>;
    company?: string;
    professionCategory?: { _id: string; lookup_value: string } | string;
    professionSubCategory?: { _id: string; lookup_value: string } | string;
    designation?: { _id: string; lookup_value: string } | string;
    source?: { _id: string; lookup_value: string } | string;
    subSource?: { _id: string; lookup_value: string } | string;
    campaign?: { _id: string; lookup_value: string } | string;
    owner?: string | { _id: string; fullName?: string; name?: string; email?: string };
    team?: string | { _id: string; name: string };
    teams?: Array<string | { _id: string; name: string }>;
    tags?: string[];
    description?: string;
    stage?: string;
    status?: string | { _id: string; lookup_value: string };
    personalAddress?: any;
    createdAt?: string;
}

export function contactFullName(c: Contact): string {
    return [c.name, c.surname].filter(Boolean).join(" ") || "Unknown";
}

export function contactPhone(c: Contact): string {
    return c.phones?.[0]?.number ?? "";
}

export function contactEmail(c: Contact): string {
    return c.emails?.[0]?.address ?? "";
}

export function lookupVal(field: unknown): string {
    if (!field) return "—";
    if (typeof field === "object" && field !== null) {
        if ("lookup_value" in field) return (field as any).lookup_value ?? "—";
        if ("name" in field) return (field as any).name ?? "—";
    }
    return String(field);
}

export const getContacts = async (params?: Record<string, any>, options?: { signal?: AbortSignal }) => {
    const res = await api.get("/contacts", { params: { ...params }, signal: options?.signal });
    return res.data;
};

export const getLeads = async (params?: Record<string, string>) => {
    const res = await api.get("/leads", { params: { ...params } });
    return res.data;
};

export const getContactById = async (id: string) => {
    const res = await api.get(`/contacts/${id}`);
    return res.data;
};

export const createContact = async (data: any) => {
    const res = await api.post("/contacts", data);
    return res.data;
};

export const updateContact = async (id: string, data: any) => {
    const res = await api.put(`/contacts/${id}`, data);
    return res.data;
};

export const deleteContact = async (id: string) => {
    const res = await api.delete(`/contacts/${id}`);
    return res.data;
};

export const getContactGroups = async () => {
    const res = await api.get("/contact-groups");
    return res.data;
};

export const assignContactGroups = async (contactIds: string[], groupIds: string[], action: "add" | "remove" = "add") => {
    const res = await api.post("/contact-groups/bulk-assign", { contactIds, groupIds, action });
    return res.data;
};

export const searchDuplicateContacts = async (query: string) => {
    const res = await api.get("/contacts/search/duplicates", { params: { q: query } });
    return res.data;
};

export const getContactRentalSummary = async (contactId: string) => {
    const res = await api.get(`/rental/contacts/${encodeURIComponent(contactId)}/summary`);
    return res.data;
};

export interface CallerInfo {
    name: string;
    mobile: string;
    type: 'Lead' | 'Deal' | 'Inventory' | 'Contact' | 'Anonymous';
    entityId: string;
    intent?: string;
    subCategory?: string;
    projectName?: string;
    unitNumber?: string;
    budget?: string;
    status?: string;
    contexts: {
        Lead?: any;
        Deal?: any;
        Inventory?: any;
        Contact?: any;
        Activity?: any;
    };
}

export const lookupCallerInfo = async (phoneNumber: string): Promise<CallerInfo | null> => {
    try {
        const clean = (num: string) => (num || "").replace(/[^0-9]/g, "").slice(-10);
        const cleanedPhone = clean(phoneNumber);
        if (!cleanedPhone) return null;

        const getVal = (field: any) => {
            if (!field) return undefined;
            if (typeof field === 'object') return field.lookup_value || field.name || field.fullName || field.label;
            return field;
        };

        // Performance: Concurrent parallel lookups for zero-latency identification
        const [leadsRes, dealsRes, invRes, contactsRes, actsRes] = await Promise.allSettled([
            api.get("/leads", { params: { mobile: cleanedPhone } }),
            api.get("/deals", { params: { contactPhone: cleanedPhone } }),
            api.get("/inventory", { params: { ownerPhone: cleanedPhone } }),
            getContacts({ phone: cleanedPhone }),
            api.get("/activities", { params: { contactPhone: cleanedPhone, limit: "1" } })
        ]);

        const contexts: any = {};
        let primaryInfo: any = null;

        // 1. Leads
        if (leadsRes.status === 'fulfilled') {
            const leads = extractList(leadsRes.value.data);
            if (leads.length > 0) {
                const lead = leads[0];
                contexts.Lead = {
                    name: [lead.firstName, lead.lastName].filter(Boolean).join(" ") || "Lead",
                    projectName: lead.projectName?.[0] || lead.project?.name,
                    entityId: lead._id,
                    intent: getVal(lead.requirement),
                    subCategory: getVal(lead.subType?.[0]) || getVal(lead.subRequirement),
                    budget: lead.budgetMax ? `₹${(lead.budgetMax / 10000000).toFixed(2)}Cr` : getVal(lead.budget),
                    status: getVal(lead.stage)
                };
                if (!primaryInfo) primaryInfo = { ...contexts.Lead, type: 'Lead' };
            }
        }

        // 2. Deals
        if (dealsRes.status === 'fulfilled') {
            const deals = extractList(dealsRes.value.data);
            if (deals.length > 0) {
                const deal = deals[0];
                contexts.Deal = {
                    name: deal.partyStructure?.buyer?.name || deal.projectName || "Deal",
                    projectName: deal.projectName,
                    unitNumber: deal.unitNumber || deal.unitNo || deal.dealId,
                    entityId: deal._id,
                    intent: deal.intent || deal.dealType,
                    subCategory: getVal(deal.subCategory) || deal.unitType,
                    budget: deal.price ? `₹${(deal.price / 10000000).toFixed(2)}Cr` : undefined,
                    status: deal.stage
                };
                if (!primaryInfo || primaryInfo.type === 'Lead') primaryInfo = { ...contexts.Deal, type: 'Deal' };
            }
        }

        // 3. Inventory
        if (invRes.status === 'fulfilled') {
            const inventories = extractList(invRes.value.data);
            if (inventories.length > 0) {
                const inv = inventories[0];
                contexts.Inventory = {
                    name: inv.ownerName || inv.projectName || "Inventory",
                    projectName: inv.projectName,
                    unitNumber: inv.unitNumber || inv.unitNo,
                    entityId: inv._id,
                    intent: inv.intent || 'Sell',
                    subCategory: inv.subCategory || inv.unitType,
                    budget: inv.price ? `₹${(inv.price / 10000000).toFixed(2)}Cr` : undefined,
                    status: inv.status
                };
                if (!primaryInfo) primaryInfo = { ...contexts.Inventory, type: 'Inventory' };
            }
        }

        // 4. Activity (Most Recent)
        if (actsRes.status === 'fulfilled') {
            const activities = extractList(actsRes.value.data);
            if (activities.length > 0) {
                const act = activities[0];
                contexts.Activity = {
                    name: act.subject || "Recent Activity",
                    entityId: act._id,
                    intent: act.type,
                    status: act.status,
                    subCategory: act.dueDate ? new Date(act.dueDate).toLocaleDateString() : undefined,
                    projectName: act.description
                };
            }
        }

        // 5. Contacts
        if (contactsRes.status === 'fulfilled') {
            const contacts = extractList(contactsRes.value.data);
            if (contacts.length > 0) {
                const contact = contacts[0];
                contexts.Contact = {
                    name: [contact.name, contact.surname].filter(Boolean).join(" ") || "Contact",
                    entityId: contact._id,
                    intent: getVal(contact.professionCategory),
                    status: getVal(contact.stage)
                };
                if (!primaryInfo) primaryInfo = { ...contexts.Contact, type: 'Contact' };
            }
        }

        if (primaryInfo) {
            return {
                ...primaryInfo,
                mobile: phoneNumber,
                contexts
            };
        }

        return null;
    } catch (e) {
        console.error("lookupCallerInfo Error:", e);
        return null;
    }
};

