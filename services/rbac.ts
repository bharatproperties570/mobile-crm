export type AppMode = 'classic' | 'field' | 'both';

export type MobileModuleKey =
    | 'leads'
    | 'deals'
    | 'contacts'
    | 'companies'
    | 'inventory'
    | 'projects'
    | 'activities'
    | 'bookings'
    | 'marketing'
    | 'reports'
    | 'matching'
    | 'rentals';

export type RentalFieldKey =
    | 'view'
    | 'inspections'
    | 'mandatesConsent'
    | 'visitTours'
    | 'handovers'
    | 'incentives'
    | 'contactReveal';

export interface MobileCapabilities {
    isAdmin: boolean;
    modules: Record<MobileModuleKey, boolean>;
    rentalField: Record<RentalFieldKey, boolean>;
}

const ALL_MODULE_KEYS: MobileModuleKey[] = [
    'leads',
    'deals',
    'contacts',
    'companies',
    'inventory',
    'projects',
    'activities',
    'bookings',
    'marketing',
    'reports',
    'matching',
    'rentals',
];

const ALL_RENTAL_FIELD_KEYS: RentalFieldKey[] = [
    'view',
    'inspections',
    'mandatesConsent',
    'visitTours',
    'handovers',
    'incentives',
    'contactReveal',
];

const ADMIN_ROLE_NAMES = new Set([
    'admin',
    'super admin',
    'superadmin',
    'administrator',
    'system admin',
    'owner',
]);

export function createFullCapabilities(isAdmin = true): MobileCapabilities {
    const modules = {} as Record<MobileModuleKey, boolean>;
    for (const k of ALL_MODULE_KEYS) modules[k] = true;
    const rentalField = {} as Record<RentalFieldKey, boolean>;
    for (const k of ALL_RENTAL_FIELD_KEYS) rentalField[k] = true;
    return { isAdmin, modules, rentalField };
}

export function createEmptyCapabilities(): MobileCapabilities {
    const modules = {} as Record<MobileModuleKey, boolean>;
    for (const k of ALL_MODULE_KEYS) modules[k] = false;
    const rentalField = {} as Record<RentalFieldKey, boolean>;
    for (const k of ALL_RENTAL_FIELD_KEYS) rentalField[k] = false;
    return { isAdmin: false, modules, rentalField };
}

export function isElevatedAdmin(user: any): boolean {
    if (!user) return false;
    if (user.isAdmin === true || user.mobileCapabilities?.isAdmin === true) return true;
    const roleObj = user.role;
    const roleName =
        typeof roleObj === 'string'
            ? roleObj.trim().toLowerCase()
            : String(roleObj?.name || '').trim().toLowerCase();
    if (roleObj?.isSystemRole === true) return true;
    if (ADMIN_ROLE_NAMES.has(roleName)) return true;
    if (typeof user.email === 'string' && user.email.toLowerCase().startsWith('admin@')) return true;
    return false;
}

export function resolveEffectiveCapabilities(user: any): MobileCapabilities {
    if (!user) return createEmptyCapabilities();
    if (isElevatedAdmin(user)) {
        return createFullCapabilities(true);
    }

    const serverCaps = user.mobileCapabilities;
    if (serverCaps && serverCaps.modules && serverCaps.rentalField) {
        const normalized = createEmptyCapabilities();
        normalized.isAdmin = Boolean(serverCaps.isAdmin);
        for (const key of ALL_MODULE_KEYS) {
            normalized.modules[key] = Boolean(serverCaps.modules[key]);
        }
        for (const key of ALL_RENTAL_FIELD_KEYS) {
            normalized.rentalField[key] = Boolean(serverCaps.rentalField[key]);
        }
        return normalized;
    }

    // Fallback derivation from populated user.role.moduleAccess when offline/legacy login payload
    const modAccess = user.role?.moduleAccess || {};
    const caps = createEmptyCapabilities();

    const checkMod = (entry: any) =>
        Boolean(entry && (entry.view || entry.create || entry.edit || entry.delete || entry.approve));

    for (const key of ALL_MODULE_KEYS) {
        caps.modules[key] = checkMod(modAccess[key]);
    }

    const rentalMod = modAccess.rentals;
    const hasRentalView = Boolean(rentalMod?.view || rentalMod?.approve);
    const hasRentalEdit = Boolean(rentalMod?.edit || rentalMod?.create || rentalMod?.approve);
    const rf = rentalMod?.rentalField;

    if (rf && typeof rf === 'object') {
        caps.rentalField = {
            view: Boolean(rf.view ?? hasRentalView),
            inspections: Boolean(rf.inspections ?? hasRentalEdit),
            mandatesConsent: Boolean(rf.mandatesConsent ?? hasRentalEdit),
            visitTours: Boolean(rf.visitTours ?? hasRentalEdit),
            handovers: Boolean(rf.handovers ?? hasRentalEdit),
            incentives: Boolean(rf.incentives ?? hasRentalView),
            contactReveal: Boolean(rf.contactReveal ?? hasRentalView),
        };
    } else if (hasRentalView) {
        caps.rentalField = {
            view: true,
            inspections: hasRentalEdit,
            mandatesConsent: hasRentalEdit,
            visitTours: hasRentalEdit,
            handovers: hasRentalEdit,
            incentives: true,
            contactReveal: true,
        };
    }

    return caps;
}

export function hasModuleAccess(caps: MobileCapabilities, moduleKey: MobileModuleKey): boolean {
    if (caps.isAdmin) return true;
    return Boolean(caps.modules[moduleKey]);
}

export function hasRentalFieldAccess(caps: MobileCapabilities, fieldKey: RentalFieldKey): boolean {
    if (caps.isAdmin) return true;
    if (!caps.modules.rentals) return false;
    if (fieldKey === 'view') return Boolean(caps.rentalField.view);
    return Boolean(caps.rentalField.view && caps.rentalField[fieldKey]);
}

export function canUseFieldMode(caps: MobileCapabilities): boolean {
    return hasRentalFieldAccess(caps, 'view');
}

export function canUseClassicMode(caps: MobileCapabilities): boolean {
    if (caps.isAdmin) return true;
    return (
        caps.modules.leads ||
        caps.modules.deals ||
        caps.modules.contacts ||
        caps.modules.companies ||
        caps.modules.inventory ||
        caps.modules.projects ||
        caps.modules.activities ||
        caps.modules.bookings ||
        caps.modules.marketing
    );
}

export function resolveEffectiveAppMode(preferredMode: AppMode, caps: MobileCapabilities): AppMode {
    const fieldOk = canUseFieldMode(caps);
    const classicOk = canUseClassicMode(caps);

    if (!fieldOk && classicOk) return 'classic';
    if (fieldOk && !classicOk) return 'field';
    if (!fieldOk && !classicOk) return 'classic';
    return preferredMode;
}

export function isTabAllowed(
    tabName: string,
    caps: MobileCapabilities,
    effectiveMode: AppMode
): boolean {
    if (tabName === 'index') return true;
    if (tabName === 'rental-field') {
        return effectiveMode !== 'classic' && canUseFieldMode(caps);
    }

    // Classic CRM module tabs are hidden when operating strictly in Field Ops mode
    if (effectiveMode === 'field') return false;

    switch (tabName) {
        case 'leads':
            return hasModuleAccess(caps, 'leads');
        case 'deals':
            return hasModuleAccess(caps, 'deals');
        case 'bookings':
            return hasModuleAccess(caps, 'bookings');
        case 'activities':
            return hasModuleAccess(caps, 'activities');
        case 'communication':
            return (
                caps.isAdmin ||
                hasModuleAccess(caps, 'leads') ||
                hasModuleAccess(caps, 'contacts') ||
                hasModuleAccess(caps, 'activities')
            );
        case 'contacts':
            return hasModuleAccess(caps, 'contacts');
        case 'companies':
            return hasModuleAccess(caps, 'companies');
        case 'inventory':
            return hasModuleAccess(caps, 'inventory');
        case 'projects':
            return hasModuleAccess(caps, 'projects');
        case 'marketing':
            return hasModuleAccess(caps, 'marketing');
        case 'intake':
            return (
                caps.isAdmin ||
                hasModuleAccess(caps, 'leads') ||
                hasModuleAccess(caps, 'inventory') ||
                hasModuleAccess(caps, 'contacts')
            );
        default:
            return caps.isAdmin;
    }
}

export function buildAccessMatrixSummary(caps: MobileCapabilities): {
    allowedModules: string[];
    allowedRentalFeatures: string[];
} {
    const modLabels: Record<MobileModuleKey, string> = {
        leads: 'Leads',
        deals: 'Deals',
        contacts: 'Contacts',
        companies: 'Companies',
        inventory: 'Inventory',
        projects: 'Projects',
        activities: 'Activities',
        bookings: 'Bookings',
        marketing: 'Marketing',
        reports: 'Reports',
        matching: 'Matching',
        rentals: 'Rentals',
    };

    const rentalLabels: Record<RentalFieldKey, string> = {
        view: 'Field Command View',
        inspections: 'Physical Inspections',
        mandatesConsent: 'Mandate Consent & Heartbeat',
        visitTours: 'RM Visit Tours',
        handovers: 'Move-In / Out Handovers',
        incentives: 'Incentives Wallet',
        contactReveal: 'Audited Contact Reveal',
    };

    return {
        allowedModules: ALL_MODULE_KEYS.filter((k) => hasModuleAccess(caps, k)).map((k) => modLabels[k]),
        allowedRentalFeatures: ALL_RENTAL_FIELD_KEYS.filter((k) => hasRentalFieldAccess(caps, k)).map(
            (k) => rentalLabels[k]
        ),
    };
}
