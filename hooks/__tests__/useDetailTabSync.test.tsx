import React from "react";
import { ScrollView, View } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import DetailHeroHeader from "@/components/detail/DetailHeroHeader";
import { useDetailTabSync } from "../useDetailTabSync";

jest.mock("@expo/vector-icons", () => ({
    Ionicons: "Ionicons",
}));

jest.mock("@/context/ThemeContext", () => ({
    useTheme: () => ({
        isDarkMode: false,
        paletteId: "default",
        theme: {
            background: "#F8FAFC",
            card: "#FFFFFF",
            border: "#E2E8F0",
            borderStrong: "#CBD5E1",
            text: "#0F172A",
            textSecondary: "#475569",
            textLight: "#64748B",
            primary: "#2563EB",
            tabActive: "#2563EB",
            heroBg: "#0B1E3D",
        },
    }),
}));

const TABS = ["Activities", "Details", "Inventory", "Match", "Documents", "Marketing"];

function TestDetailScreen({ pageWidth = 400 }: { pageWidth?: number }) {
    const { activeTab, tabScrollViewRef, contentScrollViewRef, onTabPress, scrollProps } =
        useDetailTabSync({
            tabCount: TABS.length,
            pageWidth,
        });

    return (
        <View style={{ flex: 1 }}>
            <DetailHeroHeader
                title="Deal Details"
                onBack={jest.fn()}
                name="Unit 849"
                actions={[]}
                tabs={TABS}
                activeTab={activeTab}
                onTabPress={onTabPress}
                tabScrollViewRef={tabScrollViewRef}
            />
            <ScrollView
                ref={contentScrollViewRef}
                testID="content-pager"
                horizontal
                pagingEnabled
                {...scrollProps}
            >
                {TABS.map((t) => (
                    <View key={t} style={{ width: pageWidth }} />
                ))}
            </ScrollView>
        </View>
    );
}

describe("useDetailTabSync + DetailHeroHeader", () => {
    it("highlights matching tab heading immediately on horizontal scroll/swipe without waiting for momentum end", () => {
        const { getByTestId, getByRole } = render(<TestDetailScreen pageWidth={400} />);

        expect(getByRole("tab", { name: "Activities" }).props.accessibilityState.selected).toBe(true);
        expect(getByRole("tab", { name: "Details" }).props.accessibilityState.selected).toBe(false);

        act(() => {
            fireEvent(getByTestId("content-pager"), "scroll", {
                nativeEvent: { contentOffset: { x: 400, y: 0 } },
            });
        });

        expect(getByRole("tab", { name: "Details" }).props.accessibilityState.selected).toBe(true);
        expect(getByRole("tab", { name: "Activities" }).props.accessibilityState.selected).toBe(false);

        act(() => {
            fireEvent(getByTestId("content-pager"), "scrollEndDrag", {
                nativeEvent: { contentOffset: { x: 1200, y: 0 } },
            });
        });

        expect(getByRole("tab", { name: "Match" }).props.accessibilityState.selected).toBe(true);
    });

    it("suppresses intermediate animated scroll frames when clicking a distant tab heading, then resumes swipe tracking on drag", () => {
        const { getByTestId, getByRole } = render(<TestDetailScreen pageWidth={400} />);

        act(() => {
            fireEvent.press(getByRole("tab", { name: "Match" }));
        });
        expect(getByRole("tab", { name: "Match" }).props.accessibilityState.selected).toBe(true);

        // Intermediate frame at index 1 ("Details") while programmatic scroll animates toward index 3
        act(() => {
            fireEvent(getByTestId("content-pager"), "scroll", {
                nativeEvent: { contentOffset: { x: 400, y: 0 } },
            });
        });
        expect(getByRole("tab", { name: "Match" }).props.accessibilityState.selected).toBe(true);

        // Manual swipe begins and moves to "Inventory" (index 2)
        act(() => {
            fireEvent(getByTestId("content-pager"), "scrollBeginDrag");
            fireEvent(getByTestId("content-pager"), "scroll", {
                nativeEvent: { contentOffset: { x: 800, y: 0 } },
            });
        });
        expect(getByRole("tab", { name: "Inventory" }).props.accessibilityState.selected).toBe(true);
    });
});
