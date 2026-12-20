import { BadRequestException } from '@nestjs/common';
import { isValidCallSignFormat } from '../../shared/utils/call-sign.util';

/** Minimal branch shape needed to resolve a branch call sign id to its text. */
export interface StationCallSignBranch {
  callSigns?: Array<{ id: string; callSign: string }>;
}

export interface ResolveStationCallSignInput {
  branchCallSignId?: string | null;
  callSign?: string | null;
  branch: StationCallSignBranch;
  mode: 'create' | 'update';
}

export interface ResolveStationCallSignResult {
  branchCallSignId: string | null;
  callSign: string | null;
  /** True when neither field was sent; the caller keeps the current value. */
  unchanged: boolean;
}

/**
 * Resolves the station call sign for a net or net plan from the two input
 * fields `branchCallSignId` (a pick from the branch's call signs) and
 * `callSign` (a manually typed call sign). Rules:
 * - a branch call sign pick wins and its text is stored;
 * - otherwise a manual call sign is validated and stored upper-cased;
 * - a create without either, or an explicit `branchCallSignId: null` without a
 *   manual call sign, is rejected with `error.netCallSignRequired`;
 * - an update that sends neither field reports `unchanged`.
 */
export function resolveStationCallSign(
  input: ResolveStationCallSignInput,
): ResolveStationCallSignResult {
  const { branchCallSignId, callSign, branch, mode } = input;

  if (branchCallSignId === undefined && callSign === undefined) {
    if (mode === 'create') {
      throw new BadRequestException('error.netCallSignRequired');
    }
    return { branchCallSignId: null, callSign: null, unchanged: true };
  }

  if (branchCallSignId != null) {
    const selected = branch.callSigns?.find((cs) => cs.id === branchCallSignId);
    if (!selected) {
      throw new BadRequestException('error.callSignNotInBranch');
    }
    return {
      branchCallSignId: selected.id,
      callSign: selected.callSign,
      unchanged: false,
    };
  }

  if (callSign != null && callSign.trim() !== '') {
    if (!isValidCallSignFormat(callSign, { allowSlashes: true })) {
      throw new BadRequestException('error.callSignInvalid');
    }
    return {
      branchCallSignId: null,
      callSign: callSign.trim().toUpperCase(),
      unchanged: false,
    };
  }

  throw new BadRequestException('error.netCallSignRequired');
}
