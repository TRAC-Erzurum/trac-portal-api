import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AprsModule } from '../aprs/aprs.module';
import { BranchModule } from '../branch/branch.module';
import { BranchCommunicationChannel } from '../communication-channel/entities/branch-communication-channel.entity';
import {
  EquipmentCategory,
  CategoryPropertyDefinition,
  EquipmentStatus,
  Equipment,
  EquipmentPhoto,
  EquipmentPropertyValue,
  EquipmentRelation,
} from './entities';
import { OperatorBranchMembership } from '../branch/entities/operator-branch-membership.entity';
import { controllers } from './controllers';
import {
  services,
  EquipmentService,
  EquipmentCategoryService,
  EquipmentStatusService,
} from './services';

@Module({
  imports: [
    AprsModule,
    BranchModule,
    TypeOrmModule.forFeature([
      EquipmentCategory,
      CategoryPropertyDefinition,
      EquipmentStatus,
      Equipment,
      EquipmentPhoto,
      EquipmentPropertyValue,
      EquipmentRelation,
      OperatorBranchMembership,
      BranchCommunicationChannel,
    ]),
  ],
  controllers: [...controllers],
  providers: [...services],
  exports: [EquipmentService, EquipmentCategoryService, EquipmentStatusService],
})
export class InventoryModule {}
