import { Tabs } from "expo-router";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Dimensions, Animated } from "react-native";
import { useEffect, useRef } from "react";
import { Ionicons } from "@expo/vector-icons";
import { useDepartment } from "@/context/DepartmentContext";
import { useTheme } from "@/context/ThemeContext";
import { usePermissions } from "@/hooks/usePermissions";
import type { MobileModulePermissions } from "@/utils/rbac";

const { width: SCREEN_WIDTH } = Dimensions.get("window");

interface TabConfigItem {
    name: string;
    label: string;
    icon: string;
    iconActive: string;
    moduleKey: keyof MobileModulePermissions | "home" | "communication" | "intake";
}

const TABS_CONFIG: TabConfigItem[] = [
    { name: 'index', label: 'Home', icon: 'home-outline', iconActive: 'home', moduleKey: 'home' },
    { name: 'rental', label: 'Rental', icon: 'key-outline', iconActive: 'key', moduleKey: 'rentals' },
    { name: 'leads', label: 'Leads', icon: 'people-outline', iconActive: 'people', moduleKey: 'leads' },
    { name: 'deals', label: 'Deals', icon: 'wallet-outline', iconActive: 'wallet', moduleKey: 'deals' },
    { name: 'bookings', label: 'Bookings', icon: 'document-text-outline', iconActive: 'document-text', moduleKey: 'bookings' },
    { name: 'activities', label: 'Activities', icon: 'calendar-outline', iconActive: 'calendar', moduleKey: 'activities' },
    { name: 'communication', label: 'Inbox', icon: 'chatbox-ellipses-outline', iconActive: 'chatbox-ellipses', moduleKey: 'communication' },
    { name: 'contacts', label: 'Contacts', icon: 'person-circle-outline', iconActive: 'person-circle', moduleKey: 'contacts' },
    { name: 'companies', label: 'Company', icon: 'business-outline', iconActive: 'business', moduleKey: 'companies' },
    { name: 'inventory', label: 'Inventory', icon: 'grid-outline', iconActive: 'grid', moduleKey: 'inventory' },
    { name: 'projects', label: 'Projects', icon: 'layers-outline', iconActive: 'layers', moduleKey: 'projects' },
    { name: 'marketing', label: 'Marketing', icon: 'megaphone-outline', iconActive: 'megaphone', moduleKey: 'marketing' },
    { name: 'intake', label: 'Intake', icon: 'scan-outline', iconActive: 'scan', moduleKey: 'intake' },
];

const AnimatedTabItem = ({ route, isFocused, activeColor, navigation, config }: any) => {
    const { theme } = useTheme();
    const scaleAnim = useRef(new Animated.Value(isFocused ? 1.2 : 1)).current;
    const rotateAnim = useRef(new Animated.Value(isFocused ? 1 : 0)).current;

    useEffect(() => {
        const animations = [
            Animated.spring(scaleAnim, {
                toValue: isFocused ? 1.2 : 1,
                useNativeDriver: true,
                friction: 4,
            })
        ];

        if (isFocused) {
            rotateAnim.setValue(0);
            animations.push(
                Animated.timing(rotateAnim, {
                    toValue: 1,
                    duration: 600,
                    useNativeDriver: true,
                })
            );
        } else {
            rotateAnim.setValue(0);
        }

        Animated.parallel(animations).start();
    }, [isFocused]);

    const rotate = rotateAnim.interpolate({
        inputRange: [0, 1],
        outputRange: ['0deg', '360deg']
    });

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

    return (
        <TouchableOpacity
            onPress={onPress}
            style={[styles.tabItem, isFocused && styles.tabItemActive]}
            activeOpacity={0.7}
        >
            <Animated.View style={[
                styles.iconBox,
                isFocused && {
                    backgroundColor: activeColor + '15',
                    borderColor: activeColor + '30',
                    borderWidth: 1.5,
                    shadowColor: activeColor,
                    shadowOpacity: 0.2,
                    shadowRadius: 10,
                },
                { transform: [{ scale: scaleAnim }, { rotate }] }
            ]}>
                <Ionicons
                    name={(isFocused ? config.iconActive : config.icon) as any}
                    size={22}
                    color={isFocused ? activeColor : theme.textLight}
                />
            </Animated.View>
            <Text style={[
                styles.tabLabel,
                { color: theme.textLight },
                isFocused && { color: activeColor, fontWeight: "900", letterSpacing: 0.5 }
            ]}>
                {config.label}
            </Text>
            {isFocused && (
                <Animated.View
                    style={[
                        styles.activeIndicator,
                        { backgroundColor: activeColor, opacity: scaleAnim.interpolate({ inputRange: [1, 1.2], outputRange: [0, 1] }) }
                    ]}
                />
            )}
        </TouchableOpacity>
    );
};

function CustomTabBar({ state, descriptors, navigation, activeColor, canAccessModule }: any) {
    const { theme } = useTheme();
    return (
        <View style={[styles.tabBarContainer, { backgroundColor: theme.glassBg, borderColor: theme.glassBorder }]}>
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.scrollContent}
                decelerationRate="fast"
            >
                {state.routes.map((route: any, index: number) => {
                    const { options } = descriptors[route.key];
                    const isFocused = state.index === index;
                    const config = TABS_CONFIG.find(t => t.name === route.name);

                    if (!config || options.href === null || !canAccessModule(config.moduleKey)) return null;

                    return (
                        <AnimatedTabItem
                            key={route.key}
                            route={route}
                            isFocused={isFocused}
                            activeColor={activeColor}
                            options={options}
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
    const { config } = useDepartment();
    const { theme } = useTheme();
    const { canAccessModule } = usePermissions();

    return (
        <View style={{ flex: 1, backgroundColor: theme.background }}>
            <Tabs
                tabBar={(props) => <CustomTabBar {...props} activeColor={config.color} canAccessModule={canAccessModule} />}
                screenOptions={{
                    headerShown: false,
                }}
            >
                {TABS_CONFIG.map(tab => (
                    <Tabs.Screen
                        key={tab.name}
                        name={tab.name}
                        options={{
                            title: tab.label,
                            href: canAccessModule(tab.moduleKey) ? undefined : null,
                        }}
                    />
                ))}
                <Tabs.Screen
                    name="more"
                    options={{
                        href: null,
                    }}
                />
            </Tabs>
        </View>
    );
}

const styles = StyleSheet.create({
    tabBarContainer: {
        position: 'absolute',
        bottom: 15,
        left: 15,
        right: 15,
        height: 65,
        borderRadius: 25,
        elevation: 25,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 12 },
        shadowOpacity: 0.2,
        shadowRadius: 25,
        borderWidth: 1.5,
        overflow: 'hidden'
    },
    scrollContent: {
        paddingHorizontal: 12,
        alignItems: 'center',
    },
    tabItem: {
        alignItems: "center",
        justifyContent: "center",
        width: 85,
        height: '100%',
    },
    tabItemActive: {
        // Subtle feedback for active tab
    },
    iconBox: {
        width: 38,
        height: 38,
        borderRadius: 14,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 2,
        backgroundColor: "transparent",
        borderColor: "transparent",
        borderWidth: 1.5,
    },
    tabLabel: {
        fontSize: 9,
        fontWeight: "700",
        letterSpacing: 0.3,
        marginTop: 0
    },
    activeIndicator: {
        position: 'absolute',
        bottom: 4,
        width: 14,
        height: 3,
        borderRadius: 2,
    }
});
