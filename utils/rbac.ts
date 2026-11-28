export interface RentalFieldCapabilities {
    view: boolean;
    inspections: boolean;
    mandatesConsent: boolean;
    visitTours: boolean;
    handovers: boolean;
    incentives: boolean;
    contactReveal: boolean;
}

export interface MobileModulePermissions {
    leads: boolean;
    deals: boolean;
    contacts: boolean;
    companies: boolean;
    inventory: boolean;
    projects: boolean;
    activities: boolean;
    bookings: boolean;
    marketing: boolean;
    reports: boolean;
    matching: boolean;
    rentals: boolean;
}

export interface MobileCapabilities {
    isAdmin: boolean;
    modules: MobileModulePermissions;
    rentalField: RentalFieldCapabilities;
}

export const FULL_ADMIN_CAPABILITIES: MobileCapabilities = {
    isAdmin: true,
    modules: {
        leads: true,
        deals: true,
        contacts: true,
        companies: true,
        inventory: true,
        projects: true,
        activities: true,
        bookings: true,
        marketing: true,
        reports: true,
        matching: true,
        rentals: true,
    },
    rentalField: {
        view: true,
        inspections: true,
        mandatesConsent: true,
        visitTours: true,
        handovers: true,
        incentives: true,
        contactReveal: true,
    },
};

const RENTAL_FIELD_KEYS: (keyof RentalFieldCapabilities)[] = [
    "view",
    "inspections",
    "mandatesConsent",
    "visitTours",
    "handovers",
    "incentives",
    "contactReveal",
];

export function isAdminUser(user: any): boolean {
    if (!user) return false;
    if (user.isAdmin === true || user.mobileCapabilities?.isAdmin === true) return true;
    const roleName =
        typeof user.role === "string"
            ? user.role
            : user.role?.name || "";
    const email = String(user.email || "").toLowerCase();
    return (
        email === "bharatproperties570@gmail.com" ||
        user.dataScope === "all" ||
        user.role?.defaultDataScope === "all" ||
        /(^|\s)(super\s*admin|admin|administrator|director|owner)(\s|$)/i.test(String(roleName))
    );
}

export function resolveUserCapabilities(user: any): MobileCapabilities {
    if (!user) {
        return {
            isAdmin: false,
            modules: {
                leads: false,
                deals: false,
                contacts: false,
                companies: false,
                inventory: false,
                projects: false,
                activities: false,
                bookings: false,
                marketing: false,
                reports: false,
                matching: false,
                rentals: false,
            },
            rentalField: {
                view: false,
                inspections: false,
                mandatesConsent: false,
                visitTours: false,
                handovers: false,
                incentives: false,
                contactReveal: false,
            },
        };
    }

    if (isAdminUser(user)) {
        return FULL_ADMIN_CAPABILITIES;
    }

    if (user.mobileCapabilities?.modules && user.mobileCapabilities?.rentalField) {
        return {
            isAdmin: false,
            modules: { ...FULL_ADMIN_CAPABILITIES.modules, ...user.mobileCapabilities.modules },
            rentalField: { ...FULL_ADMIN_CAPABILITIES.rentalField, ...user.mobileCapabilities.rentalField },
        };
    }

    const ma = user.role?.moduleAccess || {};
    const rentals = ma.rentals || {};
    const rf = ma.rentalField || {};
    const hasExplicit =
        rf &&
        typeof rf === "object" &&
        (rf.configured === true || RENTAL_FIELD_KEYS.some((k) => rf[k] === true));

    const rentalField: RentalFieldCapabilities = hasExplicit
        ? {
              view: Boolean(
                  rf.view ||
                      rf.inspections ||
                      rf.mandatesConsent ||
                      rf.visitTours ||
                      rf.handovers ||
                      rf.incentives
              ),
              inspections: Boolean(rf.inspections),
              mandatesConsent: Boolean(rf.mandatesConsent),
              visitTours: Boolean(rf.visitTours),
              handovers: Boolean(rf.handovers),
              incentives: Boolean(rf.incentives),
              contactReveal: Boolean(rf.contactReveal),
          }
        : {
              view: Boolean(rentals.view),
              inspections: Boolean(rentals.view && (rentals.create || rentals.edit)),
              mandatesConsent: Boolean(rentals.view && rentals.edit),
              visitTours: Boolean(rentals.view && (rentals.create || rentals.edit)),
              handovers: Boolean(rentals.view && (rentals.create || rentals.edit)),
              incentives: Boolean(rentals.view),
              contactReveal: Boolean(
                  (rentals.view && (rentals.create || rentals.edit || rentals.approve)) ||
                      user.role?.approvalRights?.approveDeal
              ),
          };

    return {
        isAdmin: false,
        modules: {
            leads: Boolean(ma.leads?.view),
            deals: Boolean(ma.deals?.view),
            contacts: Boolean(ma.contacts?.view),
            companies: Boolean(ma.companies?.view),
            inventory: Boolean(ma.inventory?.view),
            projects: Boolean(ma.projects?.view),
            activities: Boolean(ma.activities?.view),
            bookings: Boolean(ma.payments?.view || ma.deals?.view),
            marketing: Boolean(ma.campaigns?.view),
            reports: Boolean(ma.reports?.view),
            matching: Boolean(ma.matching?.view),
            rentals: Boolean(rentals.view || rentalField.view),
        },
        rentalField,
    };
}
