import { OwnerType } from '../enums/owner-type.enum';

export type EquipmentOwnership = {
  ownerType: OwnerType;
  operatorId?: string | null;
  branchId?: string | null;
};

export type EquipmentActor = {
  isSuperAdmin: boolean;
  operatorId?: string | null;
};

/**
 * Who may create, change or see hidden equipment: super admin, the owning
 * operator, or a branch leader of the owning branch.
 */
export async function canManageEquipment(
  equipment: EquipmentOwnership,
  actor: EquipmentActor,
  leadsBranch: (branchId: string) => Promise<boolean>,
): Promise<boolean> {
  if (actor.isSuperAdmin) return true;

  if (equipment.ownerType === OwnerType.OPERATOR) {
    return (
      !!equipment.operatorId &&
      !!actor.operatorId &&
      equipment.operatorId === actor.operatorId
    );
  }

  if (equipment.ownerType === OwnerType.BRANCH && equipment.branchId) {
    return leadsBranch(equipment.branchId);
  }

  return false;
}
