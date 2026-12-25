import { CommunicationChannelService } from './communication-channel.service';

describe('CommunicationChannelService.findByBranch', () => {
  it('does not let the query replace the branch and inactive options', async () => {
    const service = Object.create(
      CommunicationChannelService.prototype,
    ) as CommunicationChannelService;
    const findAll = jest
      .spyOn(service, 'findAll')
      .mockResolvedValue({ data: [], total: 0 });
    const query = { branchId: 'other', includeInactive: 'true', search: 'x' };

    await service.findByBranch('branch', false, query);

    expect(findAll).toHaveBeenCalledWith({
      branchId: 'branch',
      includeInactive: false,
      search: 'x',
      ownBranchIds: undefined,
    });
  });
});
