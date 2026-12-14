import { Controller, Get } from '@nestjs/common';
import { AllowWithoutCallsign } from '../../auth/decorators/allow-without-callsign.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { CurrentUser } from '../../user/decorators/current-user.decorator';
import { GlobalRole } from '../../auth/enums/role.enum';
import { CallSignRequestService } from '../services/call-sign-request.service';
import { ICurrentUser } from '../../user/types/user.types';

@Controller('user/me')
@Roles(GlobalRole.GUEST)
export class MyCallSignController {
  constructor(
    private readonly callSignRequestService: CallSignRequestService,
  ) {}

  @Get('call-signs')
  @AllowWithoutCallsign()
  async getCallSigns(@CurrentUser() user: ICurrentUser) {
    return this.callSignRequestService.listForUser(user.id);
  }
}
