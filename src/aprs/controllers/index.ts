import { AprsSettingsController } from './aprs-settings.controller';
import { AprsStationsController } from './aprs-stations.controller';
import { AprsController } from './aprs.controller';

export const controllers = [
  AprsController,
  AprsSettingsController,
  AprsStationsController,
];

export { AprsController, AprsSettingsController };
