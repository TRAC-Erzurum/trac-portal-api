import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AllowWithoutCallsign } from '../../auth/decorators/allow-without-callsign.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { GlobalRole } from '../../auth/enums/role.enum';
import { PortalOrBranchLeaderGuard } from '../../branch/guards/portal-or-branch-leader.guard';
import { SaveDisasterPublishingDto } from '../../publishing/dto';
import { PublicationStatus } from '../../publishing/enums/publication-status.enum';
import { PublicationService } from '../../publishing/services/publication.service';
import { RequestWithUser } from '../../shared/types/request.types';
import {
  AssignMemberDto,
  CreateDisasterDto,
  CreateObservationDto,
  DisasterQueryDto,
  ObservationQueryDto,
  SimilarObservationQueryDto,
  UpdateDisasterDto,
  UpdateMemberDto,
} from '../dto';
import { DisasterAdminGuard } from '../guards/disaster-admin.guard';
import { DisasterService } from '../services/disaster.service';
import { DisasterMembershipService } from '../services/disaster-membership.service';
import { ObservationService } from '../services/observation.service';
@Controller('disaster')
@Roles(GlobalRole.GUEST)
export class DisasterController {
  constructor(
    private readonly disasterService: DisasterService,
    private readonly membershipService: DisasterMembershipService,
    private readonly observationService: ObservationService,
    private readonly publicationService: PublicationService,
  ) {}

  @Get()
  @AllowWithoutCallsign()
  findAll(@Query() query: DisasterQueryDto) {
    return this.disasterService.findAll(query);
  }

  @Get(':id')
  @AllowWithoutCallsign()
  findOne(@Param('id') id: string) {
    return this.disasterService.findOne(id);
  }

  @Post()
  @UseGuards(PortalOrBranchLeaderGuard)
  @AllowWithoutCallsign()
  create(@Body() dto: CreateDisasterDto, @Req() req: RequestWithUser) {
    return this.disasterService.create(
      dto,
      req.user.id,
      req.user.email,
      req.user.callSign,
    );
  }

  @Patch(':id')
  @UseGuards(DisasterAdminGuard)
  @AllowWithoutCallsign()
  update(
    @Param('id') id: string,
    @Body() dto: UpdateDisasterDto,
    @Req() req: RequestWithUser,
  ) {
    return this.disasterService.update(id, dto, req.user.email);
  }

  @Post(':id/archive')
  @UseGuards(DisasterAdminGuard)
  @AllowWithoutCallsign()
  archive(@Param('id') id: string, @Req() req: RequestWithUser) {
    return this.disasterService.archive(id, req.user.id, req.user.callSign);
  }

  @Post(':id/reactivate')
  @UseGuards(DisasterAdminGuard)
  @AllowWithoutCallsign()
  reactivate(@Param('id') id: string, @Req() req: RequestWithUser) {
    return this.disasterService.reactivate(id, req.user.email);
  }

  @Get(':id/publishing')
  @UseGuards(DisasterAdminGuard)
  @AllowWithoutCallsign()
  getPublishing(@Param('id') id: string) {
    return this.publicationService.getDisasterPublishing(id);
  }

  @Put(':id/publishing')
  @UseGuards(DisasterAdminGuard)
  @AllowWithoutCallsign()
  savePublishing(
    @Param('id') id: string,
    @Body() dto: SaveDisasterPublishingDto,
    @Req() req: RequestWithUser,
  ) {
    return this.publicationService.saveDisasterPublishing(
      id,
      dto,
      req.user.email,
    );
  }

  @Get(':id/publishing/history')
  @UseGuards(DisasterAdminGuard)
  @AllowWithoutCallsign()
  publishingHistory(
    @Param('id') id: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: string,
  ) {
    return this.publicationService.getHistory(id, {
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      status: Object.values(PublicationStatus).includes(
        status as PublicationStatus,
      )
        ? (status as PublicationStatus)
        : undefined,
    });
  }

  @Post(':id/publishing/history/:itemId/retry')
  @UseGuards(DisasterAdminGuard)
  @AllowWithoutCallsign()
  retryPublication(
    @Param('id') id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Req() req: RequestWithUser,
  ) {
    return this.publicationService.retryItem(id, itemId, req.user.email);
  }

  @Post(':id/publishing/sync')
  @UseGuards(DisasterAdminGuard)
  @AllowWithoutCallsign()
  syncPublishing(@Param('id') id: string, @Req() req: RequestWithUser) {
    return this.publicationService.syncDisaster(id, req.user.email);
  }

  @Get(':id/members')
  @UseGuards(DisasterAdminGuard)
  @AllowWithoutCallsign()
  listMembers(@Param('id') id: string) {
    return this.membershipService.listMembers(id);
  }

  @Post(':id/members')
  @UseGuards(DisasterAdminGuard)
  @AllowWithoutCallsign()
  assignMember(
    @Param('id') id: string,
    @Body() dto: AssignMemberDto,
    @Req() req: RequestWithUser,
  ) {
    return this.membershipService.assignMember(
      id,
      dto,
      req.user.id,
      req.user.email,
    );
  }

  @Patch(':id/members/:userId')
  @UseGuards(DisasterAdminGuard)
  @AllowWithoutCallsign()
  updateMember(
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Body() dto: UpdateMemberDto,
    @Req() req: RequestWithUser,
  ) {
    return this.membershipService.updateMember(id, userId, dto, req.user.email);
  }

  @Delete(':id/members/:userId')
  @UseGuards(DisasterAdminGuard)
  @AllowWithoutCallsign()
  removeMember(@Param('id') id: string, @Param('userId') userId: string) {
    return this.membershipService.removeMember(id, userId);
  }

  @Get(':id/observations')
  @AllowWithoutCallsign()
  listObservations(
    @Param('id') id: string,
    @Query() query: ObservationQueryDto,
    @Req() req: RequestWithUser,
  ) {
    return this.observationService.findRanked(id, query, req.user);
  }

  @Get(':id/observations/similar')
  @AllowWithoutCallsign()
  findSimilar(
    @Param('id') id: string,
    @Query() query: SimilarObservationQueryDto,
    @Req() req: RequestWithUser,
  ) {
    return this.observationService.findSimilar(id, query, req.user);
  }

  @Post(':id/observations')
  @AllowWithoutCallsign()
  createObservation(
    @Param('id') id: string,
    @Body() dto: CreateObservationDto,
    @Req() req: RequestWithUser,
  ) {
    return this.observationService.create(
      id,
      dto,
      req.user.id,
      req.user.email,
      req.user.callSign,
    );
  }
}
