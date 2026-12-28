import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Interval } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  BranchRole,
  effectiveRoleMeetsMinimum,
} from '../../auth/enums/role.enum';
import { Operator } from '../../operator/entities/operator.entity';
import {
  AprsConnectionState,
  AprsConnectionStatus,
} from '../dto/aprs-responses';
import { AprsConsent } from '../entities/aprs-consent.entity';
import { AprsSetting } from '../entities/aprs-setting.entity';
import { APRS_CONFIG_CHANGED } from '../events/aprs.events';
import { AprsLogin, buildLogins } from '../utils/aprs-filter.util';
import { AprsConnection } from '../utils/aprs-connection';
import { AprsIngestService } from './aprs-ingest.service';

const DEBOUNCE_MS = 10_000;
const RECHECK_MS = 5 * 60_000;

/**
 * Keeps one receive-only APRS-IS connection per login line, for the call signs
 * of consenting eligible users.
 */
@Injectable()
export class AprsConnectionService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(AprsConnectionService.name);
  private readonly connections = new Map<string, AprsConnection>();
  private users = new Map<string, string>();
  private debounce: NodeJS.Timeout | null = null;
  private chain: Promise<void> = Promise.resolve();
  private stopped = false;

  constructor(
    @InjectRepository(AprsSetting)
    private readonly settingRepository: Repository<AprsSetting>,
    @InjectRepository(AprsConsent)
    private readonly consentRepository: Repository<AprsConsent>,
    @InjectRepository(Operator)
    private readonly operatorRepository: Repository<Operator>,
    private readonly ingestService: AprsIngestService,
  ) {}

  onApplicationBootstrap(): void {
    void this.recheck();
  }

  onModuleDestroy(): void {
    this.stopped = true;
    if (this.debounce) clearTimeout(this.debounce);
    this.connections.forEach((connection) => connection.close());
    this.connections.clear();
  }

  @OnEvent(APRS_CONFIG_CHANGED)
  onConfigChanged(): void {
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => void this.recheck(), DEBOUNCE_MS);
  }

  @Interval('aprs-recheck', RECHECK_MS)
  recheck(): Promise<void> {
    this.chain = this.chain
      .then(() => this.apply())
      .catch((error: Error) => {
        this.logger.warn(`APRS filter recheck failed: ${error.name}`);
      });
    return this.chain;
  }

  /** Asked only when the login is set and the user has consented. */
  getConnectionState(userId: string): AprsConnectionState {
    for (const connection of this.connections.values()) {
      const covers = connection.login.callSigns.some(
        (call) => this.users.get(call) === userId,
      );
      if (covers) return connection.connected ? 'connected' : 'disconnected';
    }
    return 'disconnected';
  }

  getConnections(): AprsConnectionStatus[] {
    return [...this.connections.values()].map((connection) => ({
      loginId: connection.login.loginId,
      connected: connection.connected,
      connectedSince: connection.connectedSince,
      lastLineAt: connection.lastLineAt,
      userCount: connection.login.callSigns.length,
    }));
  }

  private async apply(): Promise<void> {
    const [setting] = await this.settingRepository.find({
      order: { createdAt: 'ASC' },
      take: 1,
    });
    const users = setting?.loginCallSign
      ? await this.findEligibleUsers()
      : new Map<string, string>();
    if (this.stopped) return;

    this.users = users;
    const logins: AprsLogin[] = users.size
      ? buildLogins(setting.loginCallSign, setting.loginSsid, [...users.keys()])
      : [];
    const wanted = new Map(logins.map((login) => [login.loginId, login]));

    for (const [loginId, connection] of this.connections) {
      if (wanted.get(loginId)?.line !== connection.login.line) {
        connection.close();
        this.connections.delete(loginId);
      }
    }
    for (const [loginId, login] of wanted) {
      if (this.connections.has(loginId)) continue;
      const connection = new AprsConnection(login, (line) =>
        this.ingestService.handleLine(line, this.users),
      );
      this.connections.set(loginId, connection);
      connection.open();
    }
  }

  /**
   * Consented, linked operator with a verified call sign, volunteer or above.
   * Keyed by call sign.
   */
  private async findEligibleUsers(): Promise<Map<string, string>> {
    const consented = new Set(
      (await this.consentRepository.find()).map((consent) => consent.userId),
    );
    const users = new Map<string, string>();
    if (!consented.size) return users;

    const operators = await this.operatorRepository.find({
      where: { callSignVerified: true },
      relations: { user: true },
    });
    for (const { user, callSign } of operators) {
      if (
        user &&
        callSign &&
        consented.has(user.id) &&
        effectiveRoleMeetsMinimum(user.role, BranchRole.VOLUNTEER)
      ) {
        users.set(callSign.toUpperCase(), user.id);
      }
    }
    return users;
  }
}
