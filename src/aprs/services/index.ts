import { AprsConnectionService } from './aprs-connection.service';
import { AprsIngestService } from './aprs-ingest.service';
import { AprsSettingsService } from './aprs-settings.service';
import { AprsService } from './aprs.service';

export const services = [
  AprsService,
  AprsSettingsService,
  AprsConnectionService,
  AprsIngestService,
];

export { AprsConnectionService, AprsSettingsService, AprsService };
