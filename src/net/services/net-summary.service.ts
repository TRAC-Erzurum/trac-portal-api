import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, LessThan, Not, Repository } from 'typeorm';
import { Net } from '../entities/net.entity';
import { Attendee } from '../entities/attendee.entity';
import { Operator } from '../../operator/entities/operator.entity';
import { NetScheduler } from '../../net-scheduler/entities/net-scheduler.entity';
import { NetRecurrence } from '../../net-scheduler/enums/net-recurrence.enum';
import { netDurationMinutes, roundedMean } from '../utils/net-summary.util';

const PREVIOUS_LIMIT = 7;

@Injectable()
export class NetSummaryService {
  constructor(
    @InjectRepository(Net)
    private readonly netRepository: Repository<Net>,
    @InjectRepository(Attendee)
    private readonly attendeeRepository: Repository<Attendee>,
    @InjectRepository(Operator)
    private readonly operatorRepository: Repository<Operator>,
    @InjectRepository(NetScheduler)
    private readonly schedulerRepository: Repository<NetScheduler>,
  ) {}

  async getSummary(netId: string, userId: string) {
    const net = await this.netRepository.findOne({
      where: { id: netId },
      relations: { operator: true },
    });
    if (!net?.startedAt || !net.endedAt) {
      throw new NotFoundException('error.notFound');
    }

    // The plan series up to and including this çevrim, oldest first.
    const series = net.schedulerId
      ? [
          ...(
            await this.netRepository.find({
              where: {
                schedulerId: net.schedulerId,
                startedAt: LessThan(net.startedAt),
                endedAt: Not(IsNull()),
              },
              relations: { operator: true },
              order: { startedAt: 'ASC' },
            })
          ).filter((n) => n.id !== net.id),
          net,
        ]
      : [];
    const sessions = series.slice(-(PREVIOUS_LIMIT + 1));

    const attendees = await this.attendeeRepository.find({
      where: { net: { id: net.id } },
      relations: { operator: true },
      order: { createdAt: 'ASC' },
    });
    const counts = await this.countAttendees(sessions.map((n) => n.id));
    const previous = sessions.map((n) => ({
      netId: n.id,
      date: n.startedAt,
      attendeeCount: counts.get(n.id) ?? 0,
      durationMinutes: netDurationMinutes(n),
    }));
    const scheduler = net.schedulerId
      ? await this.schedulerRepository.findOne({
          where: { id: net.schedulerId },
        })
      : null;

    return {
      attendeeCount: attendees.length,
      durationMinutes: netDurationMinutes(net),
      previous,
      average: roundedMean(previous.map((p) => p.attendeeCount)),
      averageDuration: roundedMean(previous.map((p) => p.durationMinutes)),
      isWeekly: scheduler?.recurrence === NetRecurrence.WEEKLY,
      me: await this.getViewerPart(userId, net, series, attendees),
    };
  }

  private async getViewerPart(
    userId: string,
    net: Net,
    series: Net[],
    attendees: Attendee[],
  ) {
    const operator = await this.operatorRepository.findOne({
      where: { user: { id: userId } },
    });
    if (!operator) return null;

    const index = attendees.findIndex((a) => a.operator?.id === operator.id);
    const row = attendees[index];
    const attended = !!row || net.operator?.id === operator.id;

    let seriesCount: number | null = null;
    if (series.length > 0) {
      const rows = await this.attendeeRepository.find({
        where: {
          operator: { id: operator.id },
          net: { id: In(series.map((n) => n.id)) },
        },
        relations: { net: true },
      });
      const joined = new Set(rows.map((a) => a.net.id));
      seriesCount = series.filter(
        (n) => joined.has(n.id) || n.operator?.id === operator.id,
      ).length;
    }

    return {
      attended,
      position: row ? index + 1 : null,
      readability: row?.readability ?? null,
      signalStrength: row?.signalStrength ?? null,
      seriesCount,
    };
  }

  private async countAttendees(netIds: string[]): Promise<Map<string, number>> {
    if (netIds.length === 0) return new Map();
    const rows = await this.attendeeRepository
      .createQueryBuilder('attendee')
      .select('attendee.netId', 'netId')
      .addSelect('COUNT(*)', 'count')
      .where('attendee.netId IN (:...netIds)', { netIds })
      .groupBy('attendee.netId')
      .getRawMany<{ netId: string; count: string }>();
    return new Map(rows.map((r) => [r.netId, Number(r.count)]));
  }
}
