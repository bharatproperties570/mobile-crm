/**
 * Centralized Single-Org Mobile RBAC Evaluator (M12)
 * Mirrors backend Role.moduleAccess and resolveMobileCapabilities contracts.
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
  | 'contactReveal';

/**
 * Matches backend elevated admin check without inventing multi-tenant roles.
 */
export function isAdminUser(user: any): boolean {
  if (!user || typeof user !== 'object') return false;
  if (user.isAdmin === true || user.mobileCapabilities?.isAdmin === true) {
    return true;
  }
  const roleName =
    typeof user.role === 'string'
      ? user.role
      : user.role?.name || user.roleName || '';
  if (/^(admin|super\s*admin|administrator)$/i.test(String(roleName).trim())) {
    return true;
  }
  return user.dataScope === 'all' && !user.role?.moduleAccess;
}

function readModuleAccessFlag(
  moduleAccess: Record<string, any>,
  module: CrmModule,
  action: PermissionAction
): boolean | undefined {
  if (!moduleAccess || typeof moduleAccess !== 'object') return undefined;

  if (module === 'bookings') {
    const payFlag = moduleAccess.payments?.[action];
    const dealFlag = moduleAccess.deals?.[action];
    const bookingFlag = moduleAccess.bookings?.[action];
    if (
      payFlag === undefined &&
      dealFlag === undefined &&
      bookingFlag === undefined
    ) {
      return undefined;
    }
    return Boolean(payFlag || dealFlag || bookingFlag);
  }

  if (module === 'marketing') {
    const campFlag = moduleAccess.campaigns?.[action];
    const mktFlag = moduleAccess.marketing?.[action];
    if (campFlag === undefined && mktFlag === undefined) return undefined;
    return Boolean(campFlag || mktFlag);
  }

  if (module === 'communication') {
    const actFlag = moduleAccess.activities?.[action];
    const leadFlag = moduleAccess.leads?.[action];
    if (actFlag === undefined && leadFlag === undefined) return undefined;
    return Boolean(actFlag || leadFlag);
  }

  if (module === 'intake') {
    const leadFlag = moduleAccess.leads?.[action];
    const actFlag = moduleAccess.activities?.[action];
    if (leadFlag === undefined && actFlag === undefined) return undefined;
    return Boolean(leadFlag || actFlag);
  }

  const modObj = moduleAccess[module];
  if (!modObj || typeof modObj !== 'object') return undefined;
  return modObj[action] === undefined ? undefined : Boolean(modObj[action]);
}

/**
 * Evaluate module/action permissions strictly from backend user.mobileCapabilities
 * and user.role.moduleAccess payloads.
 */
export function hasModulePermission(
  user: any,
  module: CrmModule,
  action: PermissionAction = 'view'
): boolean {
  if (!user) return false;
  if (module === 'index') return action === 'view';
  if (isAdminUser(user)) return true;

  const moduleAccess =
    user?.role && typeof user.role === 'object' ? user.role.moduleAccess : undefined;
  if (moduleAccess) {
    const flag = readModuleAccessFlag(moduleAccess, module, action);
    if (flag !== undefined) return flag;
  }

  const capModules = user?.mobileCapabilities?.modules;
  if (capModules && typeof capModules === 'object' && action === 'view') {
    if (module === 'communication' || module === 'intake') {
      return Boolean(capModules.leads || capModules.activities);
    }
    if (capModules[module] !== undefined) {
      return Boolean(capModules[module]);
    }
  }

  // Never grant destructive delete/approve client-side without explicit server capability
  if (action === 'delete' || action === 'approve') {
    return false;
  }

  // Conservative fallback while /auth/me hydrates full role payload on legacy cached sessions
  return action === 'view';
}

export function canAccessTab(user: any, tabName: string): boolean {
  if (!user) return false;
  const knownTabs: Record<string, CrmModule> = {
    index: 'index',
    leads: 'leads',
    deals: 'deals',
    bookings: 'bookings',
    activities: 'activities',
    communication: 'communication',
    contacts: 'contacts',
    companies: 'companies',
    inventory: 'inventory',
    projects: 'projects',
    marketing: 'marketing',
    intake: 'intake',
  };
  const mapped = knownTabs[tabName];
  if (!mapped) return false;
  return hasModulePermission(user, mapped, 'view');
}

export function hasRentalCapability(
  user: any,
  capability: RentalFieldCapability
): boolean {
  if (!user) return false;
  if (isAdminUser(user)) return true;
  return Boolean(user?.mobileCapabilities?.rentalField?.[capability]);
}
