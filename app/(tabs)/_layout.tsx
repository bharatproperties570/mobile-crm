import { Tabs } from "expo-router";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Animated } from "react-native";
import { useEffect, useRef } from "react";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/context/ThemeContext";
import { resolveThemeAccents } from "@/utils/themeAccents";
import { usePermissions } from "@/hooks/usePermissions";
import { JarvisOrb } from "@/components/jarvis/JarvisOrb";

const TAB_ITEM_WIDTH = 74;

export const TABS_CONFIG = [
    { name: 'index', label: 'Home', icon: 'home-outline', iconActive: 'home' },
    { name: 'activities', label: 'Activities', icon: 'calendar-outline', iconActive: 'calendar' },
    { name: 'leads', label: 'Leads', icon: 'people-outline', iconActive: 'people' },
    { name: 'deals', label: 'Deals', icon: 'wallet-outline', iconActive: 'wallet' },
    { name: 'contacts', label: 'Contacts', icon: 'person-circle-outline', iconActive: 'person-circle' },
    { name: 'companies', label: 'Company', icon: 'business-outline', iconActive: 'business' },
    { name: 'inventory', label: 'Inventory', icon: 'grid-outline', iconActive: 'grid' },
    { name: 'bookings', label: 'Bookings', icon: 'document-text-outline', iconActive: 'document-text' },
    { name: 'communication', label: 'Inbox', icon: 'chatbox-ellipses-outline', iconActive: 'chatbox-ellipses' },
    { name: 'projects', label: 'Projects', icon: 'layers-outline', iconActive: 'layers' },
    { name: 'marketing', label: 'Marketing', icon: 'megaphone-outline', iconActive: 'megaphone' },
    { name: 'intake', label: 'Intake', icon: 'scan-outline', iconActive: 'scan' },
];

const AnimatedTabItem = ({ route, isFocused, activeColor, mutedColor, badgeBgColor, badgeBorderColor, navigation, config }: any) => {
    const scaleAnim = useRef(new Animated.Value(isFocused ? 1.05 : 1)).current;

    useEffect(() => {
        Animated.spring(scaleAnim, {
            toValue: isFocused ? 1.05 : 1,
            useNativeDriver: true,
            friction: 7,
            tension: 120,
        }).start();
    }, [isFocused, scaleAnim]);

    const onPress = () => {
        const event = navigation.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
        });

        if (!isFocused && !event.defaultPrevented) {
            navigation.navigate(route.name);
        }
    };

    const badgeBg = isFocused ? badgeBgColor : 'transparent';
    const badgeBorder = isFocused ? badgeBorderColor : 'transparent';

    return (
        <TouchableOpacity
            onPress={onPress}
            style={styles.tabItem}
            activeOpacity={0.75}
            accessibilityRole="tab"
            accessibilityLabel={config.label}
            accessibilityState={{ selected: isFocused }}
        >
            <Animated.View
                style={[
                    styles.iconBox,
                    {
                        backgroundColor: badgeBg,
                        borderColor: badgeBorder,
                        transform: [{ scale: scaleAnim }],
                    },
                ]}
            >
                <Ionicons
                    name={(isFocused ? config.iconActive : config.icon) as any}
                    size={20}
                    color={isFocused ? activeColor : mutedColor}
                />
            </Animated.View>
            <Text
                numberOfLines={1}
                style={[
                    styles.tabLabel,
                    { color: isFocused ? activeColor : mutedColor },
                    isFocused && styles.tabLabelActive,
                ]}
            >
                {config.label}
            </Text>
            {Boolean(isFocused) && (
                <View style={[styles.activeIndicator, { backgroundColor: activeColor }]} />
            )}
        </TouchableOpacity>
    );
};

export function CustomTabBar({ state, descriptors, navigation }: any) {
    const themeCtx = useTheme();
    const { theme, isDarkMode } = themeCtx;
    const insets = useSafeAreaInsets();
    const scrollRef = useRef<ScrollView>(null);

    const accents = resolveThemeAccents(themeCtx);
    const isDark = Boolean(isDarkMode) || accents.isDark;
    const barBg = isDark ? (theme.card || '#181818') : '#FFFFFF';
    const barBorder = isDark ? 'rgba(255, 255, 255, 0.12)' : '#E2E8F0';
    const activeColor = accents.primaryTint;
    const activeBadgeBg = accents.primarySoft;
    const activeBadgeBorder = accents.borderFocus;
    const mutedColor = isDark ? '#94A3B8' : '#64748B';
    const bottomOffset = Math.max(insets?.bottom ?? 0, 12);

    const visibleRoutes = (state?.routes || [])
        .filter((route: any) => {
            const options = descriptors?.[route.key]?.options || {};
            const cfg = TABS_CONFIG.find((t) => t.name === route.name);
            return Boolean(cfg && options.href !== null);
        })
        .sort((a: any, b: any) => {
            const ia = TABS_CONFIG.findIndex((t) => t.name === a.name);
            const ib = TABS_CONFIG.findIndex((t) => t.name === b.name);
            return ia - ib;
        });

    useEffect(() => {
        const currentRoute = state?.routes?.[state?.index];
        if (!currentRoute || !scrollRef.current?.scrollTo) return;
        const visibleIdx = visibleRoutes.findIndex((r: any) => r.key === currentRoute.key);
        if (visibleIdx > 2) {
            scrollRef.current.scrollTo({
                x: Math.max(0, (visibleIdx - 2) * TAB_ITEM_WIDTH),
                animated: true,
            });
        }
    }, [state?.index, visibleRoutes.length]);

    return (
        <View
            style={[
                styles.tabBarContainer,
                {
                    bottom: bottomOffset,
                    backgroundColor: barBg,
                    borderColor: barBorder,
                    shadowColor: theme?.heroBg || "#0B1E3D",
                },
            ]}
        >
            <ScrollView
                ref={scrollRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.scrollContent}
                decelerationRate="fast"
            >
                {visibleRoutes.map((route: any) => {
                    const isFocused = state.routes[state.index]?.key === route.key;
                    const config = TABS_CONFIG.find((t) => t.name === route.name)!;

                    return (
                        <AnimatedTabItem
                            key={route.key}
                            route={route}
                            isFocused={isFocused}
                            activeColor={activeColor}
                            mutedColor={mutedColor}
                            badgeBgColor={activeBadgeBg}
                            badgeBorderColor={activeBadgeBorder}
                            navigation={navigation}
                            config={config}
                        />
                    );
                })}
            </ScrollView>
        </View>
    );
}

export default function TabsLayout() {
    const { theme } = useTheme();
    const { canAccessTab } = usePermissions();

    return (
        <View style={{ flex: 1, backgroundColor: theme.background }}>
            <Tabs
                tabBar={(props) => <CustomTabBar {...props} />}
                screenOptions={{
                    headerShown: false,
                    lazy: true,
                    freezeOnBlur: true,
                }}
            >
                {TABS_CONFIG.map(tab => (
                    <Tabs.Screen
                        key={tab.name}
                        name={tab.name}
                        options={{
                            title: tab.label,
                            href: canAccessTab(tab.name) ? undefined : null,
                        }}
                    />
                ))}
                <Tabs.Screen
                    name="more"
                    options={{
                        href: null,
                    }}
                />
                <Tabs.Screen
                    name="rental-field"
                    options={{
                        href: null,
                    }}
                />
                <Tabs.Screen
                    name="accounts"
                    options={{
                        href: null,
                    }}
                />
            </Tabs>
            {/* 🤖 JARVIS Enterprise Voice Operating System Mobile Orb */}
            <JarvisOrb />
        </View>
    );
}

const styles = StyleSheet.create({
    tabBarContainer: {
        position: 'absolute',
        left: 12,
        right: 12,
        height: 66,
        borderRadius: 20,
        borderWidth: 1,
        elevation: 16,
        shadowColor: "#0B1E3D",
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.14,
        shadowRadius: 18,
        overflow: 'hidden',
    },
    scrollContent: {
        paddingHorizontal: 8,
        alignItems: 'center',
    },
    tabItem: {
        alignItems: "center",
        justifyContent: "center",
        width: TAB_ITEM_WIDTH,
        height: '100%',
        paddingVertical: 6,
    },
    iconBox: {
        width: 36,
        height: 32,
        borderRadius: 10,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 3,
        borderWidth: 1,
    },
    tabLabel: {
        fontSize: 10,
        fontWeight: "600",
        letterSpacing: 0.1,
    },
    tabLabelActive: {
        fontWeight: "800",
    },
    activeIndicator: {
        position: 'absolute',
        top: 0,
        width: 24,
        height: 2.5,
        borderBottomLeftRadius: 2,
        borderBottomRightRadius: 2,
    },
});
