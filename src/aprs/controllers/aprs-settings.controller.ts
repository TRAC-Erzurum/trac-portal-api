import { Body, Controller, Get, Put, Req, UseFilters } from '@nestjs/common';
import { Roles } from '../../auth/decorators/roles.decorator';
import { GlobalRole } from '../../auth/enums/role.enum';
import { RequestWithUser } from '../../shared/types/request.types';
import { UpdateAprsSettingsDto } from '../dto/update-aprs-settings.dto';
import { AprsValidationFilter } from '../filters/aprs-validation.filter';
import { AprsSettingsService } from '../services/aprs-settings.service';

@Controller('aprs/settings')
@Roles(GlobalRole.SUPER_ADMIN)
@UseFilters(AprsValidationFilter)
export class AprsSettingsController {
  constructor(private readonly settingsService: AprsSettingsService) {}

  @Get()
  get() {
    return this.settingsService.get();
  }

  @Put()
  update(@Req() req: RequestWithUser, @Body() dto: UpdateAprsSettingsDto) {
    return this.settingsService.update(dto, req.user.email);
  }
}
