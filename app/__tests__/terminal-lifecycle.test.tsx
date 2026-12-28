import React from "react";
import { render, fireEvent } from "@testing-library/react-native";
import {
    isEntityLost,
    isManagerOrAdminUser,
    LossSummaryCard,
    TerminalClosureModal,
    RevivalPromptModal,
} from "@/components/detail/TerminalLifecycleControls";

jest.mock("@/context/ThemeContext", () => ({
    useTheme: () => ({
        isDarkMode: false,
        theme: {
            card: "#FFFFFF",
            border: "#E2E8F0",
            text: "#0F172A",
            textSecondary: "#475569",
            textLight: "#94A3B8",
        },
    }),
}));

describe("Mobile TerminalLifecycleControls", () => {
    it("identifies Manager/Admin roles accurately for revival RBAC", () => {
        expect(isManagerOrAdminUser({ isAdmin: true })).toBe(true);
        expect(isManagerOrAdminUser({ role: { name: "Manager" } })).toBe(true);
        expect(isManagerOrAdminUser({ role: { name: "Super Admin" } })).toBe(true);
        expect(isManagerOrAdminUser({ role: { name: "Sales Executive" }, isAdmin: false })).toBe(false);
        expect(isManagerOrAdminUser(null)).toBe(false);
    });

    it("detects terminal lost state cleanly for Lead and Deal", () => {
        expect(isEntityLost({ closingDetails: { isClosed: true } }, "Closed (Lost)")).toBe(true);
        expect(isEntityLost({ stage: "Closed Lost" }, "Closed Lost")).toBe(true);
        expect(isEntityLost({ closingDetails: { isClosed: true }, stage: "Open" }, "Open")).toBe(false);
    });

    it("renders LossSummaryCard with lossReasons, competitorName, lostPrice, and revival count", () => {
        const { getByText } = render(
            <LossSummaryCard
                entityType="Deal"
                stageLabel="Closed Lost"
                closingDetails={{
                    isClosed: true,
                    lossReasons: ["Price Mismatch", "Lost to Competitor"],
                    competitorName: "DLF Broker",
                    lostPrice: 12500000,
                    remarks: "Client picked competitor unit",
                    revivalCount: 2,
                }}
            />
        );

        expect(getByText("Deal Loss Analysis")).toBeTruthy();
        expect(getByText("Price Mismatch")).toBeTruthy();
        expect(getByText("DLF Broker")).toBeTruthy();
        expect(getByText("2x")).toBeTruthy();
        expect(getByText("Client picked competitor unit")).toBeTruthy();
    });

    it("submits TerminalClosureModal with selected reason, competitor, price, and cascadeDeals", () => {
        const onSubmit = jest.fn();
        const { getByText, getByPlaceholderText } = render(
            <TerminalClosureModal
                visible={true}
                entityType="Lead"
                entityLabel="Rahul Sharma"
                submitting={false}
                onClose={jest.fn()}
                onSubmit={onSubmit}
            />
        );

        fireEvent.press(getByText("Bought Elsewhere"));
        fireEvent.changeText(getByPlaceholderText("e.g., Bought via another broker / project"), "ABC Realty");
        fireEvent.changeText(getByPlaceholderText("e.g., 12500000"), "9500000");
        fireEvent.press(getByText("Confirm Lost"));

        expect(onSubmit).toHaveBeenCalledWith(
            expect.objectContaining({
                lossReasons: ["Bought Elsewhere"],
                competitorName: "ABC Realty",
                lostPrice: 9500000,
                cascadeDeals: false,
            })
        );
    });

    it("submits RevivalPromptModal with custom revival reason", () => {
        const onSubmit = jest.fn();
        const { getByText, getByPlaceholderText } = render(
            <RevivalPromptModal
                visible={true}
                entityType="Deal"
                submitting={false}
                onClose={jest.fn()}
                onSubmit={onSubmit}
            />
        );

        fireEvent.changeText(
            getByPlaceholderText("Reason for revival (e.g., Client called back)"),
            "Buyer ready with revised offer"
        );
        fireEvent.press(getByText("Confirm Revival"));

        expect(onSubmit).toHaveBeenCalledWith("Buyer ready with revised offer");
    });
});
