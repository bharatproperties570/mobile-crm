import { useCallback, useMemo } from 'react';
import { useAuthOptional } from '../context/AuthContext';
import {
  canAccessTab,
  CrmModule,
  hasModulePermission,
  hasRentalCapability,
  isAdminUser,
  PermissionAction,
  RentalFieldCapability,
} from '../utils/permissions';

export function usePermissions() {
  const user = (typeof useAuthOptional === 'function' ? useAuthOptional()?.user : null) ?? null;

  const isAdmin = useMemo(() => isAdminUser(user), [user]);

  const can = useCallback(
    (module: CrmModule, action: PermissionAction = 'view') =>
      hasModulePermission(user, module, action),
    [user]
  );

  const canView = useCallback((module: CrmModule) => can(module, 'view'), [can]);
  const canCreate = useCallback((module: CrmModule) => can(module, 'create'), [can]);
  const canEdit = useCallback((module: CrmModule) => can(module, 'edit'), [can]);
  const canDelete = useCallback((module: CrmModule) => can(module, 'delete'), [can]);
  const canApprove = useCallback((module: CrmModule) => can(module, 'approve'), [can]);

  const canShowTab = useCallback(
    (tabName: string) => canAccessTab(user, tabName),
    [user]
  );

  const hasRentalCap = useCallback(
    (capability: RentalFieldCapability) => hasRentalCapability(user, capability),
    [user]
  );

  return {
    isAdmin,
    can,
    canView,
    canCreate,
    canEdit,
    canDelete,
    canApprove,
    canAccessTab: canShowTab,
    hasRentalCapability: hasRentalCap,
  };
}
