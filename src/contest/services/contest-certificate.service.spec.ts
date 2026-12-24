import { ContestCertificateService } from './contest-certificate.service';
import { ContestAward } from '../entities/contest-award.entity';
import { BranchRole, type EffectiveRole } from '../../auth/enums/role.enum';

const OTHER_USER_ID = '3f1c2b7e-5555-4a2b-9c3d-000000000005';
const CALL_SIGN = 'TA9XYZ';

function build(options: { role: EffectiveRole; leaderOfBranch: boolean }) {
  const userService = {
    getEffectiveRole: jest.fn(async () => options.role),
  };
  const membershipService = {
    canActAsBranchLeaderOnBranch: jest.fn(async () => options.leaderOfBranch),
  };

  return new ContestCertificateService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    userService as never,
    membershipService as never,
  );
}

describe('ContestCertificateService.canDownloadAward', () => {
  it('denies a user who only shares the award call sign text', async () => {
    const service = build({
      role: BranchRole.MEMBER,
      leaderOfBranch: false,
    });
    // Same call sign text, but the award's operator is not linked to this user.
    const award = {
      callSign: CALL_SIGN,
      operator: { id: 'award-op', callSign: CALL_SIGN, user: null },
      contest: { branchId: 'branch-1' },
    } as unknown as ContestAward;

    await expect(
      service.canDownloadAward(award, OTHER_USER_ID, CALL_SIGN),
    ).resolves.toBe(false);
  });
});
