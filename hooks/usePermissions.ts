import { useMemo } from "react";
import { useAuth } from "@/context/AuthContext";
import {
    resolveUserCapabilities,
    type MobileCapabilities,
    type MobileModulePermissions,
    type RentalFieldCapabilities,
} from "@/utils/rbac";

export function usePermissions() {
    const { user } = useAuth();

    const capabilities: MobileCapabilities = useMemo(
        () => resolveUserCapabilities(user),
        [user]
    );

    const canAccessModule = (moduleKey: keyof MobileModulePermissions | "home" | "communication" | "intake"): boolean => {
        if (capabilities.isAdmin) return true;
        if (moduleKey === "home") return true;
        if (moduleKey === "communication") return capabilities.modules.leads || capabilities.modules.contacts;
        if (moduleKey === "intake") return capabilities.modules.deals || capabilities.modules.leads || capabilities.modules.inventory;
        return Boolean(capabilities.modules[moduleKey]);
    };

    const canRentalField = (capKey: keyof RentalFieldCapabilities): boolean => {
        if (capabilities.isAdmin) return true;
        return Boolean(capabilities.rentalField[capKey]);
    };

    return {
        isAdmin: capabilities.isAdmin,
        capabilities,
        canAccessModule,
        canRentalField,
    };
}
