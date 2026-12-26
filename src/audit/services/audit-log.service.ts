import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { type EffectiveRole } from '../../auth/enums/role.enum';
import { AuthUser } from '../../auth/types/auth.types';
import { EventLogger, safeId } from '../../shared/logging/event-logger';
import { User } from '../../user/entities/user.entity';
import { UserService } from '../../user/services/user.service';
import { ListAuditLogsQueryDto } from '../dto/list-audit-logs-query.dto';
import { AuditLogSetting } from '../entities/audit-log-setting.entity';
import { AuditLog } from '../entities/audit-log.entity';
import { decodeCursor, encodeCursor } from '../utils/audit-cursor';

export const DEFAULT_RETENTION_DAYS = 180;
const DEFAULT_PAGE_SIZE = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface AuditEntry {
  actorUserId: string;
  /** `req.user`, when it is the actor: its state at the time of the request. */
  sessionUser?: AuthUser;
  action: string;
  method: string;
  route: string;
  target: Record<string, unknown>;
  statusCode: number;
  success: boolean;
  ip: string | null;
  userAgent: string | null;
}

export interface AuditLogItem {
  id: string;
  createdAt: Date;
  actor: {
    userId: string | null;
    callSign: string | null;
    name: string | null;
    role: EffectiveRole | null;
  };
  action: string;
  method: string;
  route: string;
  target: Record<string, unknown>;
  statusCode: number;
  success: boolean;
  ip: string | null;
  userAgent: string | null;
}

@Injectable()
export class AuditLogService {
  private readonly events = new EventLogger('Audit');

  constructor(
    @InjectRepository(AuditLog)
    private readonly logs: Repository<AuditLog>,
    @InjectRepository(AuditLogSetting)
    private readonly settings: Repository<AuditLogSetting>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly userService: UserService,
  ) {}

  /** Writes one row. Never rejects: the request it describes is already over. */
  async record(entry: AuditEntry): Promise<void> {
    const { actorUserId, sessionUser, ...fields } = entry;
    try {
      const user = await this.users.findOne({
        where: { id: actorUserId },
        relations: { operator: true },
      });
      await this.logs.insert({
        ...fields,
        // The action may have deleted the actor's own account.
        actorUserId: user ? actorUserId : null,
        actorCallSign:
          sessionUser?.callSign ?? user?.operator?.callSign ?? null,
        actorName:
          sessionUser?.fullName ??
          user?.fullName ??
          user?.operator?.fullName ??
          null,
        actorRole:
          sessionUser?.role ??
          (user ? await this.userService.getEffectiveRole(actorUserId) : null),
      });
    } catch (error) {
      this.events.write('error', {
        event: 'audit.write_failed',
        error: safeId((error as { code?: unknown })?.code),
      });
    }
  }

  async list(
    query: ListAuditLogsQueryDto,
  ): Promise<{ items: AuditLogItem[]; nextCursor: string | null }> {
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const qb = this.logs
      .createQueryBuilder('log')
      .orderBy('log.createdAt', 'DESC')
      .addOrderBy('log.id', 'DESC')
      .take(limit + 1);

    if (query.actorUserId) {
      qb.andWhere('log.actorUserId = :actorUserId', {
        actorUserId: query.actorUserId,
      });
    }
    if (query.action?.length) {
      qb.andWhere('log.action IN (:...actions)', { actions: query.action });
    }
    if (query.from) {
      qb.andWhere(
        `log.createdAt >= (CAST(:from AS timestamp) AT TIME ZONE 'Europe/Istanbul')`,
        { from: query.from },
      );
    }
    if (query.to) {
      qb.andWhere(
        `log.createdAt < ((CAST(:to AS timestamp) + INTERVAL '1 day') AT TIME ZONE 'Europe/Istanbul')`,
        { to: query.to },
      );
    }
    if (query.success !== undefined) {
      qb.andWhere('log.success = :success', { success: query.success });
    }
    if (query.cursor) {
      const after = decodeCursor(query.cursor);
      qb.andWhere('(log.createdAt, log.id) < (:afterAt, :afterId)', {
        afterAt: after.createdAt,
        afterId: after.id,
      });
    }

    const rows = await qb.getMany();
    const page = rows.slice(0, limit);
    return {
      items: page.map((row) => ({
        id: row.id,
        createdAt: row.createdAt,
        actor: {
          userId: row.actorUserId,
          callSign: row.actorCallSign,
          name: row.actorName,
          role: row.actorRole,
        },
        action: row.action,
        method: row.method,
        route: row.route,
        target: row.target,
        statusCode: row.statusCode,
        success: row.success,
        ip: row.ip,
        userAgent: row.userAgent,
      })),
      nextCursor:
        rows.length > limit ? encodeCursor(page[page.length - 1]) : null,
    };
  }

  async actions(): Promise<string[]> {
    const rows = await this.logs
      .createQueryBuilder('log')
      .select('DISTINCT log.action', 'action')
      .orderBy('action', 'ASC')
      .getRawMany<{ action: string }>();
    return rows.map((row) => row.action);
  }

  async getSettings(): Promise<{ retentionDays: number }> {
    const row = await this.findSettings();
    return { retentionDays: row?.retentionDays ?? DEFAULT_RETENTION_DAYS };
  }

  async updateSettings(
    retentionDays: number,
  ): Promise<{ retentionDays: number }> {
    const row = (await this.findSettings()) ?? this.settings.create();
    row.retentionDays = retentionDays;
    await this.settings.save(row);
    return { retentionDays };
  }

  @Cron('30 3 * * *', { name: 'audit-retention', timeZone: 'Europe/Istanbul' })
  async deleteExpired(): Promise<void> {
    const { retentionDays } = await this.getSettings();
    await this.logs.delete({
      createdAt: LessThan(new Date(Date.now() - retentionDays * DAY_MS)),
    });
  }

  private async findSettings(): Promise<AuditLogSetting | null> {
    const [row] = await this.settings.find({
      order: { createdAt: 'ASC' },
      take: 1,
    });
    return row ?? null;
  }
}
