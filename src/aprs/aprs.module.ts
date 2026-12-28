import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BranchCommunicationChannel } from '../communication-channel/entities/branch-communication-channel.entity';
import { EquipmentCategory } from '../inventory/entities/equipment-category.entity';
import { EquipmentStatus } from '../inventory/entities/equipment-status.entity';
import { Equipment } from '../inventory/entities/equipment.entity';
import { Operator } from '../operator/entities/operator.entity';
import { controllers } from './controllers';
import { AprsConsent, AprsDevice, AprsPosition, AprsSetting } from './entities';
import { services } from './services';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AprsSetting,
      AprsConsent,
      AprsDevice,
      AprsPosition,
      Operator,
      Equipment,
      EquipmentCategory,
      EquipmentStatus,
      BranchCommunicationChannel,
    ]),
  ],
  controllers,
  providers: services,
  exports: services,
})
export class AprsModule {}
