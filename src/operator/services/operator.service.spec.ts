import { OperatorService } from './operator.service';
import { Operator } from '../entities/operator.entity';

const OPERATOR_ID = '5b1e0c3a-2222-4c1d-8e7f-000000000002';

function build(operator: Partial<Operator>) {
  const operatorRepository = {
    findOne: jest.fn(async () => operator),
    save: jest.fn(async (entity: Operator) => entity),
  };
  const unused = { count: jest.fn(async () => 0), findOne: jest.fn() };
  const service = new OperatorService(
    operatorRepository as never,
    unused as never,
    unused as never,
    unused as never,
    unused as never,
    unused as never,
    unused as never,
    unused as never,
    unused as never,
  );
  return { service, operatorRepository };
}

describe('OperatorService.update call sign guard', () => {
  it('keeps the stored call sign when a generic update carries callSign, and still updates other fields', async () => {
    const { service, operatorRepository } = build({
      id: OPERATOR_ID,
      callSign: 'TA1ABC',
      fullName: 'Old Name',
      updatedBy: [],
    });

    const saved = await service.update(
      OPERATOR_ID,
      {
        callSign: 'TA9XYZ',
        fullName: 'New Name',
        user: { id: 'other-user' },
        callSignVerified: true,
      },
      'actor-id',
    );

    expect(saved.callSign).toBe('TA1ABC');
    expect(saved.fullName).toBe('New Name');
    expect(saved.user).toBeUndefined();
    expect(saved).not.toHaveProperty('callSignVerified');
    expect(operatorRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ callSign: 'TA1ABC', fullName: 'New Name' }),
    );
  });
});
