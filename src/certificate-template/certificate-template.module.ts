import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CertificateTemplate } from './entities/certificate-template.entity';
import { CertificateTemplateService } from './certificate-template.service';
import { CertificateTemplateController } from './certificate-template.controller';
import { CertificateRendererService } from './certificate-renderer.service';
import { BranchModule } from '../branch/branch.module';
import { Net } from '../net/entities/net.entity';
import { Contest } from '../contest/entities/contest.entity';
import { ContestResult } from '../contest/entities/contest-result.entity';
import { ContestAward } from '../contest/entities/contest-award.entity';
import { NetScheduler } from '../net-scheduler/entities/net-scheduler.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      CertificateTemplate,
      Net,
      Contest,
      ContestResult,
      ContestAward,
      NetScheduler,
    ]),
    BranchModule,
  ],
  controllers: [CertificateTemplateController],
  providers: [CertificateTemplateService, CertificateRendererService],
  exports: [CertificateTemplateService, CertificateRendererService],
})
export class CertificateTemplateModule {}
