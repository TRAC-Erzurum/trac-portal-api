import { Activity } from './entities/activity.entity';
import { ActivityService } from './services/activity.service';
import { InMemoryRepository } from '../../test/oidc/in-memory-repository';

const TAKEOVER = 'account.google_password_replaced';

function activity(type: string, userId: string): Activity {
  return {
    id: `${type}-${userId}`,
    type,
    entityType: 'user',
    entityId: userId,
    userId,
    metadata: {},
    createdAt: new Date('2026-09-28T10:00:00Z'),
  } as unknown as Activity;
}

describe('a password replaced through Google stays out of the shared activity feeds', () => {
  const rows = [activity('net.started', 'u-1'), activity(TAKEOVER, 'u-2')];

  it('is left out of the global activity feed', async () => {
    const repo = new InMemoryRepository<Activity>();
    for (const row of rows) await repo.save(row);
    const service = new ActivityService(repo as never, null);

    const global = await service.findRecentGlobal(10);

    expect(global.map((a) => a.type)).toEqual(['net.started']);
  });
});
