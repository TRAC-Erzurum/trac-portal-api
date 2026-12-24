import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OperatorBranchMembership } from '../branch/entities/operator-branch-membership.entity';
import { ContestModule } from '../contest/contest.module';
import { Contest } from '../contest/entities/contest.entity';
import { LogbookEntry } from '../logbook/entities/logbook-entry.entity';
import { LogbookModule } from '../logbook/logbook.module';
import { Attendee } from '../net/entities/attendee.entity';
import { Net } from '../net/entities/net.entity';
import { NetScheduler } from '../net-scheduler/entities/net-scheduler.entity';
import { NetSchedulerModule } from '../net-scheduler/net-scheduler.module';
import { OperatorCallSign } from '../operator/entities/operator-call-sign.entity';
import { Operator } from '../operator/entities/operator.entity';
import { OperatorStatsController } from './controllers/operator-stats.controller';
import { GoalsService } from './services/goals.service';
import { ProfileStatsService } from './services/profile-stats.service';
import { QsoLocationService } from './services/qso-location.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Attendee,
      Contest,
      LogbookEntry,
      Net,
      NetScheduler,
      Operator,
      OperatorBranchMembership,
      OperatorCallSign,
    ]),
    ContestModule,
    LogbookModule,
    NetSchedulerModule,
  ],
  controllers: [OperatorStatsController],
  providers: [ProfileStatsService, GoalsService, QsoLocationService],
})
export class StatsModule {}
