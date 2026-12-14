import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { entities } from './entities';
import { services } from './services';
import { controllers } from './controllers';
import { Operator } from '../operator/entities/operator.entity';
import { OperatorCallSign } from '../operator/entities/operator-call-sign.entity';
import { OperatorBranchMembership } from '../branch/entities/operator-branch-membership.entity';
import { BranchCallSign } from '../branch/entities/branch-call-sign.entity';
import { Attendee } from '../net/entities/attendee.entity';
import { Net } from '../net/entities/net.entity';
import { NetScheduler } from '../net-scheduler/entities/net-scheduler.entity';
import { Equipment } from '../inventory/entities/equipment.entity';
import { OperatorModule } from '../operator/operator.module';
import { UserModule } from '../user/user.module';
import { BranchModule } from '../branch/branch.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ...entities,
      Operator,
      OperatorCallSign,
      OperatorBranchMembership,
      BranchCallSign,
      Attendee,
      Net,
      NetScheduler,
      Equipment,
    ]),
    forwardRef(() => OperatorModule),
    forwardRef(() => UserModule),
    forwardRef(() => BranchModule),
  ],
  controllers: [...controllers],
  providers: [...services],
  exports: [...services],
})
export class CallSignModule {}
