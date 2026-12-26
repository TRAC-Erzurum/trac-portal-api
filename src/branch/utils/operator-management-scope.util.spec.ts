import { canManageOperator } from './operator-management-scope.util';

const leads = (branchId: string, isHeadquarters = false) => ({
  branchId,
  isHeadquarters,
});

describe('canManageOperator', () => {
  it('allows super admin, even for an operator without memberships', () => {
    expect(
      canManageOperator({
        actorIsSuperAdmin: true,
        actorLeadership: [],
        targetBranchIds: [],
      }),
    ).toBe(true);
  });

  it('allows headquarters leaders for any operator', () => {
    expect(
      canManageOperator({
        actorIsSuperAdmin: false,
        actorLeadership: [leads('hq', true)],
        targetBranchIds: [],
      }),
    ).toBe(true);
  });

  it('allows a leader of a branch the operator belongs to', () => {
    expect(
      canManageOperator({
        actorIsSuperAdmin: false,
        actorLeadership: [leads('a')],
        targetBranchIds: ['b', 'a'],
      }),
    ).toBe(true);
  });

  it('refuses a leader of another branch', () => {
    expect(
      canManageOperator({
        actorIsSuperAdmin: false,
        actorLeadership: [leads('a')],
        targetBranchIds: ['b'],
      }),
    ).toBe(false);
  });

  it('refuses a branch leader for an operator without memberships', () => {
    expect(
      canManageOperator({
        actorIsSuperAdmin: false,
        actorLeadership: [leads('a')],
        targetBranchIds: [],
      }),
    ).toBe(false);
  });

  it('refuses an actor without leadership', () => {
    expect(
      canManageOperator({
        actorIsSuperAdmin: false,
        actorLeadership: [],
        targetBranchIds: ['a'],
      }),
    ).toBe(false);
  });
});
