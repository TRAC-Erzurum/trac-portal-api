import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { memoryStorage } from 'multer';
import { LogbookService } from '../services/logbook.service';
import { CreateLogbookEntryDto } from '../dto/create-logbook-entry.dto';
import { UpdateLogbookEntryDto } from '../dto/update-logbook-entry.dto';
import { LogbookQueryDto } from '../dto/logbook-query.dto';
import { Roles } from '../../auth/decorators/roles.decorator';
import { GlobalRole } from '../../auth/enums/role.enum';
import { RequestWithUser } from '../../shared/types/request.types';
import { MAX_UPLOAD_BYTES } from '../../shared/constants/upload.constants';

@Controller('logbook')
@Roles(GlobalRole.GUEST)
export class LogbookController {
  constructor(private readonly logbookService: LogbookService) {}

  @Get()
  list(@Query() query: LogbookQueryDto, @Req() req: RequestWithUser) {
    return this.logbookService.list(req.user.id, query);
  }

  @Get('summary')
  summary(@Req() req: RequestWithUser) {
    return this.logbookService.summary(req.user.id);
  }

  @Post()
  create(@Body() dto: CreateLogbookEntryDto, @Req() req: RequestWithUser) {
    return this.logbookService.create(req.user.id, dto);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLogbookEntryDto,
    @Req() req: RequestWithUser,
  ) {
    return this.logbookService.update(req.user.id, id, dto);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: RequestWithUser) {
    return this.logbookService.remove(req.user.id, id);
  }

  @Post('import')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_UPLOAD_BYTES },
    }),
  )
  import(
    @UploadedFile() file: Express.Multer.File,
    @Req() req: RequestWithUser,
  ) {
    return this.logbookService.import(req.user.id, file);
  }
}
