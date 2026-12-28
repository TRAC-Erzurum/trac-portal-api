import { Controller, Get, Param, Query, Req, UseFilters } from '@nestjs/common';
import { RequestWithUser } from '../../shared/types/request.types';
import { AprsTrackQueryDto } from '../dto/aprs-track-query.dto';
import { AprsValidationFilter } from '../filters/aprs-validation.filter';
import { AprsMapService } from '../services/aprs-map.service';

/** Any role with a verified call sign; the service enforces it. */
@Controller('aprs/stations')
@UseFilters(AprsValidationFilter)
export class AprsStationsController {
  constructor(private readonly mapService: AprsMapService) {}

  @Get()
  getStations(@Req() req: RequestWithUser) {
    return this.mapService.getStations(req.user.id);
  }

  @Get(':callSign/track')
  getTrack(
    @Req() req: RequestWithUser,
    @Param('callSign') callSign: string,
    @Query() query: AprsTrackQueryDto,
  ) {
    return this.mapService.getTrack(req.user.id, callSign, query);
  }
}
