import { ObservationType } from '../enums/observation-type.enum';

/** Follow-up type → the open record types it closes. */
export const CLOSING_TARGETS: Readonly<
  Partial<Record<ObservationType, readonly ObservationType[]>>
> = {
  [ObservationType.STRUCTURE_SECURED]: [
    ObservationType.COLLAPSED_BUILDING,
    ObservationType.DAMAGED_BUILDING,
  ],
  [ObservationType.DEBRIS_REMOVED]: [ObservationType.COLLAPSED_BUILDING],
  [ObservationType.ROAD_OPENED]: [ObservationType.ROAD_BLOCKED],
  [ObservationType.SERVICE_RESTORED]: [ObservationType.INFRASTRUCTURE_FAILURE],
  [ObservationType.ASSEMBLY_AREA_CLOSED]: [ObservationType.ASSEMBLY_AREA],
  [ObservationType.MEDICAL_POINT_CLOSED]: [ObservationType.MEDICAL_POINT],
  [ObservationType.SITUATION_RESOLVED]: [ObservationType.OTHER],
  [ObservationType.FIRE_EXTINGUISHED]: [ObservationType.FIRE],
  [ObservationType.GAS_LEAK_RESOLVED]: [ObservationType.GAS_LEAK],
  [ObservationType.POWER_ISOLATED]: [ObservationType.ELECTRICAL_HAZARD],
  [ObservationType.INJURED_EVACUATED]: [ObservationType.INJURED],
  [ObservationType.DECEASED_TRANSFERRED]: [ObservationType.DECEASED],
  [ObservationType.RESCUE_COMPLETED]: [ObservationType.RESCUE_REQUIRED],
  [ObservationType.RESOURCE_FULFILLED]: [ObservationType.RESOURCE_NEED],
};

/** Follow-up type → the open record types it only progresses (never closes). */
export const PROGRESS_TARGETS: Readonly<
  Partial<Record<ObservationType, readonly ObservationType[]>>
> = {
  [ObservationType.DEBRIS_REMOVED]: [ObservationType.ROAD_BLOCKED],
  [ObservationType.RESOURCE_DISPATCHED]: [ObservationType.RESOURCE_NEED],
  [ObservationType.RESOURCE_DELIVERED]: [ObservationType.RESOURCE_NEED],
};

export type FollowUpRelation = 'CLOSING' | 'PROGRESS' | null;

/** How a follow-up type relates to a target record type. */
export function getFollowUpRelation(
  followUpType: ObservationType,
  targetType: ObservationType,
): FollowUpRelation {
  if (CLOSING_TARGETS[followUpType]?.includes(targetType)) return 'CLOSING';
  if (PROGRESS_TARGETS[followUpType]?.includes(targetType)) return 'PROGRESS';
  return null;
}

export function isFollowUpType(type: ObservationType): boolean {
  return type in CLOSING_TARGETS || type in PROGRESS_TARGETS;
}

export function isClosingType(type: ObservationType): boolean {
  return type in CLOSING_TARGETS;
}
