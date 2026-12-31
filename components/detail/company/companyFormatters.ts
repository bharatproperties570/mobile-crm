import { resolveDisplayValue } from "@/utils/resolveDisplay";
import type { CompanyOfficeAddress } from "@/services/companies.service";

export const formatCurrency = (value?: number | null): string => {
    const num = Number(value) || 0;
    if (!num) return "₹0";
    if (num >= 10000000) return `₹${(num / 10000000).toFixed(2)}Cr`;
    if (num >= 100000) return `₹${(num / 100000).toFixed(2)}L`;
    return `₹${num.toLocaleString("en-IN")}`;
};

export const getInitials = (name?: string): string => {
    const clean = String(name || "").trim();
    if (!clean) return "?";
    return clean
        .split(/\s+/)
        .map((n) => n[0])
        .join("")
        .substring(0, 2)
        .toUpperCase();
};

export function lv(
    field: unknown,
    typeHint = "Any",
    getLookupValue?: (type: string, val: any) => string,
    findUser?: (id: string) => any,
    findTeam?: (id: string) => any
): string {
    return resolveDisplayValue(field, { typeHint, getLookupValue, findUser, findTeam, fallback: "—" });
}

export function formatOfficeAddress(
    office: CompanyOfficeAddress | CompanyOfficeAddress[] | undefined | null,
    getLookupValue?: (type: string, val: any) => string
): string {
    if (!office) return "";
    if (Array.isArray(office)) {
        return office
            .map((entry) => formatOfficeAddress(entry, getLookupValue))
            .filter(Boolean)
            .join("\n\n");
    }
    const streetLine = [office.hNo, office.street, office.area, office.landmark].filter(Boolean).join(", ");
    const cityVal = lv(office.city, "City", getLookupValue);
    const stateVal = lv(office.state, "State", getLookupValue);
    const cityState = [cityVal, stateVal].filter((v) => v && v !== "—").join(", ");
    const pinCodeVal = office.pinCode || office.pincode;
    const pinPart = pinCodeVal ? ` - ${pinCodeVal}` : "";
    const countryVal = lv(office.country, "Country", getLookupValue);
    const countryPart = countryVal !== "—" ? countryVal : "";
    return [streetLine, `${cityState}${pinPart}`.trim(), countryPart].filter(Boolean).join("\n");
}

export interface NormalizedOfficeCard {
    key: string;
    title: string;
    color: string;
    icon: "location-outline" | "business-outline" | "navigate-outline" | "construct-outline";
    formatted: string;
    mapQuery: string;
}

export function extractNormalizedOffices(
    addresses: any,
    getLookupValue?: (type: string, val: any) => string
): NormalizedOfficeCard[] {
    if (!addresses || typeof addresses !== "object") return [];
    const cards: NormalizedOfficeCard[] = [];

    const pushSingle = (
        key: string,
        title: string,
        office: any,
        color: string,
        icon: NormalizedOfficeCard["icon"]
    ) => {
        if (!office || typeof office !== "object") return;
        const formatted = formatOfficeAddress(office, getLookupValue);
        if (!formatted) return;
        cards.push({
            key,
            title,
            color,
            icon,
            formatted,
            mapQuery: formatted.replace(/\n+/g, ", "),
        });
    };

    pushSingle("registered", "Registered Office", addresses.registeredOffice, "#EF4444", "location-outline");
    pushSingle("corporate", "Corporate Office", addresses.corporateOffice, "#0EA5E9", "business-outline");
    pushSingle("head", "Head Office", addresses.headOffice, "#6366F1", "business-outline");

    const branches = Array.isArray(addresses.branchOffice)
        ? addresses.branchOffice
        : addresses.branchOffice
          ? [addresses.branchOffice]
          : [];
    branches.forEach((b: any, idx: number) => {
        const label = b?.branchName ? `Branch · ${b.branchName}` : branches.length > 1 ? `Branch Office #${idx + 1}` : "Branch Office";
        pushSingle(`branch-${idx}`, label, b, "#2563EB", "navigate-outline");
    });

    const sites = Array.isArray(addresses.siteOffice)
        ? addresses.siteOffice
        : addresses.siteOffice
          ? [addresses.siteOffice]
          : [];
    sites.forEach((s: any, idx: number) => {
        const label = s?.siteName ? `Site Office · ${s.siteName}` : sites.length > 1 ? `Site Office #${idx + 1}` : "Site Office";
        pushSingle(`site-${idx}`, label, s, "#10B981", "construct-outline");
    });

    return cards;
}
