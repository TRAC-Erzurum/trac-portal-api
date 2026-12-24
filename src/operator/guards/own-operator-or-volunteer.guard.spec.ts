import { ExecutionContext } from '@nestjs/common';
import { BranchRole, GlobalRole } from '../../auth/enums/role.enum';
import { OwnOperatorOrVolunteerGuard } from './own-operator-or-volunteer.guard';

describe('OwnOperatorOrVolunteerGuard', () => {
  const guard = new OwnOperatorOrVolunteerGuard({
    findOne: async () => ({ id: 'own' }),
  } as never);
  const context = (role: string, params: Record<string, string>) =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ user: { id: 'u1', role }, params }),
      }),
    }) as unknown as ExecutionContext;

  it('lets a guest reach only the own operator', async () => {
    await expect(
      guard.canActivate(context(GlobalRole.GUEST, { id: 'own' })),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(context(GlobalRole.GUEST, { operatorId: 'other' })),
    ).rejects.toThrow('error.forbiddenDescription');
  });

  it('lets a volunteer reach any operator', async () => {
    await expect(
      guard.canActivate(context(BranchRole.VOLUNTEER, { id: 'other' })),
    ).resolves.toBe(true);
  });
});
