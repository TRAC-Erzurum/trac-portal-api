import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { BranchRole, GlobalRole } from '../../auth/enums/role.enum';
import { AuditLogController } from './audit-log.controller';

describe('AuditLogController access', () => {
  const guard = new RolesGuard(new Reflector());
  const handlers = [
    'list',
    'actions',
    'getSettings',
    'updateSettings',
  ] as const;

  const access = (handler: (typeof handlers)[number], role: string) =>
    guard.canActivate({
      getHandler: () =>
        Reflect.get(AuditLogController.prototype, handler) as () => unknown,
      getClass: () => AuditLogController,
      switchToHttp: () => ({
        getRequest: () => ({ user: { role, callSign: 'TA0AAA' } }),
      }),
    } as unknown as ExecutionContext);

  it.each(handlers)('%s is for super admins only', (handler) => {
    expect(access(handler, GlobalRole.SUPER_ADMIN)).toBe(true);
    for (const role of [...Object.values(BranchRole), GlobalRole.GUEST]) {
      expect(() => access(handler, role)).toThrow(ForbiddenException);
    }
  });
});
