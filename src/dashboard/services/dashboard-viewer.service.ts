import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Operator } from '../../operator/entities/operator.entity';
import { User } from '../../user/entities/user.entity';
import { OperatorBranchMembership } from '../../branch/entities/operator-branch-membership.entity';
import { MembershipStatus } from '../../branch/enums/membership-status.enum';
import { MembershipService } from '../../branch/services/membership.service';
import { UserService } from '../../user/services/user.service';
import { EffectiveRole, GlobalRole } from '../../auth/enums/role.enum';

export interface DashboardViewer {
  userId: string;
  role: EffectiveRole;
  user: User | null;
  /** With coordinates; only ever used for the viewer's own data. */
  operator: Operator | null;
  /** Active branches with an approved membership. */
  memberBranchIds: string[];
}

@Injectable()
export class DashboardViewerService {
  constructor(
    @InjectRepository(Operator)
    private readonly operatorRepository: Repository<Operator>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(OperatorBranchMembership)
    private readonly membershipRepository: Repository<OperatorBranchMembership>,
    private readonly userService: UserService,
    private readonly membershipService: MembershipService,
  ) {}

  async load(userId: string): Promise<DashboardViewer> {
    const [role, user, operator] = await Promise.all([
      this.userService.getEffectiveRole(userId),
      this.userRepository.findOne({ where: { id: userId } }),
      this.operatorRepository
        .createQueryBuilder('operator')
        .innerJoin('operator.user', 'user')
        .addSelect(['operator.latitude', 'operator.longitude'])
        .where('user.id = :userId', { userId })
        .getOne(),
    ]);
    const memberships = operator
      ? await this.membershipRepository.find({
          where: {
            operatorId: operator.id,
            status: MembershipStatus.APPROVED,
          },
          relations: { branch: true },
        })
      : [];
    return {
      userId,
      role,
      user,
      operator,
      memberBranchIds: memberships
        .filter((m) => m.branch.isActive)
        .map((m) => m.branchId),
    };
  }

  /** Super admin or admin / president of the branch (`canLeadBranch`). */
  async canLeadBranch(
    viewer: DashboardViewer,
    branchId: string,
  ): Promise<boolean> {
    return (
      viewer.role === GlobalRole.SUPER_ADMIN ||
      this.membershipService.canActAsBranchLeaderOnBranch(
        viewer.userId,
        branchId,
      )
    );
  }
}
