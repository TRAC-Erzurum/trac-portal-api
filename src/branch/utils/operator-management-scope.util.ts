export type OperatorManagementScope = {
  actorIsSuperAdmin: boolean;
  /** The actor's approved admin or president memberships. */
  actorLeadership: { branchId: string; isHeadquarters: boolean }[];
  /** Branches where the target operator has an approved or pending membership. */
  targetBranchIds: string[];
};

/**
 * Who may edit, delete or reset the password of an operator: super admin, a
 * headquarters admin or president, or an admin or president of a branch where
 * the operator has an approved or pending membership. An operator with no
 * membership is managed by super admin and headquarters leaders only.
 */
export function canManageOperator({
  actorIsSuperAdmin,
  actorLeadership,
  targetBranchIds,
}: OperatorManagementScope): boolean {
  if (actorIsSuperAdmin) return true;
  if (actorLeadership.some((m) => m.isHeadquarters)) return true;
  const targetBranches = new Set(targetBranchIds);
  return actorLeadership.some((m) => targetBranches.has(m.branchId));
}
