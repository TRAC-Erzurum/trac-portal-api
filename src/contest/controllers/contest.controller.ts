import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
} from '@nestjs/common';
import { Roles } from '../../auth/decorators/roles.decorator';
import { AllowWithoutCallsign } from '../../auth/decorators/allow-without-callsign.decorator';
import { GlobalRole } from '../../auth/enums/role.enum';
import { MembershipService } from '../../branch/services/membership.service';
import { RequestWithUser } from '../../shared/types/request.types';
import { ContestQueryDto } from '../dto/contest-query.dto';
import { ContestService } from '../services/contest.service';
import { ContestProgressService } from '../services/contest-progress.service';

@Controller('contests')
@Roles(GlobalRole.GUEST)
@AllowWithoutCallsign()
export class ContestController {
  constructor(
    private readonly contestService: ContestService,
    private readonly membershipService: MembershipService,
    private readonly progressService: ContestProgressService,
  ) {}

  @Get()
  async findAll(@Query() query: ContestQueryDto) {
    return this.contestService.findAll(query);
  }

  @Get(':id')
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
  ) {
    const contest = await this.contestService.findById(id);
    const detail = await this.contestService.findOneDetail(id);
    let canManage = false;
    if (req.user.id) {
      canManage = await this.membershipService.canActAsBranchLeaderOnBranch(
        req.user.id,
        contest.branchId,
      );
    }
    return { ...detail, canManage };
  }

  @Get(':id/periods/:periodKey/standings')
  async standings(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('periodKey') periodKey: string,
  ) {
    const contest = await this.contestService.findById(id);
    return this.contestService.getStandings(contest, periodKey);
  }

  @Get(':id/periods/:periodKey/my-progress')
  async myProgress(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('periodKey') periodKey: string,
    @Req() req: RequestWithUser,
  ) {
    return this.progressService.getMyProgress(id, periodKey, req.user.id);
  }

  @Get(':id/periods/:periodKey/participants/:operatorId')
  async breakdown(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('periodKey') periodKey: string,
    @Param('operatorId', ParseUUIDPipe) operatorId: string,
  ) {
    const contest = await this.contestService.findById(id);
    return this.contestService.getBreakdown(contest, periodKey, operatorId);
  }
}
