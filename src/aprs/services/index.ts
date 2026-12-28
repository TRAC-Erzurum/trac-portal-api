import { AprsConnectionService } from './aprs-connection.service';
import { AprsSettingsService } from './aprs-settings.service';
import { AprsService } from './aprs.service';

export const services = [
  AprsService,
  AprsSettingsService,
  AprsConnectionService,
];

export { AprsConnectionService, AprsSettingsService, AprsService };
