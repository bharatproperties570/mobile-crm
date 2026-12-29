import React from "react";
import { Text, View } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import {
    GlidingTabIndicator,
    HoldToConfirmButton,
    OriginAwareSheet,
    ProgressSubmitButton,
    SearchExpandContainer,
    SkeletonHandoff,
    TactilePressable,
    TactileSwitch,
} from "../MotionPrimitives";
import HeroSearchBar from "../HeroSearchBar";

describe("Tier 1 UI-Thread MotionPrimitives", () => {
    it("transitions cleanly from skeleton to content in SkeletonHandoff", () => {
        const { getByText, queryByText, rerender } = render(
            <SkeletonHandoff loading={true} skeleton={<Text>Loading Skeleton...</Text>}>
                <Text>Loaded CRM Records</Text>
            </SkeletonHandoff>
        );

        expect(getByText("Loading Skeleton...")).toBeTruthy();
        expect(queryByText("Loaded CRM Records")).toBeNull();

        rerender(
            <SkeletonHandoff loading={false} skeleton={<Text>Loading Skeleton...</Text>}>
                <Text>Loaded CRM Records</Text>
            </SkeletonHandoff>
        );

        expect(queryByText("Loading Skeleton...")).toBeNull();
        expect(getByText("Loaded CRM Records")).toBeTruthy();
    });

    it("renders GlidingTabIndicator for measured active layouts without crashing", () => {
        const { toJSON, rerender } = render(
            <View>
                <GlidingTabIndicator activeLayout={{ x: 10, width: 64 }} color="#2563EB" />
            </View>
        );
        expect(toJSON()).toBeTruthy();

        rerender(
            <View>
                <GlidingTabIndicator activeLayout={{ x: 94, width: 82 }} color="#2563EB" />
            </View>
        );
        expect(toJSON()).toBeTruthy();
    });

    it("forwards valueChange cleanly on TactileSwitch", () => {
        const onValueChange = jest.fn();
        const { getByTestId } = render(
            <TactileSwitch
                testID="tactile-switch"
                value={false}
                onValueChange={onValueChange}
            />
        );

        fireEvent(getByTestId("tactile-switch"), "valueChange", true);
        expect(onValueChange).toHaveBeenCalledWith(true);
    });

    it("renders idle, loading, and succeeded states on ProgressSubmitButton and prevents double taps", () => {
        const onPress = jest.fn();
        const { getByText, queryByText, rerender } = render(
            <ProgressSubmitButton label="Save Lead" onPress={onPress} loading={false} succeeded={false} />
        );

        fireEvent.press(getByText("Save Lead"));
        expect(onPress).toHaveBeenCalledTimes(1);

        rerender(
            <ProgressSubmitButton
                label="Save Lead"
                loadingLabel="Saving..."
                onPress={onPress}
                loading={true}
                succeeded={false}
            />
        );
        expect(getByText("Saving...")).toBeTruthy();
        fireEvent.press(getByText("Saving..."));
        expect(onPress).toHaveBeenCalledTimes(1);

        rerender(
            <ProgressSubmitButton
                label="Save Lead"
                successLabel="Saved"
                onPress={onPress}
                loading={false}
                succeeded={true}
            />
        );
        expect(queryByText("Save Lead")).toBeNull();
        expect(getByText("Saved")).toBeTruthy();
    });

    it("requires holding HoldToConfirmButton for full duration and cancels on early release", () => {
        jest.useFakeTimers();
        try {
            const onConfirm = jest.fn();
            const { getByTestId, getByText } = render(
                <HoldToConfirmButton
                    testID="hold-btn"
                    label="Hold to Delete"
                    holdingLabel="Keep holding..."
                    holdDurationMs={800}
                    onConfirm={onConfirm}
                />
            );

            const btn = getByTestId("hold-btn");
            fireEvent(btn, "pressIn");
            expect(getByText("Keep holding...")).toBeTruthy();

            act(() => {
                jest.advanceTimersByTime(300);
            });
            fireEvent(btn, "pressOut");
            act(() => {
                jest.advanceTimersByTime(800);
            });
            expect(onConfirm).not.toHaveBeenCalled();

            fireEvent(btn, "pressIn");
            act(() => {
                jest.advanceTimersByTime(850);
            });
            expect(onConfirm).toHaveBeenCalledTimes(1);
        } finally {
            jest.useRealTimers();
        }
    });

    it("renders OriginAwareSheet with bottom-right and top-right spatial origins", () => {
        const { getByText, rerender } = render(
            <OriginAwareSheet visible={true} origin="bottom-right">
                <Text>Quick Actions Sheet</Text>
            </OriginAwareSheet>
        );
        expect(getByText("Quick Actions Sheet")).toBeTruthy();

        rerender(
            <OriginAwareSheet visible={true} origin="top-right">
                <Text>Sort Sheet</Text>
            </OriginAwareSheet>
        );
        expect(getByText("Sort Sheet")).toBeTruthy();
    });

    it("handles press spring callbacks cleanly on TactilePressable", () => {
        const onPress = jest.fn();
        const { getByLabelText } = render(
            <TactilePressable onPress={onPress} accessibilityLabel="Call client">
                <Text>Call</Text>
            </TactilePressable>
        );

        const btn = getByLabelText("Call client");
        fireEvent(btn, "pressIn");
        fireEvent(btn, "pressOut");
        fireEvent.press(btn);
        expect(onPress).toHaveBeenCalledTimes(1);
    });

    it("expands HeroSearchBar cleanly on focus while keeping Sort and Filter accessible", () => {
        const onChangeText = jest.fn();
        const onPressSort = jest.fn();
        const onPressFilter = jest.fn();
        const { getByLabelText } = render(
            <SearchExpandContainer focused={true}>
                <HeroSearchBar
                    value="Sector 17"
                    onChangeText={onChangeText}
                    placeholder="Search leads..."
                    searchAccessibilityLabel="Search leads input"
                    clearAccessibilityLabel="Clear search input"
                    onPressSort={onPressSort}
                    onPressFilter={onPressFilter}
                    sortActive={true}
                    filterCount={2}
                    sortAccessibilityLabel="Sort leads"
                    filterAccessibilityLabel="Filter leads"
                />
            </SearchExpandContainer>
        );

        const input = getByLabelText("Search leads input");
        fireEvent(input, "focus");
        fireEvent.changeText(input, "HUDA");
        expect(onChangeText).toHaveBeenCalledWith("HUDA");

        fireEvent.press(getByLabelText("Sort leads"));
        fireEvent.press(getByLabelText("Filter leads"));
        fireEvent.press(getByLabelText("Clear search input"));
        expect(onPressSort).toHaveBeenCalledTimes(1);
        expect(onPressFilter).toHaveBeenCalledTimes(1);
        expect(onChangeText).toHaveBeenCalledWith("");
    });
});
