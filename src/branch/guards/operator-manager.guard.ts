import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import { type EffectiveRole, GlobalRole } from '../../auth/enums/role.enum';
import { MembershipService } from '../services/membership.service';

function readTarget(context: ExecutionContext): {
  user: { id: string; role: EffectiveRole };
  targetId: string;
} {
  const request = context.switchToHttp().getRequest();
  const user = request.user;
  if (!user) {
    throw new ForbiddenException('error.forbiddenDescription');
  }
  const targetId = String(request.params.id ?? '');
  if (!isUUID(targetId)) {
    throw new NotFoundException('error.notFound');
  }
  return { user, targetId };
}

/**
 * Route `:id` is an operator id. Allows super admin, headquarters leaders, and
 * leaders of a branch where the operator has an approved or pending membership.
 */
@Injectable()
export class OperatorManagerGuard implements CanActivate {
  constructor(private readonly membershipService: MembershipService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user, targetId } = readTarget(context);
    const ok = await this.membershipService.canManageOperator(
      String(user.id),
      user.role === GlobalRole.SUPER_ADMIN,
      targetId,
    );
    if (!ok) {
      throw new ForbiddenException('error.noPermission');
    }
    return true;
  }
}

/** Same as `OperatorManagerGuard`, but route `:id` is a user id. */
@Injectable()
export class UserOperatorManagerGuard implements CanActivate {
  constructor(private readonly membershipService: MembershipService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user, targetId } = readTarget(context);
    const ok = await this.membershipService.canManageOperatorOfUser(
      String(user.id),
      user.role === GlobalRole.SUPER_ADMIN,
      targetId,
    );
    if (!ok) {
      throw new ForbiddenException('error.noPermission');
    }
    return true;
  }
}
