import { EquipmentCategoryService } from './equipment-category.service';
import { EquipmentStatusService } from './equipment-status.service';
import { EquipmentStationService } from './equipment-station.service';
import { EquipmentService } from './equipment.service';

export { EquipmentCategoryService } from './equipment-category.service';
export { EquipmentStatusService } from './equipment-status.service';
export { EquipmentService } from './equipment.service';

export const services = [
  EquipmentCategoryService,
  EquipmentStatusService,
  EquipmentService,
  EquipmentStationService,
];
