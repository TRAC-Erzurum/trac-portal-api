import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  BranchCommunicationChannelAdminGuard,
  StationAction,
} from './branch-communication-channel-admin.guard';

class Routes {
  @StationAction('activate')
  activate() {}

  @StationAction('deactivate')
  deactivate() {}

  update() {}
}

describe('BranchCommunicationChannelAdminGuard on a personal station', () => {
  const guard = new BranchCommunicationChannelAdminGuard(
    {
      findOne: async () => ({ branchId: null, ownerOperatorId: 'owner' }),
    } as never,
    {
      getApprovedBranchIds: async () => ['branch'],
      canActAsBranchLeaderOnBranch: async (userId: string) =>
        userId === 'leader',
    } as never,
    new Reflector(),
  );

  const actors = {
    owner: { id: 'u1', role: 'volunteer', operatorId: 'owner' },
    superAdmin: { id: 'u2', role: 'super_admin' },
    leader: { id: 'leader', role: 'admin', operatorId: 'other' },
    otherLeader: { id: 'u3', role: 'admin', operatorId: 'other' },
  };

  const run = (actor: keyof typeof actors, route: keyof Routes) =>
    guard.canActivate({
      switchToHttp: () => ({
        getRequest: () => ({ user: actors[actor], params: { id: 'id' } }),
      }),
      getHandler: () =>
        Object.getOwnPropertyDescriptor(Routes.prototype, route)
          .value as object,
    } as unknown as ExecutionContext);

  it.each([
    ['owner', 'activate'],
    ['owner', 'deactivate'],
    ['superAdmin', 'activate'],
    ['superAdmin', 'deactivate'],
    ['leader', 'deactivate'],
  ] as const)('allows %s to %s', async (actor, route) => {
    await expect(run(actor, route)).resolves.toBe(true);
  });

  it.each([
    ['leader', 'activate'],
    ['otherLeader', 'deactivate'],
  ] as const)('forbids %s to %s', async (actor, route) => {
    await expect(run(actor, route)).rejects.toThrow(
      'error.forbiddenDescription',
    );
  });

  it('rejects other changes, super admin included', async () => {
    await expect(run('superAdmin', 'update')).rejects.toThrow(
      'error.stationManagedByEquipment',
    );
  });
});
