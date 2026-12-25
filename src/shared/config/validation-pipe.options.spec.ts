import { ValidationPipe } from '@nestjs/common';
import { CreateOperatorDto } from '../../user/dto/create-operator.dto';
import { validationPipeOptions } from './validation-pipe.options';

describe('validationPipeOptions', () => {
  it('keeps declared properties and drops the others', async () => {
    const result = await new ValidationPipe(validationPipeOptions).transform(
      { callSign: 'TA1ABC', dmrId: 1, callSignVerified: true, user: {} },
      { type: 'body', metatype: CreateOperatorDto },
    );

    expect({ ...result }).toEqual({ callSign: 'TA1ABC', dmrId: 1 });
  });
});
