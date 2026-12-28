import { resolveDisplayValue, sanitizeDisplayText, isObjectIdHex } from "../resolveDisplay";

describe("resolveDisplay utilities (Raw ObjectId Elimination)", () => {
    const lookupMap: Record<string, string> = {
        "69a96e243a56674b285e0100": "Ordinary",
        "6995e15f74ec320348f2319c": "Residential",
        "6991ad69e07eb3dd7dd46681": "Site Visit",
    };
    const userMap: Record<string, any> = {
        "69c36289974fbf7946ee99cd": { _id: "69c36289974fbf7946ee99cd", fullName: "Bharat Properties Admin" },
    };
    const teamMap: Record<string, any> = {
        "6994a8e9f7766c82fa54e89c": { _id: "6994a8e9f7766c82fa54e89c", name: "Kurukshetra Sales Team" },
    };

    const opts = {
        getLookupValue: (_t: string, val: any) => lookupMap[String(val)] || "—",
        findUser: (id: string) => userMap[id],
        findTeam: (id: string) => teamMap[id],
    };

    it("detects 24-hex ObjectIds accurately", () => {
        expect(isObjectIdHex("69a96e243a56674b285e0100")).toBe(true);
        expect(isObjectIdHex("Ordinary")).toBe(false);
    });

    it("resolves lookup, user, and team IDs cleanly", () => {
        expect(resolveDisplayValue("69a96e243a56674b285e0100", opts)).toBe("Ordinary");
        expect(resolveDisplayValue("69c36289974fbf7946ee99cd", opts)).toBe("Bharat Properties Admin");
        expect(resolveDisplayValue("6994a8e9f7766c82fa54e89c", opts)).toBe("Kurukshetra Sales Team");
    });

    it("never leaks unresolvable 24-hex ObjectIds to UI", () => {
        expect(resolveDisplayValue("6b2b4f18fbc42f54eaf4ed54", opts)).toBe("—");
        expect(resolveDisplayValue(["6b2b4f18fbc42f54eaf4ed54", "69a96e243a56674b285e0100"], opts)).toBe("Ordinary");
    });

    it("sanitizes inline ObjectIds in activity & audit descriptions", () => {
        const cleaned = sanitizeDisplayText(
            "Deal #6b2b4f18fbc42f54eaf4ed54 verified by 69c36289974fbf7946ee99cd (6995e15f74ec320348f2319c)",
            opts
        );
        expect(cleaned).toBe("Deal Record verified by Bharat Properties Admin (Residential)");
        expect(cleaned).not.toMatch(/[a-f0-9]{24}/i);
    });
});
