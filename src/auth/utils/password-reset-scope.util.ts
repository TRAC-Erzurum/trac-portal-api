import { BranchRole, effectiveRoleRank, GlobalRole } from '../enums/role.enum';

type ApprovedMembership = { branchId: string; role: BranchRole };

export type PasswordResetScope = {
  actor: {
    userId: string;
    isSuperAdmin: boolean;
    memberships: ApprovedMembership[];
  };
  owner: {
    userId?: string;
    isSuperAdmin: boolean;
    memberships: ApprovedMembership[];
  };
};

/**
 * Who may approve or reject a password reset request. Nobody processes their
 * own. Otherwise: super admin, or a president/admin of a branch the owner
 * belongs to, whose role there outranks every role the owner holds (the
 * password is account-wide).
 */
export function canProcessPasswordReset({
  actor,
  owner,
}: PasswordResetScope): boolean {
  if (actor.userId === owner.userId) return false;
  if (actor.isSuperAdmin) return true;
  if (owner.isSuperAdmin) return false;

  const ownerRank = Math.max(
    effectiveRoleRank(GlobalRole.GUEST),
    ...owner.memberships.map((m) => effectiveRoleRank(m.role)),
  );
  const ownerBranchIds = new Set(owner.memberships.map((m) => m.branchId));

  return actor.memberships.some(
    (m) =>
      (m.role === BranchRole.PRESIDENT || m.role === BranchRole.ADMIN) &&
      ownerBranchIds.has(m.branchId) &&
      effectiveRoleRank(m.role) > ownerRank,
  );
}
