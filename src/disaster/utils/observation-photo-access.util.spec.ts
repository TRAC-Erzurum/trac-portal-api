import { canAddObservationPhotos } from './observation-photo-access.util';

describe('canAddObservationPhotos', () => {
  const observation = { createdByUserId: 'reporter' };

  it('allows the reporter without a disaster admin check', async () => {
    const isAdmin = jest.fn(() => Promise.resolve(false));
    await expect(
      canAddObservationPhotos(observation, 'reporter', isAdmin),
    ).resolves.toBe(true);
    expect(isAdmin).not.toHaveBeenCalled();
  });

  it('allows a disaster admin', async () => {
    await expect(
      canAddObservationPhotos(observation, 'admin', () =>
        Promise.resolve(true),
      ),
    ).resolves.toBe(true);
  });

  it('refuses anyone else', async () => {
    await expect(
      canAddObservationPhotos(observation, 'other', () =>
        Promise.resolve(false),
      ),
    ).resolves.toBe(false);
    await expect(
      canAddObservationPhotos({ createdByUserId: null }, 'other', () =>
        Promise.resolve(false),
      ),
    ).resolves.toBe(false);
  });
});
