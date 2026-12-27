import { Redirect } from "expo-router";

/**
 * Legacy hidden overflow tab redirected safely to the canonical Inventory tab
 * so direct deep-links never mount un-themed/stale card components.
 */
export default function MoreScreen() {
    return <Redirect href="/(tabs)/inventory" />;
}
