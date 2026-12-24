import { Controller, Get, Req } from '@nestjs/common';
import { Roles } from '../../auth/decorators/roles.decorator';
import { AllowWithoutCallsign } from '../../auth/decorators/allow-without-callsign.decorator';
import { BranchRole, GlobalRole } from '../../auth/enums/role.enum';
import { RequestWithUser } from '../../shared/types/request.types';
import { DashboardOperationsService } from '../services/dashboard-operations.service';
import { DashboardDisasterService } from '../services/dashboard-disaster.service';
import { DashboardTasksService } from '../services/dashboard-tasks.service';

@Controller('dashboard')
export class DashboardController {
  constructor(
    private readonly operationsService: DashboardOperationsService,
    private readonly disasterService: DashboardDisasterService,
    private readonly tasksService: DashboardTasksService,
  ) {}

  @Get('operations')
  @Roles(BranchRole.VOLUNTEER)
  getOperations(@Req() req: RequestWithUser) {
    return this.operationsService.getOperations(req.user.id);
  }

  @Get('confirmations')
  @Roles(GlobalRole.GUEST)
  getConfirmations(@Req() req: RequestWithUser) {
    return this.disasterService.getConfirmations(req.user.id);
  }

  @Get('tasks')
  @Roles(GlobalRole.GUEST)
  @AllowWithoutCallsign()
  getTasks(@Req() req: RequestWithUser) {
    return this.tasksService.getTasks(req.user.id);
  }

  @Get('last-net')
  @Roles(BranchRole.VOLUNTEER)
  async getLastNet(@Req() req: RequestWithUser) {
    return this.operationsService.getLastNet(req.user.id);
  }
}
