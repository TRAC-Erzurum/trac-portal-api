import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  BranchRole,
  effectiveRoleMeetsMinimum,
} from '../../auth/enums/role.enum';
import { Operator } from '../entities/operator.entity';

/**
 * Volunteer and above, or the owner of the operator in the path (`:id` or
 * `:operatorId`). Use with `@Roles(GlobalRole.GUEST)`.
 */
@Injectable()
export class OwnOperatorOrVolunteerGuard implements CanActivate {
  constructor(
    @InjectRepository(Operator)
    private readonly operatorRepository: Repository<Operator>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user, params } = context.switchToHttp().getRequest();
    if (!user) {
      throw new ForbiddenException('error.forbiddenDescription');
    }
    if (effectiveRoleMeetsMinimum(user.role, BranchRole.VOLUNTEER)) {
      return true;
    }

    const own = await this.operatorRepository.findOne({
      where: { user: { id: user.id } },
    });
    const requested = String(params.id ?? params.operatorId).toLowerCase();
    if (!own || own.id.toLowerCase() !== requested) {
      throw new ForbiddenException('error.forbiddenDescription');
    }
    return true;
  }
}
