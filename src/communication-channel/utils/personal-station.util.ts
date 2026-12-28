import { BadRequestException } from '@nestjs/common';
import { EntityManager, In, IsNull, Not } from 'typeorm';
import {
  GlobalRole,
  isLeadershipOrSuperEffective,
} from '../../auth/enums/role.enum';
import { AuthUser } from '../../auth/types/auth.types';
import { MembershipService } from '../../branch/services/membership.service';
import { BranchCommunicationChannel } from '../entities/branch-communication-channel.entity';

/** The owner and super admins see a passive station and may reactivate it. */
export function managesStation(
  user: AuthUser | undefined,
  ownerOperatorId: string,
): boolean {
  if (!user) return false;
  return (
    user.role === GlobalRole.SUPER_ADMIN ||
    (!!user.operatorId && user.operatorId === ownerOperatorId)
  );
}

/** Leader of a branch where the station owner is an approved member. */
export async function leadsStationOwner(
  membershipService: MembershipService,
  user: AuthUser,
  ownerOperatorId: string,
  leadsBranch = (branchId: string) =>
    membershipService.canActAsBranchLeaderOnBranch(String(user.id), branchId),
): Promise<boolean> {
  if (!isLeadershipOrSuperEffective(user.role)) return false;
  const branchIds =
    await membershipService.getApprovedBranchIds(ownerOperatorId);
  for (const branchId of branchIds) {
    if (await leadsBranch(branchId)) return true;
  }
  return false;
}

/**
 * The only shape a personal station leaves the API in. It is a whitelist: the
 * equipment and owner behind a station are private.
 */
export function toPersonalStation(
  channel: BranchCommunicationChannel,
  user: AuthUser | undefined,
  leadsOwner: boolean,
) {
  const manages = managesStation(user, channel.ownerOperatorId);
  return {
    id: channel.id,
    type: channel.type,
    isPersonal: true,
    branchId: null,
    stationCallSign: channel.stationCallSign,
    latitude: channel.latitude,
    longitude: channel.longitude,
    country: channel.country,
    city: channel.city,
    district: channel.district,
    aprsFrequency: channel.aprsFrequency,
    aprsIsIgate: channel.aprsIsIgate,
    aprsIgateMode: channel.aprsIgateMode,
    aprsIsDigipeater: channel.aprsIsDigipeater,
    aprsPath: channel.aprsPath,
    isActive: channel.isActive,
    ...(manages && { canActivate: true }),
    ...((manages || leadsOwner) && { canDeactivate: true }),
    ...(manages && {
      equipmentId: channel.equipmentId,
      ownerOperatorId: channel.ownerOperatorId,
    }),
  };
}

/** Çevrims and schedulers take branch channels only. */
export async function assertNoPersonalStations(
  manager: EntityManager,
  links: { communicationChannelId?: string | null }[],
): Promise<void> {
  const ids = links
    .map((link) => link.communicationChannelId)
    .filter((id): id is string => !!id);
  if (!ids.length) return;
  const stations = await manager.count(BranchCommunicationChannel, {
    where: { id: In(ids), ownerOperatorId: Not(IsNull()) },
  });
  if (stations) {
    throw new BadRequestException('error.netPersonalStationChannel');
  }
}
