import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Req,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { Readable } from 'stream';
import { Roles } from '../../auth/decorators/roles.decorator';
import { AllowWithoutCallsign } from '../../auth/decorators/allow-without-callsign.decorator';
import { GlobalRole } from '../../auth/enums/role.enum';
import { RequestWithUser } from '../../shared/types/request.types';
import { ContestService } from '../services/contest.service';
import { ContestCertificateService } from '../services/contest-certificate.service';

@Controller()
export class ContestAwardController {
  constructor(
    private readonly contestService: ContestService,
    private readonly contestCertificateService: ContestCertificateService,
  ) {}

  @Get('operator/:id/contest-awards')
  @Roles(GlobalRole.GUEST)
  @AllowWithoutCallsign()
  async operatorAwards(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
  ) {
    return this.contestCertificateService.listOperatorAwards(
      id,
      req.user.id,
      req.user.callSign,
    );
  }

  @Get('contest-awards/:id/preview-data')
  @Roles(GlobalRole.GUEST)
  @AllowWithoutCallsign()
  async previewData(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
  ) {
    return this.contestCertificateService.getPreviewData(
      id,
      req.user.id,
      req.user.callSign,
    );
  }

  @Get('contest-awards/:id/certificate')
  @Roles(GlobalRole.GUEST)
  @AllowWithoutCallsign()
  async certificate(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
    @Res() res: Response,
  ) {
    const award = await this.contestCertificateService.findDownloadableAward(
      id,
      req.user.id,
      req.user.callSign,
    );
    const pdf = await this.contestCertificateService.generateAwardPdf(award);
    const basename =
      this.contestCertificateService.buildAwardPdfBasename(award);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      this.contestCertificateService.buildContentDisposition(`${basename}.pdf`),
    );
    return new Promise<void>((resolve, reject) => {
      const stream = Readable.from(pdf);
      stream.pipe(res);
      stream.on('end', resolve);
      stream.on('error', reject);
    });
  }
}
