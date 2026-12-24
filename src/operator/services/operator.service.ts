import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ContestAward } from '../../contest/entities/contest-award.entity';
import {
  DeepPartial,
  In,
  IsNull,
  Not,
  Repository,
  SelectQueryBuilder,
} from 'typeorm';
import { Operator } from '../entities/operator.entity';
import { OperatorCallSign } from '../entities/operator-call-sign.entity';
import { User } from '../../user/entities/user.entity';
import { Attendee } from '../../net/entities/attendee.entity';
import { Net } from '../../net/entities/net.entity';
import { Branch } from '../../branch/entities/branch.entity';
import { BranchCallSign } from '../../branch/entities/branch-call-sign.entity';
import { OperatorBranchMembership } from '../../branch/entities/operator-branch-membership.entity';
import { NetScheduler } from '../../net-scheduler/entities/net-scheduler.entity';
import { MembershipStatus } from '../../branch/enums/membership-status.enum';
import { chunk } from 'lodash';
import { toTitleCase } from '../../shared/utils/string.utils';
import { normalizeTurkishSearchTerm } from '../../shared/utils/turkish-search.util';
import {
  extractPlainCallSign,
  isValidCallSignFormat,
  normalizePlainCallSign,
} from '../../shared/utils/call-sign.util';
import { OperatorQueryDto } from '../dto/operator-query.dto';
import { OperatorDeleteBlocker } from '../types/operator-delete-blocker.type';
import { resolveOperatorCoordinates } from '../../qth/utils/coordinates.util';
import { withCanonicalLocation } from '../../qth/utils/location.util';
import { parseCallSignDate } from '../utils/call-sign-period.util';
import { FacetsDto } from '../../shared/dto/facet.dto';
import { buildFacet } from '../../shared/utils/facets';

export interface OperatorSearchResult extends Operator {
  isBranchMember: boolean;
  /** Set on the one "did you mean" item: the former call sign that was typed (D16). */
  matchedFormerCallSign?: string;
}

export interface OperatorStats {
  attendedNets: number;
  managedNets: number;
  streak: number;
  averageReadability: number;
  averageSignal: number;
}

export interface OperatorNetItem {
  id: string;
  name: string;
  date: Date;
  role: 'attended' | 'managed';
  attendeeCount?: number;
}

export interface RelevanceContext {
  selfOperatorId: string | null;
  city: string | null;
  district: string | null;
  callSignRegion: string | null;
  userNonHqBranchIds: string[];
}

@Injectable()
export class OperatorService {
  private contextCache = new Map<
    string,
    { data: RelevanceContext; expiresAt: number }
  >();

  constructor(
    @InjectRepository(Operator)
    private readonly operatorRepository: Repository<Operator>,
    @InjectRepository(Attendee)
    private readonly attendeeRepository: Repository<Attendee>,
    @InjectRepository(Net)
    private readonly netRepository: Repository<Net>,
    @InjectRepository(Branch)
    private readonly branchRepository: Repository<Branch>,
    @InjectRepository(BranchCallSign)
    private readonly branchCallSignRepository: Repository<BranchCallSign>,
    @InjectRepository(OperatorBranchMembership)
    private readonly membershipRepository: Repository<OperatorBranchMembership>,
    @InjectRepository(NetScheduler)
    private readonly netSchedulerRepository: Repository<NetScheduler>,
    @InjectRepository(OperatorCallSign)
    private readonly callSignRepository: Repository<OperatorCallSign>,
    @InjectRepository(ContestAward)
    private readonly contestAwardRepository: Repository<ContestAward>,
  ) {}

  // ── Relevance helpers ──────────────────────────────────────────────

  private async getUserRelevanceContext(
    userId: string,
  ): Promise<RelevanceContext> {
    // 1. Get the user's operator record
    const userOperator = await this.operatorRepository.findOne({
      where: { user: { id: userId } },
    });

    // 2. Get user's non-HQ branch IDs
    let userNonHqBranchIds: string[] = [];
    let memberships: { branchId: string }[] = [];
    if (userOperator) {
      memberships = await this.membershipRepository.find({
        where: {
          operatorId: userOperator.id,
          status: MembershipStatus.APPROVED,
        },
        select: { branchId: true },
      });
    }
    if (memberships.length > 0) {
      const branchIds = memberships.map((m) => m.branchId);
      const nonHqBranches = await this.branchRepository
        .createQueryBuilder('branch')
        .select('branch.id')
        .where('branch.id IN (:...branchIds)', { branchIds })
        .andWhere('branch.isHeadquarters = false')
        .andWhere('branch.isActive = true')
        .getMany();
      userNonHqBranchIds = nonHqBranches.map((b) => b.id);
    }

    // 3. Extract callsign region digit
    let callSignRegion: string | null = null;
    if (userOperator?.callSign) {
      const match = userOperator.callSign.match(/^[A-Za-z]+(\d)/);
      callSignRegion = match ? match[1] : null;
    }

    return {
      selfOperatorId: userOperator?.id ?? null,
      city: userOperator?.city ?? null,
      district: userOperator?.district ?? null,
      callSignRegion,
      userNonHqBranchIds,
    };
  }

  async getContextCached(userId: string): Promise<RelevanceContext> {
    const cached = this.contextCache.get(userId);
    if (cached && cached.expiresAt > Date.now()) return cached.data;
    const data = await this.getUserRelevanceContext(userId);
    this.contextCache.set(userId, {
      data,
      expiresAt: Date.now() + 5 * 60_000,
    });
    return data;
  }

  async findByUserId(userId: string): Promise<Operator | null> {
    return this.operatorRepository.findOne({
      where: { user: { id: userId } },
    });
  }

  /**
   * Attaches relevance scoring to a query builder as `relevance_score`.
   * Callers should ORDER BY 'relevance_score' DESC after calling this.
   * Assumes the query builder already has `operator` and `user` aliases.
   */
  buildRelevanceScore(
    qb: SelectQueryBuilder<any>,
    ctx: RelevanceContext,
  ): void {
    const parts: string[] = [];

    // Self: +999
    if (ctx.selfOperatorId) {
      parts.push(
        `CASE WHEN "operator"."id" = :relSelfOpId THEN 999 ELSE 0 END`,
      );
      qb.setParameter('relSelfOpId', ctx.selfOperatorId);
    }

    // Registered user account: +2
    parts.push(`CASE WHEN "user"."id" IS NOT NULL THEN 2 ELSE 0 END`);

    // Shared non-HQ branches: +8 per shared branch
    if (ctx.userNonHqBranchIds.length > 0) {
      parts.push(
        `COALESCE((` +
          `SELECT COUNT(DISTINCT m_rel."branchId") * 8 ` +
          `FROM "operator_branch_memberships" m_rel ` +
          `INNER JOIN "branches" b_rel ON b_rel."id" = m_rel."branchId" ` +
          `WHERE m_rel."operatorId" = "operator"."id" ` +
          `AND m_rel."branchId" IN (:...relBranchIds) ` +
          `AND m_rel."status" = 'approved' ` +
          `AND b_rel."isHeadquarters" = false` +
          `), 0)`,
      );
      qb.setParameter('relBranchIds', ctx.userNonHqBranchIds);
    }

    // Same callsign region digit: +7
    if (ctx.callSignRegion) {
      parts.push(
        `CASE WHEN SUBSTRING("operator"."callSign" FROM '^[A-Za-z]+(\\d)') = :relRegion THEN 7 ELSE 0 END`,
      );
      qb.setParameter('relRegion', ctx.callSignRegion);
    }

    // Same city: +4
    if (ctx.city) {
      parts.push(`CASE WHEN "operator"."city" = :relCity THEN 4 ELSE 0 END`);
      qb.setParameter('relCity', ctx.city);
    }

    // Shared nets (90 days): +2 per net, max 5 nets = max +10
    if (ctx.selfOperatorId) {
      parts.push(
        `COALESCE((` +
          `SELECT LEAST(COUNT(DISTINCT a_peer."netId"), 5) * 2 ` +
          `FROM "attendees" a_peer ` +
          `INNER JOIN "attendees" a_self ON a_self."netId" = a_peer."netId" ` +
          `INNER JOIN "nets" n_rel ON n_rel."id" = a_peer."netId" ` +
          `WHERE a_self."operatorId" = :relSelfOpId2 ` +
          `AND a_peer."operatorId" = "operator"."id" ` +
          `AND a_peer."operatorId" != :relSelfOpId2 ` +
          `AND n_rel."endedAt" > :relNinetyDaysAgo` +
          `), 0)`,
      );
      qb.setParameter('relSelfOpId2', ctx.selfOperatorId);
      qb.setParameter(
        'relNinetyDaysAgo',
        new Date(Date.now() - 90 * 24 * 60 * 60 * 1000),
      );
    }

    // Same district: +1
    if (ctx.district) {
      parts.push(
        `CASE WHEN "operator"."district" = :relDistrict THEN 1 ELSE 0 END`,
      );
      qb.setParameter('relDistrict', ctx.district);
    }

    const scoreExpr = parts.length > 0 ? `(${parts.join(' + ')})` : '0';
    qb.addSelect(scoreExpr, 'relevance_score');
  }

  private applyExactCallSignPriority(
    qb: SelectQueryBuilder<any>,
    query: string,
  ): void {
    const exactCallSign = extractPlainCallSign(query);
    if (!exactCallSign) {
      return;
    }

    qb.orderBy(
      'CASE WHEN operator.callSign = :exactCallSign THEN 1 ELSE 0 END',
      'DESC',
    );
    qb.setParameter('exactCallSign', exactCallSign);
  }

  // ── Query methods ─────────────────────────────────────────────────

  async findWithStats(
    query: OperatorQueryDto,
    userId?: string,
  ): Promise<{
    data: (Operator & {
      attendedCount: number;
      managedCount: number;
      deleteBlockers: OperatorDeleteBlocker[];
    })[];
    total: number;
    facets?: FacetsDto;
  }> {
    const baseQueryBuilder = this.operatorRepository
      .createQueryBuilder('operator')
      .leftJoinAndSelect('operator.user', 'user')
      .leftJoin('operator.attendees', 'attendee')
      .leftJoin('operator.nets', 'net', 'net.endedAt IS NOT NULL')
      .addSelect('COUNT(DISTINCT attendee.id)', 'attendedCount')
      .addSelect('COUNT(DISTINCT net.id)', 'managedCount')
      .groupBy('operator.id')
      .addGroupBy('user.id');

    this.applyListFilters(baseQueryBuilder, query, query.membership);

    const countQuery = this.operatorRepository
      .createQueryBuilder('operator')
      .leftJoin('operator.user', 'user');
    this.applyListFilters(countQuery, query, query.membership);
    const total = await countQuery.getCount();

    const facets =
      query.pageNumber === 1
        ? await this.buildMembershipFacets(query)
        : undefined;

    const sort = query.sort ?? 'relevance';
    if (sort === 'attended') {
      baseQueryBuilder
        .orderBy('COUNT(DISTINCT attendee.id)', 'DESC')
        .addOrderBy('operator.callSign', 'ASC');
    } else if (sort === 'managed') {
      baseQueryBuilder
        .orderBy('COUNT(DISTINCT net.id)', 'DESC')
        .addOrderBy('operator.callSign', 'ASC');
    } else if (sort === 'callSign') {
      baseQueryBuilder.orderBy('operator.callSign', 'ASC');
    } else {
      // Apply relevance scoring or fall back to default sort
      this.applyExactCallSignPriority(baseQueryBuilder, query.search ?? '');
      if (userId) {
        const ctx = await this.getContextCached(userId);
        this.buildRelevanceScore(baseQueryBuilder, ctx);
        baseQueryBuilder
          .addOrderBy('relevance_score', 'DESC')
          .addOrderBy('operator.callSign', 'ASC');
      } else {
        baseQueryBuilder
          .addSelect(
            'CASE WHEN user.id IS NOT NULL THEN 0 ELSE 1 END',
            'user_priority',
          )
          .addOrderBy('CASE WHEN user.id IS NOT NULL THEN 0 ELSE 1 END', 'ASC')
          .addOrderBy('operator.callSign', 'ASC');
      }
    }
    baseQueryBuilder.addOrderBy('operator.id', 'ASC');

    const rawAndEntities = await baseQueryBuilder
      .offset((query.pageNumber - 1) * query.pageSize)
      .limit(query.pageSize)
      .getRawAndEntities();

    const deleteBlockers = await this.getDeleteBlockers(
      rawAndEntities.entities.map((entity) => entity.id),
    );

    const data = rawAndEntities.entities.map((entity, idx) => ({
      ...entity,
      deleteBlockers: deleteBlockers.get(entity.id),
      attendedCount: parseInt(
        String(rawAndEntities.raw[idx]?.attendedCount ?? '0'),
        10,
      ),
      managedCount: parseInt(
        String(rawAndEntities.raw[idx]?.managedCount ?? '0'),
        10,
      ),
    }));

    return { data, total, ...(facets ? { facets } : {}) };
  }

  /** List filters; `membership` is passed apart so its facet can leave it out. */
  private applyListFilters(
    qb: SelectQueryBuilder<Operator>,
    query: OperatorQueryDto,
    membership?: OperatorQueryDto['membership'],
  ): void {
    if (query.search) {
      const searchTerm = normalizeTurkishSearchTerm(query.search);
      qb.andWhere(
        '(LOWER(operator.callSign) LIKE :search OR ' +
          'LOWER(operator.fullName) LIKE :search OR ' +
          'LOWER(operator.country) LIKE :search OR ' +
          'LOWER(operator.city) LIKE :search OR ' +
          'LOWER(operator.district) LIKE :search OR ' +
          'LOWER(user.fullName) LIKE :search)',
        { search: searchTerm },
      );
    }

    if (membership === 'registered') {
      qb.andWhere('user.id IS NOT NULL');
    } else if (membership === 'unregistered') {
      qb.andWhere('user.id IS NULL');
    }

    if (query.role && query.role !== 'all') {
      qb.andWhere('user.role = :role', { role: query.role });
    }
  }

  private async buildMembershipFacets(
    query: OperatorQueryDto,
  ): Promise<FacetsDto> {
    const qb = this.operatorRepository
      .createQueryBuilder('operator')
      .leftJoin('operator.user', 'user')
      .select('user.id', 'userId');
    this.applyListFilters(qb, query);
    const rows = await qb.getRawMany<{ userId: string | null }>();
    return {
      membership: buildFacet(
        rows,
        (r) => (r.userId ? 'registered' : 'unregistered'),
        [{ value: 'registered' }, { value: 'unregistered' }],
      ),
    };
  }

  async findAllWithUser(userId?: string): Promise<Operator[]> {
    const qb = this.operatorRepository
      .createQueryBuilder('operator')
      .leftJoinAndSelect('operator.user', 'user')
      .where('user.id IS NOT NULL');

    if (userId) {
      const ctx = await this.getContextCached(userId);
      this.buildRelevanceScore(qb, ctx);
      qb.orderBy('relevance_score', 'DESC').addOrderBy(
        'operator.callSign',
        'ASC',
      );
    } else {
      qb.orderBy('operator.callSign', 'ASC');
    }

    return qb.getMany();
  }

  async findOne(id: string): Promise<Operator> {
    const operator = await this.operatorRepository.findOne({
      where: { id },
      relations: { user: true },
    });
    if (!operator) {
      throw new NotFoundException(`Operator with ID ${id} not found`);
    }
    return operator;
  }

  async findOneWithDeleteBlockers(
    id: string,
  ): Promise<Operator & { deleteBlockers: OperatorDeleteBlocker[] }> {
    const operator = await this.findOne(id);
    const deleteBlockers = await this.getDeleteBlockers([operator.id]);
    return Object.assign(operator, {
      deleteBlockers: deleteBlockers.get(operator.id),
    });
  }

  /** The linked operator with this call sign if any, else the unlinked one. */
  async findByCallSign(callSign: string): Promise<Operator | null> {
    const normalized = callSign.toUpperCase();
    const linked = await this.operatorRepository.findOne({
      where: { callSign: normalized, user: Not(IsNull()) },
      relations: { user: true },
    });
    if (linked) {
      return linked;
    }
    return this.operatorRepository.findOne({
      where: { callSign: normalized, user: IsNull() },
      relations: { user: true },
    });
  }

  /**
   * Binds a call sign entered for a record to the operator that held it on the
   * record's date (D2). Then the unlinked operator, then a new unlinked one.
   */
  async resolveForCallSign(
    callSign: string,
    date: string,
    defaults: DeepPartial<Operator>,
    createdBy: string,
  ): Promise<Operator> {
    const period = await this.callSignRepository
      .createQueryBuilder('period')
      .innerJoinAndSelect('period.operator', 'operator')
      .where('period.callSign = :callSign', { callSign })
      .andWhere('(period.validFrom IS NULL OR period.validFrom <= :date)', {
        date,
      })
      .andWhere('(period.validTo IS NULL OR period.validTo >= :date)', {
        date,
      })
      .getOne();
    if (period) {
      return period.operator;
    }

    const unlinked = await this.operatorRepository.findOne({
      where: { callSign, user: IsNull() },
    });
    if (unlinked) {
      return unlinked;
    }

    const normalized = await this.normalizeNewCallSign(callSign);
    const operator = this.operatorRepository.create(
      this.toOperatorFields(defaults, normalized, createdBy),
    );
    return this.saveWithoutCoordinates(operator);
  }

  /**
   * The only read of the personal coordinates. The caller decides who may see
   * them.
   */
  async findCoordinates(
    operatorId: string,
  ): Promise<Pick<Operator, 'latitude' | 'longitude'>> {
    const operator = await this.operatorRepository.findOne({
      where: { id: operatorId },
      select: { id: true, latitude: true, longitude: true },
      loadEagerRelations: false,
    });
    return {
      latitude: operator?.latitude ?? null,
      longitude: operator?.longitude ?? null,
    };
  }

  /** A saved entity must not echo the coordinates that were just written. */
  private async saveWithoutCoordinates(operator: Operator): Promise<Operator> {
    const saved = await this.operatorRepository.save(operator);
    delete saved.latitude;
    delete saved.longitude;
    return saved;
  }

  /** Validates and normalizes a call sign for a new operator row. */
  private async normalizeNewCallSign(value: string): Promise<string> {
    const raw = (value ?? '').trim();
    if (!isValidCallSignFormat(raw, { allowSlashes: false })) {
      throw new BadRequestException('error.callSignPlainOnly');
    }
    const callSign = normalizePlainCallSign(raw);
    const usedByBranch = await this.branchCallSignRepository.count({
      where: { callSign },
    });
    if (usedByBranch > 0) {
      throw new ForbiddenException('error.callSignUsedByBranch');
    }
    return callSign;
  }

  private toOperatorFields(
    operatorData: DeepPartial<Operator>,
    callSign: string,
    createdBy: string,
  ): DeepPartial<Operator> {
    const trimOptional = (v: string | null | undefined) =>
      (v ?? '').trim() || undefined;
    return {
      ...operatorData,
      ...resolveOperatorCoordinates(operatorData),
      callSign,
      fullName: trimOptional(operatorData.fullName),
      city: trimOptional(operatorData.city),
      district: trimOptional(operatorData.district),
      country: trimOptional(operatorData.country),
      createdBy,
      updatedBy: [],
    };
  }

  async create(
    operatorData: DeepPartial<Operator>,
    createdBy: string,
  ): Promise<Operator> {
    const callSign = await this.normalizeNewCallSign(
      operatorData.callSign ?? '',
    );
    const linkedExists = await this.operatorRepository.exists({
      where: { callSign, user: Not(IsNull()) },
    });
    if (linkedExists) {
      throw new ForbiddenException('error.operatorAlreadyExists');
    }
    const existingOperator = await this.operatorRepository.findOne({
      where: { callSign, user: IsNull() },
    });

    const trimmed = this.toOperatorFields(operatorData, callSign, createdBy);

    if (!existingOperator) {
      const operator = this.operatorRepository.create(trimmed);
      return this.saveWithoutCoordinates(operator);
    }

    Object.assign(existingOperator, trimmed);
    return this.saveWithoutCoordinates(existingOperator);
  }

  async linkToUser(operatorId: string, userId: string): Promise<void> {
    await this.operatorRepository.update(operatorId, {
      user: { id: userId },
    });
  }

  async update(
    id: string,
    operatorData: DeepPartial<Operator>,
    updatedBy: string,
  ): Promise<Operator> {
    const operator = await this.operatorRepository.findOne({ where: { id } });
    if (!operator) {
      throw new NotFoundException(`Operator with ID ${id} not found`);
    }
    const trimOrNull = (v: string | null | undefined) =>
      (v ?? '').trim() || null;
    // Only editable fields are applied. Identity, relations and other
    // columns are never written through this path.
    const EDITABLE_FIELDS = [
      'fullName',
      'city',
      'district',
      'country',
      'prefix',
      'suffix',
      'gridSquare',
      'latitude',
      'longitude',
      'dmrId',
    ] as const;
    const canonical = withCanonicalLocation(operatorData);
    operatorData = Object.fromEntries(
      EDITABLE_FIELDS.filter((key) => key in canonical).map((key) => [
        key,
        canonical[key],
      ]),
    );
    const updates: DeepPartial<Operator> = {
      ...operatorData,
      updatedBy: [...(operator.updatedBy || []), updatedBy],
    };
    if (operatorData.fullName !== undefined) {
      updates.fullName = trimOrNull(operatorData.fullName);
    }
    if (operatorData.city !== undefined) {
      updates.city = trimOrNull(operatorData.city);
    }
    if (operatorData.district !== undefined) {
      updates.district = trimOrNull(operatorData.district);
    }
    if (operatorData.country !== undefined) {
      updates.country = trimOrNull(operatorData.country);
    }
    Object.assign(updates, resolveOperatorCoordinates(operatorData));
    if (operatorData.prefix !== undefined) {
      updates.prefix = trimOrNull(operatorData.prefix);
    }
    if (operatorData.suffix !== undefined) {
      updates.suffix = trimOrNull(operatorData.suffix);
    }
    if (operatorData.dmrId !== undefined) {
      const raw = operatorData.dmrId as number | string | null;
      updates.dmrId = raw === null || raw === '' ? null : Number(raw);
    }
    Object.assign(operator, updates);
    return this.saveWithoutCoordinates(operator);
  }

  async import(
    records: Record<string, string>[],
    createdBy: string,
  ): Promise<void> {
    const operators = records
      .filter((record) => (record.callSign ?? '').trim())
      .filter((record) => {
        const raw = (record.callSign ?? '').trim();
        return isValidCallSignFormat(raw, { allowSlashes: true });
      })
      .map((record) => {
        const operator = new Operator();
        operator.callSign = extractPlainCallSign(record.callSign ?? '');
        operator.prefix = (record.prefix ?? '').trim() || undefined;
        operator.suffix = (record.suffix ?? '').trim() || undefined;
        operator.country = (record.country ?? '').trim()
          ? toTitleCase((record.country ?? '').trim())
          : undefined;
        operator.city = (record.city ?? '').trim()
          ? toTitleCase((record.city ?? '').trim())
          : undefined;
        operator.district = (record.district ?? '').trim()
          ? toTitleCase((record.district ?? '').trim())
          : undefined;
        operator.gridSquare =
          (record.gridSquare ?? '').trim().toUpperCase() || undefined;
        operator.fullName = (record.fullName ?? '').trim()
          ? toTitleCase((record.fullName ?? '').trim())
          : undefined;
        operator.createdBy = createdBy;
        operator.updatedBy = [];
        return operator;
      });

    const branchCallSignsList = await this.branchCallSignRepository.find({
      select: { callSign: true },
    });
    const branchCallSignSet = new Set(
      branchCallSignsList.map((cs) => cs.callSign),
    );
    const usedByBranch = operators.filter((op) =>
      branchCallSignSet.has(op.callSign),
    );
    if (usedByBranch.length > 0) {
      throw new ForbiddenException('error.callSignUsedByBranch');
    }

    const batchSize = 100;

    for (const batch of chunk(operators, batchSize)) {
      const taken = await this.takenCallSigns(batch.map((o) => o.callSign));
      const rows = batch.filter((o) => !taken.has(o.callSign));
      if (rows.length === 0) {
        continue;
      }
      await this.operatorRepository
        .createQueryBuilder()
        .insert()
        .into(Operator)
        .values(rows)
        .orIgnore()
        .execute();
    }
  }

  /** Call signs an import must not insert again: any operator's, or an active period's. */
  private async takenCallSigns(callSigns: string[]): Promise<Set<string>> {
    const [operators, periods] = await Promise.all([
      this.operatorRepository.find({
        where: { callSign: In(callSigns) },
        select: { callSign: true },
        loadEagerRelations: false,
      }),
      this.callSignRepository.find({
        where: { callSign: In(callSigns), validTo: IsNull() },
        select: { callSign: true },
      }),
    ]);
    return new Set([...operators, ...periods].map((r) => r.callSign));
  }

  async search(
    query: string,
    sortBy: 'managed' | 'attended' | 'relevance' = 'relevance',
    limit: number = 10,
    priorityBranchId?: string,
    userId?: string,
    date?: string,
  ): Promise<OperatorSearchResult[]> {
    const searchTerm = normalizeTurkishSearchTerm(query);

    const qb = this.operatorRepository
      .createQueryBuilder('operator')
      .leftJoinAndSelect('operator.user', 'user')
      .where(
        '(LOWER(operator.callSign) LIKE :search OR ' +
          'LOWER(operator.fullName) LIKE :search OR ' +
          'LOWER(operator.city) LIKE :search OR ' +
          'LOWER(operator.district) LIKE :search OR ' +
          'LOWER(user.fullName) LIKE :search)',
        { search: searchTerm },
      );

    // Add sortBy-specific JOINs and GROUP BY
    if (sortBy === 'managed') {
      qb.leftJoin('operator.nets', 'net')
        .addSelect('COUNT(DISTINCT net.id)', 'managedCount')
        .addSelect('MAX(net.endedAt)', 'lastNetDate')
        .groupBy('operator.id')
        .addGroupBy('user.id');
    } else if (sortBy === 'attended') {
      qb.leftJoin('operator.attendees', 'attendee')
        .addSelect('COUNT(DISTINCT attendee.id)', 'attendedCount')
        .groupBy('operator.id')
        .addGroupBy('user.id');
    }

    // Apply relevance scoring or fall back to legacy sort
    this.applyExactCallSignPriority(qb, query);
    if (userId) {
      const ctx = await this.getContextCached(userId);
      this.buildRelevanceScore(qb, ctx);

      // Primary: relevance, Secondary: sortBy metric, Tertiary: callSign
      qb.addOrderBy('relevance_score', 'DESC');
      if (sortBy === 'managed') {
        qb.addOrderBy('COUNT(DISTINCT net.id)', 'DESC');
        qb.addOrderBy('MAX(net.endedAt)', 'DESC', 'NULLS LAST');
      } else if (sortBy === 'attended') {
        qb.addOrderBy('COUNT(DISTINCT attendee.id)', 'DESC');
      }
      qb.addOrderBy('operator.callSign', 'ASC');
    } else {
      // Fallback: original sort without relevance
      if (sortBy === 'managed') {
        qb.addOrderBy('COUNT(DISTINCT net.id)', 'DESC')
          .addOrderBy('MAX(net.endedAt)', 'DESC', 'NULLS LAST')
          .addOrderBy('operator.callSign', 'ASC');
      } else if (sortBy === 'attended') {
        qb.addOrderBy('COUNT(DISTINCT attendee.id)', 'DESC').addOrderBy(
          'operator.callSign',
          'ASC',
        );
      } else {
        qb.addOrderBy('operator.callSign', 'ASC');
      }
    }

    qb.addOrderBy('operator.id', 'ASC');

    const result = await qb.limit(limit).getRawAndEntities();
    const entities = result.entities;

    // Compute isBranchMember flag (kept for frontend display)
    let branchMemberOperatorIds: Set<string> = new Set();
    if (priorityBranchId) {
      const memberships = await this.membershipRepository.find({
        where: {
          branchId: priorityBranchId,
          status: MembershipStatus.APPROVED,
        },
        select: { operatorId: true },
      });
      branchMemberOperatorIds = new Set(memberships.map((m) => m.operatorId));
    }

    const results: OperatorSearchResult[] = entities.map((op) => ({
      ...op,
      isBranchMember: branchMemberOperatorIds.has(op.id),
    }));

    const exactCallSign = extractPlainCallSign(query);
    const formerMatch = await this.findFormerCallSignMatch(
      exactCallSign,
      parseCallSignDate(date),
    );
    if (!formerMatch) {
      return results;
    }
    return [
      {
        ...formerMatch,
        isBranchMember: branchMemberOperatorIds.has(formerMatch.id),
        matchedFormerCallSign: exactCallSign,
      },
      ...results.filter((r) => r.id !== formerMatch.id),
    ].slice(0, limit);
  }

  /**
   * The person whose ended period held exactly this call sign before `date`,
   * and whose current call sign is different (D16).
   */
  private async findFormerCallSignMatch(
    callSign: string,
    date: string,
  ): Promise<Operator | null> {
    if (!callSign) {
      return null;
    }
    const period = await this.callSignRepository
      .createQueryBuilder('period')
      .innerJoinAndSelect('period.operator', 'operator')
      .leftJoinAndSelect('operator.user', 'user')
      .where('period.callSign = :callSign', { callSign })
      .andWhere('period.validTo IS NOT NULL')
      .andWhere('period.validTo < :date', { date })
      .andWhere('operator.callSign <> :callSign', { callSign })
      .getOne();
    return period?.operator ?? null;
  }

  // Single source of the delete rules: used by delete() and by the responses
  // that tell the UI why a record cannot be deleted.
  private async getDeleteBlockers(
    ids: string[],
  ): Promise<Map<string, OperatorDeleteBlocker[]>> {
    const blockers = new Map<string, OperatorDeleteBlocker[]>(
      ids.map((id) => [id, []]),
    );
    if (ids.length === 0) {
      return blockers;
    }

    type Row = { operatorId: string };
    const [withUser, scheduled, managed, attended] = await Promise.all([
      this.operatorRepository
        .createQueryBuilder('operator')
        .select('operator.id', 'operatorId')
        .where('operator.id IN (:...ids)', { ids })
        .andWhere('operator.user IS NOT NULL')
        .getRawMany<Row>(),
      this.netSchedulerRepository
        .createQueryBuilder('scheduler')
        .select('DISTINCT scheduler.operatorId', 'operatorId')
        .where('scheduler.operatorId IN (:...ids)', { ids })
        .getRawMany<Row>(),
      this.netRepository
        .createQueryBuilder('net')
        .select('DISTINCT net.operator', 'operatorId')
        .where('net.operator IN (:...ids)', { ids })
        .getRawMany<Row>(),
      this.attendeeRepository
        .createQueryBuilder('attendee')
        .select('DISTINCT attendee.operator', 'operatorId')
        .where('attendee.operator IN (:...ids)', { ids })
        .getRawMany<Row>(),
    ]);

    const add = (rows: Row[], blocker: OperatorDeleteBlocker) =>
      rows.forEach((row) => blockers.get(row.operatorId)?.push(blocker));
    add(withUser, 'user');
    add(scheduled, 'scheduler');
    add(managed, 'managed');
    add(attended, 'attended');

    return blockers;
  }

  async delete(id: string): Promise<void> {
    const operator = await this.operatorRepository.findOne({
      where: { id },
    });
    if (!operator) {
      throw new NotFoundException(`${id} ile eşleşen bir kayıt bulunamadı`);
    }

    // Look up by operator.id, not the raw route param: the map is keyed by the
    // ids the database returns (e.g. a UUID sent in upper case).
    const blockers = (await this.getDeleteBlockers([operator.id])).get(
      operator.id,
    );

    if (blockers.includes('scheduler')) {
      throw new BadRequestException('error.operatorUsedInScheduler');
    }

    if (blockers.includes('user')) {
      throw new BadRequestException('error.operatorHasUser');
    }

    if (blockers.includes('managed')) {
      throw new BadRequestException('error.operatorManagedNets');
    }

    if (blockers.includes('attended')) {
      throw new BadRequestException('error.operatorAttendedNets');
    }

    const awardCount = await this.contestAwardRepository.count({
      where: { operatorId: operator.id },
    });
    if (awardCount > 0) {
      throw new BadRequestException('error.operatorHasAwards');
    }

    await this.operatorRepository.delete(id);
  }

  async getStats(id: string): Promise<OperatorStats> {
    const _operator = await this.findOne(id);

    const [attendedNets, managedNets, signalReadability, streak] =
      await Promise.all([
        this.attendeeRepository.count({
          where: { operator: { id } },
        }),

        this.netRepository.count({
          where: {
            operator: { id },
            startedAt: Not(IsNull()),
            endedAt: Not(IsNull()),
          },
        }),

        this.attendeeRepository
          .createQueryBuilder('attendee')
          .select([
            'ROUND(AVG(attendee.signalStrength)::numeric, 1) as "avgSignal"',
            'ROUND(AVG(attendee.readability)::numeric, 1) as "avgReadability"',
          ])
          .where('attendee.operatorId = :id', { id })
          .andWhere('attendee.signalStrength IS NOT NULL')
          .getRawOne(),

        this.calculateStreak(id),
      ]);

    return {
      attendedNets,
      managedNets,
      streak,
      averageReadability:
        parseFloat(String(signalReadability?.avgReadability ?? 0)) || 0,
      averageSignal: parseFloat(String(signalReadability?.avgSignal ?? 0)) || 0,
    };
  }

  async getRecentNets(
    id: string,
    limit: number = 10,
    offset: number = 0,
    branchId?: string,
  ): Promise<OperatorNetItem[]> {
    const fetchLimit = limit + offset + 50;

    const attendedQb = this.attendeeRepository
      .createQueryBuilder('attendee')
      .leftJoinAndSelect('attendee.net', 'net')
      .where('attendee.operatorId = :id', { id })
      .andWhere('net.endedAt IS NOT NULL')
      .orderBy('net.endedAt', 'DESC')
      .limit(fetchLimit);
    if (branchId) {
      attendedQb.andWhere('net.branchId = :branchId', { branchId });
    }

    const managedQb = this.netRepository
      .createQueryBuilder('net')
      .leftJoin('net.attendees', 'attendee')
      .addSelect('COUNT(attendee.id)', 'attendeeCount')
      .where('net.operatorId = :id', { id })
      .andWhere('net.endedAt IS NOT NULL')
      .groupBy('net.id')
      .orderBy('net.endedAt', 'DESC')
      .limit(fetchLimit);
    if (branchId) {
      managedQb.andWhere('net.branchId = :branchId', { branchId });
    }

    const [attendedNets, managedNets] = await Promise.all([
      attendedQb.getMany(),
      managedQb.getRawAndEntities(),
    ]);

    const attended: OperatorNetItem[] = attendedNets.map((a) => ({
      id: a.net.id,
      name: a.net.name,
      date: a.net.endedAt,
      role: 'attended' as const,
    }));

    const managed: OperatorNetItem[] = managedNets.entities.map((net, idx) => ({
      id: net.id,
      name: net.name,
      date: net.endedAt,
      role: 'managed' as const,
      attendeeCount: parseInt(
        String(managedNets.raw[idx]?.attendeeCount ?? '0'),
        10,
      ),
    }));

    const all = [...attended, ...managed].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
    );

    const uniqueNets = new Map<string, OperatorNetItem>();
    for (const net of all) {
      if (!uniqueNets.has(net.id)) {
        uniqueNets.set(net.id, net);
      } else {
        const _existing = uniqueNets.get(net.id);
        if (net.role === 'managed') {
          uniqueNets.set(net.id, { ...net, role: 'managed' });
        }
      }
    }

    return Array.from(uniqueNets.values()).slice(offset, offset + limit);
  }

  async getCertificates(operatorId: string): Promise<
    {
      netId: string;
      netName: string;
      netDate: string;
      branchName: string;
      certificateTemplateId: string;
      attendeeId: string;
    }[]
  > {
    const rows = await this.attendeeRepository
      .createQueryBuilder('attendee')
      .innerJoin('attendee.net', 'net')
      .innerJoin('net.branch', 'branch')
      .where('attendee.operatorId = :operatorId', { operatorId })
      .andWhere('net.endedAt IS NOT NULL')
      .andWhere('net.certificateTemplateId IS NOT NULL')
      .select([
        'attendee.id AS "attendeeId"',
        'net.id AS "netId"',
        'net.name AS "netName"',
        'net.endedAt AS "netDate"',
        'branch.name AS "branchName"',
        'net.certificateTemplateId AS "certificateTemplateId"',
      ])
      .orderBy('net.endedAt', 'DESC')
      .getRawMany();

    return rows.map((r) => ({
      attendeeId: r.attendeeId,
      netId: r.netId,
      netName: r.netName ?? '',
      netDate: r.netDate ? new Date(r.netDate).toISOString() : '',
      branchName: r.branchName ?? '',
      certificateTemplateId: r.certificateTemplateId ?? '',
    }));
  }

  private async calculateStreak(operatorId: string): Promise<number> {
    const attendances = await this.attendeeRepository
      .createQueryBuilder('attendee')
      .leftJoinAndSelect('attendee.net', 'net')
      .where('attendee.operatorId = :operatorId', { operatorId })
      .andWhere('net.endedAt IS NOT NULL')
      .orderBy('net.endedAt', 'ASC')
      .getMany();

    if (!attendances.length) return 0;

    let maxStreak = 1;
    let currentStreak = 1;

    for (let i = 1; i < attendances.length; i++) {
      const prevDate = new Date(attendances[i - 1].net.endedAt);
      const currDate = new Date(attendances[i].net.endedAt);
      const daysDiff =
        (currDate.getTime() - prevDate.getTime()) / (1000 * 60 * 60 * 24);

      if (daysDiff <= 7) {
        currentStreak++;
        maxStreak = Math.max(maxStreak, currentStreak);
      } else {
        currentStreak = 1;
      }
    }

    return maxStreak;
  }
}
