import { CertificateService } from './certificate.service';
import { Net } from '../entities/net.entity';
import { Attendee } from '../entities/attendee.entity';
import { BranchRole, type EffectiveRole } from '../../auth/enums/role.enum';

const NET_ID = 'a1f0c9d2-3333-4e5f-8a6b-000000000003';
const ATTENDEE_ID = 'b2e1d0c3-4444-4f6a-9b7c-000000000004';
const OWNER_USER_ID = '3f1c2b7e-1111-4a2b-9c3d-000000000001';
const OTHER_USER_ID = '3f1c2b7e-5555-4a2b-9c3d-000000000005';
const CALL_SIGN = 'TA9XYZ';

function build(options: { role: EffectiveRole; leaderOfBranch: boolean }) {
  const net = {
    id: NET_ID,
    endedAt: new Date('2026-01-01T10:00:00Z'),
    branchId: 'branch-1',
    operator: { id: 'net-op', callSign: 'TA1NET', user: { id: OWNER_USER_ID } },
  } as unknown as Net;

  // Same call sign text, but the attendee's operator belongs to another user.
  const attendee = {
    id: ATTENDEE_ID,
    callSign: CALL_SIGN,
    operator: { id: 'attendee-op', callSign: CALL_SIGN, user: null },
  } as unknown as Attendee;

  const netRepository = { findOne: jest.fn(async () => net) };
  const attendeeRepository = { findOne: jest.fn(async () => attendee) };
  const userService = {
    getEffectiveRole: jest.fn(async () => options.role),
  };
  const membershipService = {
    canActAsBranchLeaderOnBranch: jest.fn(async () => options.leaderOfBranch),
  };

  return new CertificateService(
    netRepository as never,
    attendeeRepository as never,
    userService as never,
    membershipService as never,
    {} as never,
    {} as never,
  );
}

describe('CertificateService.canDownloadCertificate', () => {
  it('denies a user who only shares the attendee call sign text', async () => {
    const service = build({
      role: BranchRole.MEMBER,
      leaderOfBranch: false,
    });

    await expect(
      service.canDownloadCertificate(
        NET_ID,
        ATTENDEE_ID,
        OTHER_USER_ID,
        CALL_SIGN,
      ),
    ).resolves.toBe(false);
  });
});
