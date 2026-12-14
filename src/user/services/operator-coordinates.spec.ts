import { BranchRole, GlobalRole } from '../../auth/enums/role.enum';
import { AuthUser } from '../../auth/types/auth.types';
import { UserService } from './user.service';

const OWNER_ID = 'owner-user';
const POINT = { latitude: 39.8723, longitude: 29.7276 };

function requester(
  id: string,
  role: AuthUser['role'],
  globalRole = GlobalRole.GUEST,
): AuthUser {
  return {
    id,
    role,
    globalRole,
    email: `${id}@example.org`,
    provider: 'local',
  };
}

describe('operator coordinate visibility', () => {
  const service = new UserService(
    {
      findOneOrFail: async () => ({
        id: OWNER_ID,
        operator: { id: 'operator-id', gridSquare: 'KM49UU' },
      }),
    } as never,
    null,
    { findCoordinates: async () => POINT } as never,
    null,
    null,
    null,
  );
  const read = (user: AuthUser) => service.getOperatorOfUser(OWNER_ID, user);

  it('returns them to the owner and to super_admin', async () => {
    await expect(
      read(requester(OWNER_ID, BranchRole.MEMBER)),
    ).resolves.toMatchObject(POINT);
    await expect(
      read(requester('admin', GlobalRole.SUPER_ADMIN, GlobalRole.SUPER_ADMIN)),
    ).resolves.toMatchObject(POINT);
  });

  it('returns only the grid square to a branch leader', async () => {
    const operator = await read(requester('leader', BranchRole.PRESIDENT));
    expect(operator.gridSquare).toBe('KM49UU');
    expect(operator).not.toHaveProperty('latitude');
    expect(operator).not.toHaveProperty('longitude');
  });
});
