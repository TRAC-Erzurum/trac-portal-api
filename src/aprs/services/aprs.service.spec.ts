import { AprsDevice } from '../entities/aprs-device.entity';
import { CreateAprs1798450000000 } from '../../migrations/1798450000000-CreateAprs';
import { AprsService } from './aprs.service';

const USER_ID = '5b1e0c3a-2222-4c1d-8e7f-000000000001';
const OPERATOR_ID = '5b1e0c3a-2222-4c1d-8e7f-000000000002';
const OTHER_ID = '5b1e0c3a-2222-4c1d-8e7f-000000000003';

function build() {
  const manager = {
    existsBy: jest.fn(async (entity: unknown, _where: unknown) =>
      entity === AprsDevice ? false : true,
    ),
    findOne: jest.fn(async (_entity: unknown, _options: unknown) => null),
    create: jest.fn((_entity: unknown, value: object) => value),
    save: jest.fn(),
    update: jest.fn(),
  };
  const consentRepository = { delete: jest.fn() };
  const deviceRepository = { delete: jest.fn(async () => ({ affected: 0 })) };
  const equipmentRepository = { delete: jest.fn() };
  const operatorRepository = {
    findOne: jest.fn(async () => ({
      id: OPERATOR_ID,
      callSign: 'TA1ABC',
      callSignVerified: true,
    })),
  };
  const service = new AprsService(
    consentRepository as never,
    deviceRepository as never,
    operatorRepository as never,
    equipmentRepository as never,
    {} as never,
    { transaction: (work: (m: unknown) => unknown) => work(manager) } as never,
    {} as never,
    {} as never,
    { emit: jest.fn() } as never,
  );
  return {
    service,
    manager,
    consentRepository,
    deviceRepository,
    equipmentRepository,
  };
}

describe('AprsService ownership', () => {
  it("does not update or delete another user's device", async () => {
    const { service, manager, deviceRepository } = build();

    await expect(
      service.updateDevice(USER_ID, 'a@example.org', OTHER_ID, { label: 'x' }),
    ).rejects.toThrow('error.notFound');
    await expect(service.deleteDevice(USER_ID, OTHER_ID)).rejects.toThrow(
      'error.notFound',
    );

    expect(manager.findOne).toHaveBeenCalledWith(AprsDevice, {
      where: { id: OTHER_ID, userId: USER_ID },
    });
    expect(deviceRepository.delete).toHaveBeenCalledWith({
      id: OTHER_ID,
      userId: USER_ID,
    });
    expect(manager.update).not.toHaveBeenCalled();
  });

  it("does not pair equipment the caller doesn't own", async () => {
    const { service, manager } = build();
    manager.existsBy.mockImplementation(async (entity: unknown) => {
      return (entity as { name: string }).name === 'AprsConsent';
    });

    await expect(
      service.createDevice(USER_ID, 'a@example.org', {
        ssid: '9',
        equipmentId: OTHER_ID,
      }),
    ).rejects.toThrow('error.aprsEquipmentNotOwned');

    expect(manager.existsBy).toHaveBeenLastCalledWith(expect.anything(), {
      id: OTHER_ID,
      ownerType: 'operator',
      operatorId: OPERATOR_ID,
    });
    expect(manager.save).not.toHaveBeenCalled();
  });
});

describe('APRS deletion', () => {
  it("removes only the caller's consent and leaves equipment alone", async () => {
    const { service, consentRepository, equipmentRepository } = build();

    await service.deleteConsent(USER_ID);

    expect(consentRepository.delete).toHaveBeenCalledWith({ userId: USER_ID });
    expect(equipmentRepository.delete).not.toHaveBeenCalled();
  });

  it('cascades from consent to devices and positions, not to equipment', async () => {
    const queries: string[] = [];
    await new CreateAprs1798450000000().up({
      query: async (sql: string) => {
        queries.push(sql.replace(/\s+/g, ' '));
      },
    } as never);
    const sql = queries.join(';');

    expect(sql).toContain(
      'REFERENCES "aprs_consents"("userId") ON DELETE CASCADE',
    );
    expect(sql).toContain('REFERENCES "aprs_devices"("id") ON DELETE CASCADE');
    expect(sql).toContain('REFERENCES "equipment"("id") ON DELETE SET NULL');
  });
});
