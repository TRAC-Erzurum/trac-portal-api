import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '../../auth/decorators/roles.decorator';
import { GlobalRole } from '../../auth/enums/role.enum';
import { OwnOperatorOrVolunteerGuard } from '../../operator/guards/own-operator-or-volunteer.guard';
import { RequestWithUser } from '../../shared/types/request.types';
import { ProfileStatsService } from '../services/profile-stats.service';

@Controller('operator')
export class OperatorStatsController {
  constructor(private readonly profileStatsService: ProfileStatsService) {}

  @Get(':id/profile-stats')
  @UseGuards(OwnOperatorOrVolunteerGuard)
  @Roles(GlobalRole.GUEST)
  getProfileStats(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
  ) {
    return this.profileStatsService.getProfileStats(id, req.user);
  }
}
