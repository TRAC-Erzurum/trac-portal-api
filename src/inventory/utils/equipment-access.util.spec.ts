import { OwnerType } from '../enums/owner-type.enum';
import { canManageEquipment } from './equipment-access.util';

const leadsBranch = (allowed: string[]) =>
  jest.fn((branchId: string) => Promise.resolve(allowed.includes(branchId)));

describe('canManageEquipment', () => {
  const operatorItem = { ownerType: OwnerType.OPERATOR, operatorId: 'op1' };
  const branchItem = { ownerType: OwnerType.BRANCH, branchId: 'b1' };

  it('allows super admin for any owner', async () => {
    const actor = { isSuperAdmin: true, operatorId: 'other' };
    await expect(
      canManageEquipment(operatorItem, actor, leadsBranch([])),
    ).resolves.toBe(true);
    await expect(
      canManageEquipment(branchItem, actor, leadsBranch([])),
    ).resolves.toBe(true);
  });

  it('allows only the owning operator for operator equipment', async () => {
    await expect(
      canManageEquipment(
        operatorItem,
        { isSuperAdmin: false, operatorId: 'op1' },
        leadsBranch([]),
      ),
    ).resolves.toBe(true);
    await expect(
      canManageEquipment(
        operatorItem,
        { isSuperAdmin: false, operatorId: 'op2' },
        leadsBranch([]),
      ),
    ).resolves.toBe(false);
  });

  it('refuses operator equipment without an operator on either side', async () => {
    await expect(
      canManageEquipment(
        { ownerType: OwnerType.OPERATOR },
        { isSuperAdmin: false },
        leadsBranch([]),
      ),
    ).resolves.toBe(false);
  });

  it('allows only branch leaders of the owning branch for branch equipment', async () => {
    const actor = { isSuperAdmin: false, operatorId: 'op1' };
    await expect(
      canManageEquipment(branchItem, actor, leadsBranch(['b1'])),
    ).resolves.toBe(true);
    await expect(
      canManageEquipment(branchItem, actor, leadsBranch(['b2'])),
    ).resolves.toBe(false);
  });
});
