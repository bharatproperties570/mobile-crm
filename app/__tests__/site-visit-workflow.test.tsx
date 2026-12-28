import React from "react";
import { Alert } from "react-native";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import ActivityDetailScreen from "../activity/[id]";
import OutcomeScreen from "../outcome";
import SiteVisitSchedulersScreen from "../site-visit-schedulers";
import ActivityTimelineTab from "@/components/detail/ActivityTimelineTab";
import {
    cancelSiteVisit,
    completeSiteVisit,
    getActivityById,
    getSiteVisitJourneyLink,
    getSiteVisitSchedulers,
    rescheduleSiteVisit,
} from "@/services/activities.service";
import { getSystemSettingsByKey } from "@/services/system-settings.service";
import * as Clipboard from "expo-clipboard";

const mockBack = jest.fn();
const mockPush = jest.fn();

jest.mock("expo-router", () => ({
    useRouter: () => ({ push: mockPush, back: mockBack, replace: jest.fn(), canGoBack: () => true }),
    useLocalSearchParams: () => ({ id: "sv-101" }),
    useFocusEffect: (cb: () => void) => {
        const ReactLib = require("react");
        ReactLib.useEffect(() => {
            cb();
        }, [cb]);
    },
}));

jest.mock("@expo/vector-icons", () => ({
    Ionicons: "Ionicons",
}));

jest.mock("@react-native-community/datetimepicker", () => "DateTimePicker");
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn() }));
jest.mock("expo-av", () => ({
    Audio: { Recording: jest.fn(), Sound: jest.fn(), setAudioModeAsync: jest.fn(), requestPermissionsAsync: jest.fn() },
}));

jest.mock("react-native-safe-area-context", () => {
    const ReactLib = require("react");
    const { View } = require("react-native");
    return {
        SafeAreaView: ({ children, style }: any) => ReactLib.createElement(View, { style }, children),
        useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    };
});

jest.mock("@/context/ThemeContext", () => ({
    useTheme: () => ({
        isDarkMode: false,
        theme: {
            background: "#F8FAFC",
            card: "#FFFFFF",
            border: "#E2E8F0",
            text: "#0F172A",
            textSecondary: "#475569",
            textMuted: "#64748B",
            primary: "#2563EB",
        },
    }),
}));

jest.mock("@/components/form/FormPrimitives", () => {
    const ReactLib = require("react");
    const { View, Text, TouchableOpacity } = require("react-native");
    return {
        FormCard: ({ children }: any) => ReactLib.createElement(View, null, children),
        FormSectionHeader: ({ title, rightElement }: any) =>
            ReactLib.createElement(View, null, ReactLib.createElement(Text, null, title), rightElement || null),
        FormStickyFooter: ({ primaryLabel, onPrimaryPress }: any) =>
            ReactLib.createElement(TouchableOpacity, { onPress: onPrimaryPress }, ReactLib.createElement(Text, null, primaryLabel)),
        useFormTheme: () => ({
            pageBg: "#F8FAFC",
            cardBg: "#FFFFFF",
            cardBorder: "#E2E8F0",
            subBoxBg: "#F1F5F9",
            inputBg: "#FFFFFF",
            primaryText: "#0F172A",
            secondaryText: "#475569",
            mutedText: "#64748B",
            accentBlue: "#2563EB",
            accentBlueSolid: "#2563EB",
            accentSoft: "#EFF6FF",
        }),
    };
});

jest.mock("@/components/form/FormHeroHeader", () => {
    const ReactLib = require("react");
    const { View, Text, TouchableOpacity } = require("react-native");
    return ({ title, rightActionLabel, onRightAction }: any) =>
        ReactLib.createElement(
            View,
            null,
            ReactLib.createElement(Text, null, title),
            rightActionLabel
                ? ReactLib.createElement(TouchableOpacity, { onPress: onRightAction }, ReactLib.createElement(Text, null, rightActionLabel))
                : null
        );
});

jest.mock("@/utils/share", () => ({
    shareContent: jest.fn().mockResolvedValue(true),
}));

jest.mock("@/services/system-settings.service", () => ({
    getSystemSettingsByKey: jest.fn(),
}));

jest.mock("@/services/stageEngine.service", () => ({
    syncDealStage: jest.fn().mockResolvedValue({}),
}));

jest.mock("@/services/storage.service", () => ({
    getAuthorizedFolder: jest.fn().mockResolvedValue(null),
    requestFolderPermission: jest.fn().mockResolvedValue(null),
    findLatestRecording: jest.fn().mockResolvedValue(null),
}));

jest.mock("@/services/jarvis.service", () => ({
    __esModule: true,
    default: { speak: jest.fn(), processCallIntelligence: jest.fn() },
}));

jest.mock("@/services/offlineQueue.service", () => ({
    createIdempotencyKey: () => "idem-sv-1",
    enqueueOfflineMutation: jest.fn(),
    isNetworkOfflineError: () => false,
}));

jest.mock("@/services/observability.service", () => ({
    reportError: jest.fn(),
}));

jest.mock("@/services/api", () => ({
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn(), put: jest.fn() },
}));

jest.mock("@/services/activities.service", () => ({
    getActivityById: jest.fn(),
    updateActivity: jest.fn(),
    deleteActivity: jest.fn(),
    getSiteVisitJourneyLink: jest.fn(),
    resendSiteVisitJourney: jest.fn(),
    revokeSiteVisitJourneyLink: jest.fn(),
    rescheduleSiteVisit: jest.fn(),
    cancelSiteVisit: jest.fn(),
    completeSiteVisit: jest.fn(),
    completeActivityWithForm: jest.fn(),
    extractCommittedActivity: jest.fn(),
    isActivityCommittedPartialError: () => false,
    getSiteVisitSchedulers: jest.fn(),
}));

jest.mock("@/context/UserContext", () => ({
    useUsers: () => ({ users: [], findUser: () => null, refreshUsers: jest.fn() }),
}));

jest.mock("@/context/LookupContext", () => ({
    useLookup: () => ({ getLookupValue: (_t: string, v: any) => String(v || "") }),
}));

describe("Site Visit Web CRM Parity Workflows", () => {
    const sampleSiteVisit = {
        _id: "sv-101",
        type: "Site Visit",
        subject: "First Visit to Palm Greens with Aarav",
        status: "Pending",
        priority: "High",
        entityType: "Lead",
        entityId: "lead-1",
        dueDate: "2026-12-28T00:00:00.000Z",
        dueTime: "11:00",
        relatedTo: [{ id: "lead-1", name: "Aarav", model: "Lead", mobile: "9988776655" }],
        details: {
            journeyOpened: true,
            visitedProperties: [
                {
                    order: 0,
                    project: "Palm Greens",
                    block: "A",
                    property: "101",
                    inventoryId: "inv-1",
                    status: "FEEDBACK_SUBMITTED",
                    clientRating: 5,
                    clientInterest: "Very Interested",
                    clientComments: "Great corner sunlight",
                    arrivedAt: "2026-12-28T06:00:00.000Z",
                    arrivalDistanceMeters: 18,
                    revisitRequested: true,
                },
                {
                    order: 1,
                    project: "Sky Towers",
                    block: "B",
                    property: "402",
                    inventoryId: "inv-2",
                    status: "LOCKED",
                },
                {
                    order: 2,
                    project: "Emerald Plaza",
                    block: "C",
                    property: "205",
                    inventoryId: "inv-3",
                    status: "SKIPPED",
                    skippedReason: "Budget Mismatch",
                },
            ],
        },
    };

    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(Alert, "alert").mockImplementation(jest.fn());
        (getActivityById as jest.Mock).mockResolvedValue({ data: sampleSiteVisit });
        (getSystemSettingsByKey as jest.Mock).mockResolvedValue({ data: { value: { activities: [] } } });
        (getSiteVisitJourneyLink as jest.Mock).mockResolvedValue({ data: { journeyUrl: "https://crm.bharatproperties.co/journey/tok" } });
        (rescheduleSiteVisit as jest.Mock).mockResolvedValue({ success: true, message: "Rescheduled" });
        (cancelSiteVisit as jest.Mock).mockResolvedValue({ success: true, message: "Cancelled" });
        (completeSiteVisit as jest.Mock).mockResolvedValue({ success: true, data: { ...sampleSiteVisit, status: "Completed" } });
        (getSiteVisitSchedulers as jest.Mock).mockResolvedValue([
            { _id: "f1", name: "VIP Project Tour", slug: "vip-project-tour", isActive: true, analytics: { views: 14, submissions: 4 } },
        ]);
    });

    it("renders Client Journey Tracker stepper & executes Reschedule + Cancel domain actions", async () => {
        const { getByText, getAllByText, getByPlaceholderText } = render(<ActivityDetailScreen />);

        await waitFor(() => expect(getByText("Client Journey Tracker")).toBeTruthy());
        expect(getByText("Journey Opened")).toBeTruthy();
        expect(getByText("⭐ 5/5 Received")).toBeTruthy();
        expect(getByText("Revisit Requested")).toBeTruthy();
        expect(getByText("🔒 Locked")).toBeTruthy();
        expect(getByText('💬 "Great corner sunlight"')).toBeTruthy();
        expect(getByText(/📍 GPS Arrived \(18m\)/)).toBeTruthy();
        expect(getByText("⏭️ Skipped")).toBeTruthy();
        expect(getByText("Reason: Budget Mismatch")).toBeTruthy();

        fireEvent.press(getByText("Reschedule"));
        fireEvent.changeText(getByPlaceholderText("e.g. Client requested tomorrow afternoon slot"), "Client traveling");
        fireEvent.press(getByText("Confirm Reschedule"));

        await waitFor(() =>
            expect(rescheduleSiteVisit).toHaveBeenCalledWith("sv-101", expect.objectContaining({ reason: "Client traveling" }))
        );

        fireEvent.press(getByText("Cancel Visit"));
        fireEvent.changeText(getByPlaceholderText("e.g. Client postponed purchase decision"), "Postponed");
        const cancelBtns = getAllByText("Cancel Site Visit");
        fireEvent.press(cancelBtns[cancelBtns.length - 1]);

        await waitFor(() =>
            expect(cancelSiteVisit).toHaveBeenCalledWith("sv-101", { reason: "Postponed" })
        );
    });

    it("captures per-property Interest & Next Action and completes via canonical SiteVisit endpoint", async () => {
        const { getByText, getAllByText } = render(<OutcomeScreen />);

        await waitFor(() => expect(getByText("Client Rating & Property Outcomes")).toBeTruthy());
        fireEvent.press(getAllByText("Hot")[0]);
        fireEvent.press(getAllByText("Shortlist for Offer")[0]);
        fireEvent.press(getByText("Save"));

        await waitFor(() =>
            expect(completeSiteVisit).toHaveBeenCalledWith(
                "sv-101",
                expect.objectContaining({
                    clientRating: 5,
                    visitedProperties: expect.arrayContaining([
                        expect.objectContaining({ project: "Palm Greens", interestLevel: "Hot", nextAction: "Shortlist for Offer" }),
                    ]),
                })
            )
        );
    });

    it("loads Site Visit Schedulers from dynamic-forms and copies public/smart link", async () => {
        const { getByText } = render(<SiteVisitSchedulersScreen />);

        await waitFor(() => expect(getByText("VIP Project Tour")).toBeTruthy());
        expect(getByText("/public/form/vip-project-tour")).toBeTruthy();

        fireEvent.press(getByText("Copy Link"));
        await waitFor(() =>
            expect(Clipboard.setStringAsync).toHaveBeenCalledWith("https://crm.bharatproperties.co/public/form/vip-project-tour")
        );
    });

    it("opens /activity/[id] from ActivityTimelineTab Open Activity action and ignores conversation entries", () => {
        const { getByText, queryAllByText } = render(
            <ActivityTimelineTab
                activities={[
                    sampleSiteVisit,
                    {
                        _id: "6b2f5cfe06739852a158fd7a",
                        source: "conversation",
                        type: "whatsapp",
                        title: "AI Bot Response",
                        status: "Completed",
                    },
                ]}
                onCompleteActivity={jest.fn()}
            />
        );

        expect(queryAllByText("Open Activity")).toHaveLength(1);
        fireEvent.press(getByText("Open Activity"));
        expect(mockPush).toHaveBeenCalledWith("/activity/sv-101");
    });
});
