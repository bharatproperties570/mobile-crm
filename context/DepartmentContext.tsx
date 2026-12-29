import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { storage } from "@/services/storage";
import { useAuthOptional } from "@/context/AuthContext";
import { hasModulePermission, hasRentalCapability } from "@/utils/permissions";

export type Department = 'All' | 'Sales' | 'Rental' | 'Inventory' | 'Post-Sales';

interface DeptConfig {
    name: Department;
    color: string;
    bg: string;
    icon: string;
    tabs: { name: string; label: string; icon: string; route: string }[];
}

const VALID_DEPARTMENTS = new Set<Department>(['All', 'Sales', 'Rental', 'Inventory', 'Post-Sales']);

const DEPARTMENTS: Record<Department, DeptConfig> = {
    'All': {
        name: 'All',
        color: '#4F46E5',
        bg: 'rgba(79, 70, 229, 0.1)',
        icon: 'layers',
        tabs: [
            { name: 'index', label: 'Home', icon: 'home', route: '/(tabs)' },
            { name: 'leads', label: 'Leads', icon: 'people', route: '/(tabs)/leads' },
            { name: 'deals', label: 'Deals', icon: 'handshake', route: '/(tabs)/deals' },
            { name: 'activities', label: 'Activities', icon: 'calendar', route: '/(tabs)/activities' },
            { name: 'bookings', label: 'Bookings', icon: 'document-text', route: '/(tabs)/bookings' },
            { name: 'accounts', label: 'Accounts', icon: 'wallet', route: '/(tabs)/accounts' },
        ]
    },
    'Sales': {
        name: 'Sales',
        color: '#2563EB',
        bg: 'rgba(37, 99, 235, 0.1)',
        icon: 'trending-up',
        tabs: [
            { name: 'index', label: 'Home', icon: 'home', route: '/(tabs)' },
            { name: 'leads', label: 'Leads', icon: 'people', route: '/(tabs)/leads' },
            { name: 'deals', label: 'Deals', icon: 'handshake', route: '/(tabs)/deals' },
            { name: 'activities', label: 'Activities', icon: 'calendar', route: '/(tabs)/activities' },
            { name: 'projects', label: 'Projects', icon: 'construct', route: '/(tabs)/projects' },
        ]
    },
    'Rental': {
        name: 'Rental',
        color: '#0F766E',
        bg: 'rgba(15, 118, 110, 0.1)',
        icon: 'key',
        tabs: [
            { name: 'index', label: 'Home', icon: 'home', route: '/(tabs)' },
            { name: 'leads', label: 'Leads', icon: 'people', route: '/(tabs)/leads' },
            { name: 'deals', label: 'Mandates', icon: 'briefcase', route: '/(tabs)/deals' },
            { name: 'activities', label: 'Field Visits', icon: 'calendar', route: '/(tabs)/activities' },
            { name: 'bookings', label: 'Tenancies', icon: 'document-text', route: '/(tabs)/bookings' },
            { name: 'accounts', label: 'Collections', icon: 'wallet', route: '/(tabs)/accounts' },
        ]
    },
    'Inventory': {
        name: 'Inventory',
        color: '#D97706',
        bg: 'rgba(217, 119, 6, 0.1)',
        icon: 'business',
        tabs: [
            { name: 'index', label: 'Home', icon: 'home', route: '/(tabs)' },
            { name: 'companies', label: 'Companies', icon: 'business', route: '/(tabs)/companies' },
            { name: 'inventory', label: 'Units', icon: 'cube', route: '/(tabs)/inventory' },
            { name: 'contacts', label: 'Partners', icon: 'person-circle', route: '/(tabs)/contacts' },
            { name: 'activities', label: 'Inspections', icon: 'calendar', route: '/(tabs)/activities' },
        ]
    },
    'Post-Sales': {
        name: 'Post-Sales',
        color: '#10B981',
        bg: 'rgba(16, 185, 129, 0.1)',
        icon: 'receipt',
        tabs: [
            { name: 'index', label: 'Home', icon: 'home', route: '/(tabs)' },
            { name: 'bookings', label: 'Bookings', icon: 'document-text', route: '/(tabs)/bookings' },
            { name: 'accounts', label: 'Accounts', icon: 'wallet', route: '/(tabs)/accounts' },
            { name: 'contacts', label: 'Clients', icon: 'person-circle', route: '/(tabs)/contacts' },
        ]
    }
};

interface DepartmentContextType {
    currentDept: Department;
    config: DeptConfig;
    setDepartment: (dept: Department) => void;
}

const DEFAULT_DEPT_CONTEXT: DepartmentContextType = {
    currentDept: 'Sales',
    config: DEPARTMENTS['Sales'],
    setDepartment: () => {},
};

const DepartmentContext = createContext<DepartmentContextType | undefined>(undefined);

function inferDefaultDepartment(user: any): Department {
    if (!user) return 'Sales';
    const hasRental = hasModulePermission(user, 'rentals', 'view') || hasRentalCapability(user, 'view');
    const hasSales = hasModulePermission(user, 'leads', 'view') || hasModulePermission(user, 'deals', 'view');
    if (hasRental && !hasSales) return 'Rental';
    return 'Sales';
}

export function DepartmentProvider({ children }: { children: React.ReactNode }) {
    const authUser = useAuthOptional()?.user ?? null;
    const [currentDept, setCurrentDept] = useState<Department>(() => inferDefaultDepartment(authUser));
    const [hasExplicitSavedDept, setHasExplicitSavedDept] = useState(false);

    useEffect(() => {
        let mounted = true;
        (async () => {
            let saved = await AsyncStorage.getItem("currentDepartment").catch(() => null);
            if (!saved) {
                saved = await storage.getItem("currentDepartment").catch(() => null);
                if (saved) AsyncStorage.setItem("currentDepartment", saved).catch(() => {});
            }
            if (mounted && saved && VALID_DEPARTMENTS.has(saved as Department)) {
                setHasExplicitSavedDept(true);
                setCurrentDept(saved as Department);
            }
        })();
        return () => { mounted = false; };
    }, []);

    useEffect(() => {
        if (!hasExplicitSavedDept && authUser) {
            setCurrentDept(inferDefaultDepartment(authUser));
        }
    }, [authUser, hasExplicitSavedDept]);

    const setDepartment = useCallback(async (dept: Department) => {
        const next = VALID_DEPARTMENTS.has(dept) ? dept : 'Sales';
        setHasExplicitSavedDept(true);
        setCurrentDept(next);
        await AsyncStorage.setItem("currentDepartment", next).catch(() => {});
    }, []);

    const value = useMemo(
        () => ({ currentDept, config: DEPARTMENTS[currentDept], setDepartment }),
        [currentDept, setDepartment]
    );

    return (
        <DepartmentContext.Provider value={value}>
            {children}
        </DepartmentContext.Provider>
    );
}

export const useDepartment = () => {
    const context = useContext(DepartmentContext);
    if (!context) throw new Error("useDepartment must be used within DepartmentProvider");
    return context;
};

export const useDepartmentOptional = () => {
    return useContext(DepartmentContext) || DEFAULT_DEPT_CONTEXT;
};
