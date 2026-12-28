import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { CommunicationChannelService } from '../services/communication-channel.service';
import { CreateCommunicationChannelDto } from '../dto/create-communication-channel.dto';
import { UpdateCommunicationChannelDto } from '../dto/update-communication-channel.dto';
import { Public } from '../../auth/decorators/public.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { GlobalRole } from '../../auth/enums/role.enum';
import { RequestWithUser } from '../../shared/types/request.types';
import { AuthUser } from '../../auth/types/auth.types';
import { CommunicationChannelType } from '../enums/communication-channel-type.enum';
import { BranchAdminGuard } from '../../branch/guards/branch-admin.guard';
import {
  BranchCommunicationChannelAdminGuard,
  StationAction,
} from '../guards/branch-communication-channel-admin.guard';
import { MembershipService } from '../../branch/services/membership.service';
import { CommunicationChannelQueryDto } from '../dto/communication-channel-query.dto';
import { BranchCommunicationChannel } from '../entities/branch-communication-channel.entity';
import {
  leadsStationOwner,
  managesStation,
  toPersonalStation,
} from '../utils/personal-station.util';

function withoutAuditFields<
  T extends { createdBy?: unknown; updatedBy?: unknown },
>(entity: T): Omit<T, 'createdBy' | 'updatedBy'> {
  const { createdBy: _createdBy, updatedBy: _updatedBy, ...rest } = entity;
  return rest;
}

/** Public responses leave out the audit fields on the channel and its talkgroups. */
function toAnonymousChannel(channel: BranchCommunicationChannel) {
  const { talkgroups, ...rest } = withoutAuditFields(channel);
  return {
    ...rest,
    talkgroups: talkgroups?.map(withoutAuditFields),
  };
}

/** Branch channels keep their shape; the station columns are left out. */
function toBranchChannel<T extends object>(channel: T) {
  const {
    equipmentId: _equipmentId,
    ownerOperatorId: _ownerOperatorId,
    stationCallSign: _stationCallSign,
    ...rest
  } = channel as T & Partial<BranchCommunicationChannel>;
  return { ...rest, isPersonal: false };
}

/**
 * The full channel view follows the call sign rule of `RolesGuard`, which does
 * not run on public routes: a guest without a call sign gets the public view.
 */
function seesFullChannel(user?: AuthUser): boolean {
  return !!user && (!!user.callSign || user.role !== GlobalRole.GUEST);
}

async function presentChannels(
  membershipService: MembershipService,
  channels: BranchCommunicationChannel[],
  user: AuthUser | undefined,
) {
  const full = seesFullChannel(user);
  // Several stations share branches; each branch is checked once per request.
  const leads = new Map<string, Promise<boolean>>();
  const leadsBranch = (branchId: string) => {
    if (!leads.has(branchId)) {
      leads.set(
        branchId,
        membershipService.canActAsBranchLeaderOnBranch(
          String(user.id),
          branchId,
        ),
      );
    }
    return leads.get(branchId);
  };

  return Promise.all(
    channels.map(async (channel) => {
      if (!channel.ownerOperatorId) {
        return toBranchChannel(full ? channel : toAnonymousChannel(channel));
      }
      const leadsOwner =
        !!user &&
        !managesStation(user, channel.ownerOperatorId) &&
        (await leadsStationOwner(
          membershipService,
          user,
          channel.ownerOperatorId,
          leadsBranch,
        ));
      return toPersonalStation(channel, user, leadsOwner);
    }),
  );
}

@Controller('communication-channel')
export class CommunicationChannelController {
  constructor(
    private readonly communicationChannelService: CommunicationChannelService,
    private readonly membershipService: MembershipService,
  ) {}

  private async present(
    channel: BranchCommunicationChannel,
    user: AuthUser | undefined,
  ) {
    const [result] = await presentChannels(
      this.membershipService,
      [channel],
      user,
    );
    return result;
  }

  @Post()
  @Roles(GlobalRole.SUPER_ADMIN)
  async create(
    @Body() createCommunicationChannelDto: CreateCommunicationChannelDto,
    @Req() req: RequestWithUser,
  ) {
    const channel = await this.communicationChannelService.create(
      createCommunicationChannelDto,
      req.user.id,
    );
    return toBranchChannel(channel);
  }

  @Get()
  @Public()
  async findAll(
    @Req() req: RequestWithUser,
    @Query() query: CommunicationChannelQueryDto,
  ) {
    const options: {
      branchId?: string;
      type?: CommunicationChannelType;
      search?: string;
      includeInactive?: boolean;
      hasLocation?: boolean;
      minimalBranch?: boolean;
      pageNumber?: number;
      pageSize?: number;
      sort?: 'type' | 'name' | 'city';
      city?: string;
      district?: string;
      active?: string;
      ownBranchIds?: string[];
      viewerOperatorId?: string;
      excludePersonal?: boolean;
    } = {};

    if (query.branchId) {
      options.branchId = query.branchId;
    }

    if (query.type) {
      options.type = query.type;
    }

    if (query.search) {
      options.search = query.search;
    }

    if (
      query.includeInactive === 'true' &&
      req.user?.role === GlobalRole.SUPER_ADMIN
    ) {
      options.includeInactive = true;
    }

    Object.assign(options, {
      pageNumber: query.pageNumber,
      pageSize: query.pageSize,
      sort: query.sort,
      city: query.city,
      district: query.district,
      active: query.active,
      hasLocation: query.hasLocation === 'true',
      excludePersonal: query.excludePersonal === 'true',
      viewerOperatorId: req.user?.operatorId,
    });

    const fullView = seesFullChannel(req.user);
    if (!fullView) {
      options.minimalBranch = true;
    }

    const operatorId = req.user?.operatorId;
    if (operatorId && (query.sort ?? 'type') === 'type') {
      options.ownBranchIds =
        await this.membershipService.getApprovedBranchIds(operatorId);
    }

    const result = await this.communicationChannelService.findAll(options);
    return {
      ...result,
      data: await presentChannels(
        this.membershipService,
        result.data,
        req.user,
      ),
    };
  }

  @Get(':id')
  @Public()
  async findOne(@Param('id') id: string, @Req() req: RequestWithUser) {
    const minimalBranch = !seesFullChannel(req.user);
    const channel = await this.communicationChannelService.findOne(
      id,
      minimalBranch,
    );
    if (
      channel.ownerOperatorId &&
      !channel.isActive &&
      !managesStation(req.user, channel.ownerOperatorId)
    ) {
      throw new NotFoundException('error.communicationChannelNotFound');
    }
    return this.present(channel, req.user);
  }

  @Patch(':id')
  @UseGuards(BranchCommunicationChannelAdminGuard)
  async update(
    @Param('id') id: string,
    @Body() updateCommunicationChannelDto: UpdateCommunicationChannelDto,
    @Req() req: RequestWithUser,
  ) {
    const channel = await this.communicationChannelService.update(
      id,
      updateCommunicationChannelDto,
      req.user.id,
    );
    return toBranchChannel(channel);
  }

  @Patch(':id/activate')
  @UseGuards(BranchCommunicationChannelAdminGuard)
  @StationAction('activate')
  async activate(@Param('id') id: string, @Req() req: RequestWithUser) {
    const channel = await this.communicationChannelService.activate(
      id,
      req.user.id,
    );
    return this.present(channel, req.user);
  }

  @Patch(':id/deactivate')
  @UseGuards(BranchCommunicationChannelAdminGuard)
  @StationAction('deactivate')
  async deactivate(@Param('id') id: string, @Req() req: RequestWithUser) {
    const channel = await this.communicationChannelService.deactivate(
      id,
      req.user.id,
    );
    return this.present(channel, req.user);
  }

  @Delete(':id')
  @UseGuards(BranchCommunicationChannelAdminGuard)
  async delete(@Param('id') id: string) {
    await this.communicationChannelService.delete(id);
    return { success: true };
  }
}

@Controller('branches/:branchId/communication-channel')
export class BranchCommunicationChannelController {
  constructor(
    private readonly communicationChannelService: CommunicationChannelService,
    private readonly membershipService: MembershipService,
  ) {}

  @Get()
  async findByBranch(
    @Param('branchId') branchId: string,
    @Req() req: RequestWithUser,
    @Query() query: CommunicationChannelQueryDto,
  ) {
    let includeInactiveFlag = false;
    if (query.includeInactive === 'true') {
      if (req.user.role === GlobalRole.SUPER_ADMIN) {
        includeInactiveFlag = true;
      } else {
        includeInactiveFlag =
          await this.membershipService.canActAsBranchLeaderOnBranch(
            String(req.user.id),
            branchId,
          );
      }
    }
    const result = await this.communicationChannelService.findByBranch(
      branchId,
      includeInactiveFlag,
      query,
    );
    return { ...result, data: result.data.map(toBranchChannel) };
  }

  @Post()
  @UseGuards(BranchAdminGuard)
  async create(
    @Param('branchId') branchId: string,
    @Body() dto: CreateCommunicationChannelDto,
    @Req() req: RequestWithUser,
  ) {
    dto.branchId = branchId;
    const channel = await this.communicationChannelService.create(
      dto,
      req.user.id,
    );
    return toBranchChannel(channel);
  }
}
