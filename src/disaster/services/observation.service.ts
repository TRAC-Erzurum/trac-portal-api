import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { In, Repository } from 'typeorm';
import { User } from '../../user/entities/user.entity';
import {
  ActivityEvent,
  ACTIVITY_EVENT,
} from '../../activity/events/activity.events';
import {
  ActivityType,
  EntityType,
} from '../../activity/enums/activity-type.enum';
import { PublicationService } from '../../publishing/services/publication.service';
import { Observation } from '../entities/observation.entity';
import { ObservationType } from '../enums/observation-type.enum';
import { ObservationPhoto } from '../entities/observation-photo.entity';
import { ObservationFeedback } from '../entities/observation-feedback.entity';
import { ObservationFeedbackType } from '../enums/observation-feedback-type.enum';
import { CreateObservationDto } from '../dto/create-observation.dto';
import { ObservationQueryDto } from '../dto/observation-query.dto';
import { SimilarObservationQueryDto } from '../dto/similar-observation-query.dto';
import { isChildAllowed, isRootType } from '../constants/observation-hierarchy';
import { isFollowUpType } from '../constants/observation-lifecycle';
import { resolveFollowUpTarget } from '../utils/observation-follow-up.util';
import { resolveRootObservationLocation } from '../utils/observation-location.util';
import { canAddObservationPhotos } from '../utils/observation-photo-access.util';
import type { ObservationConfidenceLabel } from '../utils/observation-confidence';
import {
  computeObservationStatuses,
  ObservationStatus,
} from '../utils/observation-status';
import { DisasterService } from './disaster.service';
import { DisasterMembershipService } from './disaster-membership.service';
import { ObservationScoringService } from './observation-scoring.service';
import { normalizeLocation } from '../../qth/utils/location.util';

type Viewer = Parameters<DisasterMembershipService['canAdminister']>[1];

/** The audit columns hold account emails, which only disaster admins get. */
function hideReporterIdentity(observation: Observation): void {
  observation.createdBy = null;
  observation.updatedBy = [];
}

@Injectable()
export class ObservationService {
  constructor(
    @InjectRepository(Observation)
    private readonly observationRepository: Repository<Observation>,
    @InjectRepository(ObservationPhoto)
    private readonly photoRepository: Repository<ObservationPhoto>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(ObservationFeedback)
    private readonly feedbackRepository: Repository<ObservationFeedback>,
    private readonly disasterService: DisasterService,
    private readonly membershipService: DisasterMembershipService,
    private readonly scoringService: ObservationScoringService,
    private readonly eventEmitter: EventEmitter2,
    private readonly publicationService: PublicationService,
  ) {}

  private readonly MAX_PHOTOS = 5;

  async findRanked(
    disasterId: string,
    query: ObservationQueryDto,
    viewer: Viewer,
  ): Promise<
    Array<
      Observation & {
        rankingScore: number;
        conflicting: boolean;
        confidenceLabel: ObservationConfidenceLabel;
        status: ObservationStatus | null;
        closureRefuted: boolean | null;
        latestFollowUp: {
          id: string;
          type: ObservationType;
          eventTime: string;
        } | null;
        openCount: number | null;
        groupStatus: ObservationStatus | null;
        reporterCallSign: string | null;
        reporterEmail: string | null;
        myFeedback: ObservationFeedbackType | null;
      }
    >
  > {
    await this.disasterService.findOne(disasterId);

    // All records of the disaster are loaded: a group's status depends on its
    // children even when rootOnly hides them from the response.
    const observations = await this.observationRepository
      .createQueryBuilder('observation')
      .leftJoinAndSelect('observation.photos', 'photos')
      .where('observation.disasterId = :disasterId', { disasterId })
      .getMany();

    for (const observation of observations) {
      observation.photos?.sort((a, b) => a.sortOrder - b.sortOrder);
    }

    const reporterUserIds = [
      ...new Set(observations.map((o) => o.createdByUserId)),
    ];

    const reporterMap = new Map<
      string,
      { callSign: string | null; email: string }
    >();

    if (reporterUserIds.length > 0) {
      const users = await this.userRepository.find({
        where: { id: In(reporterUserIds) },
        relations: { operator: true },
      });
      for (const user of users) {
        reporterMap.set(user.id, {
          callSign: user.operator?.callSign ?? null,
          email: user.email,
        });
      }
    }

    const config = await this.scoringService.getConfig();
    const now = new Date();
    const confidence = await this.scoringService.evaluateConfidence(
      observations,
      config,
      now,
    );

    const labels = new Map<string, ObservationConfidenceLabel>();
    for (const [id, result] of confidence) {
      labels.set(id, result.label);
    }
    const statuses = computeObservationStatuses(observations, labels);

    const isAdmin = await this.membershipService.canAdminister(
      disasterId,
      viewer,
    );
    if (!isAdmin) {
      observations.forEach(hideReporterIdentity);
    }

    const myFeedbacks = await this.findViewerFeedbacks(observations, viewer);

    const ranked = observations
      .filter(
        (observation) => !query.rootOnly || !observation.parentObservationId,
      )
      .map((observation) => {
        const result = confidence.get(observation.id);
        const derived = statuses.get(observation.id);
        const followUp = derived.latestFollowUp;
        const reporter = reporterMap.get(observation.createdByUserId);
        return {
          ...observation,
          rankingScore: this.scoringService.rankingScore(
            observation,
            result.ratio,
            config,
            now,
          ),
          confidenceLabel: result.label,
          conflicting: result.label === 'CONFLICTING',
          status: derived.status,
          closureRefuted: derived.closureRefuted,
          latestFollowUp: followUp
            ? {
                id: followUp.id,
                type: followUp.type,
                eventTime: followUp.eventTime.toISOString(),
              }
            : null,
          openCount: derived.openCount,
          groupStatus: derived.groupStatus,
          reporterCallSign: reporter?.callSign ?? null,
          reporterEmail: isAdmin ? (reporter?.email ?? null) : null,
          myFeedback: myFeedbacks.get(observation.id) ?? null,
        };
      });

    ranked.sort((a, b) => b.rankingScore - a.rankingScore);
    return ranked;
  }

  async findSimilar(
    disasterId: string,
    query: SimilarObservationQueryDto,
    viewer: Viewer,
  ): Promise<Observation[]> {
    const disaster = await this.disasterService.findOne(disasterId);
    this.disasterService.assertNotArchived(disaster);

    const config = await this.scoringService.getConfig();
    const radiusMeters = config.duplicateRadiusMeters;
    const { lat, lng } = query;

    const latDelta = radiusMeters / 111320;
    const lngDelta = radiusMeters / (111320 * Math.cos((lat * Math.PI) / 180));

    const candidates = await this.observationRepository
      .createQueryBuilder('observation')
      .where('observation.disasterId = :disasterId', { disasterId })
      .andWhere('observation.parentObservationId IS NULL')
      .andWhere('observation.type = :type', { type: query.type })
      .andWhere('observation.lat IS NOT NULL')
      .andWhere('observation.lng IS NOT NULL')
      .andWhere('observation.lat BETWEEN :minLat AND :maxLat', {
        minLat: lat - latDelta,
        maxLat: lat + latDelta,
      })
      .andWhere('observation.lng BETWEEN :minLng AND :maxLng', {
        minLng: lng - lngDelta,
        maxLng: lng + lngDelta,
      })
      .getMany();

    const similar = candidates.filter(
      (obs) =>
        this.haversineDistanceMeters(lat, lng, obs.lat, obs.lng) <=
        radiusMeters,
    );
    if (!(await this.membershipService.canAdminister(disasterId, viewer))) {
      similar.forEach(hideReporterIdentity);
    }
    return similar;
  }

  async findOneWithChildren(id: string, viewer: Viewer) {
    const observation = await this.observationRepository.findOne({
      where: { id },
      relations: { children: { photos: true }, photos: true },
    });
    if (!observation) {
      throw new NotFoundException('error.notFound');
    }

    observation.children.sort(
      (a, b) =>
        new Date(a.eventTime).getTime() - new Date(b.eventTime).getTime(),
    );

    const isAdmin = await this.membershipService.canAdminister(
      observation.disasterId,
      viewer,
    );
    if (!isAdmin) {
      [observation, ...observation.children].forEach(hideReporterIdentity);
    }

    const myFeedbacks = await this.findViewerFeedbacks(
      [observation, ...observation.children],
      viewer,
    );
    const withMyFeedback = (item: Observation) => ({
      ...item,
      myFeedback: myFeedbacks.get(item.id) ?? null,
    });

    return {
      ...withMyFeedback(observation),
      children: observation.children.map(withMyFeedback),
    };
  }

  /** The viewer's own vote per observation id, loaded in one query. */
  private async findViewerFeedbacks(
    observations: Observation[],
    viewer: Viewer,
  ): Promise<Map<string, ObservationFeedbackType>> {
    if (observations.length === 0) {
      return new Map();
    }
    const feedbacks = await this.feedbackRepository.find({
      where: {
        userId: viewer.id,
        observationId: In(observations.map((o) => o.id)),
      },
    });
    return new Map(feedbacks.map((f) => [f.observationId, f.type]));
  }

  /** Throws unless `viewer` may add photos to the observation. */
  async assertCanAddPhotos(
    observationId: string,
    viewer: Viewer,
  ): Promise<void> {
    const observation = await this.observationRepository.findOne({
      where: { id: observationId },
    });
    if (!observation) {
      throw new NotFoundException('error.notFound');
    }
    const allowed = await canAddObservationPhotos(observation, viewer.id, () =>
      this.membershipService.canAdminister(observation.disasterId, viewer),
    );
    if (!allowed) {
      throw new ForbiddenException('error.noPermission');
    }
  }

  async uploadPhotos(
    observationId: string,
    filePaths: string[],
    viewer: Viewer,
  ): Promise<ObservationPhoto[]> {
    await this.assertCanAddPhotos(observationId, viewer);
    const observation = await this.observationRepository.findOne({
      where: { id: observationId },
      relations: { photos: true },
    });
    if (!observation) {
      throw new NotFoundException('error.notFound');
    }

    const existingCount = observation.photos?.length ?? 0;
    if (existingCount + filePaths.length > this.MAX_PHOTOS) {
      throw new BadRequestException('error.tooManyPhotos');
    }

    const photos = filePaths.map((filePath, index) =>
      this.photoRepository.create({
        observationId,
        filePath,
        sortOrder: existingCount + index,
      }),
    );

    return this.photoRepository.save(photos);
  }

  async create(
    disasterId: string,
    dto: CreateObservationDto,
    userId: string,
    actorEmail: string,
    actorCallSign?: string,
  ): Promise<Observation> {
    const disaster = await this.disasterService.findOne(disasterId);
    this.disasterService.assertNotArchived(disaster);

    let lat: number | null;
    let lng: number | null;
    let locationLabel: string | null;
    let country: string | null;
    let province: string | null;
    let district: string | null;
    let parentObservationId: string | null = null;
    let followsObservationId: string | null = null;

    if (dto.parentObservationId) {
      const parent = await this.observationRepository.findOne({
        where: { id: dto.parentObservationId, disasterId },
      });
      if (!parent) {
        throw new NotFoundException('error.notFound');
      }
      if (!isRootType(parent.type)) {
        throw new BadRequestException('error.invalidData');
      }
      if (!isChildAllowed(parent.type, dto.type)) {
        throw new BadRequestException('error.invalidData');
      }

      parentObservationId = parent.id;
      lat = parent.lat;
      lng = parent.lng;
      locationLabel = parent.locationLabel;
      country = parent.country;
      province = parent.province;
      district = parent.district;

      if (isFollowUpType(dto.type)) {
        const children = await this.observationRepository.find({
          where: { parentObservationId: parent.id, disasterId },
        });
        const target = resolveFollowUpTarget({
          followUpType: dto.type,
          parent,
          children,
          followsObservationId: dto.followsObservationId,
        });
        if (!target) {
          throw new BadRequestException('error.invalidData');
        }
        followsObservationId = target;
      }
    } else {
      if (!isRootType(dto.type)) {
        throw new BadRequestException('error.invalidData');
      }
      const location = resolveRootObservationLocation(dto);
      lat = location.lat;
      lng = location.lng;
      locationLabel = location.locationLabel;
      const place = normalizeLocation({
        country: dto.country,
        city: dto.city?.trim() || dto.province,
        district: dto.district,
      });
      country = place.country;
      province = place.city;
      district = place.district;
    }

    // A link is only meaningful on a follow-up (already checked above).
    if (!isFollowUpType(dto.type) && dto.followsObservationId) {
      throw new BadRequestException('error.invalidData');
    }

    // Needs carry a resource kind; no other type may.
    const isNeed = dto.type === ObservationType.RESOURCE_NEED;
    if (isNeed !== Boolean(dto.resourceKind)) {
      throw new BadRequestException('error.invalidData');
    }

    const observation = this.observationRepository.create({
      disasterId,
      parentObservationId,
      followsObservationId,
      type: dto.type,
      lat,
      lng,
      locationLabel,
      country,
      province,
      district,
      resourceKind: dto.resourceKind ?? null,
      severity: dto.severity ?? null,
      description: dto.description?.trim() || null,
      eventTime: dto.eventTime ? new Date(dto.eventTime) : new Date(),
      createdByUserId: userId,
      createdBy: actorEmail,
      updatedBy: [],
    });

    // The observation and its publication queue row commit together.
    const saved = await this.observationRepository.manager.transaction(
      async (manager) => {
        const inserted = await manager
          .getRepository(Observation)
          .save(observation);
        await this.publicationService.enqueueObservation(inserted, manager);
        return inserted;
      },
    );
    await this.scoringService.recompute(saved.id);
    const refreshed = await this.observationRepository.findOne({
      where: { id: saved.id },
    });

    const activityType = parentObservationId
      ? ActivityType.OBSERVATION_UPDATED
      : ActivityType.OBSERVATION_CREATED;

    this.eventEmitter.emit(
      ACTIVITY_EVENT,
      new ActivityEvent(
        activityType,
        EntityType.OBSERVATION,
        saved.id,
        userId,
        actorCallSign ?? null,
        null,
        {
          disasterId,
          type: saved.type,
          parentObservationId,
        },
      ),
    );

    return refreshed ?? saved;
  }

  private haversineDistanceMeters(
    lat1: number,
    lng1: number,
    lat2: number,
    lng2: number,
  ): number {
    const R = 6371000;
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
}
