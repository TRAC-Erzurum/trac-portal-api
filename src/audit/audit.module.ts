import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../user/entities/user.entity';
import { UserModule } from '../user/user.module';
import { controllers } from './controllers';
import { AuditLogSetting } from './entities/audit-log-setting.entity';
import { AuditLog } from './entities/audit-log.entity';
import { services } from './services';

@Module({
  imports: [
    TypeOrmModule.forFeature([AuditLog, AuditLogSetting, User]),
    UserModule,
  ],
  controllers,
  providers: services,
  exports: services,
})
export class AuditModule {}
