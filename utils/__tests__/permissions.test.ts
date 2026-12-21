import {
  canAccessTab,
  hasModulePermission,
  hasRentalCapability,
  isAdminUser,
} from '../permissions';

describe('Centralized Single-Org RBAC Evaluator (M12)', () => {
  it('grants full access to admin users without multi-tenant fields', () => {
    const admin = { _id: 'u1', isAdmin: true, role: { name: 'Admin' } };
    expect(isAdminUser(admin)).toBe(true);
    expect(hasModulePermission(admin, 'deals', 'delete')).toBe(true);
    expect(hasModulePermission(admin, 'marketing', 'approve')).toBe(true);
    expect(canAccessTab(admin, 'bookings')).toBe(true);
    expect(hasRentalCapability(admin, 'contactReveal')).toBe(true);
  });

  it('enforces granular Role.moduleAccess restrictions for non-admin agents', () => {
    const salesUser = {
      _id: 'u2',
      isAdmin: false,
      role: {
        name: 'Sales Executive',
        moduleAccess: {
          leads: { view: true, create: true, edit: true, delete: false },
          deals: { view: true, create: false, edit: false, delete: false },
          payments: { view: false },
          campaigns: { view: false },
          projects: { view: false },
          activities: { view: true },
        },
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
          contactReveal: false,
        },
      },
    };

    expect(isAdminUser(salesUser)).toBe(false);
    expect(hasModulePermission(salesUser, 'leads', 'create')).toBe(true);
    expect(hasModulePermission(salesUser, 'leads', 'delete')).toBe(false);
    expect(hasModulePermission(salesUser, 'marketing', 'view')).toBe(false);
    expect(canAccessTab(salesUser, 'marketing')).toBe(false);
    expect(canAccessTab(salesUser, 'projects')).toBe(false);
    expect(canAccessTab(salesUser, 'leads')).toBe(true);
    expect(canAccessTab(salesUser, 'index')).toBe(true);
    expect(hasRentalCapability(salesUser, 'view')).toBe(true);
    expect(hasRentalCapability(salesUser, 'contactReveal')).toBe(false);
  });

  it('never grants delete/approve on partial legacy user profiles without explicit capability', () => {
    const partialUser = { _id: 'u3', name: 'Legacy Agent' };
    expect(hasModulePermission(partialUser, 'leads', 'view')).toBe(true);
    expect(hasModulePermission(partialUser, 'leads', 'delete')).toBe(false);
    expect(hasModulePermission(partialUser, 'deals', 'approve')).toBe(false);
    expect(hasModulePermission(null, 'leads', 'view')).toBe(false);
  });
});
