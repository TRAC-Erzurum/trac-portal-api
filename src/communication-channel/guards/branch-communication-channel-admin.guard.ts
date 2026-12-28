import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { GlobalRole } from '../../auth/enums/role.enum';
import { AuthUser } from '../../auth/types/auth.types';
import { MembershipService } from '../../branch/services/membership.service';
import { BranchCommunicationChannel } from '../entities/branch-communication-channel.entity';
import {
  leadsStationOwner,
  managesStation,
} from '../utils/personal-station.util';

const STATION_ACTION = 'stationAction';

/** Marks the only routes that may change a personal station. */
export const StationAction = (action: 'activate' | 'deactivate') =>
  SetMetadata(STATION_ACTION, action);

/**
 * Süper admin veya kanalın bağlı olduğu şubede onaylı şube yöneticisi / başkan.
 * `params.id` = iletişim kanalı kimliği.
 * Kişisel istasyonların şubesi yoktur; yalnız aktif/pasif yapılabilir.
 */
@Injectable()
export class BranchCommunicationChannelAdminGuard implements CanActivate {
  constructor(
    @InjectRepository(BranchCommunicationChannel)
    private readonly channelRepository: Repository<BranchCommunicationChannel>,
    private readonly membershipService: MembershipService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    if (!user) {
      throw new ForbiddenException('error.forbiddenDescription');
    }

    const isSuperAdmin = user.role === GlobalRole.SUPER_ADMIN;
    const channelId = request.params?.id;
    if (!channelId) {
      throw new ForbiddenException('error.forbiddenDescription');
    }

    const channel = await this.channelRepository.findOne({
      where: { id: String(channelId) },
      select: { id: true, branchId: true, ownerOperatorId: true },
    });
    if (!channel) {
      throw new NotFoundException('error.communicationChannelNotFound');
    }

    if (channel.ownerOperatorId) {
      return this.canChangeStation(context, user, channel.ownerOperatorId);
    }

    if (isSuperAdmin) {
      return true;
    }

    const canLead = await this.membershipService.canActAsBranchLeaderOnBranch(
      String(user.id),
      channel.branchId,
    );
    if (!canLead) {
      throw new ForbiddenException('error.forbiddenDescription');
    }

    return true;
  }

  private async canChangeStation(
    context: ExecutionContext,
    user: AuthUser,
    ownerOperatorId: string,
  ): Promise<boolean> {
    const action = this.reflector.get<string>(
      STATION_ACTION,
      context.getHandler(),
    );
    if (!action) {
      throw new BadRequestException('error.stationManagedByEquipment');
    }
    if (managesStation(user, ownerOperatorId)) {
      return true;
    }
    if (
      action === 'deactivate' &&
      (await leadsStationOwner(this.membershipService, user, ownerOperatorId))
    ) {
      return true;
    }
    throw new ForbiddenException('error.forbiddenDescription');
  }
}
