import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OperatorModule } from '../operator/operator.module';
import { controllers } from './controllers';
import { services } from './services';
import { entities } from './entities';
import { Operator } from '../operator/entities/operator.entity';
import { ManageNetGuard } from './guards/manage-net.guard';
import { UserModule } from '../user/user.module';
import { BranchModule } from '../branch/branch.module';
import { CertificateTemplateModule } from '../certificate-template/certificate-template.module';
import { QthModule } from '../qth/qth.module';
import { LogbookModule } from '../logbook/logbook.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([...entities, Operator]),
    forwardRef(() => OperatorModule),
    forwardRef(() => UserModule),
    forwardRef(() => BranchModule),
    CertificateTemplateModule,
    QthModule,
    LogbookModule,
  ],
  controllers: controllers,
  providers: [...services, ManageNetGuard],
  exports: [...services],
})
export class NetModule {}
