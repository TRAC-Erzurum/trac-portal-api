import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ContestAward } from '../entities/contest-award.entity';
import { ContestResult } from '../entities/contest-result.entity';
import { Contest } from '../entities/contest.entity';
import { ContestRecurrence } from '../enums/contest-recurrence.enum';
import { ContestAwardType } from '../enums/contest-award-type.enum';
import { Operator } from '../../operator/entities/operator.entity';
import { BranchCallSign } from '../../branch/entities/branch-call-sign.entity';
import { CertificateRendererService } from '../../certificate-template/certificate-renderer.service';
import { UserService } from '../../user/services/user.service';
import { MembershipService } from '../../branch/services/membership.service';
import { GlobalRole } from '../../auth/enums/role.enum';
import { extractPlainCallSign } from '../../shared/utils/call-sign.util';

const MONTHS_TR = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];

@Injectable()
export class ContestCertificateService {
  constructor(
    @InjectRepository(ContestAward)
    private readonly awardRepository: Repository<ContestAward>,
    @InjectRepository(ContestResult)
    private readonly resultRepository: Repository<ContestResult>,
    @InjectRepository(Operator)
    private readonly operatorRepository: Repository<Operator>,
    @InjectRepository(BranchCallSign)
    private readonly branchCallSignRepository: Repository<BranchCallSign>,
    private readonly certificateRenderer: CertificateRendererService,
    private readonly userService: UserService,
    private readonly membershipService: MembershipService,
  ) {}

  async canDownloadAward(
    award: ContestAward,
    userId: string,
    userCallSign?: string,
  ): Promise<boolean> {
    const effectiveRole = await this.userService.getEffectiveRole(userId);
    if (effectiveRole === GlobalRole.SUPER_ADMIN) return true;
    if (award.operator?.user?.id === userId) return true;
    if (userCallSign && extractPlainCallSign(userCallSign) === award.callSign) {
      return true;
    }
    if (
      await this.membershipService.canActAsBranchLeaderOnBranch(
        userId,
        award.contest.branchId,
      )
    ) {
      return true;
    }
    return false;
  }

  private formatPeriodLabel(
    contest: Contest,
    periodKey: string,
    result: ContestResult | null,
  ): string {
    if (contest.recurrence === ContestRecurrence.ONE_TIME) {
      const s = result?.periodStart ?? contest.startsAt;
      const e = result?.periodEnd ?? contest.endsAt;
      const fmt = (d: Date) =>
        `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${d.getUTCFullYear()}`;
      return `${fmt(new Date(s))} – ${e ? fmt(new Date(e)) : ''}`;
    }
    if (contest.recurrence === ContestRecurrence.WEEKLY) return periodKey;
    if (contest.recurrence === ContestRecurrence.MONTHLY) {
      const [y, m] = periodKey.split('-').map(Number);
      return `${MONTHS_TR[(m ?? 1) - 1]} ${y}`;
    }
    return periodKey;
  }

  private async organizerDefaultCallSign(branchId: string): Promise<string> {
    const cs = await this.branchCallSignRepository.findOne({
      where: { branchId, isDefault: true },
    });
    return cs?.callSign ?? '';
  }

  private async buildPlaceholders(
    award: ContestAward,
  ): Promise<Record<string, string>> {
    const operator = await this.operatorRepository.findOne({
      where: { id: award.operatorId },
    });
    const result = await this.resultRepository.findOne({
      where: { contestId: award.contestId, periodKey: award.periodKey },
    });
    const branchName = award.contest.branch?.name ?? '';
    const branchCallSign = await this.organizerDefaultCallSign(
      award.contest.branchId,
    );
    const periodLabel = this.formatPeriodLabel(
      award.contest,
      award.periodKey,
      result,
    );
    const awardType =
      award.type === ContestAwardType.RANK ? 'Derece' : 'Başarı';
    const issuedAt = new Date(award.issuedAt);
    const issueDate = `${String(issuedAt.getUTCDate()).padStart(2, '0')}.${String(issuedAt.getUTCMonth() + 1).padStart(2, '0')}.${issuedAt.getUTCFullYear()}`;

    return {
      operator_callsign: award.callSign,
      operator_name: award.operatorName ?? operator?.fullName ?? '',
      operator_city: operator?.city ?? '',
      operator_district: operator?.district ?? '',
      operator_country: operator?.country ?? '',
      branch_name: branchName,
      branch_callsign: branchCallSign,
      contest_name: award.contest.name,
      contest_period: periodLabel,
      award_rank: award.rank != null ? String(award.rank) : '',
      award_score: String(award.score),
      award_type: awardType,
      certificate_serial: award.serial,
      issue_date: issueDate,
    };
  }

  private requireTemplate(award: ContestAward) {
    const template = award.certificateTemplate;
    if (!template) {
      throw new NotFoundException('error.certificateTemplateNotFound');
    }
    return template;
  }

  /** The award, only if this user may download its certificate. */
  async findDownloadableAward(
    id: string,
    userId: string,
    userCallSign?: string,
  ): Promise<ContestAward> {
    const award = await this.findAwardWithRelations(id);
    if (!(await this.canDownloadAward(award, userId, userCallSign))) {
      throw new ForbiddenException('error.forbiddenDescription');
    }
    return award;
  }

  /** Same template and placeholders as the PDF, for the on-screen preview. */
  async getPreviewData(id: string, userId: string, userCallSign?: string) {
    const award = await this.findDownloadableAward(id, userId, userCallSign);
    const template = this.requireTemplate(award);
    return {
      imagePath: template.imagePath,
      elements: template.elements ?? [],
      placeholders: await this.buildPlaceholders(award),
    };
  }

  async generateAwardPdf(award: ContestAward): Promise<Buffer> {
    const template = this.requireTemplate(award);
    const placeholders = await this.buildPlaceholders(award);
    return this.certificateRenderer.renderPdf(template, placeholders);
  }

  private sanitizeSegment(
    raw: string | null | undefined,
    fallback: string,
  ): string {
    let s = String(raw ?? '').trim();
    // eslint-disable-next-line no-control-regex
    s = s.replace(/[\u0000-\u001F\\/:*?"<>|]/g, '');
    s = s.replace(/_/g, '-');
    s = s.replace(/\s+/g, ' ').trim();
    if (!s) return fallback;
    return s;
  }

  buildAwardPdfBasename(award: ContestAward): string {
    const callSign = this.sanitizeSegment(award.callSign, 'cagri');
    const contestName = this.sanitizeSegment(award.contest?.name, 'Yarisma');
    const periodKey = this.sanitizeSegment(award.periodKey, 'period');
    return `${callSign}-${contestName}-${periodKey}`;
  }

  buildContentDisposition(filenameUtf8: string): string {
    const asciiFallback =
      filenameUtf8.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '') ||
      'certificate.pdf';
    return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(filenameUtf8)}`;
  }

  /** Awards of one operator, newest first, shaped for the awards list. */
  async listOperatorAwards(
    operatorId: string,
    userId: string,
    userCallSign?: string,
  ) {
    const awards = await this.awardRepository.find({
      where: { operatorId },
      relations: {
        contest: { branch: true },
        operator: { user: true },
        certificateTemplate: true,
      },
      order: { issuedAt: 'DESC' },
    });
    const result = [];
    for (const award of awards) {
      const canDownload =
        !!award.certificateTemplateId &&
        (await this.canDownloadAward(award, userId, userCallSign));
      result.push({
        id: award.id,
        contestId: award.contestId,
        contestName: award.contest.name,
        periodKey: award.periodKey,
        type: award.type,
        rank: award.rank,
        score: award.score,
        serial: award.serial,
        issuedAt: award.issuedAt,
        canDownload,
      });
    }
    return result;
  }

  async findAwardWithRelations(id: string): Promise<ContestAward> {
    const award = await this.awardRepository.findOne({
      where: { id },
      relations: {
        contest: { branch: true },
        operator: { user: true },
        certificateTemplate: true,
      },
    });
    if (!award) throw new NotFoundException('error.notFound');
    return award;
  }
}
