import { BranchCommunicationChannel } from '../entities/branch-communication-channel.entity';
import { toPersonalStation } from './personal-station.util';

describe('toPersonalStation', () => {
  it('gives anonymous visitors the whitelisted fields only', () => {
    const channel = {
      id: 'id',
      type: 'aprs',
      stationCallSign: 'TA0AAA-10',
      equipmentId: 'equipment',
      ownerOperatorId: 'owner',
      equipment: { label: 'label', note: 'note' },
      description: 'description',
      createdBy: 'user',
      updatedBy: ['user'],
    } as unknown as BranchCommunicationChannel;

    expect(Object.keys(toPersonalStation(channel, undefined, false))).toEqual([
      'id',
      'type',
      'isPersonal',
      'branchId',
      'stationCallSign',
      'latitude',
      'longitude',
      'country',
      'city',
      'district',
      'aprsFrequency',
      'aprsIsIgate',
      'aprsIgateMode',
      'aprsIsDigipeater',
      'aprsPath',
      'isActive',
    ]);
  });
});
