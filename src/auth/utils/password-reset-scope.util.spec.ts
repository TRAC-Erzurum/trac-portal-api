import { BranchRole } from '../enums/role.enum';
import {
  canProcessPasswordReset,
  PasswordResetScope,
} from './password-reset-scope.util';

const scope = (
  actorRole: BranchRole,
  ownerMemberships: [string, BranchRole][],
  overrides: { ownerUserId?: string; ownerIsSuperAdmin?: boolean } = {},
  actorIsSuperAdmin = false,
): PasswordResetScope => ({
  actor: {
    userId: 'actor',
    isSuperAdmin: actorIsSuperAdmin,
    memberships: [{ branchId: 'a', role: actorRole }],
  },
  owner: {
    userId: overrides.ownerUserId ?? 'owner',
    isSuperAdmin: overrides.ownerIsSuperAdmin ?? false,
    memberships: ownerMemberships.map(([branchId, role]) => ({
      branchId,
      role,
    })),
  },
});

describe('canProcessPasswordReset', () => {
  const { PRESIDENT, ADMIN, MEMBER } = BranchRole;

  it.each([
    ['admin, member of own branch', scope(ADMIN, [['a', MEMBER]]), true],
    ['president, admin of own branch', scope(PRESIDENT, [['a', ADMIN]]), true],
    ['member as actor', scope(MEMBER, [['a', MEMBER]]), false],
    ['other branch', scope(PRESIDENT, [['b', MEMBER]]), false],
    ['equal role', scope(ADMIN, [['a', ADMIN]]), false],
    [
      'higher role held elsewhere',
      scope(ADMIN, [
        ['a', MEMBER],
        ['b', PRESIDENT],
      ]),
      false,
    ],
    [
      'super admin owner',
      scope(PRESIDENT, [['a', MEMBER]], { ownerIsSuperAdmin: true }),
      false,
    ],
    ['super admin actor', scope(MEMBER, [['b', PRESIDENT]], {}, true), true],
    [
      'own request',
      scope(MEMBER, [['a', MEMBER]], { ownerUserId: 'actor' }, true),
      false,
    ],
  ])('%s', (_name, input, expected) => {
    expect(canProcessPasswordReset(input)).toBe(expected);
  });
});
