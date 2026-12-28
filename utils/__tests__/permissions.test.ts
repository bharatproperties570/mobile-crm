import {
  canAccessTab,
  hasModulePermission,
  hasRentalCapability,
  isAdminUser,
} from '../permissions';

describe('Centralized Single-Org RBAC Evaluator (M12 / M16-R1 Fail-Closed)', () => {
  it('recognizes all backend-aligned admin users and grants full access without multi-tenancy', () => {
    const adminVariants = [
      { _id: 'u1', isAdmin: true, role: { name: 'Admin' } },
      { _id: 'u2', mobileCapabilities: { isAdmin: true } },
      { _id: 'u3', role: { name: 'Super Admin' } },
      { _id: 'u4', role: { name: 'Sales Head', defaultDataScope: 'all' } },
      { _id: 'u5', isSystemOwner: true, role: { name: 'Owner' } },
    ];

    for (const admin of adminVariants) {
      expect(isAdminUser(admin)).toBe(true);
      expect(hasModulePermission(admin, 'deals', 'delete')).toBe(true);
      expect(hasModulePermission(admin, 'marketing', 'approve')).toBe(true);
      expect(canAccessTab(admin, 'bookings')).toBe(true);
      expect(hasRentalCapability(admin, 'contactReveal')).toBe(true);
    }
  });

  it('fails closed on missing/unauthenticated user, missing role payload, and unknown modules/actions', () => {
    expect(hasModulePermission(null, 'leads', 'view')).toBe(false);
    expect(hasModulePermission(undefined, 'index', 'view')).toBe(false);
    expect(canAccessTab(null, 'index')).toBe(false);

    const noRoleUser = { _id: 'u-no-role', name: 'Unhydrated User' };
    expect(isAdminUser(noRoleUser)).toBe(false);
    // Home Dashboard remains accessible for authenticated sessions, restricted modules fail closed
    expect(canAccessTab(noRoleUser, 'index')).toBe(true);
    expect(hasModulePermission(noRoleUser, 'index', 'delete')).toBe(false);
    expect(hasModulePermission(noRoleUser, 'leads', 'view')).toBe(false);
    expect(hasModulePermission(noRoleUser, 'deals', 'view')).toBe(false);
    expect(hasModulePermission(noRoleUser, 'bookings', 'view')).toBe(false);
    expect(hasModulePermission(noRoleUser, 'marketing', 'view')).toBe(false);
    expect(hasModulePermission(noRoleUser, 'leads', 'delete')).toBe(false);

    // Unknown module/action/rental capability always rejected even for admin
    const admin = { _id: 'u1', isAdmin: true };
    expect(hasModulePermission(admin, 'nonexistent_module' as any, 'view')).toBe(false);
    expect(hasModulePermission(admin, 'leads', 'destroy_all' as any)).toBe(false);
    expect(canAccessTab(admin, 'secret_admin_tab')).toBe(false);
    expect(hasRentalCapability(admin, 'unknown_cap' as any)).toBe(false);
  });

  it('fails closed on incomplete Role.moduleAccess payloads', () => {
    const incompleteUser = {
      _id: 'u-incomplete',
      isAdmin: false,
      role: {
        name: 'Caller',
        moduleAccess: {
          leads: { view: true },
        },
      },
    };

    expect(hasModulePermission(incompleteUser, 'leads', 'view')).toBe(true);
    expect(hasModulePermission(incompleteUser, 'leads', 'create')).toBe(false);
    expect(hasModulePermission(incompleteUser, 'leads', 'delete')).toBe(false);
    expect(hasModulePermission(incompleteUser, 'deals', 'view')).toBe(false);
    expect(hasModulePermission(incompleteUser, 'bookings', 'view')).toBe(false);
    expect(hasModulePermission(incompleteUser, 'marketing', 'view')).toBe(false);
    expect(hasRentalCapability(incompleteUser, 'contactReveal')).toBe(false);
  });

  it('enforces granular Role.moduleAccess, financialPermissions, approvalRights & rentalField', () => {
    const salesUser = {
      _id: 'u2',
      isAdmin: false,
      role: {
        name: 'Sales Executive',
        moduleAccess: {
          leads: { view: true, create: true, edit: true, delete: false },
          deals: { view: true, create: false, edit: false, delete: false },
          payments: { view: false, create: false },
          campaigns: { view: false },
          projects: { view: false },
          activities: { view: true },
        },
        approvalRights: { approveDeal: true },
        financialPermissions: { approvePayment: false },
      },
      mobileCapabilities: {
        isAdmin: false,
        modules: {
          leads: true,
          deals: true,
          bookings: true,
          marketing: false,
          projects: false,
        },
        rentalField: {
          view: true,
          inspections: true,
          mandatesConsent: false,
          visitTours: true,
          handovers: false,
          incentives: true,
          contactReveal: false,
        },
      },
    };

    expect(isAdminUser(salesUser)).toBe(false);
    expect(hasModulePermission(salesUser, 'leads', 'create')).toBe(true);
    expect(hasModulePermission(salesUser, 'leads', 'delete')).toBe(false);
    expect(hasModulePermission(salesUser, 'deals', 'approve')).toBe(true);
    expect(hasModulePermission(salesUser, 'bookings', 'view')).toBe(true);
    expect(hasModulePermission(salesUser, 'bookings', 'approve')).toBe(true);
    expect(hasModulePermission(salesUser, 'marketing', 'view')).toBe(false);
    expect(canAccessTab(salesUser, 'marketing')).toBe(false);
    expect(canAccessTab(salesUser, 'projects')).toBe(false);
    expect(canAccessTab(salesUser, 'leads')).toBe(true);
    expect(canAccessTab(salesUser, 'index')).toBe(true);
    expect(canAccessTab(salesUser, 'rental-field')).toBe(true);
    expect(hasRentalCapability(salesUser, 'view')).toBe(true);
    expect(hasRentalCapability(salesUser, 'inspections')).toBe(true);
    expect(hasRentalCapability(salesUser, 'contactReveal')).toBe(false);

    const noRentalUser = {
      _id: 'u3',
      isAdmin: false,
      role: { name: 'Caller', moduleAccess: { leads: { view: true }, rentals: { view: false } } },
      mobileCapabilities: { rentalField: { view: false } },
    };
    expect(canAccessTab(noRentalUser, 'rental-field')).toBe(false);
    expect(canAccessTab({ _id: 'u-none' }, 'rental-field')).toBe(false);
  });
});
