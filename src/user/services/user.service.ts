import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotAcceptableException,
  NotFoundException,
  UnauthorizedException,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DeepPartial, In, IsNull } from 'typeorm';
import { User } from '../entities/user.entity';
import {
  GlobalRole,
  BranchRole,
  type EffectiveRole,
  effectiveRoleRank,
  isLeadershipOrSuperEffective,
} from '../../auth/enums/role.enum';
import { Operator } from '../../operator/entities/operator.entity';
import { OperatorService } from '../../operator/services/operator.service';
import { UpdateUserDto } from '../dto/update-user.dto';
import {
  normalizeTurkishSearchTerm,
  normalizeTurkishText,
  turkishSearchCondition,
} from '../../shared/utils/turkish-search.util';
import { extractPlainCallSign } from '../../shared/utils/call-sign.util';
import * as crypto from 'crypto';
import { SetPasswordDto } from '../dto/set-password.dto';
import { ChangePasswordDto } from '../dto/change-password.dto';
import { AdminUserListQueryDto } from '../dto/admin-user-list-query.dto';
import { AuthUser } from '../../auth/types/auth.types';
import { BranchService } from '../../branch/services/branch.service';
import { MembershipService } from '../../branch/services/membership.service';
import { OperatorBranchMembership } from '../../branch/entities/operator-branch-membership.entity';
import { MembershipStatus } from '../../branch/enums/membership-status.enum';
import { hasCoordinates } from '../../qth/utils/coordinates.util';
import { toMaidenhead } from '../../qth/utils/maidenhead.util';
import { withCanonicalLocation } from '../../qth/utils/location.util';
import { CallSignRequestService } from '../../call-sign/services/call-sign-request.service';

import { FacetsDto } from '../../shared/dto/facet.dto';

@Injectable()
export class UserService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(OperatorBranchMembership)
    private readonly membershipRepository: Repository<OperatorBranchMembership>,
    private readonly operatorService: OperatorService,
    private readonly branchService: BranchService,
    @Inject(forwardRef(() => MembershipService))
    private readonly membershipService: MembershipService,
    @Inject(forwardRef(() => CallSignRequestService))
    private readonly callSignRequestService: CallSignRequestService,
  ) {}

  async findByEmail(email: string): Promise<User> {
    return this.userRepository.findOne({
      where: { email },
      relations: { operator: true },
    });
  }

  /** Exact match first; otherwise the address in any letter case. */
  async findByEmailIgnoringCase(email: string): Promise<User | null> {
    const exact = await this.findByEmail(email);
    if (exact) return exact;
    return this.userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.operator', 'operator')
      .where('LOWER(user.email) = :identifier', {
        identifier: email.toLowerCase(),
      })
      .getOne();
  }

  async create(user: DeepPartial<User>, createdBy: string): Promise<User> {
    const userCount = await this.userRepository.count();

    if (userCount === 0) {
      user.globalRole = GlobalRole.SUPER_ADMIN;
    } else {
      user.globalRole = GlobalRole.GUEST;
    }

    user.createdBy = createdBy;
    user.updatedBy = [];

    if (user.provider === 'local') {
      user.password = crypto
        .createHash('sha256')
        .update(`${user.password}${user.salt}`)
        .digest('hex');
    }

    const saved = await this.userRepository.save(user as User);
    await this.syncRoleColumn(saved.id);

    return this.findByEmail(user.email);
  }

  async findAll(): Promise<User[]> {
    return this.userRepository.find();
  }

  private async isApprovedBranchLeader(userId: string): Promise<boolean> {
    return this.membershipService.hasApprovedBranchLeadershipInAnyBranch(
      userId,
    );
  }

  private async isBranchLeaderInBranch(
    userId: string,
    branchId: string,
  ): Promise<boolean> {
    const operator = await this.operatorService.findByUserId(userId);
    if (!operator) {
      return false;
    }
    const m = await this.membershipRepository.findOne({
      where: {
        operatorId: operator.id,
        branchId,
        status: MembershipStatus.APPROVED,
        role: In([BranchRole.ADMIN, BranchRole.PRESIDENT]),
      },
    });
    return !!m;
  }

  /** `users.role` önbelleğini üyelikler + globalRole ile günceller. */
  async syncRoleColumn(userId: string): Promise<void> {
    const eff = await this.getEffectiveRole(userId);
    await this.userRepository.update({ id: userId }, { role: eff });
  }

  async updateUserRole(
    userId: string,
    role: BranchRole,
    requester: AuthUser,
  ): Promise<User> {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('error.notFound');
    }

    if (user.globalRole === GlobalRole.SUPER_ADMIN) {
      throw new ForbiddenException('error.superAdminRoleCannotBeChanged');
    }

    const requesterElevated = isLeadershipOrSuperEffective(requester.role);

    if (!requesterElevated) {
      const ok = await this.isApprovedBranchLeader(requester.id);
      if (!ok) {
        throw new ForbiddenException('error.noPermission');
      }
      if (role === BranchRole.ADMIN || role === BranchRole.PRESIDENT) {
        throw new ForbiddenException('error.noPermission');
      }
      const targetEff = await this.getEffectiveRole(userId);
      if (
        targetEff === BranchRole.ADMIN ||
        targetEff === BranchRole.PRESIDENT
      ) {
        throw new ForbiddenException('error.noPermission');
      }
    }

    const targetOperator = await this.operatorService.findByUserId(userId);
    if (!targetOperator) {
      throw new BadRequestException('error.invalidData');
    }

    const memberships = await this.membershipRepository.find({
      where: {
        operatorId: targetOperator.id,
        status: MembershipStatus.APPROVED,
      },
    });

    if (memberships.length === 0) {
      throw new BadRequestException('error.invalidData');
    }

    const isSuper = requester.role === GlobalRole.SUPER_ADMIN;

    for (const m of memberships) {
      const can =
        isSuper ||
        (await this.membershipService.canActAsBranchLeaderOnBranch(
          requester.id,
          m.branchId,
        ));
      if (can) {
        m.role = role;
        m.updatedBy = [...(m.updatedBy || []), requester.email];
        await this.membershipRepository.save(m);
      }
    }

    await this.syncRoleColumn(userId);
    user.updatedBy = [...(user.updatedBy || []), requester.email];
    await this.userRepository.save(user);

    return this.findOne(userId);
  }

  async findOne(id: string, requester?: AuthUser): Promise<User> {
    const user = await this.userRepository.findOneOrFail({
      where: { id },
      relations: { operator: { branchMemberships: { branch: true } } },
    });

    if (requester && !(await this.canAccessSensitiveData(requester, id))) {
      delete user.addresses;
      delete user.phoneNumbers;
      delete user.emergencyContacts;
      delete user.profession;
      delete user.birthDate;
      delete user.idNumber;
    }

    return user;
  }

  async canAccessSensitiveData(
    requester: AuthUser,
    targetUserId: string,
  ): Promise<boolean> {
    if (
      requester.role === GlobalRole.SUPER_ADMIN ||
      requester.globalRole === GlobalRole.SUPER_ADMIN ||
      requester.id === targetUserId
    ) {
      return true;
    }

    const requesterOperator = await this.operatorService.findByUserId(
      requester.id,
    );
    const targetOperator =
      await this.operatorService.findByUserId(targetUserId);
    if (!requesterOperator || !targetOperator) {
      return false;
    }

    const requesterAdminMemberships = await this.membershipRepository.find({
      where: [
        {
          operatorId: requesterOperator.id,
          role: BranchRole.ADMIN,
          status: MembershipStatus.APPROVED,
        },
        {
          operatorId: requesterOperator.id,
          role: BranchRole.PRESIDENT,
          status: MembershipStatus.APPROVED,
        },
      ],
    });

    if (requesterAdminMemberships.length === 0) {
      return false;
    }

    const branchIds = requesterAdminMemberships.map((m) => m.branchId);

    const isMemberInSameBranch = await this.membershipRepository.findOne({
      where: {
        operatorId: targetOperator.id,
        branchId: In(branchIds),
        status: MembershipStatus.APPROVED,
      },
    });

    if (isMemberInSameBranch) {
      return true;
    }

    const targetMemberships = await this.membershipRepository.find({
      where: {
        operatorId: targetOperator.id,
        status: MembershipStatus.APPROVED,
      },
      select: { branchId: true },
    });
    for (const tm of targetMemberships) {
      if (
        await this.membershipService.canActAsBranchLeaderOnBranch(
          requester.id,
          tm.branchId,
        )
      ) {
        return true;
      }
    }

    return false;
  }

  async findOperatorByUserId(userId: string): Promise<Operator | null> {
    return this.operatorService.findByUserId(userId);
  }

  async getEffectiveRole(userId: string): Promise<EffectiveRole> {
    const user = await this.userRepository.findOne({
      where: { id: userId },
    });
    if (!user) return GlobalRole.GUEST;
    if (user.globalRole === GlobalRole.SUPER_ADMIN) {
      return GlobalRole.SUPER_ADMIN;
    }
    const operator = await this.operatorService.findByUserId(userId);
    if (!operator) {
      return GlobalRole.GUEST;
    }
    const memberships = await this.membershipRepository.find({
      where: { operatorId: operator.id, status: MembershipStatus.APPROVED },
    });
    if (memberships.length === 0) return GlobalRole.GUEST;
    if (memberships.some((m) => m.role === BranchRole.PRESIDENT)) {
      return BranchRole.PRESIDENT;
    }
    if (memberships.some((m) => m.role === BranchRole.ADMIN)) {
      return BranchRole.ADMIN;
    }
    if (memberships.some((m) => m.role === BranchRole.MEMBER)) {
      return BranchRole.MEMBER;
    }
    if (memberships.some((m) => m.role === BranchRole.VOLUNTEER)) {
      return BranchRole.VOLUNTEER;
    }
    return GlobalRole.GUEST;
  }

  async exists(id: string): Promise<boolean> {
    return this.userRepository.exists({ where: { id } });
  }

  /** Operator coordinates are personal data: the owner and super_admin only. */
  private canSeeCoordinates(
    requester: AuthUser,
    targetUserId: string,
  ): boolean {
    return (
      requester?.id === targetUserId ||
      requester?.role === GlobalRole.SUPER_ADMIN ||
      requester?.globalRole === GlobalRole.SUPER_ADMIN
    );
  }

  /** Call only for a requester who may see the coordinates. */
  async attachCoordinates(operator: Operator): Promise<Operator> {
    return Object.assign(
      operator,
      await this.operatorService.findCoordinates(operator.id),
    );
  }

  async createOperator(
    userId: string,
    operatorData: DeepPartial<Operator>,
    createdBy: string,
  ): Promise<User> {
    const user = await this.findOne(userId);

    if (user.operator) {
      throw new NotAcceptableException('User already has an operator');
    }

    const operator = await this.operatorService.create(
      withCanonicalLocation(operatorData),
      createdBy,
    );

    await this.operatorService.linkToUser(operator.id, userId);
    await this.callSignRequestService.createRegistration(
      operator.id,
      userId,
      operator.callSign,
    );

    const hqBranch = await this.branchService.findHeadquarters();
    if (hqBranch) {
      const existing = await this.membershipService.findMembership(
        userId,
        hqBranch.id,
      );
      if (!existing) {
        await this.membershipService.join(userId, hqBranch.id);
      }
    }

    await this.syncRoleColumn(userId);

    const linked = await this.findOne(userId);
    await this.attachCoordinates(linked.operator);
    return linked;
  }

  async getOperatorOfUser(
    userId: string,
    requester?: AuthUser,
  ): Promise<Operator> {
    const user = await this.findOne(userId);

    if (!user.operator) {
      throw new NotFoundException('User does not have an operator');
    }

    if (this.canSeeCoordinates(requester, userId)) {
      await this.attachCoordinates(user.operator);
    }

    return user.operator;
  }

  async updateOperator(
    userId: string,
    operatorData: DeepPartial<Operator>,
    updatedBy: string,
    requester?: AuthUser,
  ): Promise<User> {
    const user = await this.findOne(userId);

    if (!user.operator) {
      throw new NotFoundException('User does not have an operator');
    }

    const updatedOperator = await this.operatorService.update(
      user.operator.id,
      operatorData,
      updatedBy,
    );

    user.operator = updatedOperator;
    user.updatedBy = [...(user.updatedBy || []), updatedBy];
    await this.userRepository.save(user);

    if (this.canSeeCoordinates(requester, userId)) {
      await this.attachCoordinates(user.operator);
    }

    return user;
  }

  async updateUser(
    userId: string,
    dto: UpdateUserDto,
    updatedBy: string,
  ): Promise<User> {
    const user = await this.findOne(userId);
    const fieldsToUpdate: Partial<User> = {};

    if (dto.picture !== undefined) {
      fieldsToUpdate.picture = dto.picture;
    }

    if (dto.fullName) {
      fieldsToUpdate.fullName = dto.fullName;
    }

    if (dto.addresses !== undefined) {
      fieldsToUpdate.addresses =
        dto.addresses?.map((entry) => {
          const address = withCanonicalLocation(entry);
          if (hasCoordinates(address)) {
            address.qth = toMaidenhead(address.latitude, address.longitude, 6);
          }
          return address;
        }) ?? null;
    }

    if (dto.phoneNumbers !== undefined) {
      fieldsToUpdate.phoneNumbers = dto.phoneNumbers;
    }

    if (dto.emergencyContacts !== undefined) {
      fieldsToUpdate.emergencyContacts = dto.emergencyContacts;
    }

    if (dto.profession !== undefined) {
      fieldsToUpdate.profession = dto.profession;
    }

    if (dto.birthDate !== undefined) {
      fieldsToUpdate.birthDate = dto.birthDate ? new Date(dto.birthDate) : null;
    }

    if (dto.idNumber !== undefined) {
      fieldsToUpdate.idNumber = dto.idNumber;
    }

    if (dto.expertiseAreas !== undefined) {
      fieldsToUpdate.expertiseAreas = dto.expertiseAreas;
    }

    if (dto.trainings !== undefined) {
      fieldsToUpdate.trainings = dto.trainings;
    }

    user.updatedBy = [...(user.updatedBy || []), updatedBy];
    Object.assign(user, fieldsToUpdate);
    await this.userRepository.save(user);

    return this.findOne(userId);
  }

  /** The account a sign-in identifier (email or call sign) points to. */
  async findByIdentifier(identifier: string): Promise<User | null> {
    const normalizedIdentifier = normalizeTurkishText(identifier);
    let user = await this.userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.operator', 'operator')
      .where('LOWER(user.email) = :identifier', {
        identifier: normalizedIdentifier,
      })
      .orWhere('LOWER(operator.callSign) = :identifier', {
        identifier: normalizedIdentifier,
      })
      .getOne();

    if (!user && normalizedIdentifier.includes('/')) {
      const plainCallSign = extractPlainCallSign(normalizedIdentifier);
      if (plainCallSign) {
        user = await this.userRepository
          .createQueryBuilder('user')
          .leftJoinAndSelect('user.operator', 'operator')
          .where('LOWER(operator.callSign) = :identifier', {
            identifier: plainCallSign,
          })
          .getOne();
      }
    }

    return user;
  }

  async validate(identifier: string, password: string): Promise<User> {
    const user = await this.findByIdentifier(identifier);

    if (!user) {
      Logger.error(`User not found for identifier: ${identifier}`);
      throw new UnauthorizedException('error.invalidCredentials');
    }

    if (!user.password) {
      Logger.error(`User ${identifier} has no password`);
      throw new UnauthorizedException('error.invalidCredentials');
    }

    const hashedPassword = crypto
      .createHash('sha256')
      .update(`${password}${user.salt}`)
      .digest('hex');

    if (hashedPassword !== user.password) {
      throw new UnauthorizedException('error.invalidCredentials');
    }

    return user;
  }

  async setPassword(
    userId: string,
    dto: SetPasswordDto,
    updatedBy: string,
  ): Promise<void> {
    const user = await this.findOne(userId);

    if (user.password) {
      throw new BadRequestException('error.userAlreadyHasPassword');
    }

    const salt = crypto.randomBytes(16).toString('hex');

    const password = crypto
      .createHash('sha256')
      .update(`${dto.newPassword}${salt}`)
      .digest('hex');

    user.salt = salt;
    user.password = password;
    user.updatedBy = [...(user.updatedBy || []), updatedBy];
    await this.userRepository.save(user);
  }

  async changePassword(
    userId: string,
    dto: ChangePasswordDto,
    updatedBy: string,
  ): Promise<void> {
    const user = await this.findOne(userId);

    const hashedCurrentPassword = crypto
      .createHash('sha256')
      .update(`${dto.currentPassword}${user.salt}`)
      .digest('hex');

    if (hashedCurrentPassword !== user.password) {
      throw new BadRequestException('error.invalidCredentials');
    }

    const salt = crypto.randomBytes(16).toString('hex');

    const password = crypto
      .createHash('sha256')
      .update(`${dto.newPassword}${salt}`)
      .digest('hex');

    user.salt = salt;
    user.password = password;
    user.isTemporaryPassword = false;
    user.updatedBy = [...(user.updatedBy || []), updatedBy];
    await this.userRepository.save(user);
  }

  async adminResetPassword(
    targetUserId: string,
    newPassword: string,
    adminUser: AuthUser,
  ): Promise<void> {
    const targetEffectiveRole = await this.getEffectiveRole(targetUserId);

    if (adminUser.role !== GlobalRole.SUPER_ADMIN) {
      if (
        effectiveRoleRank(targetEffectiveRole) >=
        effectiveRoleRank(adminUser.role)
      ) {
        throw new ForbiddenException('error.cannotResetHigherRolePassword');
      }
    }

    const targetUser = await this.findOne(targetUserId);

    const salt = crypto.randomBytes(16).toString('hex');

    const hashedPassword = crypto
      .createHash('sha256')
      .update(`${newPassword}${salt}`)
      .digest('hex');

    targetUser.salt = salt;
    targetUser.password = hashedPassword;
    targetUser.isTemporaryPassword = true;
    targetUser.updatedBy = [...(targetUser.updatedBy || []), adminUser.email];

    await this.userRepository.save(targetUser);
  }

  async isAdmin(userId: string): Promise<boolean> {
    const role = await this.getEffectiveRole(userId);
    return isLeadershipOrSuperEffective(role);
  }

  async isSuperAdmin(userId: string): Promise<boolean> {
    const role = await this.getEffectiveRole(userId);
    return role === GlobalRole.SUPER_ADMIN;
  }

  async forceSetPassword(userId: string, newPassword: string): Promise<void> {
    const user = await this.findOne(userId);

    const salt = crypto.randomBytes(16).toString('hex');
    const hashedPassword = crypto
      .createHash('sha256')
      .update(`${newPassword}${salt}`)
      .digest('hex');

    user.salt = salt;
    user.password = hashedPassword;
    user.isTemporaryPassword = true;

    await this.userRepository.save(user);
  }

  /** Whether `password` is the account's current password. */
  async passwordMatches(userId: string, password: string): Promise<boolean> {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user?.password || typeof password !== 'string') return false;
    const hashed = crypto
      .createHash('sha256')
      .update(`${password}${user.salt}`)
      .digest('hex');
    return hashed === user.password;
  }

  /**
   * Records the Google identity on an account that has none. Returns false
   * when the account already has one (or is gone), so a confirmation can only
   * be used once.
   */
  async linkGoogleIdentity(
    userId: string,
    providerId: string,
    changes: DeepPartial<User> = {},
  ): Promise<boolean> {
    const { affected } = await this.userRepository.update(
      { id: userId, providerId: IsNull() },
      { ...changes, providerId },
    );
    return affected === 1;
  }

  /**
   * The verified Google owner replaces the password of an account that has no
   * Google identity yet: new password, Google identity recorded, and every
   * session issued before `sessionsValidAfter` refused.
   */
  async replacePasswordAndLinkGoogle(
    userId: string,
    providerId: string,
    newPassword: string,
    sessionsValidAfter: Date,
  ): Promise<boolean> {
    const salt = crypto.randomBytes(16).toString('hex');
    const password = crypto
      .createHash('sha256')
      .update(`${newPassword}${salt}`)
      .digest('hex');
    return this.linkGoogleIdentity(userId, providerId, {
      salt,
      password,
      isTemporaryPassword: false,
      sessionsValidAfter,
    });
  }

  async clearTemporaryPassword(userId: string): Promise<void> {
    const user = await this.findOne(userId);
    user.isTemporaryPassword = false;
    await this.userRepository.save(user);
  }

  async validateBranchMembership(
    userId: string,
    branchId: string,
  ): Promise<void> {
    const branch = await this.branchService.findOne(branchId);

    const effectiveRole = await this.getEffectiveRole(userId);
    if (effectiveRole === GlobalRole.SUPER_ADMIN) {
      return;
    }

    if (
      branch.isActive &&
      (await this.membershipService.hasApprovedHeadquartersLeadership(userId))
    ) {
      return;
    }

    const membership = await this.membershipService.findMembership(
      userId,
      branchId,
    );

    if (!membership || membership.status !== MembershipStatus.APPROVED) {
      throw new ForbiddenException('error.notBranchMember');
    }
  }

  async updateCurrentBranch(userId: string, branchId: string): Promise<void> {
    await this.validateBranchMembership(userId, branchId);

    const user = await this.findOne(userId);
    user.currentBranchId = branchId;
    await this.userRepository.save(user);
  }

  async adminList(query: AdminUserListQueryDto): Promise<{
    data: Array<{
      id: string;
      email: string;
      fullName: string | null;
      globalRole: GlobalRole;
      role: EffectiveRole;
      createdAt: Date;
      operator: { id: string; callSign: string } | null;
    }>;
    total: number;
    limit: number;
    offset: number;
    facets?: FacetsDto;
  }> {
    const limitNum = Math.min(query.limit ?? 50, 100);
    const offsetNum = query.offset ?? 0;

    const qb = this.userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.operator', 'operator');

    if (query.search?.trim()) {
      const search = normalizeTurkishSearchTerm(query.search);
      qb.andWhere(
        turkishSearchCondition(
          'user.email',
          'user.fullName',
          'operator.callSign',
        ),
        { search },
      );
    }

    const facetBase = offsetNum === 0 ? qb.clone() : undefined;

    if (query.hasOperator === 'true') {
      qb.andWhere('operator.id IS NOT NULL');
    } else if (query.hasOperator === 'false') {
      qb.andWhere('operator.id IS NULL');
    }

    const total = await qb.getCount();

    if (query.sort === 'name') {
      qb.orderBy('user.fullName', 'ASC');
    } else {
      qb.orderBy('user.createdAt', 'DESC');
    }

    const users = await qb
      .addOrderBy('user.id', 'ASC')
      .skip(offsetNum)
      .take(limitNum)
      .getMany();

    const data = users.map((user) => ({
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      globalRole: user.globalRole,
      role: user.role,
      createdAt: user.createdAt,
      operator: user.operator
        ? { id: user.operator.id, callSign: user.operator.callSign }
        : null,
    }));

    if (!facetBase) {
      return { data, total, limit: limitNum, offset: offsetNum };
    }

    const all = await facetBase.getCount();
    const withOperator = await facetBase
      .andWhere('operator.id IS NOT NULL')
      .getCount();
    const facets: FacetsDto = {
      hasOperator: [
        { value: 'true', count: withOperator },
        { value: 'false', count: all - withOperator },
      ],
    };

    return { data, total, limit: limitNum, offset: offsetNum, facets };
  }
}
