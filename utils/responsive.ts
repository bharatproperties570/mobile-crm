import { Dimensions, Platform, useWindowDimensions } from "react-native";

/**
 * Maximum comfortable CRM container width on desktop/tablet web viewports.
 * Keeps single-column cards, multi-pill headers, and 2-column grids crisp
 * without over-stretching rows across ultra-wide desktop monitors.
 */
export const APP_MAX_WIDTH = 580;

/**
 * Sweet-spot outer horizontal padding for list and detail containers (10px),
 * giving cards extra content width while preserving clean edge breathing room
 * and safe swipe-gesture margins on phones.
 */
export const SWEET_SPOT_PADDING = 10;

export function getAppWidthFromWindow(windowWidth?: number): number {
    const fallback = Dimensions.get("window").width || 390;
    const rawWidth = windowWidth && windowWidth > 0 ? windowWidth : fallback;
    if (Platform.OS === "web" || rawWidth >= 700) {
        return Math.min(rawWidth, APP_MAX_WIDTH);
    }
    return rawWidth;
}

export function useAppWidth(): number {
    const { width } = useWindowDimensions();
    return getAppWidthFromWindow(width);
}

export function useResponsiveLayout() {
    const { width, height } = useWindowDimensions();
    const rawWidth = width && width > 0 ? width : (Dimensions.get("window").width || 390);
    const isWideViewport = rawWidth > APP_MAX_WIDTH && (Platform.OS === "web" || rawWidth >= 700);
    const appWidth = isWideViewport ? APP_MAX_WIDTH : rawWidth;

    return {
        windowWidth: rawWidth,
        windowHeight: height,
        appWidth,
        isWideViewport,
    };
}
