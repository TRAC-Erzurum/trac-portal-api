import { AprsConnectionService } from './aprs-connection.service';
import { AprsIngestService } from './aprs-ingest.service';
import { AprsMapService } from './aprs-map.service';
import { AprsSettingsService } from './aprs-settings.service';
import { AprsService } from './aprs.service';

export const services = [
  AprsService,
  AprsSettingsService,
  AprsConnectionService,
  AprsIngestService,
  AprsMapService,
];

export { AprsConnectionService, AprsSettingsService, AprsService };
