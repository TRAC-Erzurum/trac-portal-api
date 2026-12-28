import { Repository } from 'typeorm';
import {
  BranchRole,
  effectiveRoleMeetsMinimum,
} from '../../auth/enums/role.enum';
import { Operator } from '../../operator/entities/operator.entity';
import { AprsConsent } from '../entities/aprs-consent.entity';

export interface AprsSharingUser {
  userId: string;
  /** Current call sign, upper case. */
  callSign: string;
}

/**
 * Whose positions are stored and shown: consented, linked operator with a
 * verified call sign, volunteer or above.
 */
export async function findSharingUsers(
  consentRepository: Repository<AprsConsent>,
  operatorRepository: Repository<Operator>,
): Promise<AprsSharingUser[]> {
  const consented = new Set(
    (await consentRepository.find()).map((consent) => consent.userId),
  );
  if (!consented.size) return [];

  const operators = await operatorRepository.find({
    where: { callSignVerified: true },
    relations: { user: true },
  });
  return operators.flatMap(({ user, callSign }) =>
    user &&
    callSign &&
    consented.has(user.id) &&
    effectiveRoleMeetsMinimum(user.role, BranchRole.VOLUNTEER)
      ? [{ userId: user.id, callSign: callSign.toUpperCase() }]
      : [],
  );
}

/** `0` is the bare call sign. */
export function stationCallSign(callSign: string, ssid: string): string {
  return ssid === '0' ? callSign : `${callSign}-${ssid}`;
}
