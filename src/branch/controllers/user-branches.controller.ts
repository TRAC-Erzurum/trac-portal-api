import { Controller, ForbiddenException, Get, Param } from '@nestjs/common';
import { MembershipService } from '../services/membership.service';
import { CurrentUser } from '../../user/decorators/current-user.decorator';
import { ICurrentUser } from '../../user/types/user.types';
import {
  BranchRole,
  effectiveRoleMeetsMinimum,
} from '../../auth/enums/role.enum';

@Controller('users')
export class UserBranchesController {
  constructor(private readonly membershipService: MembershipService) {}

  @Get('me/branches')
  async getUserBranches(@CurrentUser() user: ICurrentUser) {
    return this.membershipService.getUserBranches(user.id);
  }

  @Get('me/memberships')
  async getMyMemberships(@CurrentUser() user: ICurrentUser) {
    return this.membershipService.getUserMemberships(user.id);
  }

  /** The user themself, or volunteer rank and above. */
  @Get(':userId/memberships')
  async getUserMemberships(
    @Param('userId') userId: string,
    @CurrentUser() user: ICurrentUser,
  ) {
    if (
      user.id !== userId &&
      !effectiveRoleMeetsMinimum(user.role, BranchRole.VOLUNTEER)
    ) {
      throw new ForbiddenException('error.forbiddenDescription');
    }
    return this.membershipService.getUserMemberships(userId);
  }
}
