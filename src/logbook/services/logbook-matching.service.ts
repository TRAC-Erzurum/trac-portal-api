import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, IsNull, Not, Repository } from 'typeorm';
import { LogbookEntry } from '../entities/logbook-entry.entity';
import { LogbookEntryStatus } from '../enums/logbook-entry-status.enum';
import { Operator } from '../../operator/entities/operator.entity';
import { Attendee } from '../../net/entities/attendee.entity';
import { Net } from '../../net/entities/net.entity';
import { extractPlainCallSign } from '../../shared/utils/call-sign.util';
import { selectBlindMatchCandidate } from '../utils/match-selection.util';

const WINDOW_MS = 30 * 60 * 1000;

@Injectable()
export class LogbookMatchingService {
  constructor(
    @InjectRepository(LogbookEntry)
    private readonly entryRepository: Repository<LogbookEntry>,
    @InjectRepository(Operator)
    private readonly operatorRepository: Repository<Operator>,
    @InjectRepository(Attendee)
    private readonly attendeeRepository: Repository<Attendee>,
    @InjectRepository(Net)
    private readonly netRepository: Repository<Net>,
  ) {}

  /**
   * Matches one UNCONFIRMED entry: çevrim link first, then blind match.
   * Locks the two operators' rows (sorted by id) so two requests for the same
   * pair run one after the other.
   */
  async matchEntry(entry: LogbookEntry): Promise<void> {
    await this.entryRepository.manager.transaction(async (tx) => {
      const entryRepo = tx.getRepository(LogbookEntry);
      await this.lockOperators(tx, entry.operatorId, entry.counterpartPlain);

      const current = await entryRepo.findOne({ where: { id: entry.id } });
      if (!current || current.status !== LogbookEntryStatus.UNCONFIRMED) return;

      const attendee = await this.findNetLinkAttendee(tx, current);
      if (attendee) {
        current.status = LogbookEntryStatus.NET_VERIFIED;
        current.attendeeId = attendee.id;
        current.confirmedAt = new Date();
        await entryRepo.save(current);
        return;
      }

      const counterpart = await this.findBlindMatch(tx, current);
      if (counterpart) {
        const now = new Date();
        current.status = LogbookEntryStatus.CONFIRMED;
        current.matchedEntryId = counterpart.id;
        current.confirmedAt = now;
        counterpart.status = LogbookEntryStatus.CONFIRMED;
        counterpart.matchedEntryId = current.id;
        counterpart.confirmedAt = now;
        await entryRepo.save([current, counterpart]);
      }
    });
  }

  /**
   * Reverse çevrim link: after an attendee is saved, link the operator's
   * matching UNCONFIRMED entry (closest in time) to that attendee.
   */
  async linkAttendee(attendee: Attendee): Promise<void> {
    const operatorId = attendee.operator?.id;
    const net = attendee.net;
    if (!operatorId || !net?.callSign || !net.startedAt) return;

    const netPlain = extractPlainCallSign(net.callSign);
    const window = this.netWindow(net);

    await this.entryRepository.manager.transaction(async (tx) => {
      const entryRepo = tx.getRepository(LogbookEntry);
      // Same lock order as matchEntry; entries are read only after the lock.
      await this.lockOperators(tx, operatorId, netPlain);
      const netWithOperator = await tx.getRepository(Net).findOne({
        where: { id: net.id },
        relations: { operator: true },
      });
      // The net manager's own attendee row is not a verified QSO.
      if (netWithOperator?.operator?.id === operatorId) return;
      const alreadyLinked = await entryRepo.count({
        where: { attendeeId: attendee.id },
      });
      if (alreadyLinked > 0) return;
      const entries = await entryRepo.find({
        where: {
          operatorId,
          counterpartPlain: netPlain,
          status: LogbookEntryStatus.UNCONFIRMED,
        },
      });
      const inWindow = entries.filter((e) => this.inWindow(e.qsoAt, window));
      if (inWindow.length === 0) return;
      inWindow.sort(
        (a, b) =>
          Math.abs(a.qsoAt.getTime() - window.start.getTime()) -
          Math.abs(b.qsoAt.getTime() - window.start.getTime()),
      );
      const best = inWindow[0];
      best.status = LogbookEntryStatus.NET_VERIFIED;
      best.attendeeId = attendee.id;
      best.confirmedAt = new Date();
      await entryRepo.save(best);
    });
  }

  /**
   * Releases entries linked to the given attendee rows (before the rows are
   * deleted). Returns the released entry ids so the caller can re-run the
   * blind match afterwards.
   */
  async releaseAttendees(
    attendeeIds: string[],
    manager?: EntityManager,
  ): Promise<string[]> {
    if (attendeeIds.length === 0) return [];
    const repo = manager
      ? manager.getRepository(LogbookEntry)
      : this.entryRepository;
    const entries = await repo.find({
      where: { attendeeId: In(attendeeIds) },
      select: { id: true },
    });
    const entryIds = entries.map((e) => e.id);
    if (entryIds.length === 0) return [];
    await repo.update(
      { id: In(entryIds) },
      {
        status: LogbookEntryStatus.UNCONFIRMED,
        attendeeId: null,
        confirmedAt: null,
      },
    );
    return entryIds;
  }

  /** Re-runs the blind match for released entries (after the release commits). */
  async rematchEntries(entryIds: string[]): Promise<void> {
    for (const id of entryIds) {
      const entry = await this.entryRepository.findOne({ where: { id } });
      if (entry) await this.matchEntry(entry);
    }
  }

  private async lockOperators(
    tx: EntityManager,
    ownerId: string,
    counterpartPlain: string,
  ): Promise<void> {
    const counterpart = await tx.getRepository(Operator).findOne({
      where: { callSign: counterpartPlain },
      select: { id: true },
    });
    const ids = [ownerId, counterpart?.id].filter((v): v is string =>
      Boolean(v),
    );
    ids.sort();
    for (const id of ids) {
      await tx
        .getRepository(Operator)
        .createQueryBuilder('op')
        .setLock('pessimistic_write')
        .where('op.id = :id', { id })
        .getOne();
    }
  }

  private async findNetLinkAttendee(
    tx: EntityManager,
    entry: LogbookEntry,
  ): Promise<Attendee | null> {
    const attendees = await tx.getRepository(Attendee).find({
      where: { operator: { id: entry.operatorId } },
      relations: { net: { operator: true } },
    });
    const used = await tx.getRepository(LogbookEntry).find({
      where: { operatorId: entry.operatorId, attendeeId: Not(IsNull()) },
      select: { attendeeId: true },
    });
    const usedIds = new Set(used.map((u) => u.attendeeId));

    const candidates = attendees.filter((a) => {
      const net = a.net;
      if (!net?.callSign || !net.startedAt) return false;
      if (usedIds.has(a.id)) return false;
      if (net.operator?.id === entry.operatorId) return false;
      if (extractPlainCallSign(net.callSign) !== entry.counterpartPlain)
        return false;
      return this.inWindow(entry.qsoAt, this.netWindow(net));
    });
    if (candidates.length === 0) return null;
    candidates.sort(
      (a, b) =>
        Math.abs(new Date(a.net.startedAt).getTime() - entry.qsoAt.getTime()) -
        Math.abs(new Date(b.net.startedAt).getTime() - entry.qsoAt.getTime()),
    );
    return candidates[0];
  }

  private async findBlindMatch(
    tx: EntityManager,
    entry: LogbookEntry,
  ): Promise<LogbookEntry | null> {
    const candidates = await tx.getRepository(LogbookEntry).find({
      where: {
        counterpartPlain: entry.stationPlain,
        status: LogbookEntryStatus.UNCONFIRMED,
      },
    });
    const selected = selectBlindMatchCandidate(entry, candidates);
    return selected
      ? (candidates.find((c) => c.id === selected.id) ?? null)
      : null;
  }

  private netWindow(net: Net): { start: Date; end: Date } {
    const start = new Date(net.startedAt);
    const end = net.endedAt
      ? new Date(net.endedAt)
      : new Date(
          start.getTime() + (net.estimatedDurationMinutes ?? 30) * 60000,
        );
    return { start, end };
  }

  private inWindow(t: Date, window: { start: Date; end: Date }): boolean {
    const ms = t.getTime();
    return (
      ms >= window.start.getTime() - WINDOW_MS &&
      ms <= window.end.getTime() + WINDOW_MS
    );
  }
}
