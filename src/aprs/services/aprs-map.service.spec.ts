import { GlobalRole } from '../../auth/enums/role.enum';
import { AprsMapService } from './aprs-map.service';

const HOUR_MS = 60 * 60 * 1000;

function build() {
  const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR_MS);
  const operator = (userId: string, callSign: string) => ({
    callSign,
    user: { id: userId, role: GlobalRole.SUPER_ADMIN },
  });
  const device = (id: string, userId: string, ssid: string) => ({
    id,
    userId,
    ssid,
  });
  const position = (deviceId: string, callSign: string, hours: number) => ({
    id: `${deviceId}-${hours}`,
    deviceId,
    callSign,
    receivedAt: hoursAgo(hours),
    latitude: 39,
    longitude: 41,
    speedKmh: null,
    raw: 'raw',
  });

  const devices = [
    device('own-old', 'me', '7'),
    device('recent', 'other', '9'),
    device('old', 'other', '7'),
    device('personal', 'other', '10'),
    device('no-consent', 'silent', '9'),
  ];
  const positions = [
    position('own-old', 'TA1ME-7', 48),
    position('recent', 'TA1OT-9', 1),
    position('old', 'TA1OT-7', 48),
    position('personal', 'TA1OT-10', 1),
    position('no-consent', 'TA1NO-9', 1),
  ];

  const queryBuilder = () => {
    let params: { deviceIds: string[]; callSigns: string[]; start: Date };
    const builder: Record<string, unknown> = {};
    for (const name of ['distinctOn', 'select', 'orderBy', 'addOrderBy']) {
      builder[name] = () => builder;
    }
    builder.where = builder.andWhere = (_sql: string, value: object) => {
      params = { ...params, ...value };
      return builder;
    };
    builder.getMany = async () =>
      positions.filter((row) => {
        const index = params.deviceIds.indexOf(row.deviceId);
        return (
          params.callSigns[index] === row.callSign &&
          row.receivedAt >= params.start
        );
      });
    return builder;
  };

  return new AprsMapService(
    {
      find: async () => [{ userId: 'me' }, { userId: 'other' }],
    } as never,
    { find: async () => devices } as never,
    {
      createQueryBuilder: queryBuilder,
      find: async () => [],
      query: async () => [],
    } as never,
    {
      find: async () => [
        operator('me', 'TA1ME'),
        operator('other', 'TA1OT'),
        operator('silent', 'TA1NO'),
      ],
    } as never,
    { find: async () => [{ stationCallSign: 'TA1OT-10' }] } as never,
    { requireEligible: async () => ({}) } as never,
  );
}

describe('AprsMapService visibility', () => {
  it('returns recent visible stations and only own older ones', async () => {
    const result = await build().getStations('me');

    expect(result.stations.map((station) => station.callSign)).toEqual([
      'TA1OT-9',
    ]);
    expect(result.ownOlder.map((station) => station.callSign)).toEqual([
      'TA1ME-7',
    ]);
    expect(JSON.stringify(result)).not.toContain('raw');
  });

  it('limits tracks to visible stations, and longer ranges to own ones', async () => {
    const service = build();

    for (const range of ['7d', '30d', '90d'] as const) {
      await expect(
        service.getTrack('me', 'TA1OT-9', { range }),
      ).rejects.toThrow('error.forbiddenDescription');
      await expect(
        service.getTrack('me', 'ta1me-7', { range }),
      ).resolves.toMatchObject({ callSign: 'TA1ME-7' });
    }
    for (const hidden of ['TA1OT-10', 'TA1NO-9', 'TA1OT']) {
      await expect(service.getTrack('me', hidden, {})).rejects.toThrow(
        'error.notFound',
      );
    }
  });
});
