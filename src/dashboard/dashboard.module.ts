import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DashboardController } from './controllers/dashboard.controller';
import { DashboardService } from './services/dashboard.service';
import { DashboardViewerService } from './services/dashboard-viewer.service';
import { DashboardOperationsService } from './services/dashboard-operations.service';
import { DashboardDisasterService } from './services/dashboard-disaster.service';
import { DashboardTasksService } from './services/dashboard-tasks.service';
import { Net } from '../net/entities/net.entity';
import { Attendee } from '../net/entities/attendee.entity';
import { Operator } from '../operator/entities/operator.entity';
import { OperatorBranchMembership } from '../branch/entities/operator-branch-membership.entity';
import { User } from '../user/entities/user.entity';
import { NetScheduler } from '../net-scheduler/entities/net-scheduler.entity';
import { Disaster } from '../disaster/entities/disaster.entity';
import { DisasterMembership } from '../disaster/entities/disaster-membership.entity';
import { Observation } from '../disaster/entities/observation.entity';
import { ObservationFeedback } from '../disaster/entities/observation-feedback.entity';
import { Feedback } from '../feedback/entities/feedback.entity';
import { LogbookEntry } from '../logbook/entities/logbook-entry.entity';
import { AuthModule } from '../auth/auth.module';
import { BranchModule } from '../branch/branch.module';
import { CallSignModule } from '../call-sign/call-sign.module';
import { DisasterModule } from '../disaster/disaster.module';
import { NetSchedulerModule } from '../net-scheduler/net-scheduler.module';
import { OperatorModule } from '../operator/operator.module';
import { UserModule } from '../user/user.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Net,
      Attendee,
      Operator,
      OperatorBranchMembership,
      User,
      NetScheduler,
      Disaster,
      DisasterMembership,
      Observation,
      ObservationFeedback,
      Feedback,
      LogbookEntry,
    ]),
    AuthModule,
    BranchModule,
    CallSignModule,
    DisasterModule,
    NetSchedulerModule,
    OperatorModule,
    UserModule,
  ],
  controllers: [DashboardController],
  providers: [
    DashboardService,
    DashboardViewerService,
    DashboardOperationsService,
    DashboardDisasterService,
    DashboardTasksService,
  ],
  exports: [DashboardService],
})
export class DashboardModule {}
