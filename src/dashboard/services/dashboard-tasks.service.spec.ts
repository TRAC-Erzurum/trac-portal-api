import { DashboardTasksService } from './dashboard-tasks.service';
import { BranchRole, GlobalRole } from '../../auth/enums/role.enum';
import { CallSignRequestType } from '../../call-sign/enums/call-sign-request.enum';
import type { EffectiveRole } from '../../auth/enums/role.enum';

const pending = [{ createdAt: new Date('2026-12-20T00:00:00Z') }];

/** Every source has something pending; only the role decides what is shown. */
function tasksFor(role: EffectiveRole) {
  const repository = (rows: unknown[]) =>
    ({
      find: async () => rows,
      count: async () => rows.length,
      findAndCount: async () => [[], 0],
      exists: async () => false,
    }) as never;
  const service = new DashboardTasksService(
    repository([{ id: 'd-1' }]),
    repository([]),
    repository(pending),
    repository([]),
    repository([
      {
        id: 's-1',
        branchId: 'b-1',
        operatorId: 'someone-else',
        isActive: true,
        endDate: '2999-01-01',
        recurrence: 'weekly',
        name: 'Plan',
      },
    ]),
    repository([]),
    {
      load: async () => ({
        userId: 'u-1',
        role,
        user: { emergencyContacts: [{}] },
        operator: { id: 'o-1', city: 'x' },
        memberBranchIds: [],
      }),
      canLeadBranch: async () =>
        role === BranchRole.ADMIN || role === GlobalRole.SUPER_ADMIN,
    } as never,
    {
      findOpenRecords: async (ids: string[]) =>
        ids.map((disasterId) => ({
          disasterId,
          type: 'RESOURCE_NEED',
          eventTime: new Date(),
        })),
    } as never,
    {
      getPendingRequestsForAdmin: async () => ({
        branches: [{ pendingMemberships: pending }],
      }),
    } as never,
    {
      listForApprover: async () => [
        {
          ...pending[0],
          callSign: 'XX1AAA',
          type: CallSignRequestType.REGISTRATION,
        },
      ],
    } as never,
    { getPendingPasswordResetRequests: async () => pending } as never,
    { getCertificates: async () => [] } as never,
  );
  return service
    .getTasks('u-1')
    .then(({ items }) => items.map((item) => item.type));
}

describe('dashboard tasks are scoped by role', () => {
  it.each([GlobalRole.GUEST, BranchRole.VOLUNTEER, BranchRole.MEMBER])(
    'gives a %s no leadership item',
    async (role) => {
      await expect(tasksFor(role)).resolves.toEqual([]);
    },
  );

  it('gives a branch admin requests and ending plans, not portal items', async () => {
    await expect(tasksFor(BranchRole.ADMIN)).resolves.toEqual([
      'membershipRequests',
      'callSignRequests',
      'passwordResetRequests',
      'planEnding',
    ]);
  });

  it('gives a super admin feedback and every disaster as well', async () => {
    await expect(tasksFor(GlobalRole.SUPER_ADMIN)).resolves.toEqual([
      'resourceNeed',
      'membershipRequests',
      'callSignRequests',
      'passwordResetRequests',
      'feedbackFailed',
      'planEnding',
    ]);
  });
});
