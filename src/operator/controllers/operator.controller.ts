import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
  Req,
  Res,
  UseGuards,
  DefaultValuePipe,
  ParseIntPipe,
  forwardRef,
} from '@nestjs/common';
import { CallSignRequestService } from '../../call-sign/services/call-sign-request.service';
import type { Response } from 'express';
import { Operator } from '../entities/operator.entity';
import { GlobalRole, BranchRole } from '../../auth/enums/role.enum';
import { Roles } from '../../auth/decorators/roles.decorator';
import {
  OperatorService,
  OperatorNetItem,
  OperatorSearchResult,
} from '../services/operator.service';
import { FileInterceptor } from '@nestjs/platform-express';
import { OperatorDto } from '../dto/operator.dto';
import { ExcelParserService } from '../services/excel-parser.service';
import {
  OperatorQueryDto,
  OperatorSearchSortDto,
} from '../dto/operator-query.dto';
import { RequestWithUser } from '../../shared/types/request.types';
import { Express } from 'express';
import { PortalOrBranchLeaderGuard } from '../../branch/guards/portal-or-branch-leader.guard';
import { OperatorManagerGuard } from '../../branch/guards/operator-manager.guard';
import { MembershipService } from '../../branch/services/membership.service';
import { CertificateService } from '../../net/services/certificate.service';
import { OperatorDeleteBlocker } from '../types/operator-delete-blocker.type';
import { OwnOperatorOrVolunteerGuard } from '../guards/own-operator-or-volunteer.guard';

@Controller('operator')
export class OperatorController {
  constructor(
    private readonly operatorService: OperatorService,
    private readonly excelParserService: ExcelParserService,
    private readonly membershipService: MembershipService,
    private readonly certificateService: CertificateService,
    @Inject(forwardRef(() => CallSignRequestService))
    private readonly callSignRequestService: CallSignRequestService,
  ) {}

  @Get(':id/call-signs')
  @UseGuards(OwnOperatorOrVolunteerGuard)
  @Roles(GlobalRole.GUEST)
  getOperatorEndedCallSigns(@Param('id') id: string) {
    return this.callSignRequestService.listEndedPeriods(id);
  }

  @Get()
  @Roles(BranchRole.VOLUNTEER)
  getOperators(@Query() query: OperatorQueryDto, @Req() req: RequestWithUser) {
    return this.operatorService.findWithStats(query, req.user?.id);
  }

  @Get('user')
  @Roles(BranchRole.VOLUNTEER)
  getOperatorsWithUser(@Req() req: RequestWithUser): Promise<Operator[]> {
    return this.operatorService.findAllWithUser(req.user?.id);
  }

  @Get('search')
  @Roles(BranchRole.VOLUNTEER)
  searchOperators(
    @Query('q') query: string,
    @Query() { sort }: OperatorSearchSortDto,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit?: number,
    @Query('priorityBranchId') priorityBranchId?: string,
    @Query('date') date?: string,
    @Req() req?: RequestWithUser,
  ): Promise<OperatorSearchResult[]> {
    return this.operatorService.search(
      query,
      sort,
      Math.min(limit, 50),
      priorityBranchId,
      req?.user?.id,
      date,
    );
  }

  @Get(':operatorId/memberships')
  @UseGuards(OwnOperatorOrVolunteerGuard)
  @Roles(GlobalRole.GUEST)
  getOperatorMemberships(@Param('operatorId') operatorId: string) {
    return this.membershipService.getMembershipsForOperator(operatorId);
  }

  @Get(':id')
  @UseGuards(OwnOperatorOrVolunteerGuard)
  @Roles(GlobalRole.GUEST)
  getOperator(
    @Param('id') id: string,
  ): Promise<Operator & { deleteBlockers: OperatorDeleteBlocker[] }> {
    return this.operatorService.findOneWithDeleteBlockers(id);
  }

  @Get(':id/recent-nets')
  @UseGuards(OwnOperatorOrVolunteerGuard)
  @Roles(GlobalRole.GUEST)
  getOperatorRecentNets(
    @Param('id') id: string,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('branchId') branchId?: string,
  ): Promise<OperatorNetItem[]> {
    return this.operatorService.getRecentNets(
      id,
      Math.min(limit, 50),
      offset,
      branchId,
    );
  }

  @Get(':id/certificates')
  @UseGuards(OwnOperatorOrVolunteerGuard)
  @Roles(GlobalRole.GUEST)
  getOperatorCertificates(@Param('id') id: string) {
    return this.operatorService.getCertificates(id);
  }

  @Get(':id/certificates/download-all')
  @UseGuards(OwnOperatorOrVolunteerGuard)
  @Roles(GlobalRole.GUEST)
  async downloadOperatorCertificates(
    @Param('id') id: string,
    @Req() req: RequestWithUser,
    @Res() res: Response,
  ) {
    await this.certificateService.generateOperatorCertificates(
      id,
      req.user.id,
      req.user.callSign,
      res,
    );
  }

  @Post('import')
  @UseGuards(PortalOrBranchLeaderGuard)
  @Roles(GlobalRole.GUEST)
  @UseInterceptors(FileInterceptor('file'))
  async importOperators(
    @UploadedFile() file: Express.Multer.File,
    @Body('mapping') mapping: string,
    @Req() req: RequestWithUser,
  ): Promise<void> {
    const columnMapping = JSON.parse(mapping) as Record<string, string>;
    const operators = await this.excelParserService.parse(
      file.buffer,
      columnMapping,
    );
    await this.operatorService.import(operators, req.user.email);
  }

  @Delete(':id')
  @UseGuards(OperatorManagerGuard)
  @Roles(GlobalRole.GUEST)
  async deleteOperator(@Param('id') id: string): Promise<void> {
    await this.operatorService.delete(id);
  }

  @Patch(':id')
  @UseGuards(OperatorManagerGuard)
  @Roles(GlobalRole.GUEST)
  async updateOperator(
    @Param('id') id: string,
    @Body() dto: OperatorDto,
    @Req() req: RequestWithUser,
  ): Promise<void> {
    await this.operatorService.update(id, dto, req.user.email);
  }
}
