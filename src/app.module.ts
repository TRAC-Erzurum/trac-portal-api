import { Module, Logger, OnApplicationShutdown } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { resolve } from 'node:path';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ScheduleModule } from '@nestjs/schedule';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { UserModule } from './user/user.module';
import databaseConfig from './shared/config/database.config';
import r2Config from './shared/config/r2.config';
import { StorageModule } from './shared/storage';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { RolesGuard } from './auth/guards/roles.guard';
import { NetModule } from './net/net.module';
import { OperatorModule } from './operator/operator.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { ActivityModule } from './activity/activity.module';
import { AppController } from './app.controller';
import { QthModule } from './qth/qth.module';
import { BranchModule } from './branch/branch.module';
import { CallSignModule } from './call-sign/call-sign.module';
import { CommunicationChannelModule } from './communication-channel/communication-channel.module';
import { NetSchedulerModule } from './net-scheduler/net-scheduler.module';
import { CertificateTemplateModule } from './certificate-template/certificate-template.module';
import { InventoryModule } from './inventory/inventory.module';
import { FeedbackModule } from './feedback/feedback.module';
import { DisasterModule } from './disaster/disaster.module';
import { OidcModule } from './oidc/oidc.module';
import { PublishingModule } from './publishing/publishing.module';
import { LogbookModule } from './logbook/logbook.module';
import { ContestModule } from './contest/contest.module';
import { StatsModule } from './stats/stats.module';
import { AuditModule } from './audit/audit.module';
import { AprsModule } from './aprs/aprs.module';
import { AuditGuard } from './audit/guards/audit.guard';
import { AuditTargetInterceptor } from './audit/interceptors/audit-target.interceptor';

@Module({
  imports: [
    ConfigModule.forRoot({
      // Resolve api/.env even when process.cwd() is repo root or another workspace folder
      envFilePath: [resolve(__dirname, '../.env'), '.env'],
      load: [databaseConfig, r2Config],
      isGlobal: true,
    }),
    ThrottlerModule.forRoot({
      throttlers: [
        {
          name: 'default',
          ttl: 60000,
          limit: 100,
        },
      ],
    }),
    EventEmitterModule.forRoot(),
    ScheduleModule.forRoot(),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService): TypeOrmModuleOptions => {
        const config = configService.get<TypeOrmModuleOptions>('database');
        if (!config) {
          throw new Error('Database config is not defined');
        }
        return config;
      },
    }),
    AuthModule,
    UserModule,
    NetModule,
    OperatorModule,
    DashboardModule,
    ActivityModule,
    QthModule,
    BranchModule,
    CallSignModule,
    CommunicationChannelModule,
    NetSchedulerModule,
    CertificateTemplateModule,
    InventoryModule,
    StorageModule,
    FeedbackModule,
    DisasterModule,
    OidcModule,
    PublishingModule,
    LogbookModule,
    ContestModule,
    StatsModule,
    AuditModule,
    AprsModule,
  ],
  providers: [
    // First, so it sees the requests the other guards refuse.
    { provide: APP_GUARD, useClass: AuditGuard },
    { provide: APP_INTERCEPTOR, useClass: AuditTargetInterceptor },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    Logger,
  ],
  controllers: [AppController],
})
export class AppModule implements OnApplicationShutdown {
  async onApplicationShutdown(signal: string) {
    console.log(`Application is shutting down...`, signal);
  }
}
