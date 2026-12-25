export const OBJECT_ID_HEX_RE = /^[a-f0-9]{24}$/i;
const INLINE_HEX_ID_RE = /#?([a-f0-9]{24})\b/gi;

export function isObjectIdHex(value: unknown): boolean {
    if (typeof value !== "string") return false;
    return OBJECT_ID_HEX_RE.test(value.trim());
}

export interface ResolveDisplayOptions {
    typeHint?: string;
    getLookupValue?: (type: string, val: any) => string;
    findUser?: (id: string) => any;
    findTeam?: (id: string) => any;
    fallback?: string;
}

/**
 * Resolves a lookup/user/team/entity field into a clean human-readable string.
 * Never returns raw 24-hex MongoDB ObjectIds to the UI.
 */
export function resolveDisplayValue(
    field: unknown,
    options: ResolveDisplayOptions = {}
): string {
    const {
        typeHint = "Any",
        getLookupValue,
        findUser,
        findTeam,
        fallback = "—",
    } = options;

    if (
        field === null ||
        field === undefined ||
        field === "" ||
        field === "null" ||
        field === "undefined"
    ) {
        return fallback;
    }

    if (Array.isArray(field)) {
        if (field.length === 0) return fallback;
        const resolved = field
            .map((item) => resolveDisplayValue(item, { ...options, fallback: "" }))
            .filter((v) => Boolean(v) && v !== "—" && !isObjectIdHex(v));
        return resolved.length > 0 ? resolved.join(", ") : fallback;
    }

    if (typeof field === "object" && field !== null) {
        const obj = field as Record<string, any>;
        const direct =
            obj.lookup_value ||
            obj.fullName ||
            (obj.firstName || obj.lastName
                ? [obj.firstName, obj.lastName].filter(Boolean).join(" ").trim()
                : "") ||
            (obj.name || obj.surname
                ? [obj.name, obj.surname].filter(Boolean).join(" ").trim()
                : "") ||
            obj.title ||
            obj.label ||
            obj.value ||
            obj.dealId;
        if (direct && typeof direct !== "object") {
            const s = String(direct).trim();
            if (s && !isObjectIdHex(s)) return s;
        }
        const nestedId = obj._id || obj.id;
        if (nestedId) {
            return resolveDisplayValue(nestedId, options);
        }
        return fallback;
    }

    const str = String(field).trim();
    if (!str || str === "[object Object]" || str === "—") return fallback;

    if (isObjectIdHex(str)) {
        if (typeof getLookupValue === "function") {
            const looked = getLookupValue(typeHint, str);
            if (looked && looked !== "—" && !isObjectIdHex(looked)) return looked;
        }
        if (typeof findUser === "function") {
            const user = findUser(str);
            if (user) {
                const name = user.fullName || user.name || user.email;
                if (name && !isObjectIdHex(String(name))) return String(name).trim();
            }
        }
        if (typeof findTeam === "function") {
            const team = findTeam(str);
            if (team) {
                const name = team.name || team.fullName || team.lookup_value;
                if (name && !isObjectIdHex(String(name))) return String(name).trim();
            }
        }
        return fallback;
    }

    return str;
}

/**
 * Replaces embedded 24-hex ObjectIds inside free-form activity/audit descriptions
 * using Lookup/User/Team contexts, stripping unresolved raw database IDs cleanly.
 */
export function sanitizeDisplayText(
    rawText: unknown,
    options: Omit<ResolveDisplayOptions, "fallback"> = {}
): string {
    if (rawText === null || rawText === undefined) return "";
    const text = String(rawText);
    if (!text.trim()) return "";

    if (isObjectIdHex(text)) {
        const resolved = resolveDisplayValue(text, { ...options, fallback: "" });
        return resolved;
    }

    return text
        .replace(INLINE_HEX_ID_RE, (full, hex: string) => {
            const resolved = resolveDisplayValue(hex, { ...options, fallback: "" });
            if (resolved) return resolved;
            return full.startsWith("#") ? "Record" : "";
        })
        .replace(/\s{2,}/g, " ")
        .replace(/\s+([,.;!?])/g, "$1")
        .trim();
}
