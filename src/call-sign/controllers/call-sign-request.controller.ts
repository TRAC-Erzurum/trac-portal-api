import {
  Body,
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PortalOrBranchLeaderGuard } from '../../branch/guards/portal-or-branch-leader.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { GlobalRole } from '../../auth/enums/role.enum';
import { CurrentUser } from '../../user/decorators/current-user.decorator';
import { ICurrentUser } from '../../user/types/user.types';
import { CallSignRequestService } from '../services/call-sign-request.service';
import { RejectCallSignRequestDto } from '../dto/reject-call-sign-request.dto';

@Controller('call-sign-requests')
@UseGuards(PortalOrBranchLeaderGuard)
@Roles(GlobalRole.GUEST)
export class CallSignRequestController {
  constructor(
    private readonly callSignRequestService: CallSignRequestService,
  ) {}

  @Post(':id/approve')
  @HttpCode(200)
  async approve(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: ICurrentUser,
  ) {
    return this.callSignRequestService.approve(user.id, id);
  }

  @Post(':id/reject')
  @HttpCode(200)
  async reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectCallSignRequestDto,
    @CurrentUser() user: ICurrentUser,
  ) {
    return this.callSignRequestService.reject(user.id, id, dto.reason);
  }
}
