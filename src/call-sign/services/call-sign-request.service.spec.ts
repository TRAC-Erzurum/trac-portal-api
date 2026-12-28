import { BranchCommunicationChannel } from '../../communication-channel/entities/branch-communication-channel.entity';
import { CallSignRequestType } from '../enums/call-sign-request.enum';
import { CallSignRequestService } from './call-sign-request.service';

describe('CallSignRequestService.reject', () => {
  it('deletes the personal stations of the unlinked operator', async () => {
    const manager = {
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn().mockResolvedValue(1),
    };
    const service = Object.assign(
      Object.create(CallSignRequestService.prototype),
      {
        findInScope: async () => ({}),
        assertPending: () => {},
        actorEmail: async () => 'actor',
        lockPendingRequest: async () => ({
          id: 'request',
          type: CallSignRequestType.REGISTRATION,
          operatorId: 'operator',
          callSign: 'TA0AAA',
        }),
        dataSource: {
          transaction: (work: (m: typeof manager) => Promise<void>) =>
            work(manager),
        },
        transfer: { findUnlinked: async () => null },
        requestRepository: {
          findOneByOrFail: async () => {
            throw new Error('done');
          },
        },
      },
    ) as CallSignRequestService;

    await expect(service.reject('actor', 'request')).rejects.toThrow('done');

    expect(manager.delete).toHaveBeenCalledWith(BranchCommunicationChannel, {
      ownerOperatorId: 'operator',
    });
  });
});
