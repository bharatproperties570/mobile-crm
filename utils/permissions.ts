/**
 * Centralized Single-Org Mobile RBAC Evaluator (M12 / M16-R1)
 * Mirrors backend Role.moduleAccess, financialPermissions, approvalRights,
 * and resolveMobileCapabilities contracts.
 * Unknown/missing roles & modules fail closed for restricted UI access.
 * Server authorization always remains authoritative.
 */

export type CrmModule =
  | 'index'
  | 'leads'
  | 'deals'
  | 'contacts'
  | 'companies'
  | 'inventory'
  | 'projects'
  | 'activities'
  | 'bookings'
  | 'marketing'
  | 'communication'
  | 'intake'
  | 'reports'
  | 'matching'
  | 'rentals';

export type PermissionAction = 'view' | 'create' | 'edit' | 'delete' | 'approve';

export type RentalFieldCapability =
  | 'view'
  | 'inspections'
  | 'mandatesConsent'
  | 'visitTours'
  | 'handovers'
  | 'incentives'
  | 'contactReveal'
  | 'searchMatch'
  | 'tenancies'
  | 'settlements'
  | 'agreementsCompliance';

const KNOWN_MODULES = new Set<string>([
  'index',
  'leads',
  'deals',
  'contacts',
  'companies',
  'inventory',
  'projects',
  'activities',
  'bookings',
  'marketing',
  'communication',
  'intake',
  'reports',
  'matching',
  'rentals',
]);

const KNOWN_ACTIONS = new Set<string>(['view', 'create', 'edit', 'delete', 'approve']);

const KNOWN_RENTAL_CAPS = new Set<string>([
  'view',
  'inspections',
  'mandatesConsent',
  'visitTours',
  'handovers',
  'incentives',
  'contactReveal',
  'searchMatch',
  'tenancies',
  'settlements',
  'agreementsCompliance',
]);

/**
 * Matches backend isElevatedAdminUser / permission.service admin resolution
 * without introducing multi-tenant abstractions.
 */
export function isAdminUser(user: any): boolean {
  if (!user || typeof user !== 'object') return false;
  if (
    user.isAdmin === true ||
    user.mobileCapabilities?.isAdmin === true ||
    user.isSuperAdmin === true ||
    user.isSystemOwner === true ||
    user.dataScope === 'all'
  ) {
    return true;
  }

  const roleObj = user.role && typeof user.role === 'object' ? user.role : null;
  if (roleObj?.defaultDataScope === 'all') {
    return true;
  }

  const roleName =
    typeof user.role === 'string'
      ? user.role
      : roleObj?.name || user.roleName || '';
  return /^(admin|super\s*admin|system\s*admin|system\s*owner|owner|administrator)$/i.test(
    String(roleName).trim()
  );
}

function readRoleModuleFlag(
  roleObj: Record<string, any>,
  module: CrmModule,
  action: PermissionAction
): boolean | undefined {
  const moduleAccess =
    roleObj?.moduleAccess && typeof roleObj.moduleAccess === 'object'
      ? roleObj.moduleAccess
      : undefined;
  if (!moduleAccess) return undefined;

  if (module === 'bookings') {
    if (action === 'approve') {
      const fin = roleObj.financialPermissions?.approvePayment;
      const dealAppr = roleObj.approvalRights?.approveDeal;
      if (fin === undefined && dealAppr === undefined) return undefined;
      return Boolean(fin || dealAppr);
    }
    if (action === 'view') {
      const hasAnyKey =
        moduleAccess.payments?.view !== undefined ||
        moduleAccess.deals?.view !== undefined ||
        moduleAccess.rentals?.view !== undefined ||
        moduleAccess.commission?.view !== undefined;
      if (!hasAnyKey) return undefined;
      return Boolean(
        moduleAccess.payments?.view ||
          moduleAccess.deals?.view ||
          moduleAccess.rentals?.view ||
          moduleAccess.commission?.view
      );
    }
    const payVal = moduleAccess.payments?.[action];
    const dealVal = moduleAccess.deals?.[action];
    if (payVal === undefined && dealVal === undefined) return undefined;
    return Boolean(payVal || dealVal);
  }

  if (module === 'marketing') {
    const campVal = moduleAccess.campaigns?.[action];
    if (campVal === undefined) return undefined;
    return Boolean(campVal);
  }

  if (module === 'communication') {
    if (action === 'delete' || action === 'approve') {
      const actDel = moduleAccess.activities?.[action];
      return actDel === undefined ? undefined : Boolean(actDel);
    }
    const actVal = moduleAccess.activities?.[action];
    const leadVal = moduleAccess.leads?.[action];
    if (actVal === undefined && leadVal === undefined) return undefined;
    return Boolean(actVal || leadVal);
  }

  if (module === 'intake') {
    if (action === 'delete' || action === 'approve') {
      return false;
    }
    const leadVal = moduleAccess.leads?.[action];
    return leadVal === undefined ? undefined : Boolean(leadVal);
  }

  if (module === 'deals' && action === 'approve') {
    const dealAppr = roleObj.approvalRights?.approveDeal;
    return dealAppr === undefined ? undefined : Boolean(dealAppr);
  }

  const modObj = moduleAccess[module];
  if (!modObj || typeof modObj !== 'object') return undefined;
  return modObj[action] === undefined ? undefined : Boolean(modObj[action]);
}

/**
 * Evaluate module/action permissions strictly from backend role & mobileCapabilities.
 * Unknown modules, unknown actions, missing roles, and partial permission definitions
 * fail closed (return false) for restricted CRM modules.
 */
export function hasModulePermission(
  user: any,
  module: CrmModule,
  action: PermissionAction = 'view'
): boolean {
  if (!user || typeof user !== 'object') return false;
  if (!KNOWN_MODULES.has(module) || !KNOWN_ACTIONS.has(action)) return false;

  // Authenticated users always retain Dashboard Home read access
  if (module === 'index') return action === 'view';

  if (isAdminUser(user)) return true;

  const roleObj = user.role && typeof user.role === 'object' ? user.role : undefined;
  if (roleObj) {
    const roleFlag = readRoleModuleFlag(roleObj, module, action);
    if (roleFlag !== undefined) return roleFlag;
  }

  const capModules = user?.mobileCapabilities?.modules;
  if (capModules && typeof capModules === 'object' && action === 'view') {
    if (module === 'communication') {
      if (capModules.activities !== undefined || capModules.leads !== undefined) {
        return Boolean(capModules.activities || capModules.leads);
      }
      return false;
    }
    if (module === 'intake') {
      return capModules.leads !== undefined ? Boolean(capModules.leads) : false;
    }
    if (capModules[module] !== undefined) {
      return Boolean(capModules[module]);
    }
  }

  // Fail closed when role or permission definition is missing/incomplete
  return false;
}

export function canAccessTab(user: any, tabName: string): boolean {
  if (!user) return false;
  if (tabName === 'rental-field') {
    return hasModulePermission(user, 'rentals', 'view') || hasRentalCapability(user, 'view');
  }
  if (tabName === 'accounts') {
    return (
      hasModulePermission(user, 'bookings', 'view') ||
      hasModulePermission(user, 'rentals', 'view') ||
      hasRentalCapability(user, 'settlements') ||
      hasRentalCapability(user, 'view')
    );
  }
  if (!KNOWN_MODULES.has(tabName)) return false;
  return hasModulePermission(user, tabName as CrmModule, 'view');
}

export function hasRentalCapability(
  user: any,
  capability: RentalFieldCapability
): boolean {
  if (!user || typeof user !== 'object') return false;
  if (!KNOWN_RENTAL_CAPS.has(capability)) return false;

  const roleObj = user.role && typeof user.role === 'object' ? user.role : null;
  const roleName = typeof user.role === 'string' ? user.role : roleObj?.name || user.roleName || '';
  const isStrictRoleAdmin =
    user.isSuperAdmin === true ||
    user.isSystemOwner === true ||
    /^(super\s*admin|system\s*admin|system\s*owner|admin|administrator|owner)$/i.test(String(roleName).trim());

  // Respect explicit backend role deny on moduleAccess.rentals unless true admin
  if (!isStrictRoleAdmin && roleObj?.moduleAccess?.rentals?.view === false) {
    return false;
  }

  // Respect explicit server-computed mobileCapabilities.rentalField flag when present
  const fieldCaps = user?.mobileCapabilities?.rentalField;
  if (fieldCaps && typeof fieldCaps[capability] === 'boolean' && !isStrictRoleAdmin) {
    return fieldCaps[capability];
  }

  // Fallback mapping for expanded SaaS rental screens using standard CRM rental permissions
  if (['searchMatch', 'tenancies', 'agreementsCompliance'].includes(capability)) {
    if (isAdminUser(user) || hasModulePermission(user, 'rentals', 'view')) {
      return true;
    }
    return Boolean(fieldCaps?.view || fieldCaps?.visitTours);
  }
  if (capability === 'settlements') {
    if (
      isAdminUser(user) ||
      hasModulePermission(user, 'rentals', 'approve') ||
      hasModulePermission(user, 'rentals', 'view') ||
      Boolean(roleObj?.financialPermissions?.approvePayment)
    ) {
      return true;
    }
    return Boolean(fieldCaps?.view || fieldCaps?.incentives);
  }

  if (isAdminUser(user)) return true;
  return Boolean(fieldCaps?.[capability]);
}
