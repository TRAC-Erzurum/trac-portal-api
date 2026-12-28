import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
  UseFilters,
} from '@nestjs/common';
import { AllowWithoutCallsign } from '../../auth/decorators/allow-without-callsign.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { BranchRole } from '../../auth/enums/role.enum';
import { RequestWithUser } from '../../shared/types/request.types';
import { AcceptAprsConsentDto } from '../dto/accept-aprs-consent.dto';
import { CreateAprsDeviceDto } from '../dto/create-aprs-device.dto';
import { UpdateAprsDeviceDto } from '../dto/update-aprs-device.dto';
import { AprsValidationFilter } from '../filters/aprs-validation.filter';
import { AprsService } from '../services/aprs.service';

const DeviceId = () =>
  Param(
    'id',
    new ParseUUIDPipe({
      exceptionFactory: () => new NotFoundException('error.notFound'),
    }),
  );

/** Every route acts on the caller's own data only. */
@Controller('aprs/me')
@UseFilters(AprsValidationFilter)
export class AprsController {
  constructor(private readonly aprsService: AprsService) {}

  @Get()
  @Roles(BranchRole.VOLUNTEER)
  getMe(@Req() req: RequestWithUser) {
    return this.aprsService.getMe(req.user.id);
  }

  @Put('consent')
  @Roles(BranchRole.VOLUNTEER)
  acceptConsent(
    @Req() req: RequestWithUser,
    @Body() _dto: AcceptAprsConsentDto,
  ) {
    return this.aprsService.acceptConsent(req.user.id, req.user.email);
  }

  /** Withdrawing needs a session only, so it works after eligibility is lost. */
  @Delete('consent')
  @AllowWithoutCallsign()
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteConsent(@Req() req: RequestWithUser) {
    return this.aprsService.deleteConsent(req.user.id);
  }

  @Get('equipment')
  @Roles(BranchRole.VOLUNTEER)
  getEquipmentOptions(@Req() req: RequestWithUser) {
    return this.aprsService.getEquipmentOptions(req.user.id);
  }

  @Post('devices')
  @Roles(BranchRole.VOLUNTEER)
  createDevice(@Req() req: RequestWithUser, @Body() dto: CreateAprsDeviceDto) {
    return this.aprsService.createDevice(req.user.id, req.user.email, dto);
  }

  @Patch('devices/:id')
  @Roles(BranchRole.VOLUNTEER)
  updateDevice(
    @Req() req: RequestWithUser,
    @DeviceId() id: string,
    @Body() dto: UpdateAprsDeviceDto,
  ) {
    return this.aprsService.updateDevice(req.user.id, req.user.email, id, dto);
  }

  @Delete('devices/:id')
  @Roles(BranchRole.VOLUNTEER)
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteDevice(@Req() req: RequestWithUser, @DeviceId() id: string) {
    return this.aprsService.deleteDevice(req.user.id, id);
  }
}
