import React from "react";
import { Alert } from "react-native";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import PromoteStudioScreen from "../promote-studio";
import { socialService } from "@/services/social.service";
import { getDealById } from "@/services/deals.service";

jest.mock("expo-router", () => ({
    useLocalSearchParams: () => ({ dealId: "deal-101", type: "Deal" }),
    useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
}));

jest.mock("@expo/vector-icons", () => ({ Ionicons: "Ionicons" }));
jest.mock("expo-haptics", () => ({
    impactAsync: jest.fn(),
    notificationAsync: jest.fn(),
    ImpactFeedbackStyle: { Light: "Light" },
    NotificationFeedbackType: { Success: "Success" },
}));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn() }));
jest.mock("expo-image-picker", () => ({
    requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ status: "granted" })),
    launchImageLibraryAsync: jest.fn(async () => ({ canceled: true })),
}));
jest.mock("react-native-toast-message", () => ({ show: jest.fn() }));
jest.mock("react-native-safe-area-context", () => {
    const { View } = require("react-native");
    return {
        SafeAreaView: ({ children, ...props }: any) => <View {...props}>{children}</View>,
        useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    };
});
jest.mock("@/context/ThemeContext", () => ({
    useTheme: () => ({
        isDarkMode: false,
        theme: {
            background: "#FFFFFF",
            card: "#FFFFFF",
            border: "#E2E8F0",
            text: "#0F172A",
            textSecondary: "#475569",
            textLight: "#64748B",
            primary: "#2563EB",
        },
    }),
}));
jest.mock("@/context/LookupContext", () => ({
    useLookup: () => ({ getLookupValue: (_t: string, v: any) => (v ? String(v) : "—") }),
}));
jest.mock("@/services/deals.service", () => ({ getDealById: jest.fn() }));
jest.mock("@/services/projects.service", () => ({ getProjectById: jest.fn() }));
jest.mock("@/services/marketing.service", () => ({
    marketingService: { generateDesignerMedia: jest.fn() },
}));
jest.mock("@/services/social.service", () => ({
    socialService: {
        getFacebookStatus: jest.fn(),
        getLinkedInStatus: jest.fn(),
        getGoogleStatus: jest.fn(),
        getUnifiedStatus: jest.fn(),
        getPortalStatuses: jest.fn(),
        generateSocialCopy: jest.fn(),
        publishPost: jest.fn(),
        uploadMediaAsset: jest.fn(),
        syndicateToPortals: jest.fn(),
    },
}));

describe("PromoteStudioScreen (6 Social Platforms + 11 Portals + Privacy Guard)", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        (getDealById as jest.Mock).mockResolvedValue({
            data: { _id: "deal-101", unitNo: "849", projectName: "Sector 41 Godrej" },
        });
        (socialService.getFacebookStatus as jest.Mock).mockResolvedValue({
            facebook: { connected: true, pageName: "Bharat Properties" },
            instagram: { connected: true, igUsername: "bharatproperties" },
        });
        (socialService.getLinkedInStatus as jest.Mock).mockResolvedValue({ connected: true });
        (socialService.getGoogleStatus as jest.Mock).mockResolvedValue({ connected: true });
        (socialService.getUnifiedStatus as jest.Mock).mockResolvedValue({ success: true });
        (socialService.getPortalStatuses as jest.Mock).mockResolvedValue({
            statuses: { "99acres": { connected: true }, magicbricks: { connected: true } },
        });
        (socialService.generateSocialCopy as jest.Mock).mockResolvedValue({
            success: true,
            content: "Exclusive Sector 41 listing available now!",
        });
        (socialService.publishPost as jest.Mock).mockResolvedValue({ success: true });
        (socialService.syndicateToPortals as jest.Mock).mockResolvedValue({ success: true, message: "Syndicated" });
        jest.spyOn(Alert, "alert").mockImplementation(() => {});
    });

    it("renders all 6 social channels, generates AI copy, and publishes with privacy guard", async () => {
        const { getByText } = render(<PromoteStudioScreen />);

        await waitFor(() => expect(getByText("Facebook")).toBeTruthy());
        expect(getByText("Instagram")).toBeTruthy();
        expect(getByText("LinkedIn")).toBeTruthy();
        expect(getByText("Google Business")).toBeTruthy();
        expect(getByText("YouTube")).toBeTruthy();
        expect(getByText("Twitter / X")).toBeTruthy();

        fireEvent.press(getByText("LinkedIn"));
        fireEvent.press(getByText("Generate"));

        await waitFor(() => {
            expect(socialService.generateSocialCopy).toHaveBeenCalledWith({
                dealId: "deal-101",
                platform: "linkedin",
                tone: "urgent",
                format: "post",
            });
        });

        fireEvent.press(getByText("Publish to LinkedIn"));
        await waitFor(() => {
            expect(socialService.publishPost).toHaveBeenCalledWith(
                expect.objectContaining({
                    platform: "linkedin",
                    text: "Exclusive Sector 41 listing available now!",
                    entityId: "deal-101",
                    entityType: "Deal",
                    privacy: { hideUnitNo: true, hideLocation: false, priceOnRequest: false },
                })
            );
        });
    });

    it("switches to 11 Portals Syndication and syndicates selected portals", async () => {
        const { getByText } = render(<PromoteStudioScreen />);

        await waitFor(() => expect(getByText("11 Portals Syndication")).toBeTruthy());
        fireEvent.press(getByText("11 Portals Syndication"));

        await waitFor(() => expect(getByText("99acres")).toBeTruthy());
        expect(getByText("Magicbricks")).toBeTruthy();
        expect(getByText("SquareYards")).toBeTruthy();

        fireEvent.press(getByText("Syndicate (2)"));
        await waitFor(() => {
            expect(socialService.syndicateToPortals).toHaveBeenCalledWith(
                expect.objectContaining({
                    id: "deal-101",
                    type: "deal",
                    portalIds: ["99acres", "magicbricks"],
                    preview: false,
                })
            );
        });
    });
});
