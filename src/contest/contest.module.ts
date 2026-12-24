import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { entities } from './entities';
import { controllers } from './controllers';
import { services } from './services';
import { Attendee } from '../net/entities/attendee.entity';
import { Net } from '../net/entities/net.entity';
import { Branch } from '../branch/entities/branch.entity';
import { Operator } from '../operator/entities/operator.entity';
import { BranchCallSign } from '../branch/entities/branch-call-sign.entity';
import { LogbookModule } from '../logbook/logbook.module';
import { CertificateTemplateModule } from '../certificate-template/certificate-template.module';
import { BranchModule } from '../branch/branch.module';
import { UserModule } from '../user/user.module';
import { NetScheduler } from '../net-scheduler/entities/net-scheduler.entity';
import { NetSchedulerModule } from '../net-scheduler/net-scheduler.module';
import { LogbookEntry } from '../logbook/entities/logbook-entry.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ...entities,
      Attendee,
      Net,
      Branch,
      Operator,
      BranchCallSign,
      NetScheduler,
      LogbookEntry,
    ]),
    NetSchedulerModule,
    LogbookModule,
    CertificateTemplateModule,
    BranchModule,
    UserModule,
  ],
  controllers,
  providers: services,
  exports: services,
})
export class ContestModule {}
