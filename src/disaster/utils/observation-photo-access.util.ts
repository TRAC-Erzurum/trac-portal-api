/**
 * Who may add photos to an observation: its reporter, or an admin of its
 * disaster (super admin included, see `DisasterMembershipService.canAdminister`).
 */
export async function canAddObservationPhotos(
  observation: { createdByUserId: string | null },
  actorUserId: string,
  canAdministerDisaster: () => Promise<boolean>,
): Promise<boolean> {
  if (
    observation.createdByUserId &&
    observation.createdByUserId === actorUserId
  ) {
    return true;
  }
  return canAdministerDisaster();
}
