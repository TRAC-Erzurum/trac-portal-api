import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';
import { Observation } from '../../disaster/entities/observation.entity';
import { ObservationFeedback } from '../../disaster/entities/observation-feedback.entity';
import { ObservationScoringService } from '../../disaster/services/observation-scoring.service';
import { computeObservationStatuses } from '../../disaster/utils/observation-status';
import { ObservationType } from '../../disaster/enums/observation-type.enum';
import { ObservationSeverity } from '../../disaster/enums/observation-severity.enum';
import { distanceKm } from '../../qth/utils/maidenhead.util';
import { ownPoint } from '../utils/geo-date.util';
import { DashboardViewerService } from './dashboard-viewer.service';

const NEARBY_KM = 50;
const MAX_CONFIRMATIONS = 3;

export interface Confirmation {
  observationId: string;
  disasterId: string;
  type: ObservationType;
  locationLabel: string | null;
  severity: ObservationSeverity | null;
  eventTime: string;
  distanceKm: number;
  supportCount: number;
  contradictCount: number;
}

@Injectable()
export class DashboardDisasterService {
  constructor(
    @InjectRepository(Observation)
    private readonly observationRepository: Repository<Observation>,
    @InjectRepository(ObservationFeedback)
    private readonly feedbackRepository: Repository<ObservationFeedback>,
    private readonly scoringService: ObservationScoringService,
    private readonly viewerService: DashboardViewerService,
  ) {}

  /** Records of the given disasters whose derived status is OPEN. */
  async findOpenRecords(disasterIds: string[]): Promise<Observation[]> {
    if (disasterIds.length === 0) return [];
    // A record's status depends on every record of its disaster.
    const records = await this.observationRepository.find({
      where: { disasterId: In(disasterIds) },
    });
    const confidence = await this.scoringService.evaluateConfidence(
      records,
      await this.scoringService.getConfig(),
      new Date(),
    );
    const labels = new Map(
      [...confidence].map(([id, result]) => [id, result.label]),
    );
    const statuses = computeObservationStatuses(records, labels);
    return records.filter((r) => statuses.get(r.id)?.status === 'OPEN');
  }

  async getConfirmations(userId: string): Promise<Confirmation[]> {
    const viewer = await this.viewerService.load(userId);
    const point = ownPoint(viewer.operator);
    if (!point) return [];

    const roots = await this.observationRepository.find({
      where: {
        parentObservationId: IsNull(),
        lat: Not(IsNull()),
        lng: Not(IsNull()),
        createdByUserId: Not(userId),
        disaster: { archivedAt: IsNull() },
      },
    });
    const voted = new Set(
      (await this.feedbackRepository.find({ where: { userId } })).map(
        (f) => f.observationId,
      ),
    );
    const nearby = roots
      .filter((o) => !voted.has(o.id))
      .map((o) => ({
        observation: o,
        km: distanceKm(point, { lat: o.lat, lng: o.lng }),
      }))
      .filter((o) => o.km <= NEARBY_KM)
      .sort((a, b) => a.km - b.km);
    if (nearby.length === 0) return [];

    const open = await this.findOpenRecords([
      ...new Set(nearby.map((o) => o.observation.disasterId)),
    ]);
    const openIds = new Set(open.map((o) => o.id));

    return nearby
      .filter((o) => openIds.has(o.observation.id))
      .slice(0, MAX_CONFIRMATIONS)
      .map(({ observation: o, km }) => ({
        observationId: o.id,
        disasterId: o.disasterId,
        type: o.type,
        locationLabel: o.locationLabel,
        severity: o.severity,
        eventTime: o.eventTime.toISOString(),
        distanceKm: Math.round(km),
        supportCount: o.supportCount,
        contradictCount: o.contradictCount,
      }));
  }
}
