import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { extname } from 'path';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CertificateTemplate } from './entities/certificate-template.entity';
import type { CertificateTemplateElement } from './entities/certificate-template.entity';
import { CreateCertificateTemplateDto } from './dto/create-certificate-template.dto';
import { UpdateCertificateTemplateDto } from './dto/update-certificate-template.dto';
import { BranchService } from '../branch/services/branch.service';
import { Net } from '../net/entities/net.entity';
import { Contest } from '../contest/entities/contest.entity';
import { ContestResult } from '../contest/entities/contest-result.entity';
import { ContestAward } from '../contest/entities/contest-award.entity';
import { ContestRecurrence } from '../contest/enums/contest-recurrence.enum';
import { FileStorageService } from '../shared/storage';
import { NetScheduler } from '../net-scheduler/entities/net-scheduler.entity';
import { CopyCertificateTemplateDto } from './dto/copy-certificate-template.dto';

@Injectable()
export class CertificateTemplateService {
  private static readonly DEFAULT_ELEMENT_BOX_WIDTH = 40;

  private static readonly DEFAULT_ELEMENT_BOX_HEIGHT = 8;

  private static readonly DEFAULT_ELEMENT_TEXT_ALIGN:
    'left' | 'center' | 'right' = 'left';

  constructor(
    @InjectRepository(CertificateTemplate)
    private readonly templateRepository: Repository<CertificateTemplate>,
    @InjectRepository(Net)
    private readonly netRepository: Repository<Net>,
    @InjectRepository(Contest)
    private readonly contestRepository: Repository<Contest>,
    @InjectRepository(ContestResult)
    private readonly resultRepository: Repository<ContestResult>,
    @InjectRepository(ContestAward)
    private readonly awardRepository: Repository<ContestAward>,
    @InjectRepository(NetScheduler)
    private readonly schedulerRepository: Repository<NetScheduler>,
    private readonly branchService: BranchService,
    private readonly fileStorage: FileStorageService,
  ) {}

  async findByBranchId(branchId: string): Promise<CertificateTemplate[]> {
    await this.branchService.findOne(branchId);
    return this.templateRepository.find({
      where: { branchId },
      order: { createdAt: 'DESC' },
    });
  }

  async findOne(id: string, branchId?: string): Promise<CertificateTemplate> {
    const template = await this.templateRepository.findOne({
      where: { id },
      relations: { branch: true },
    });
    if (!template) {
      throw new NotFoundException('error.notFound');
    }
    if (branchId && template.branchId !== branchId) {
      throw new ForbiddenException('error.forbiddenDescription');
    }
    return template;
  }

  private sanitizeElements(
    elements: CreateCertificateTemplateDto['elements'],
  ): CertificateTemplateElement[] {
    return (elements ?? []).map((el) => ({
      type: el.type,
      content: el.content,
      placeholderKey: el.placeholderKey,
      x: el.x,
      y: el.y,
      boxWidth:
        el.boxWidth ?? CertificateTemplateService.DEFAULT_ELEMENT_BOX_WIDTH,
      boxHeight:
        el.boxHeight ?? CertificateTemplateService.DEFAULT_ELEMENT_BOX_HEIGHT,
      textAlign:
        el.textAlign ?? CertificateTemplateService.DEFAULT_ELEMENT_TEXT_ALIGN,
      fontSize: el.fontSize,
      color: el.color,
      fontFamily: el.fontFamily,
      bold: el.bold,
    }));
  }

  async create(
    branchId: string,
    dto: CreateCertificateTemplateDto,
    createdBy: string,
  ): Promise<CertificateTemplate> {
    await this.branchService.findOne(branchId);
    const template = this.templateRepository.create({
      name: dto.name,
      imagePath: dto.imagePath,
      branchId,
      elements: this.sanitizeElements(dto.elements),
      createdBy,
      updatedBy: [],
    });
    return this.templateRepository.save(template);
  }

  async update(
    id: string,
    branchId: string,
    dto: UpdateCertificateTemplateDto,
    updatedBy: string,
  ): Promise<CertificateTemplate> {
    const template = await this.findOne(id, branchId);
    if (dto.name !== undefined) template.name = dto.name;
    if (dto.imagePath !== undefined) {
      if (template.imagePath && template.imagePath !== dto.imagePath) {
        const oldLogicalPath = template.imagePath.replace(/^\//, '');
        await this.fileStorage.delete(oldLogicalPath);
      }
      template.imagePath = dto.imagePath;
    }
    if (dto.elements !== undefined)
      template.elements = this.sanitizeElements(dto.elements);
    template.updatedBy = [...(template.updatedBy || []), updatedBy];
    return this.templateRepository.save(template);
  }

  async copy(
    id: string,
    branchId: string,
    dto: CopyCertificateTemplateDto,
    createdBy: string,
  ): Promise<CertificateTemplate> {
    const source = await this.findOne(id, branchId);
    const imagePath =
      dto.imagePath && dto.imagePath !== source.imagePath
        ? dto.imagePath
        : await this.duplicateImage(source.imagePath);
    const template = this.templateRepository.create({
      name: dto.name ?? `${source.name} - kopya`,
      imagePath,
      branchId,
      elements: dto.elements
        ? this.sanitizeElements(dto.elements)
        : source.elements,
      createdBy,
      updatedBy: [],
    });
    return this.templateRepository.save(template);
  }

  /** Copies the stored file: deleting a template deletes its image. */
  private async duplicateImage(imagePath: string): Promise<string> {
    const file = await this.fileStorage.getWithContentType(
      imagePath.replace(/^\//, ''),
    );
    if (!file) {
      throw new NotFoundException('error.notFound');
    }
    const logicalPath = `uploads/certificate-templates/${randomUUID()}${extname(imagePath)}`;
    await this.fileStorage.putBytes(logicalPath, file.body, file.contentType);
    return `/${logicalPath}`;
  }

  /** How many places render, or will render, this template. */
  async getUsage(
    templateId: string,
  ): Promise<{ nets: number; schedulers: number; contests: number }> {
    const where = { certificateTemplateId: templateId };
    const [nets, schedulers, contests, awards] = await Promise.all([
      this.netRepository.count({ where }),
      this.schedulerRepository.count({ where }),
      this.getContestsUsingTemplate(templateId),
      this.awardRepository.find({ where, select: { contestId: true } }),
    ]);
    const contestIds = new Set([
      ...contests.map((contest) => contest.id),
      ...awards.map((award) => award.contestId),
    ]);
    return { nets, schedulers, contests: contestIds.size };
  }

  async getNetsUsingTemplate(
    templateId: string,
  ): Promise<{ id: string; name: string }[]> {
    const nets = await this.netRepository.find({
      where: { certificateTemplateId: templateId },
      select: { id: true, name: true },
    });
    return nets;
  }

  async getContestsUsingTemplate(
    templateId: string,
  ): Promise<{ id: string; name: string }[]> {
    const contests = await this.contestRepository.find({
      where: [
        { rankCertificateTemplateId: templateId },
        { thresholdCertificateTemplateId: templateId },
      ],
      select: { id: true, name: true },
    });
    return contests;
  }

  /** True when every period up to now is finalized (used by the delete check). */
  private async isContestFullyFinalized(contest: Contest): Promise<boolean> {
    if (contest.recurrence === ContestRecurrence.ONE_TIME) {
      const count = await this.resultRepository.count({
        where: { contestId: contest.id, periodKey: 'once' },
      });
      return count > 0;
    }
    if (!contest.endsAt) return false; // open-ended recurring
    const { listPeriods } = await import('../contest/utils/contest-periods');
    const periods = listPeriods(
      {
        recurrence: contest.recurrence,
        startsAt: contest.startsAt,
        endsAt: contest.endsAt,
        graceHours: contest.graceHours,
      },
      new Date(contest.endsAt),
    );
    const last = periods[periods.length - 1];
    if (!last) return false;
    const count = await this.resultRepository.count({
      where: { contestId: contest.id, periodKey: last.key },
    });
    return count > 0;
  }

  async remove(
    id: string,
    branchId: string,
    force?: boolean,
  ): Promise<{ deleted: boolean; netsUpdated?: number }> {
    const template = await this.findOne(id, branchId);
    const awardsUsing = await this.awardRepository.count({
      where: { certificateTemplateId: id },
    });
    if (awardsUsing > 0) {
      throw new ConflictException('error.certificateTemplateUsedByContest');
    }
    const contestsUsing = await this.contestRepository.find({
      where: [
        { rankCertificateTemplateId: id },
        { thresholdCertificateTemplateId: id },
      ],
    });
    for (const contest of contestsUsing) {
      if (
        !contest.cancelledAt &&
        !(await this.isContestFullyFinalized(contest))
      ) {
        throw new ConflictException('error.certificateTemplateUsedByContest');
      }
    }
    const netsUsing = await this.getNetsUsingTemplate(id);
    if (netsUsing.length > 0 && !force) {
      throw new ConflictException({
        message: 'error.templateInUse',
        netsUsing: netsUsing.map((n) => ({ id: n.id, name: n.name })),
      });
    }
    if (netsUsing.length > 0) {
      await this.netRepository.update(
        { certificateTemplateId: id },
        { certificateTemplateId: null },
      );
    }
    if (contestsUsing.length > 0) {
      await this.contestRepository.update(
        { rankCertificateTemplateId: id },
        { rankCertificateTemplateId: null },
      );
      await this.contestRepository.update(
        { thresholdCertificateTemplateId: id },
        { thresholdCertificateTemplateId: null },
      );
    }
    if (template.imagePath) {
      const logicalPath = template.imagePath.replace(/^\//, '');
      await this.fileStorage.delete(logicalPath);
    }
    await this.templateRepository.remove(template);
    return { deleted: true, netsUpdated: netsUsing.length };
  }
}
