import { Body, Controller, Get, Put, Query } from '@nestjs/common';
import { Roles } from '../../auth/decorators/roles.decorator';
import { GlobalRole } from '../../auth/enums/role.enum';
import { ListAuditLogsQueryDto } from '../dto/list-audit-logs-query.dto';
import { UpdateAuditSettingsDto } from '../dto/update-audit-settings.dto';
import { AuditLogService } from '../services/audit-log.service';

/** Super-admin view of the audit log. There is no way to edit or delete a row. */
@Controller('audit-logs')
@Roles(GlobalRole.SUPER_ADMIN)
export class AuditLogController {
  constructor(private readonly auditLogService: AuditLogService) {}

  @Get()
  list(@Query() query: ListAuditLogsQueryDto) {
    return this.auditLogService.list(query);
  }

  @Get('actions')
  actions() {
    return this.auditLogService.actions();
  }

  @Get('settings')
  getSettings() {
    return this.auditLogService.getSettings();
  }

  @Put('settings')
  updateSettings(@Body() dto: UpdateAuditSettingsDto) {
    return this.auditLogService.updateSettings(dto.retentionDays);
  }
}
