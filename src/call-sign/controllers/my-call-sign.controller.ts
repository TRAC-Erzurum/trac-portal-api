import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { AllowWithoutCallsign } from '../../auth/decorators/allow-without-callsign.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { CurrentUser } from '../../user/decorators/current-user.decorator';
import { GlobalRole } from '../../auth/enums/role.enum';
import { ICurrentUser } from '../../user/types/user.types';
import { CallSignRequestService } from '../services/call-sign-request.service';
import { CreateCallSignRequestDto } from '../dto/create-call-sign-request.dto';
import { CallSignPreviewQueryDto } from '../dto/call-sign-preview-query.dto';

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

  @Get('call-sign-requests/preview')
  async preview(
    @Query() query: CallSignPreviewQueryDto,
    @CurrentUser() user: ICurrentUser,
  ) {
    return this.callSignRequestService.preview(user.id, query);
  }

  @Post('call-sign-requests')
  async create(
    @Body() dto: CreateCallSignRequestDto,
    @CurrentUser() user: ICurrentUser,
  ) {
    return this.callSignRequestService.create(user.id, dto);
  }

  @Delete('call-sign-requests/:id')
  @HttpCode(200)
  async cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: ICurrentUser,
  ) {
    return this.callSignRequestService.cancel(user.id, id);
  }
}
