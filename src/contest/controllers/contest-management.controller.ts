import {
  Body,
  Controller,
  Delete,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { BranchAdminGuard } from '../../branch/guards/branch-admin.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { GlobalRole } from '../../auth/enums/role.enum';
import { RequestWithUser } from '../../shared/types/request.types';
import { CreateContestDto } from '../dto/create-contest.dto';
import { UpdateContestDto } from '../dto/update-contest.dto';
import { ContestService } from '../services/contest.service';

@Controller('branches/:branchId/contests')
export class ContestManagementController {
  constructor(private readonly contestService: ContestService) {}

  @Post()
  @UseGuards(BranchAdminGuard)
  @Roles(GlobalRole.GUEST)
  async create(
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: CreateContestDto,
    @Req() req: RequestWithUser,
  ) {
    return this.contestService.create(dto, branchId, req.user.callSign);
  }

  @Patch(':id')
  @UseGuards(BranchAdminGuard)
  @Roles(GlobalRole.GUEST)
  async update(
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateContestDto,
    @Req() req: RequestWithUser,
  ) {
    return this.contestService.update(id, branchId, dto, req.user.callSign);
  }

  @Post(':id/cancel')
  @UseGuards(BranchAdminGuard)
  @Roles(GlobalRole.GUEST)
  async cancel(
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
  ) {
    return this.contestService.cancel(id, branchId, req.user.callSign);
  }

  @Delete(':id')
  @UseGuards(BranchAdminGuard)
  @Roles(GlobalRole.GUEST)
  async remove(
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.contestService.delete(id, branchId);
    return { success: true };
  }
}
