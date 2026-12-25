import {
  Body,
  Controller,
  Delete,
  Get,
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
import { BranchCommunicationChannelAdminGuard } from '../guards/branch-communication-channel-admin.guard';
import { MembershipService } from '../../branch/services/membership.service';
import { CommunicationChannelQueryDto } from '../dto/communication-channel-query.dto';
import { BranchCommunicationChannel } from '../entities/branch-communication-channel.entity';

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

/**
 * The full channel view follows the call sign rule of `RolesGuard`, which does
 * not run on public routes: a guest without a call sign gets the public view.
 */
function seesFullChannel(user?: AuthUser): boolean {
  return !!user && (!!user.callSign || user.role !== GlobalRole.GUEST);
}

@Controller('communication-channel')
export class CommunicationChannelController {
  constructor(
    private readonly communicationChannelService: CommunicationChannelService,
    private readonly membershipService: MembershipService,
  ) {}

  @Post()
  @Roles(GlobalRole.SUPER_ADMIN)
  async create(
    @Body() createCommunicationChannelDto: CreateCommunicationChannelDto,
    @Req() req: RequestWithUser,
  ) {
    return this.communicationChannelService.create(
      createCommunicationChannelDto,
      req.user.id,
    );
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
    return fullView
      ? result
      : { ...result, data: result.data.map(toAnonymousChannel) };
  }

  @Get(':id')
  @Public()
  async findOne(@Param('id') id: string, @Req() req: RequestWithUser) {
    const minimalBranch = !seesFullChannel(req.user);
    const channel = await this.communicationChannelService.findOne(
      id,
      minimalBranch,
    );
    return minimalBranch ? toAnonymousChannel(channel) : channel;
  }

  @Patch(':id')
  @UseGuards(BranchCommunicationChannelAdminGuard)
  async update(
    @Param('id') id: string,
    @Body() updateCommunicationChannelDto: UpdateCommunicationChannelDto,
    @Req() req: RequestWithUser,
  ) {
    return this.communicationChannelService.update(
      id,
      updateCommunicationChannelDto,
      req.user.id,
    );
  }

  @Patch(':id/activate')
  @UseGuards(BranchCommunicationChannelAdminGuard)
  async activate(@Param('id') id: string, @Req() req: RequestWithUser) {
    return this.communicationChannelService.activate(id, req.user.id);
  }

  @Patch(':id/deactivate')
  @UseGuards(BranchCommunicationChannelAdminGuard)
  async deactivate(@Param('id') id: string, @Req() req: RequestWithUser) {
    return this.communicationChannelService.deactivate(id, req.user.id);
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
    return this.communicationChannelService.findByBranch(
      branchId,
      includeInactiveFlag,
      query,
    );
  }

  @Post()
  @UseGuards(BranchAdminGuard)
  async create(
    @Param('branchId') branchId: string,
    @Body() dto: CreateCommunicationChannelDto,
    @Req() req: RequestWithUser,
  ) {
    dto.branchId = branchId;
    return this.communicationChannelService.create(dto, req.user.id);
  }
}
